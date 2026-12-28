# Project Summary & Review Handoff

> **Purpose:** give this file to a reviewer to check the deliverables and
> suggest corrections. It contains the project overview, the exact facts and numbers used, and a
> review checklist.

---

## 1. Project at a glance

- **Title:** Zero-Waste Cold Starts on Kubernetes: When In-Place Pod Resize Actually Pays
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
| `deliverables/zero-waste-cold-starts-paper.pdf`, `.docx` | Conf42 DevOps 2027 paper (9 sections) |
| `deliverables/zero-waste-cold-starts-deck.pptx`, `.pdf` | 18-slide deck with speaker notes |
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
  JDK-8281181. Forcing one processor with
  `-XX:ActiveProcessorCount=1` selects the Serial collector, which paused the service for about 2.7 s.
- **Memory limits cannot safely shrink** in place (OOM risk) — the POC boosts CPU only.
- **HPA** CPU scaling discounts pods that are not Ready; make readiness wait for warm-up.
- **QoS class** cannot change on resize. A boost that changes it can never be reversed (tested).
- Sources:
  - https://kubernetes.io/docs/tasks/configure-pod-container/resize-pod-resources/
  - https://github.com/kubernetes/enhancements/tree/master/keps/sig-node/1287-in-place-update-pod-resources
  - https://github.com/google/kube-startup-cpu-boost (prior art, not reused)
  - https://bugs.openjdk.org/browse/JDK-8281181

---

## 4. Benchmark (AWS: 320 runs in `results/aws/`; laptop: 75 runs in `results/runs.jsonl`)

Mean seconds from container start to Ready on Amazon EKS (Kubernetes 1.36, `c7g.xlarge`):

| Setup | Java, idle node | Python AI, idle node | Java, full node | Python AI, full node | Requests failed in a traffic jump (Python AI) |
| --- | --- | --- | --- | --- | --- |
| Control (500m) | 108.6 | 61.6 | 109.8 | 61.8 | 53% |
| Limit only (500m request, 2000m limit) | 39.5 | 30.8 | 81.8 | 35.7 | **0%** |
| Boost and cap (2000m, then 500m) | 39.5 | 30.7 | **47.3** | **30.8** | 41% |
| **Boost, keep the limit** (request 2000m then 500m, limit 2000m) | 39.8 | 31.1 | **47.8** | **31.2** | **0%** |

No restarts in the startup or response-time runs. All 120 boosted startups shrank within about a second of Ready.

**Conclusion:** the limit provides the speed; the request protects it when CPU is scarce; keep the limit afterwards.

---

## 5. Points to keep consistent

1. With spare CPU, the webhook adds no speed over a higher limit. Do not credit it with the 2.7×.
2. The webhook's startup gain (42% for Java, 14% for Python) applies to full nodes only.
3. The recommended setup is "boost, keep the limit", not "boost and cap".
4. The autoscaling result is for the Python service, two rounds, on nodes with spare CPU.
5. The mechanism is not new (see Google's `kube-startup-cpu-boost`); the contribution is the measurement.

---

## 6. Review checklist

1. **Factual accuracy** of the version claims in §3 and the numbers in §4.
2. **Consistency** across the paper, the deck, `README.md`, `RESULTS.md`, `BLOG.md` and `CFP.md`.
3. **Unsupported claims:** flag anything stated as fact without a source or a measurement.

---

## 7. Known limitations

- One instance type in one region, plus one laptop; not a production cluster.
- The full node is a worst case with one synthetic neighbor.
- "Boost, keep the limit" ran after the other variants, and has no half-busy or laptop runs.
- Cost is calculated from list prices.

---

## 8. Regeneration commands

```sh
# earlier paper draft (writes zero-waste-cold-starts-paper-v1.docx, not the current paper)
python3 tools/generate_paper.py
# deck
npm install pptxgenjs jszip
python3 tools/summarize_aws.py --json > aws.json
node tools/generate_deck.js aws.json deliverables/zero-waste-cold-starts-deck.pptx
# benchmark (after make cluster/images/load/deploy)
python3 tools/full_benchmark.py results/my-runs.jsonl
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```
