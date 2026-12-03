#!/usr/bin/env python3
"""Concurrent-startup benchmark.

Starts N boosted pods (request 2000m via webhook) and N Burstable pods
(request 500m / limit 2000m, no webhook) simultaneously on the same node, so they
compete for CPU shares. Under contention, pods with the higher *request* get more
CPU, which is the webhook's value proposition vs. plain Burstable.
"""
import subprocess, json, sys, time, datetime, statistics

NS = "demo"


def kubectl(*args):
    return subprocess.run(["kubectl", "--request-timeout=10s", "-n", NS, *args], capture_output=True, text=True)


def ts(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))


def pods(deploy):
    r = kubectl("get", "pods", "-l", f"app={deploy}", "-o", "json")
    if r.returncode != 0:
        return []
    return json.loads(r.stdout).get("items", [])


def ready_time(p):
    created = ts(p["metadata"]["creationTimestamp"])
    for c in p["status"].get("conditions", []):
        if c["type"] == "Ready" and c["status"] == "True":
            return (ts(c["lastTransitionTime"]) - created).total_seconds()
    return None


def scale(deploy, n):
    kubectl("scale", f"deployment/{deploy}", f"--replicas={n}")


def wait_group(deploy, want, timeout=900):
    start = time.time()
    while time.time() - start < timeout:
        ps = pods(deploy)
        times = [ready_time(p) for p in ps if ready_time(p) is not None]
        if len(ps) == want and len(times) == want:
            return times
        time.sleep(2)
    return None


def cpu_requests(deploy):
    ps = pods(deploy)
    reqs = set()
    for p in ps:
        for c in p["spec"]["containers"]:
            reqs.add(c["resources"].get("requests", {}).get("cpu", "?"))
    return sorted(reqs)


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 4
    print(f"=== Concurrent-startup test: {n} boosted + {n} burstable pods ===", flush=True)

    # reset
    scale("springboot-boosted", 0)
    scale("springboot-burstable", 0)
    for _ in range(180):
        if not pods("springboot-boosted") and not pods("springboot-burstable"):
            break
        time.sleep(1)
    time.sleep(3)

    # start simultaneously
    scale("springboot-boosted", n)
    scale("springboot-burstable", n)

    # collect per-group time-to-ready (timestamps are recorded by the API server,
    # so polling order does not matter)
    bt = wait_group("springboot-boosted", n)
    bu = wait_group("springboot-burstable", n)

    print(f"\n=== Results ({n}+{n} concurrent) ===", flush=True)
    print("boosted pods' CPU requests:", cpu_requests("springboot-boosted"), flush=True)
    print("burstable pods' CPU requests:", cpu_requests("springboot-burstable"), flush=True)
    if bt:
        print(f"boosted   (request 2000m): mean {statistics.mean(bt):.1f}s  raw {[round(x,1) for x in sorted(bt)]}", flush=True)
    else:
        print("boosted: TIMEOUT", flush=True)
    if bu:
        print(f"burstable (request 500m):  mean {statistics.mean(bu):.1f}s  raw {[round(x,1) for x in sorted(bu)]}", flush=True)
    else:
        print("burstable: TIMEOUT", flush=True)
    if bt and bu:
        print(f"speedup (burstable/boosted): {statistics.mean(bu)/statistics.mean(bt):.2f}x", flush=True)

    # scale back down
    scale("springboot-boosted", 0)
    scale("springboot-burstable", 0)


if __name__ == "__main__":
    main()
