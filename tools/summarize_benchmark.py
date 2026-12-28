#!/usr/bin/env python3
"""Summarize results/runs.jsonl as Markdown tables: python3 tools/summarize_benchmark.py results/runs.jsonl"""
import json, statistics as st, sys
rows = [json.loads(l) for l in open(sys.argv[1])]
for phase in ("idle", "busy"):
    print(f"\n### {phase} node\n\n| Variant | Runs | Mean s | SD | Min | Median | Max | CPU s | Cores used | Throttled s | Peak MiB |\n|" + " --- |" * 11)
    for v in dict.fromkeys(r["variant"] for r in sorted(rows, key=lambda r: r["variant"])):
        g = [r for r in rows if r["phase"] == phase and r["variant"] == v]
        if not g:
            continue
        t = [r["ready_s"] for r in g]
        m = lambda k: st.mean(r[k] for r in g)
        cores = st.mean(r["cpu_s"] / r["container_s"] for r in g)
        print(f"| {v} | {len(g)} | {st.mean(t):.1f} | {st.stdev(t):.1f} | {min(t):.0f} | {st.median(t):.1f} | {max(t):.0f} | {m('cpu_s'):.1f} | {cores:.2f} | {m('throttled_s'):.1f} | {m('memory_peak_mib'):.0f} |")
