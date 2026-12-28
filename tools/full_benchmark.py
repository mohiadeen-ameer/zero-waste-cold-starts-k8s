#!/usr/bin/env python3
"""Full startup benchmark: randomized, interleaved runs with direct CPU accounting.

Runs in its own namespace (created, then deleted) and never touches the demo Deployments.
Each result is appended to a JSONL file, so an interrupted run resumes where it stopped.

    python3 tools/full_benchmark.py results/runs.jsonl --rounds 10 --busy-rounds 5

Phases
  idle  one pod at a time on an otherwise idle node
  busy  one pod at a time while a noise pod keeps every CPU of the node busy
"""
import argparse, datetime, json, os, random, subprocess, sys, time

NS = "startup-bench"
REPO = os.environ.get("IMAGE_REPO", "")  # e.g. 123456789012.dkr.ecr.us-east-1.amazonaws.com/
JAVA, PY = REPO + "springboot-demo:v1", REPO + "spacy-ai:v1"
# name: (image, request, limit, boost label, extra env)
VARIANTS = {
    "java-control":     (JAVA, "500m", "500m", None, {}),
    "java-limit":       (JAVA, "500m", "2000m", None, {}),
    "java-webhook":     (JAVA, "500m", "500m", "to-2000m", {}),
    "java-webhook-1p":  (JAVA, "500m", "500m", "to-2000m", {"JAVA_TOOL_OPTIONS": "-XX:ActiveProcessorCount=1"}),
    "java-peak":        (JAVA, "2000m", "2000m", None, {}),
    "spacy-control":    (PY, "500m", "500m", None, {}),
    "spacy-limit-1000": (PY, "500m", "1000m", None, {}),
    "spacy-limit":      (PY, "500m", "2000m", None, {}),
    "spacy-webhook":    (PY, "500m", "500m", "to-2000m", {}),
    # Boost only the request and leave the limit high (used by cluster_benchmark.py).
    "java-request":     (JAVA, "500m", "2000m", "to-2000m", {}),
    "spacy-request":    (PY, "500m", "2000m", "to-2000m", {}),
}
LAPTOP = [v for v in VARIANTS if not v.endswith("-request")]
CLOSE = ["java-limit", "java-webhook"]  # too close to call with few runs: these get every round
BUSY = ["java-limit", "java-webhook", "spacy-limit", "spacy-webhook"]
NOISE_REQUEST = "6500m"


def kubectl(*args, stdin=None, check=True):
    r = subprocess.run(["kubectl", *args], input=stdin, capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(f"kubectl {' '.join(args)}: {r.stderr.strip()}")
    return r.stdout


def apply(obj):
    return json.loads(kubectl("apply", "-f", "-", "-o", "json", stdin=json.dumps(obj)))


def ts(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))


def wait_for_ac():
    """On a Mac laptop, only measure on AC power."""
    if sys.platform != "darwin":
        return
    told = False
    while "AC Power" not in subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True).stdout:
        if not told:
            print("waiting for AC power", flush=True)
            told = True
        time.sleep(15)


def setup():
    apply({"apiVersion": "v1", "kind": "Namespace",
           "metadata": {"name": NS, "labels": {"startup-cpu-boost": "enabled"}}})
    apply({"apiVersion": "scaling.example.com/v1alpha1", "kind": "StartupCPUBoost",
           "metadata": {"name": "to-2000m", "namespace": NS},
           "spec": {"selector": {"matchLabels": {"boost": "to-2000m"}},
                    "resourcePolicy": {"containerPolicies": [
                        {"containerName": "app", "cpu": {"request": "2000m", "limit": "2000m"}}]},
                    "durationPolicy": {"podCondition": {"type": "Ready", "status": "True"}}}})


def manifest(name, variant):
    image, req, lim, boost, env = VARIANTS[variant]
    env = dict(env, **({"DEMO_SEED_CUSTOMERS": "2000000"} if image == JAVA else {"WARMUP_DOCS": "20000"}))
    port, path = (8080, "/actuator/health/readiness") if image == JAVA else (8000, "/healthz")
    return {"apiVersion": "v1", "kind": "Pod",
            "metadata": {"name": name, "namespace": NS, "labels": {"boost": boost} if boost else {}},
            "spec": {"terminationGracePeriodSeconds": 1, "containers": [{
                "name": "app", "image": image, "imagePullPolicy": "IfNotPresent",
                "env": [{"name": k, "value": v} for k, v in env.items()],
                "resources": {"requests": {"cpu": req, "memory": "1Gi"}, "limits": {"cpu": lim, "memory": "2Gi"}},
                "readinessProbe": {"httpGet": {"path": path, "port": port}, "periodSeconds": 1,
                                   "timeoutSeconds": 3, "failureThreshold": 600}}]}}


def noise(on):
    if not on:
        kubectl("-n", NS, "delete", "pod", "noise", "--ignore-not-found", "--grace-period=1")
        return
    code = ("import os\nfor _ in range((os.cpu_count() or 1) + 1):\n"
            "    if os.fork() == 0:\n        while True: pass\nos.wait()")
    apply({"apiVersion": "v1", "kind": "Pod", "metadata": {"name": "noise", "namespace": NS},
           "spec": {"terminationGracePeriodSeconds": 1, "containers": [{
               "name": "noise", "image": PY, "imagePullPolicy": "IfNotPresent",
               "command": ["python", "-c", code],
               "resources": {"requests": {"cpu": NOISE_REQUEST, "memory": "64Mi"}}}]}})
    kubectl("-n", NS, "wait", "--for=condition=Ready", "pod/noise", "--timeout=60s")
    time.sleep(5)


def pod_json(name):
    return json.loads(kubectl("-n", NS, "get", "pod", name, "-o", "json"))


def cgroup(name, *files):
    sep = "=="
    cmd = "; ".join(f"echo {sep}{f}; cat /sys/fs/cgroup/{f}" for f in files) + "; echo ==loadavg; cat /proc/loadavg"
    out, cur = {}, None
    for line in kubectl("-n", NS, "exec", name, "--", "sh", "-c", cmd, check=False).splitlines():
        if line.startswith(sep):
            cur = line[2:]
            out[cur] = []
        elif cur:
            out[cur].append(line)
    return out


def pin(m, node):
    """Tie a pod manifest to one node (the scheduler still checks that its request fits)."""
    if node:
        m["spec"]["nodeSelector"] = {"kubernetes.io/hostname": node}
        m["spec"]["tolerations"] = [{"key": "bench", "operator": "Exists"}]
    return m


def run_one(phase, rnd, variant, node=None, tag=""):
    name = f"{phase}-{rnd}-{variant}{tag}"
    kubectl("-n", NS, "delete", "pod", name, "--ignore-not-found", "--grace-period=1")
    created = apply(pin(manifest(name, variant), node))
    deadline = time.time() + 900
    while True:
        p = pod_json(name)
        ready = [c for c in p["status"].get("conditions", []) if c["type"] == "Ready" and c["status"] == "True"]
        if ready:
            break
        for c in p["status"].get("containerStatuses", []):
            why = c.get("state", {}).get("waiting", {}).get("reason", "")
            if why in ("ErrImagePull", "ImagePullBackOff", "CrashLoopBackOff", "CreateContainerError"):
                raise RuntimeError(f"{name}: {why} (run 'make load' if the image is missing)")
        if time.time() > deadline:
            raise TimeoutError(name)
        time.sleep(0.25)
    cg = cgroup(name, "cpu.stat", "memory.peak", "memory.events", "cpu.pressure", "memory.pressure")
    stat = dict(l.split() for l in cg.get("cpu.stat", []))
    c = p["status"]["containerStatuses"][0]
    t_ready = ts(ready[0]["lastTransitionTime"])
    started = ts(c["state"]["running"]["startedAt"])
    rec = {"phase": phase, "round": rnd, "variant": variant,
           "ready_s": (t_ready - ts(p["metadata"]["creationTimestamp"])).total_seconds(),
           "container_s": (t_ready - started).total_seconds(),
           "cpu_s": int(stat["usage_usec"]) / 1e6, "throttled_s": int(stat.get("throttled_usec", 0)) / 1e6,
           "request_at_boot": created["spec"]["containers"][0]["resources"]["requests"]["cpu"],
           "memory_peak_mib": round(int(cg["memory.peak"][0]) / 2**20) if cg.get("memory.peak") else None,
           "psi_cpu": cg.get("cpu.pressure"), "psi_mem": cg.get("memory.pressure"),
           "loadavg": cg["loadavg"][0], "at": t_ready.isoformat()}
    if VARIANTS[variant][3]:  # wait for the shrink and check it on the kernel side
        t0 = time.time()
        while time.time() - t0 < 60:
            quota = cgroup(name, "cpu.max")["cpu.max"][0]
            if VARIANTS[variant][2] == "500m":
                if quota.startswith("50000 "):
                    break
            elif pod_json(name)["metadata"]["annotations"].get("scaling.example.com/reverted") == "true":
                break  # only the request shrinks, so wait for the controller's confirmation
            time.sleep(0.5)
        rec["shrink_s"] = round(time.time() - t0, 1)
        rec["cpu_max_after"] = quota
        time.sleep(3)
    p = pod_json(name)
    rec["restarts"] = p["status"]["containerStatuses"][0]["restartCount"]
    rec["ready_after"] = any(c["type"] == "Ready" and c["status"] == "True" for c in p["status"]["conditions"])
    for line in kubectl("-n", NS, "logs", name).splitlines():
        if "boot complete" in line:
            rec["app_s"] = float(line.split("total")[-1].split("ms")[0]) / 1000
    kubectl("-n", NS, "delete", "pod", name, "--grace-period=1")
    time.sleep(3)
    return rec


def main():
    a = argparse.ArgumentParser()
    a.add_argument("out")
    a.add_argument("--rounds", type=int, default=10)
    a.add_argument("--other-rounds", type=int, default=5, help="idle rounds for variants not in CLOSE")
    a.add_argument("--busy-rounds", type=int, default=5)
    a.add_argument("--only", nargs="*")
    a = a.parse_args()
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    done = set()
    if os.path.exists(a.out):
        done = {(r["phase"], r["round"], r["variant"]) for r in map(json.loads, open(a.out))}
    wait_for_ac()
    setup()
    try:
        for phase, rounds, names in (("idle", a.rounds, LAPTOP), ("busy", a.busy_rounds, BUSY)):
            names = [n for n in names if not a.only or n in a.only]
            for rnd in range(1, rounds + 1):
                order = [n for n in names if phase == "busy" or n in CLOSE or rnd <= a.other_rounds]
                random.Random(f"{phase}{rnd}").shuffle(order)
                todo = [v for v in order if (phase, rnd, v) not in done]
                if not todo:
                    continue
                wait_for_ac()
                if phase == "busy":
                    noise(True)
                for v in todo:
                    wait_for_ac()
                    rec = run_one(phase, rnd, v)
                    with open(a.out, "a") as f:
                        f.write(json.dumps(rec) + "\n")
                    print(f"{phase} {rnd:>2} {v:<17} ready {rec['ready_s']:5.1f}s  cpu {rec['cpu_s']:5.1f}s", flush=True)
                if phase == "busy":
                    noise(False)
    finally:
        kubectl("delete", "namespace", NS, "--ignore-not-found", check=False)


if __name__ == "__main__":
    main()
