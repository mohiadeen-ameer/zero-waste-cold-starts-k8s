# Benchmark Results

Full evidence for the cold-start measurement. **The benchmark uses a real Spring Boot (JVM)
workload** — not a synthetic CPU loop.

## What was measured

| Item | Value |
| --- | --- |
| Workload | Spring Boot 3.3.5 (Java 21) + Spring Data JPA + H2 + Actuator |
| Startup work | Seed **2,000,000** reference records, then warm an in-memory index (by email + by region) |
| Cluster | `kind` v0.30.0, Kubernetes **v1.34.0** (2 nodes, 10 vCPU each), containerd 2.1.3 |
| Feature gate | `InPlacePodVerticalScaling` (default-on in 1.33+) |
| Controller | Independent webhook + resize controller (Node.js, no deps) |

> **Validated on:** kind (Kubernetes 1.34, containerd 2.1.3), 2 nodes. The webhook boosts CPU at pod
> creation and the controller reverts it in place on Ready, with zero restarts and zero evictions.

## Method

Four Deployments run the **same image, same env, and same seed count**; only the resources and labels
differ.

- `springboot-boosted` carries `boost: java-startup` → webhook inflates to **2000m**, controller
  reverts to 500m on `Ready`.
- `springboot-control` carries no boost label → stays at **500m**.
- `springboot-boosted-apc1` = boosted + `-XX:ActiveProcessorCount=1` (to measure the JVM guidance
  trade-off).
- `springboot-burstable` = request 500m, limit 2000m, no webhook (the "just raise the limit"
  alternative that needs no custom controller).

Each variant was run **3 times** (scale 0 → 1, measure creation → `Ready`), one at a time to avoid
CPU interference. "Time to Ready" = pod creation timestamp → `Ready=True` transition. The app also
logs its own in-process boot time (`boot complete … total N ms`).

## Results (N=3 each)

| Variant | CPU during startup | Time to Ready (pod) | App boot time | `availableProcessors` |
| --- | --- | --- | --- | --- |
| Boosted (500m → 2000m → 500m) | 2000m (2 vCPU) | **mean 20.3 s** (median 19.0, min 19.0, max 23.0, σ 2.3) | mean 17.3 s | **2** |
| Control (500m) | 500m (0.5 vCPU) | **mean 62.3 s** (median 63.0, min 60.0, max 64.0, σ 2.1) | mean 48.7 s | 1 |
| Burstable (req 500m / lim 2000m, no webhook) | 2000m (2 vCPU) | **mean 30.0 s** (σ 5.6) | mean 24.7 s | 2 |
| Boosted + `-XX:ActiveProcessorCount=1` | 2000m | mean 34.3 s (median 34.0, σ 2.5) | mean 28.4 s | 1 (forced) |

**Speedup ≈ 3.1× (pod time-to-ready) / 2.8× (app boot time).**

**The limit does most of the work; the inflated request does the rest.** The Burstable pod (request
500m, limit 2000m, no webhook) starts in 30.0 s — 2.1× faster than control (62.3 s) but 1.5× slower than
boosted (20.3 s). A high CPU *limit* alone gets most of the speedup. What the webhook adds is the
inflated **request** — so the scheduler, HPA, and Cluster Autoscaler correctly account for the burst
instead of over-committing a node — plus the automatic revert to the steady-state limit once Ready.
Without the webhook, a Burstable pod keeps its 2 vCPU limit permanently and its 500m request
under-reports the burst to the scheduler.

- All times are the mean of 3 runs (one pod at a time); σ is reported in the table.
- **Zero restarts, zero evictions** in all boosted runs: `restartCount = 0` and `Ready` held `True`
  through the shrink.
- After the in-place shrink the boosted pod's cgroup is `cpu.max = 50000/100000` (= 500m).

## AI (Python spaCy NLP) validation

The same boost was applied to a **real Python AI inference service** — FastAPI + spaCy
(`en_core_web_sm` 3.8.0), loading the model and warming up 20,000 documents before ready. N=3 per
variant on kind (Kubernetes v1.34.0) and OpenShift Local 5.0 (Kubernetes 1.36.5, CRI-O).

| Environment | Boosted (pod Ready) | Control (pod Ready) | Speedup |
| --- | --- | --- | --- |
| kind | **mean 18.3 s** (raw 23.0, 15.0, 17.0) | **mean 30.7 s** (raw 31.0, 29.0, 32.0) | ~1.7× |
| OpenShift Local | **mean 20.0 s** (raw 23.0, 18.0, 19.0) | **mean 36.3 s** (raw 37.0, 36.0, 36.0) | ~1.8× |

**Speedup ≈ 1.7–1.8×.** The AI workload shows the same startup spike and benefits from the boost, but
less than the JVM (~3×). A *possible* explanation is Python's GIL: spaCy's `nlp.pipe` runs a single
process by default, so the boost mostly removes CFS throttling rather than parallelizing the work —
but this run does not isolate the GIL as the cause.

**Caveat:** the warm-up corpus is a controlled set of four repeated templates, not a representative
production workload. This is one small model on one startup path; a larger model or a real request mix
may show a different gain.

## Concurrent-startup test (request-inflation under contention)

A concurrent test (3 boosted + 3 Burstable pods, 500k seed) on a fresh cluster with the control plane
CPU-isolated measured the boot-time effect of the inflated request. The webhook confirmed the mechanism
— boosted pods' request `2000m` vs Burstable `500m` (same 2000m limit) — so the boosted pods get 4× the
CPU shares under contention.

| Group | CPU request during boot | Time to Ready (mean of 3) |
| --- | --- | --- |
| Boosted (webhook) | 2000m | **133.3 s** (raw 128, 135, 137) |
| Burstable (no webhook) | 500m | **139.0 s** (raw 137, 140, 140) |

**Speedup ≈ 1.04× — no significant difference.** The inflated request did *not* speed up boot under
this contention: the JPA seeding (inserts + index warming) is **memory/CPU-cache bound**, not raw-CPU
bound, so 4× the CPU shares don't translate to faster boot. The webhook's value is therefore the
**scheduler/HPA/Cluster-Autoscaler accounting** (the inflated request reserves CPU for the burst) plus
**CPU-bound contention** — not memory-bound seeding. For memory-bound startup, plain Burstable (raise
the limit) is enough. (See `tools/concurrent_benchmark.py`.)

## What the JVM actually saw

The real JVM's `Runtime.availableProcessors()` — the value that sizes GC/JIT/ForkJoin pools
(OpenJDK's container-aware `ActiveProcessorCount` from `cpu.max`) — reflects the boost:

```
springboot-boosted   seed start: availableProcessors=2   # 2000m boost
springboot-burstable seed start: availableProcessors=2   # 2000m limit (no webhook)
springboot-control   seed start: availableProcessors=1   # 500m
springboot-boosted-apc1  seed start: availableProcessors=1  # forced by -XX:ActiveProcessorCount=1
```

## The `-XX:ActiveProcessorCount` trade-off (measured)

Setting `-XX:ActiveProcessorCount=1` (to the steady-state core count) **slowed** startup in this run:
34.3 s vs 20.3 s (mean of 3) — pinning the JVM to one processor throttled GC/JIT onto the same core
even for this largely single-threaded seeding workload. The flag's purpose is to avoid post-shrink
thread-pool bloat; whether that is worth the boot cost depends on the workload. **Measure both before
you apply it.**

## Limitations

- One pod per variant, run in isolation; no concurrent scale-out test (the HPA/rollout scenario).
- No steady-state latency or CPU measurement after the shrink (only `cpu.max` and restart count were
  verified).
- `availableProcessors` is read once at startup, so the after-shrink GC/JIT behavior was not profiled
  (e.g., which GC the JVM keeps after the shrink).
- If the controller is down when a pod becomes Ready, the pod keeps its boosted 2 vCPU until the
  controller recovers.

## What was NOT measured (topics, not results)

CPU waste/cost, HPA scale-out behavior, Cluster Autoscaler churn, and the VPA/Quarkus comparison are
**not** benchmark results here. They are discussed as guidance and risks in the CFP, paper, and deck.
This benchmark measures only time-to-ready, the in-place CPU shrink, and restart count.

## Reproduction

```sh
git clone https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s
cd zero-waste-cold-starts-k8s
make cluster && make images && make load && make deploy && make demo
python3 tools/benchmark.py springboot-boosted 3
python3 tools/benchmark.py springboot-control 3
python3 tools/benchmark.py springboot-burstable 3
python3 tools/benchmark.py springboot-boosted-apc1 3
```

To change the startup duration, edit `DEMO_SEED_CUSTOMERS` in
`deploy/demo/springboot-*.yaml` (all four must match).
