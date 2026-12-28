#!/usr/bin/env python3
"""Summarize results/aws/*.jsonl: Markdown to stdout, or JSON with --json (used by the deck)."""
import collections, json, os, statistics as st, sys

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "results", "aws")
rows = lambda t: [json.loads(l) for l in open(f"{D}/{t}.jsonl")] if os.path.exists(f"{D}/{t}.jsonl") else []


def group(rs, *keys):
    d = collections.defaultdict(list)
    for r in rs:
        d[tuple(r[k] for k in keys)].append(r)
    return dict(sorted(d.items()))


out = {"startup": {}, "latency": {}, "scaleout": {}}
for (load, v), g in group(rows("startup"), "phase", "variant").items():
    # Container start to Ready: the first run on each node also pulls the image, which is not start-up work.
    t = [r["container_s"] for r in g]
    out["startup"].setdefault(v, {})[load] = {
        "n": len(t), "mean": round(st.mean(t), 1), "sd": round(st.stdev(t), 1) if len(t) > 1 else 0,
        "min": min(t), "max": max(t), "cores": round(st.mean(r["cpu_s"] / r["container_s"] for r in g), 2),
        "restarts": sum(r["restarts"] for r in g), "shrink_max": max((r.get("shrink_s", 0) for r in g))}
for (v,), g in group(rows("latency"), "variant").items():
    out["latency"][v] = {"n": len(g)} | {w: {k: round(st.median(r[w][k] for r in g), 1) for k in ("p50", "p95", "p99")}
                                        | {"max": max(r[w]["max"] for r in g), "failed": sum(r[w]["failed"] for r in g), "requests": sum(r[w]["n"] for r in g)}
                                        for w in ("first_30s", "after_30s")}
for (v,), g in group(rows("scaleout"), "variant").items():
    out["scaleout"][v] = [{k: r[k] for k in ("round", "rps", "base_rps", "all", "by_minute", "slow_or_failed", "last_slow_s", "max_pods", "final_pods")}
                          | {"max_unscheduled": max(x["unscheduled"] for x in r["timeline"])} for r in g]

if "--json" in sys.argv:
    print(json.dumps(out, indent=1))
    sys.exit()
print("### Startup: seconds from container start to Ready\n\n| Variant | Load | Runs | Mean | SD | Min | Max | Cores used |\n|" + " --- |" * 8)
for v, loads in out["startup"].items():
    for load in ("idle", "half", "full"):
        if x := loads.get(load):
            print(f"| {v} | {load} | {x['n']} | {x['mean']:.1f} | {x['sd']:.1f} | {x['min']:.0f} | {x['max']:.0f} | {x['cores']:.2f} |")
print("\n### Response times in ms after Ready (median of runs)\n\n| Variant | Runs | p50, first 30 s | p99, first 30 s | p50, later | p99, later | Failed |\n|" + " --- |" * 7)
for v, x in out["latency"].items():
    a, b = x["first_30s"], x["after_30s"]
    print(f"| {v} | {x['n']} | {a['p50']} | {a['p99']} | {b['p50']} | {b['p99']} | {a['failed'] + b['failed']} of {a['requests'] + b['requests']} |")
print("\n### Scale-out after a load step\n\n| Variant | Round | Requests/s | Failed | Slow or failed | Last slow request | Most pods | Final pods |\n|" + " --- |" * 8)
for v, rs in out["scaleout"].items():
    for r in rs:
        print(f"| {v} | {r['round']} | {r['base_rps']} to {r['rps']} | {r['all']['failed']} of {r['all']['n']} | {r['slow_or_failed']} | {r['last_slow_s']:.0f} s | {r['max_pods']} | {r['final_pods']} |")
