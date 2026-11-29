#!/usr/bin/env python3
"""Poll demo pods and report CPU specs, readiness, and startup times."""
import subprocess, json, time, sys, datetime

def get_pods():
    out = subprocess.check_output(
        ["kubectl", "-n", "demo", "get", "pods", "-o", "json"], text=True
    )
    return {p["metadata"]["name"]: p for p in json.loads(out).get("items", [])}

def ts(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))

def fmt(p):
    name = p["metadata"]["name"]
    c0 = p["spec"]["containers"][0]
    req = c0["resources"].get("requests", {}).get("cpu", "-")
    lim = c0["resources"].get("limits", {}).get("cpu", "-")
    ready = "NotReady"
    for c in p["status"].get("conditions", []):
        if c["type"] == "Ready" and c["status"] == "True":
            ready = "Ready"
    a = p["metadata"].get("annotations", {})
    boost = a.get("scaling.example.com/boost-name", "-")
    reverted = a.get("scaling.example.com/reverted", "-")
    return f"{name:40s} {ready:9s} req={req:7s} lim={lim:7s} boost={boost:18s} reverted={reverted}"

def main():
    timeout = int(sys.argv[1]) if len(sys.argv) > 1 else 240
    start = time.time()
    ready_times = {}
    while time.time() - start < timeout:
        pods = get_pods()
        now = time.time() - start
        print(f"\n--- t={now:4.0f}s ---")
        for name in sorted(pods):
            print("  " + fmt(pods[name]))
            if name not in ready_times:
                for c in pods[name]["status"].get("conditions", []):
                    if c["type"] == "Ready" and c["status"] == "True":
                        created = ts(pods[name]["metadata"]["creationTimestamp"])
                        r = ts(c["lastTransitionTime"])
                        ready_times[name] = (r - created).total_seconds()
        if pods and all(
            any(c["type"] == "Ready" and c["status"] == "True"
                for c in p["status"].get("conditions", []))
            for p in pods.values()
        ):
            print("\n=== ALL READY — startup times ===")
            for name, dur in sorted(ready_times.items()):
                print(f"  {name}: {dur:.1f}s")
            return
        time.sleep(3)
    print("\n=== TIMEOUT — startup times recorded ===")
    for name, dur in sorted(ready_times.items()):
        print(f"  {name}: {dur:.1f}s")

if __name__ == "__main__":
    main()
