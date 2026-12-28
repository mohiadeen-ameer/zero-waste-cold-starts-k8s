#!/usr/bin/env python3
"""Multi-node benchmark, run from a driver pod inside the cluster (see deploy/aws/).

  startup   time to Ready at three node loads (idle, half, full), on every bench node in parallel
  latency   response times under steady traffic, from the moment a pod is Ready (covers the shrink)
  scaleout  a Horizontal Pod Autoscaler reacting to a load step

Every result is appended to <out>/<test>.jsonl; finished runs are skipped on restart.
"""
import argparse, http.client, json, os, queue, random, statistics, sys, threading, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import full_benchmark as b

LOCK = threading.Lock()
# -webhook boosts and then caps at 500m; -request boosts and then keeps the 2000m limit.
STARTUP = ["java-control", "java-limit", "java-webhook", "java-request", "spacy-control", "spacy-limit", "spacy-webhook", "spacy-request"]
LATENCY = ["java-control", "java-limit", "java-webhook", "java-request", "java-webhook-1p", "spacy-control", "spacy-limit", "spacy-webhook"]
SCALEOUT = ["spacy-control", "spacy-limit", "spacy-webhook", "spacy-request"]
TEXT = " ".join(["The platform team tunes CPU requests and limits so cold starts do not throttle readiness probes."] * 6)
PARSE = "/parse?" + urllib.parse.urlencode({"text": TEXT})


def get(kind, *args):
    return json.loads(b.kubectl("get", kind, *args, "-o", "json"))


def save(out, test, rec):
    with LOCK, open(f"{out}/{test}.jsonl", "a") as f:
        f.write(json.dumps(rec) + "\n")


def load(out, test):
    path = f"{out}/{test}.jsonl"
    return [json.loads(line) for line in open(path)] if os.path.exists(path) else []


def milli(q):
    return int(q[:-1]) if q.endswith("m") else int(float(q) * 1000)


def nodes(selector):
    return {n["metadata"]["labels"]["kubernetes.io/hostname"]: {
        "cpus": int(n["status"]["capacity"]["cpu"]), "alloc": milli(n["status"]["allocatable"]["cpu"]),
        "name": n["metadata"]["name"], "type": n["metadata"]["labels"].get("node.kubernetes.io/instance-type"),
        "capacity": n["metadata"]["labels"].get("eks.amazonaws.com/capacityType")} for n in get("nodes", "-l", selector)["items"]}


# --- startup -----------------------------------------------------------------------------------

def set_noise(host, node, level):
    """A pod that books the CPU a 2000m pod would leave free, and keeps half or all of the CPUs busy."""
    name = "noise-" + host.split(".")[0]
    b.kubectl("-n", b.NS, "delete", "pod", name, "--ignore-not-found", "--grace-period=1")
    if level == "idle":
        return
    booked = sum(milli(c.get("resources", {}).get("requests", {}).get("cpu", "0"))
                 for p in get("pods", "-A", "--field-selector", f"spec.nodeName={node['name']},status.phase=Running")["items"]
                 for c in p["spec"]["containers"])
    procs = node["cpus"] // 2 if level == "half" else node["cpus"] + 1
    code = f"import os\nfor _ in range({procs}):\n    if os.fork() == 0:\n        while True: pass\nos.wait()"
    b.apply(b.pin({"apiVersion": "v1", "kind": "Pod", "metadata": {"name": name, "namespace": b.NS},
                   "spec": {"terminationGracePeriodSeconds": 1, "containers": [{
                       "name": "noise", "image": b.PY, "command": ["python", "-c", code],
                       "resources": {"requests": {"cpu": f"{node['alloc'] - booked - 2050}m", "memory": "64Mi"}}}]}}, host))
    b.kubectl("-n", b.NS, "wait", "--for=condition=Ready", f"pod/{name}", "--timeout=120s")
    time.sleep(3)


def startup(a, bench):
    done = {(r["node"], r["phase"], r["round"], r["variant"]) for r in load(a.out, "startup")}

    def one_node(item):
        i, (host, node) = item
        for rnd in range(1, a.rounds + 1):
            levels = list(a.levels)
            random.Random(f"{i}{rnd}").shuffle(levels)
            for level in levels:
                order = [v for v in a.startup_variants if (host, level, rnd, v) not in done]
                random.Random(f"{i}{rnd}{level}").shuffle(order)
                if not order:
                    continue
                set_noise(host, node, level)
                for v in order:
                    try:
                        rec = b.run_one(level, rnd, v, host, f"-n{i}")
                    except Exception as e:  # e.g. a Spot node taken back: keep the other nodes going
                        print(f"ERROR startup {host} {level} {v}: {e}", flush=True)
                        continue
                    save(a.out, "startup", rec | {"node": host, "type": node["type"], "capacity": node["capacity"]})
                    print(f"startup n{i} {level:<4} {rnd} {v:<14} {rec['ready_s']:5.0f}s", flush=True)
        set_noise(host, node, "idle")

    with ThreadPoolExecutor(len(bench)) as t:
        list(t.map(one_node, enumerate(bench.items())))


# --- traffic -----------------------------------------------------------------------------------

def traffic(host, port, method, path, rps, seconds, workers=150):
    """Open-loop load: requests leave on schedule even when the server is slow, and latency counts from
    the scheduled time. Returns [(seconds since start, latency in ms, ok)]."""
    q, out = queue.Queue(), []
    start = time.monotonic()

    def worker():
        while (due := q.get()) is not None:
            ok = False
            if time.monotonic() - due < 5:
                try:
                    c = http.client.HTTPConnection(host, port, timeout=5)
                    c.request(method, path)
                    r = c.getresponse()
                    r.read()
                    ok = r.status == 200
                    c.close()
                except OSError:
                    pass
                except http.client.HTTPException:
                    pass
            out.append((round(due - start, 3), round((time.monotonic() - due) * 1000, 2), ok))

    ts = [threading.Thread(target=worker, daemon=True) for _ in range(workers)]
    for t in ts:
        t.start()
    for i in range(int(rps * seconds)):
        due = start + i / rps
        time.sleep(max(0, due - time.monotonic()))
        q.put(due)
    for _ in ts:
        q.put(None)
    for t in ts:
        t.join()
    return sorted(out)


def summary(samples):
    ms = sorted(m for _, m, ok in samples if ok)
    if not ms:
        return {"n": len(samples), "failed": len(samples)}
    at = lambda p: ms[min(len(ms) - 1, int(p * len(ms)))]
    return {"n": len(samples), "failed": len(samples) - len(ms), "p50": at(.5), "p95": at(.95), "p99": at(.99), "max": ms[-1]}


def latency(a, bench):
    done = {(r["node"], r["round"], r["variant"]) for r in load(a.out, "latency")}

    def one_node(item):
        i, (host, node) = item
        for rnd in range(1, a.latency_rounds + 1):
            order = [v for v in a.latency_variants if (host, rnd, v) not in done]
            random.Random(f"lat{i}{rnd}").shuffle(order)
            for v in order:
                name = f"lat-{rnd}-{v}-n{i}"
                java = v.startswith("java")
                try:
                    b.apply(b.pin(b.manifest(name, v), host))
                    b.kubectl("-n", b.NS, "wait", "--for=condition=Ready", f"pod/{name}", "--timeout=600s")
                    p = b.pod_json(name)
                    s = traffic(p["status"]["podIP"], 8080 if java else 8000, "GET" if java else "POST",
                                "/customers/count" if java else PARSE, 100 if java else 8, a.latency_seconds, workers=40)
                    p = b.pod_json(name)
                    st = p["status"]["containerStatuses"][0]
                    rec = {"node": host, "round": rnd, "variant": v, "first_30s": summary([x for x in s if x[0] < 30]),
                           "after_30s": summary([x for x in s if x[0] >= 30]), "restarts": st["restartCount"],
                           "limit_after": st["resources"]["limits"]["cpu"],
                           "throttled_s": int(dict(l.split() for l in b.cgroup(name, "cpu.stat")["cpu.stat"])["throttled_usec"]) / 1e6}
                    save(a.out, "latency", rec)
                    print(f"latency n{i} {rnd} {v:<15} first {rec['first_30s']} after {rec['after_30s']}", flush=True)
                except Exception as e:
                    print(f"ERROR latency {host} {v}: {e}", flush=True)
                b.kubectl("-n", b.NS, "delete", "pod", name, "--ignore-not-found", "--grace-period=1")

    with ThreadPoolExecutor(len(bench)) as t:
        list(t.map(one_node, enumerate(bench.items())))


# --- scale-out ---------------------------------------------------------------------------------

def request_cost():
    """CPU seconds per /parse request, measured on one uncapped pod."""
    m = b.manifest("probe", "spacy-limit")
    m["spec"]["tolerations"], m["spec"]["nodeSelector"] = [{"key": "bench", "operator": "Exists"}], {"role": "bench"}
    b.apply(m)
    b.kubectl("-n", b.NS, "wait", "--for=condition=Ready", "pod/probe", "--timeout=300s")
    use = lambda: int(dict(l.split() for l in b.cgroup("probe", "cpu.stat")["cpu.stat"])["usage_usec"]) / 1e6
    ip = b.pod_json("probe")["status"]["podIP"]
    traffic(ip, 8000, "POST", PARSE, 30, 5, 20)
    u0 = use()
    n = len(traffic(ip, 8000, "POST", PARSE, 30, 15, 20))
    cost = (use() - u0) / n
    b.kubectl("-n", b.NS, "delete", "pod", "probe", "--grace-period=1")
    return cost


def scaleout(a, bench):
    done = {(r["round"], r["variant"]) for r in load(a.out, "scaleout")}
    todo = [(r, v) for r in range(1, a.scaleout_rounds + 1) for v in random.Random(f"s{r}").sample(a.scaleout_variants, len(a.scaleout_variants)) if (r, v) not in done]
    if not todo:
        return
    cost = request_cost()
    base, rps = 0.5 / cost, 1.4 / cost  # from two 500m pods at 50% to the work of four at the 70% target
    print(f"scaleout: {cost * 1000:.1f} CPU-ms per request, load step {base:.0f} to {rps:.0f} requests/s", flush=True)
    for rnd, v in todo:
        pod = b.manifest("x", v)
        spec, labels = pod["spec"], pod["metadata"]["labels"] | {"app": "web"}
        spec.pop("terminationGracePeriodSeconds")
        spec["tolerations"], spec["nodeSelector"] = [{"key": "bench", "operator": "Exists"}], {"role": "bench"}
        ns = ("-n", b.NS)
        meta = {"name": "web", "namespace": b.NS}
        b.apply({"apiVersion": "v1", "kind": "Service", "metadata": meta,
                 "spec": {"selector": {"app": "web"}, "ports": [{"port": 80, "targetPort": 8000}]}})
        b.apply({"apiVersion": "apps/v1", "kind": "Deployment", "metadata": meta,
                 "spec": {"replicas": 2, "selector": {"matchLabels": {"app": "web"}},
                          "template": {"metadata": {"labels": labels}, "spec": spec}}})
        b.kubectl(*ns, "rollout", "status", "deploy/web", "--timeout=300s")
        b.apply({"apiVersion": "autoscaling/v2", "kind": "HorizontalPodAutoscaler", "metadata": meta,
                 "spec": {"scaleTargetRef": {"apiVersion": "apps/v1", "kind": "Deployment", "name": "web"},
                          "minReplicas": 2, "maxReplicas": 10,
                          "metrics": [{"type": "Resource", "resource": {"name": "cpu", "target": {"type": "Utilization", "averageUtilization": 70}}}]}})
        svc = get("service", "web", *ns)["spec"]["clusterIP"]
        before = summary(traffic(svc, 80, "POST", PARSE, base, a.settle))  # normal traffic; start-up CPU leaves the metrics
        timeline, stop = [], threading.Event()
        t0 = time.monotonic()

        def watch():
            while not stop.is_set():
                ps = [p for p in get("pods", *ns, "-l", "app=web")["items"] if not p["metadata"].get("deletionTimestamp")]
                timeline.append({"t": round(time.monotonic() - t0, 1), "pods": len(ps),
                                 "ready": sum(any(c["type"] == "Ready" and c["status"] == "True" for c in p["status"].get("conditions", [])) for p in ps),
                                 "unscheduled": sum(not p["spec"].get("nodeName") for p in ps),
                                 "booked_m": sum(milli(p["spec"]["containers"][0]["resources"]["requests"]["cpu"]) for p in ps)})
                stop.wait(1)

        w = threading.Thread(target=watch)
        w.start()
        s = traffic(svc, 80, "POST", PARSE, rps, a.scaleout_seconds)
        stop.set()
        w.join()
        slow = [t for t, ms, ok in s if not ok or ms > 500]
        rec = {"round": rnd, "variant": v, "rps": round(rps), "base_rps": round(base), "before": before, "cpu_ms_per_request": round(cost * 1000, 1), "all": summary(s),
               "by_minute": [summary([x for x in s if m * 60 <= x[0] < m * 60 + 60]) for m in range(a.scaleout_seconds // 60)],
               "slow_or_failed": len(slow), "last_slow_s": slow[-1] if slow else 0,
               "max_pods": max(x["pods"] for x in timeline), "final_pods": timeline[-1]["pods"], "timeline": timeline}
        save(a.out, "scaleout", rec)
        print(f"scaleout {rnd} {v:<14} " + json.dumps({k: rec[k] for k in ("before", "all", "slow_or_failed", "last_slow_s", "max_pods", "final_pods")}), flush=True)
        b.kubectl(*ns, "delete", "hpa,deploy,service", "web")
        b.kubectl(*ns, "wait", "--for=delete", "pod", "-l", "app=web", "--timeout=90s", check=False)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("tests", nargs="+", choices=["startup", "latency", "scaleout"])
    p.add_argument("--out", default="/data")
    p.add_argument("--nodes", default="role=bench", help="label selector for the nodes to measure on")
    p.add_argument("--rounds", type=int, default=4)
    p.add_argument("--startup-variants", nargs="+", default=STARTUP)
    p.add_argument("--latency-rounds", type=int, default=2)
    p.add_argument("--latency-seconds", type=int, default=120)
    p.add_argument("--latency-variants", nargs="+", default=LATENCY)
    p.add_argument("--scaleout-rounds", type=int, default=2)
    p.add_argument("--scaleout-variants", nargs="+", default=SCALEOUT)
    p.add_argument("--levels", nargs="+", default=["idle", "half", "full"])
    p.add_argument("--scaleout-seconds", type=int, default=300)
    p.add_argument("--settle", type=int, default=90, help="seconds of normal traffic before the step")
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    bench = nodes(a.nodes)
    print("bench nodes:", json.dumps(bench), flush=True)
    b.setup()
    for t in a.tests:
        t0 = time.time()
        globals()[t](a, bench)
        print(f"{t} finished in {(time.time() - t0) / 60:.0f} min", flush=True)
    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
