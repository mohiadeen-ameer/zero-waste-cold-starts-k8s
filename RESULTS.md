# Benchmark Results

75 runs of two real services, a Java (Spring Boot) service and a Python AI (spaCy) service, on
Kubernetes. Raw data: [results/runs.jsonl](results/runs.jsonl). Written up in the
[paper](deliverables/zero-waste-cold-starts-paper.pdf).

## Findings

- **Idle node:** a 2000m limit starts Java 3.4× faster than 500m (16.0 s vs 53.8 s). The webhook adds
  nothing to that (15.9 s).
- **Python needs one core:** a 1000m limit starts spaCy 2.1× faster (13.8 s vs 28.4 s), and 2000m is no better.
- **Busy node:** the webhook's larger request pays. Java starts 1.9× faster than with the limit alone
  (71.8 s vs 135.8 s), and Python 1.7× (45.4 s vs 78.4 s).
- **Shrink:** all 30 boosted runs returned to `cpu.max = 50000 100000` (500m) within about two seconds of
  Ready. No container restarted in any run.

## Setup

| Item | Value |
| --- | --- |
| Java service | Spring Boot 3.3.5 (Java 21) + JPA + H2; seeds 2,000,000 rows, then warms an in-memory index |
| Python AI service | FastAPI + spaCy `en_core_web_sm` 3.8.0; loads the model, then processes 20,000 short documents |
| Cluster | kind, Kubernetes v1.34.0, one worker node with 10 vCPU |
| Machine | Apple M5 laptop on AC power (4 performance + 6 efficiency cores) |
| Memory | 1 GiB request, 2 GiB limit, never changed |

| Variant | CPU request / limit |
| --- | --- |
| `java-control`, `spacy-control` | 500m / 500m |
| `java-limit`, `spacy-limit` | 500m / 2000m, no webhook |
| `spacy-limit-1000` | 500m / 1000m, no webhook |
| `java-webhook`, `spacy-webhook` | 2000m / 2000m at creation, 500m / 500m after Ready |
| `java-webhook-1p` | as `java-webhook`, with `-XX:ActiveProcessorCount=1` |
| `java-peak` | 2000m / 2000m throughout |

Pods ran one at a time, in an order shuffled within each round. Time is pod creation to `Ready=True`, at
1-second resolution. CPU figures come from the container's cgroup counters. On the busy node, a noise pod
requested 6500m and ran 11 busy processes on the 10 vCPUs.

## Results

### Idle node

| Variant | Runs | Mean s | SD | Min | Median | Max | CPU s | Cores used | Throttled s | Peak MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| java-control | 5 | 53.8 | 2.0 | 52 | 53.0 | 56 | 26.3 | 0.50 | 36.1 | 1686 |
| java-limit | 10 | 16.0 | 0.5 | 15 | 16.0 | 17 | 26.2 | 1.68 | 1.0 | 1808 |
| java-peak | 5 | 16.0 | 0.7 | 15 | 16.0 | 17 | 26.7 | 1.69 | 0.9 | 1807 |
| java-webhook | 10 | 15.9 | 1.3 | 14 | 16.0 | 19 | 26.8 | 1.71 | 0.8 | 1816 |
| java-webhook-1p | 5 | 16.8 | 0.8 | 16 | 17.0 | 18 | 21.1 | 1.29 | 0.3 | 1689 |
| spacy-control | 5 | 28.4 | 0.5 | 28 | 28.0 | 29 | 13.7 | 0.49 | 9.1 | 137 |
| spacy-limit | 5 | 13.8 | 0.4 | 13 | 14.0 | 14 | 12.8 | 0.97 | 0.3 | 137 |
| spacy-limit-1000 | 5 | 13.8 | 0.4 | 13 | 14.0 | 14 | 12.7 | 0.96 | 0.7 | 137 |
| spacy-webhook | 5 | 13.4 | 0.5 | 13 | 13.0 | 14 | 12.8 | 0.97 | 0.4 | 138 |

### Busy node

| Variant | Runs | Mean s | SD | Min | Median | Max | CPU s | Cores used | Throttled s | Peak MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| java-limit | 5 | 135.8 | 2.6 | 133 | 135.0 | 139 | 40.6 | 0.30 | 0.0 | 1790 |
| java-webhook | 5 | 71.8 | 1.1 | 70 | 72.0 | 73 | 40.8 | 0.58 | 0.0 | 1786 |
| spacy-limit | 5 | 78.4 | 1.5 | 77 | 78.0 | 80 | 20.8 | 0.27 | 0.0 | 136 |
| spacy-webhook | 5 | 45.4 | 3.7 | 40 | 48.0 | 48 | 20.8 | 0.47 | 0.0 | 136 |

## What the JVM saw

The real JVM's `Runtime.availableProcessors()` — the value that sizes GC/JIT/ForkJoin pools
(OpenJDK's container-aware `ActiveProcessorCount` from `cpu.max`) — reflects the boost:

```
springboot-boosted   seed start: availableProcessors=2   # 2000m boost
springboot-burstable seed start: availableProcessors=2   # 2000m limit (no webhook)
springboot-control   seed start: availableProcessors=1   # 500m
springboot-boosted-apc1  seed start: availableProcessors=1  # forced by -XX:ActiveProcessorCount=1
```

## Boost and QoS class

A boost must not change the pod's QoS class. We tested a pod with 500m / 1000m CPU and equal memory request
and limit. Boosted to 2000m / 2000m it became Guaranteed, and the API server rejected every shrink:

```
422 ... Pod QOS Class may not change as a result of resizing
```

The pod stayed at 2000m.

## Limitations

- One laptop with a single worker node; no multi-node or cloud cluster.
- The busy node is a deliberate worst case with one synthetic noise pod.
- The workloads are demonstrations; the spaCy warm-up repeats four short texts.
- Latency after the shrink, HPA behavior, Cluster Autoscaler behavior and cost were not measured.
- The controller runs one replica. If it is down when a pod becomes Ready, the pod stays boosted until it returns.

## Reproduction

```sh
git clone https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s
cd zero-waste-cold-starts-k8s
make cluster && make images && make load && make deploy
python3 tools/full_benchmark.py results/my-runs.jsonl     # about an hour
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```

## Earlier runs (superseded)

Three runs per variant, on the same laptop:

| Variant | Mean time to Ready | SD |
| --- | --- | --- |
| Java control | 62.3 s | 2.1 |
| Java limit only | 30.0 s | 5.6 |
| Java webhook + resize | 20.3 s | 2.3 |
| Java webhook + resize, `ActiveProcessorCount=1` | 34.3 s | 2.5 |
| spaCy control (31, 29, 32) | 30.7 s | 1.5 |
| spaCy webhook + resize (23, 15, 17) | 18.3 s | 4.2 |

The gaps between the Java webhook, limit-only and one-processor variants did not reproduce.

One test started three boosted and three limit-only Java pods together (500,000 rows): 133.3 s
(128, 135, 137) against 139.0 s (137, 140, 140). It did not record whether CPU was scarce, so the busy-node test replaces it.
