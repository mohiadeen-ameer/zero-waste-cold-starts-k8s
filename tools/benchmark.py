#!/usr/bin/env python3
"""Benchmark a demo Deployment: repeatedly scale 0 -> 1 and measure time-to-ready.

Reports pod-level time-to-ready (creation -> Ready condition) and the app-level
boot time parsed from the "boot complete ... total N ms" log line.
"""
import subprocess, json, sys, time, datetime, statistics

NS = "demo"

def kubectl(*args):
    return subprocess.run(["kubectl", "-n", NS, *args], capture_output=True, text=True)

def ts(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))

def get_pods(deploy):
    r = kubectl("get", "pods", "-l", f"app={deploy}", "-o", "json")
    if r.returncode != 0:
        return []
    return json.loads(r.stdout).get("items", [])

def wait_ready(deploy, timeout=420):
    start = time.time()
    seen = set()
    while time.time() - start < timeout:
        for p in get_pods(deploy):
            name = p["metadata"]["name"]
            if name in seen:
                continue
            if any(c["type"] == "Ready" and c["status"] == "True" for c in p["status"].get("conditions", [])):
                created = ts(p["metadata"]["creationTimestamp"])
                ready = next(ts(c["lastTransitionTime"]) for c in p["status"]["conditions"]
                             if c["type"] == "Ready" and c["status"] == "True")
                return p, (ready - created).total_seconds()
        time.sleep(1)
    raise TimeoutError(f"{deploy} not ready in {timeout}s")

def app_boot_ms(pod):
    r = kubectl("logs", pod["metadata"]["name"])
    for line in r.stdout.splitlines():
        if "boot complete" in line:
            seg = line.split("total")[-1].split("ms")[0].strip()
            try:
                return float(seg)
            except ValueError:
                return None
    return None

def run(deploy, n):
    results = []
    for i in range(n):
        print(f"\n=== {deploy} run {i+1}/{n} ===", flush=True)
        kubectl("scale", f"deployment/{deploy}", "--replicas=0")
        for _ in range(180):
            if not get_pods(deploy):
                break
            time.sleep(1)
        time.sleep(2)
        kubectl("scale", f"deployment/{deploy}", "--replicas=1")
        pod, dur = wait_ready(deploy)
        boot = app_boot_ms(pod)
        results.append((dur, boot))
        b = f"{boot/1000:.1f}s" if boot is not None else "n/a"
        print(f"  pod time-to-ready: {dur:.1f}s   app boot: {b}", flush=True)
    return results

def summarize(name, results):
    pod_times = [r[0] for r in results]
    boots = [r[1] for r in results if r[1] is not None]
    print(f"\n{'='*62}")
    print(f"{name}: {len(results)} runs")
    print(f"  pod time-to-ready (s): mean={statistics.mean(pod_times):.1f} "
          f"median={statistics.median(pod_times):.1f} "
          f"min={min(pod_times):.1f} max={max(pod_times):.1f} "
          f"stdev={statistics.stdev(pod_times) if len(pod_times) > 1 else 0:.1f}")
    if boots:
        print(f"  app boot time (s):     mean={statistics.mean(boots)/1000:.1f} "
              f"median={statistics.median(boots)/1000:.1f} "
              f"min={min(boots)/1000:.1f} max={max(boots)/1000:.1f}")
    print(f"  raw pod times: {[round(t, 1) for t in pod_times]}")
    return pod_times

if __name__ == "__main__":
    deploy = sys.argv[1]
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    summarize(deploy, run(deploy, n))
