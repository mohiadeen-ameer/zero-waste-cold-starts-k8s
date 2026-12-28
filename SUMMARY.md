# Project Summary & Review Handoff

> **Purpose:** feed this file to Claude Code (or any reviewer) to review the deliverables and
> suggest corrections. It contains the project overview, the exact facts and numbers used, and a
> review checklist.

---

## 1. Project at a glance

- **Title:** Zero-Waste Cold Starts on Kubernetes — Taming Java & AI Spikes via In-Place Pod Vertical Scaling
- **Target:** Red Hat Summit 2027 CFP — Breakout Session (40 min), Intermediate/Advanced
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
| `CFP.md` | Complete copy-paste CFP submission |
| `BLOG.md` | Blog post |
| `README.md` | Project README (with mermaid diagram) |
| `ARCHITECTURE.md` | Detailed architecture (mermaid diagrams) |
| `RESULTS.md` | Benchmark results and raw evidence (Spring Boot) |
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
  **measured trade-off** (see §6 below).
- **Memory limits cannot safely shrink** in place (OOM risk) — the POC boosts CPU only.
- **HPA** boot bursts can cause false scale-out → tune `behavior.scaleUp.stabilizationWindowSeconds`.
- Sources:
  - https://kubernetes.io/docs/tasks/configure-pod-container/resize-pod-resources/
  - https://github.com/kubernetes/enhancements/tree/master/keps/sig-node/1287-in-place-update-pod-resources
  - https://cloud.redhat.com/blog/in-place-resource-resize-of-openshift-pod-spec
  - https://github.com/google/kube-startup-cpu-boost (prior art, not reused)
  - https://bugs.openjdk.org/browse/JDK-8281181

---

## 4. Benchmark — real Spring Boot workload (N=3 each)

**Workload:** Spring Boot 3.3.5 (Java 21) + Spring Data JPA + H2 + Actuator, seeding **2,000,000**
reference records and warming an in-memory index before ready. **Cluster:** kind (Kubernetes v1.34.0,
containerd 2.1.3); `InPlacePodVerticalScaling` on by default.

| Variant | CPU during startup | Time to Ready (pod) | App boot | `availableProcessors` |
| --- | --- | --- | --- | --- |
| Boosted (500m → 2000m → 500m) | 2 vCPU | **20.3 s** (median 19.0, min 19.0, max 23.0, σ 2.3) | 13.6 s | **2** |
| Control (500m) | 0.5 vCPU | **62.3 s** (median 63.0, min 60.0, max 64.0, σ 2.1) | 37.3 s | 1 |
| Burstable (req 500m / lim 2000m, no webhook) | 2 vCPU | **30.0 s** (σ 5.6) | 14.6 s | 2 |
| Boosted + `-XX:ActiveProcessorCount=1` | 2 vCPU | 34.3 s (σ 2.3) | 13.7 s | 1 (forced) |

**Speedup ≈ 3.1× (pod) / 2.8× (app boot).** Zero restarts, zero evictions; cgroup `cpu.max =
50000/100000` after shrink.

**Scope (important):** validated on kind (K8s 1.34, 2 nodes). Speedup ~3.1×. Figures are for *this*
workload only.

---

## 5. Reviewer objections addressed

1. **Evidence vs framing** → real Spring Boot benchmark, validated on kind + kind; the ~3×
   figure is vs the 500m control, and the Burstable baseline (18 s) shows the speedup comes from the limit.
2. **More context needed** → repeated runs (N=3), mean/median/min/max/σ reported; control variance
   (σ 2.1, first-run warm-up) disclosed.
3. **`-XX:ActiveProcessorCount` guidance** → reworked to a *measured trade-off*: for this workload
   it slowed startup (34.3 s vs 20.3 s); caveat for JIT-heavy apps added; no longer a blanket
   recommendation.
4. **Session duration** → corrected to a **40-minute** breakout (was 50).
5. **Differentiator** → repositioned as *operationalizing + measuring* the pattern on Kubernetes, not
   claiming novel technique vs. Google's `kube-startup-cpu-boost`.

---

## 6. Review checklist

1. **Factual accuracy** — §3 version/gate claims, §4 numbers.
2. **Typos / grammar** across all `.md` and the paper/deck text.
3. **CFP fit** — abstract length (trimmed to ~1,100 chars clean; still confirm the portal's limit),
   rubric points, 40-min duration.
4. **Consistency** — all docs must use 20.3 s / 62.3 s (~3.1×) on kind.
5. **Unsupported claims** — flag anything stated as fact without source/benchmark backing.
6. **Speaker bio** — now includes 14 years + Dell OpenManage Enterprise + white paper + prior talks
   (Conf42 Cloud Native 2026, STAI 2026, AIC 2026).

---

## 7. Known limitations (context for the reviewer)

- Single-replica controller (no leader election); in-memory duplicate-release guard — flagged in the
  paper's "Limitations".
- Results are one workload, on kind; not a production multi-node Kubernetes cluster
  or a multi-workload study.
- No pixel-level render check of the DOCX/PPTX (generating environment can't return images);
  structure verified programmatically.

---

## 8. Regeneration commands

```sh
# earlier paper draft (writes zero-waste-cold-starts-paper-v1.docx, not the current paper)
python3 tools/generate_paper.py
# deck
python3 tools/generate_deck_detailed.py
# benchmark (after make cluster/images/load/deploy/demo)
python3 tools/benchmark.py springboot-boosted 3
python3 tools/benchmark.py springboot-control 3
python3 tools/benchmark.py springboot-boosted-apc1 3
```
