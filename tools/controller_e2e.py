#!/usr/bin/env python3
"""End-to-end checks of the webhook and controller on a live cluster (about a minute).

Uses its own namespace, which it creates and deletes:  python3 tools/controller_e2e.py
"""
import json, os, sys, time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import full_benchmark as b

b.NS = "startup-e2e"
SYS = "startup-cpu-boost-system"
ANN = "scaling.example.com/"


def pod(name, req="500m", lim="500m", mem=("256Mi", "512Mi"), docs=200, **extra):
    m = b.manifest(name, "spacy-webhook")
    c = m["spec"]["containers"][0]
    c["resources"] = {"requests": {"cpu": req, "memory": mem[0]}, "limits": {"memory": mem[1]}}
    if lim:
        c["resources"]["limits"]["cpu"] = lim
    c["env"] = [{"name": "WARMUP_DOCS", "value": str(docs)}]
    c.update(extra)
    return m


def cpu(resources):
    return resources.get("requests", {}).get("cpu"), resources.get("limits", {}).get("cpu")


def run(m, timeout=90):
    """Create the pod; return CPU at admission, then the pod once released (or 5 s after Ready if not boosted)."""
    name = m["metadata"]["name"]
    created = b.apply(m)
    boosted = ANN + "boosted" in created["metadata"].get("annotations", {})
    end = time.time() + timeout
    while time.time() < end:
        p = b.pod_json(name)
        ready = any(c["type"] == "Ready" and c["status"] == "True" for c in p["status"].get("conditions", []))
        if ready and not boosted:
            time.sleep(5)
            break
        if p["metadata"].get("annotations", {}).get(ANN + "reverted") == "true":
            break
        time.sleep(0.2)
    else:
        raise TimeoutError(name)
    p = b.pod_json(name)
    st = p["status"]["containerStatuses"][0]
    return {"boosted": boosted, "at_admission": cpu(created["spec"]["containers"][0]["resources"]),
            "running": cpu(st["resources"]), "quota": b.cgroup(name, "cpu.max")["cpu.max"][0], "restarts": st["restartCount"]}


def failover(_=None):
    """Keep creating pods while one controller replica is deleted: every pod must be boosted and released."""
    victim = b.kubectl("-n", SYS, "get", "pods", "-l", "app=startup-cpu-boost", "-o", "name").split()[0]
    with ThreadPoolExecutor(8) as t:
        jobs = []
        for i in range(8):
            jobs.append(t.submit(run, pod(f"failover-{i}", req="100m", lim="100m", docs=50)))
            if i == 2:
                b.kubectl("-n", SYS, "delete", victim, "--wait=false")
            time.sleep(1.5)
        return [j.result() for j in jobs]


CASES = {
    "boost and confirmed shrink": (pod("normal"), {"boosted": True, "at_admission": ("2", "2"), "running": ("500m", "500m"), "quota": "50000 100000"}),
    "QoS change is refused": (pod("qos", lim="1000m", mem=("512Mi", "512Mi")), {"boosted": False, "at_admission": ("500m", "1"), "running": ("500m", "1")}),
    "bigger pod is left alone": (pod("bigger", req="2500m", lim="3000m"), {"boosted": False, "at_admission": ("2500m", "3"), "running": ("2500m", "3")}),
    "no CPU limit": (pod("nolimit", lim=None), {"boosted": True, "at_admission": ("2", None), "running": ("500m", None), "quota": "max 100000"}),
    "restart-on-resize is refused": (pod("restart", resizePolicy=[{"resourceName": "cpu", "restartPolicy": "RestartContainer"}]), {"boosted": False, "running": ("500m", "500m")}),
}


def main():
    ok = True
    b.setup()
    try:
        with ThreadPoolExecutor(len(CASES)) as t:
            for (name, (_, want)), got in zip(CASES.items(), t.map(run, [c[0] for c in CASES.values()])):
                good = got["restarts"] == 0 and all(got[k] == v for k, v in want.items())
                ok &= good
                print("PASS" if good else "FAIL", name, "" if good else json.dumps(got))
        for name in b.kubectl("-n", b.NS, "get", "pods", "-o", "name").split():
            b.kubectl("-n", b.NS, "delete", name, "--grace-period=1", "--wait=false")
        got = failover()
        good = all(g["boosted"] and g["running"] == ("100m", "100m") and g["restarts"] == 0 for g in got)
        ok &= good
        print("PASS" if good else "FAIL", "one controller replica deleted during a rollout: "
              f"{sum(g['boosted'] for g in got)}/8 boosted, {sum(g['running'] == ('100m', '100m') for g in got)}/8 released")
    finally:
        b.kubectl("delete", "namespace", b.NS, "--ignore-not-found", "--wait=false")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
