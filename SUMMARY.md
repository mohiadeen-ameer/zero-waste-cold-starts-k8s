# Project Summary & Review Handoff

> **Purpose:** give this file to a reviewer to check the deliverables and
> suggest corrections. It contains the project overview, the exact facts and numbers used, and a
> review checklist.

---

## 1. Project at a glance

- **Title:** Zero-Waste Cold Starts on Kubernetes — Taming Java & AI Spikes via In-Place Pod Vertical Scaling
- **Target:** Conf42 DevOps 2027 (accepted; January 21, 2027)
- **Speaker:** Mohiadeen Ameerkhan — Dell Technologies — Principal Software Engineer — Round Rock, Texas
- **Links:** https://www.linkedin.com/in/mohiadeen-ameer/ · https://github.com/mohiadeen-ameer · https://scholar.google.com/citations?user=u-GiG08AAAAJ
- **Repo:** https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s (public)
- **Core idea:** a mutating admission webhook inflates a pod's CPU *requests & limits* before
  scheduling; a controller shrinks them back in place via the `pods/resize` subresource the moment
  the pod becomes Ready — **zero restarts, zero evictions**.

---

## 2. Deliverables to review

| File | What it is |
| --- | --- |
| `deliverables/zero-waste-cold-starts-paper.pdf`, `.docx` | Conf42 DevOps 2027 paper (8 sections) |
| `deliverables/zero-waste-cold-starts-deck.pptx` | 16-slide diagram deck (10×5.625", Google-Slides style) |
| `CFP.md` | Conf42 DevOps 2027 session details |
| `BLOG.md` | Blog post |
| `README.md` | Project README (with mermaid diagram) |
| `ARCHITECTURE.md` | Detailed architecture (mermaid diagrams) |
| `RESULTS.md` | Benchmark results and raw evidence (Java and Python AI) |
| `controller/server.js` | Independent webhook + resize controller (Node.js, no deps) |
| `springboot-demo/` | Real Spring Boot 3.3.5 (Java 21) benchmark workload |
| `deploy/` | CRD, RBAC, controller, webhook, demo manifests |
| `tools/generate_*.py`, `tools/benchmark.py` | Doc/deck generators + benchmark harness |

---

## 3. Key technical facts (verify these are correct)

- **In-Place Pod Vertical Scaling** (KEP-1287): alpha in Kubernetes 1.27–1.32 → beta (enabled by
  default) 1.33 → GA 1.35. Feature gate: `InPlacePodVerticalScaling`.
- **`pods/resize` subresource** accepts PATCH/PUT; only `spec.containers[*].resources` is mutable.
  Progress via `PodResizePending` / `PodResizeInProgress` conditions.
- **Kubernetes:** alpha 1.27–1.32 (opt-in via the `InPlacePodVerticalScaling` feature gate); beta
  (default-on) 1.33; GA 1.35.
- **JVM processor count** derives from the cgroup CPU *quota* (`cpu.max`), not requests/shares —
  JDK-8281181. The fix for post-scale-down thread bloat (`-XX:ActiveProcessorCount`) has a
  **measured trade-off** (see §4 below).
- **Memory limits cannot safely shrink** in place (OOM risk) — the POC boosts CPU only.
- **HPA** CPU scaling discounts pods that are not Ready; make readiness wait for warm-up.
- **QoS class** cannot change on resize. A boost that changes it can never be reversed (tested).
- Sources:
  - https://kubernetes.io/docs/tasks/configure-pod-container/resize-pod-resources/
  - https://github.com/kubernetes/enhancements/tree/master/keps/sig-node/1287-in-place-update-pod-resources
  - https://github.com/google/kube-startup-cpu-boost (prior art, not reused)
  - https://bugs.openjdk.org/browse/JDK-8281181

---

## 4. Benchmark (75 runs; raw data in `results/runs.jsonl`)

Mean seconds from pod creation to Ready on kind (Kubernetes v1.34.0, one 10-vCPU worker):

| Variant | Java, idle | Python AI, idle | Java, busy | Python AI, busy |
| --- | --- | --- | --- | --- |
| Control (500m) | 53.8 | 28.4 | not run | not run |
| Limit only, 1000m | not run | 13.8 | not run | not run |
| Limit only, 2000m | 16.0 | 13.8 | 135.8 | 78.4 |
| Webhook + resize | 15.9 | 13.4 | 71.8 | 45.4 |
| Webhook + resize, `ActiveProcessorCount=1` | 16.8 | not run | not run | not run |
| Peak-sized (2000m) | 16.0 | not run | not run | not run |

Zero restarts in all runs; all 30 boosted runs returned to 500m within about two seconds of Ready.

**Conclusion:** the limit provides the speed; the request protects it when CPU is scarce.

---

## 5. Points to keep consistent

1. On an idle node, the webhook adds no speed over a higher limit. Do not credit it with the 3.4×.
2. The webhook's gain (1.9× Java, 1.7× Python) applies to busy nodes only.
3. The mechanism is not new (see Google's `kube-startup-cpu-boost`); the contribution is the measurement.
4. The earlier 3-run figures (20.3 / 30.0 / 62.3 / 34.3 s) are superseded.

---

## 6. Review checklist

1. **Factual accuracy** of the version claims in §3 and the numbers in §4.
2. **Consistency** across the paper, `README.md`, `RESULTS.md`, `BLOG.md` and `CFP.md`.
3. **The deck still uses the superseded figures** and needs its own update.
4. **Unsupported claims:** flag anything stated as fact without a source or a measurement.

---

## 7. Known limitations

- One laptop with a single worker node; not a multi-node production cluster.
- The busy node is a worst case with one synthetic noise pod.
- Latency after the shrink, autoscaler behavior and cost were not measured.
- Single-replica controller without leader election.

---

## 8. Regeneration commands

```sh
# earlier paper draft (writes zero-waste-cold-starts-paper-v1.docx, not the current paper)
python3 tools/generate_paper.py
# deck
python3 tools/generate_deck_detailed.py
# benchmark (after make cluster/images/load/deploy)
python3 tools/full_benchmark.py results/my-runs.jsonl
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```
