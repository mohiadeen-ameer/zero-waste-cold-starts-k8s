# Benchmark Results

Two real services, a Java (Spring Boot) service and a Python AI (spaCy) service, measured on Amazon EKS
(320 runs) and before that on a laptop (75 runs). Written up in the
[paper](deliverables/zero-waste-cold-starts-paper.pdf).

## Findings

- **Spare CPU:** a 2000m limit starts Java 2.7× and Python 2.0× faster than 500m. The webhook adds nothing.
- **Full node:** reserving the startup CPU cuts Java's start by 42% (81.8 s to about 47 s) and Python's by 14%.
- **After startup:** pods capped at 500m failed 41% of requests when traffic jumped 2.8×. Pods that gave back
  only the reservation, and kept the 2000m limit, failed none.
- **Java with one processor** picked the Serial collector, and one full collection stopped it for about 2.7 s.
  `-XX:ActiveProcessorCount=1` causes this too.
- **Shrink:** all 120 boosted startups shrank within about a second of Ready. No container restarted.

## AWS

Kubernetes 1.36 on Amazon EKS, us-east-1, December 28, 2026. Three `c7g.xlarge` test nodes (4 vCPU, arm64), with
the controller and load generator on a separate node. Raw data: [results/aws](results/aws).

| Variant | CPU request / limit during startup | After Ready |
| --- | --- | --- |
| `*-control` | 500m / 500m | 500m / 500m |
| `*-limit` | 500m / 2000m | 500m / 2000m |
| `*-webhook` (boost and cap) | 2000m / 2000m | 500m / 500m |
| `*-request` (boost, keep the limit) | 2000m / 2000m | 500m / 2000m |
| `java-webhook-1p` | as `java-webhook`, with `-XX:ActiveProcessorCount=1` | 500m / 500m |

- **Load:** `half` keeps two of four cores busy; `full` keeps all of them busy. In both, a second pod reserves
  almost all the CPU left beside a 2000m pod.
- **Response times:** 100 requests/s (Java) or 8 requests/s (Python) for two minutes from the moment of Ready.
- **Scale-out:** two pods behind a Horizontal Pod Autoscaler (70% CPU target, at most ten pods), five minutes after
  the jump. A request fails if it cannot be sent within 5 seconds, or then gets no answer within another 5.
- The `*-request` variants were added after the first results, so they ran last and skipped the half load.
- `gc-*.log` are Java garbage collector logs from one extra run of each capped variant.

### Startup: seconds from container start to Ready

| Variant | Load | Runs | Mean | SD | Min | Max | Cores used |
| --- | --- | --- | --- | --- | --- | --- | --- |
| java-control | idle | 12 | 108.6 | 2.9 | 104 | 113 | 0.50 |
| java-control | half | 12 | 109.2 | 3.2 | 104 | 115 | 0.50 |
| java-control | full | 12 | 109.8 | 3.2 | 105 | 117 | 0.50 |
| java-limit | idle | 12 | 39.5 | 0.9 | 38 | 41 | 1.65 |
| java-limit | half | 12 | 40.7 | 1.0 | 39 | 42 | 1.62 |
| java-limit | full | 12 | 81.8 | 3.5 | 78 | 90 | 0.79 |
| java-request | idle | 12 | 39.8 | 1.2 | 38 | 41 | 1.66 |
| java-request | full | 12 | 47.8 | 1.3 | 45 | 49 | 1.37 |
| java-webhook | idle | 12 | 39.5 | 0.7 | 38 | 40 | 1.66 |
| java-webhook | half | 12 | 40.6 | 1.5 | 39 | 44 | 1.63 |
| java-webhook | full | 12 | 47.3 | 1.7 | 45 | 50 | 1.37 |
| spacy-control | idle | 12 | 61.6 | 0.8 | 60 | 62 | 0.50 |
| spacy-control | half | 12 | 61.7 | 1.1 | 60 | 63 | 0.50 |
| spacy-control | full | 12 | 61.8 | 0.9 | 60 | 63 | 0.50 |
| spacy-limit | idle | 12 | 30.8 | 0.6 | 30 | 32 | 0.99 |
| spacy-limit | half | 12 | 31.0 | 0.6 | 30 | 32 | 0.98 |
| spacy-limit | full | 12 | 35.7 | 0.5 | 35 | 36 | 0.85 |
| spacy-request | idle | 12 | 31.1 | 0.5 | 30 | 32 | 0.98 |
| spacy-request | full | 12 | 31.2 | 0.4 | 31 | 32 | 0.98 |
| spacy-webhook | idle | 12 | 30.7 | 0.8 | 29 | 32 | 0.99 |
| spacy-webhook | half | 12 | 30.8 | 0.5 | 30 | 31 | 0.99 |
| spacy-webhook | full | 12 | 30.8 | 0.5 | 30 | 31 | 0.99 |

### Response times in ms after Ready (median of runs)

| Variant | Runs | p50, first 30 s | p99, first 30 s | p50, later | p99, later | Failed |
| --- | --- | --- | --- | --- | --- | --- |
| java-control | 6 | 1.6 | 21.7 | 1.3 | 1999.1 | 0 of 72000 |
| java-limit | 6 | 1.6 | 5.9 | 1.2 | 3.4 | 0 of 72000 |
| java-request | 6 | 1.6 | 5.6 | 1.2 | 4.0 | 0 of 72000 |
| java-webhook | 6 | 1.6 | 52.1 | 1.3 | 18.3 | 0 of 72000 |
| java-webhook-1p | 6 | 1.6 | 17.8 | 1.3 | 1983.0 | 0 of 72000 |
| spacy-control | 6 | 15.6 | 20.0 | 15.5 | 18.9 | 0 of 5760 |
| spacy-limit | 6 | 15.6 | 18.5 | 15.5 | 17.9 | 0 of 5760 |
| spacy-webhook | 6 | 15.4 | 19.8 | 15.4 | 17.4 | 0 of 5760 |

### Scale-out after a load step

| Variant | Round | Requests/s | Failed | Slow or failed | Last slow request | Most pods | Final pods |
| --- | --- | --- | --- | --- | --- | --- | --- |
| spacy-control | 1 | 36 to 99 | 16274 of 29830 | 29811 | 300 s | 5 | 5 |
| spacy-control | 2 | 36 to 99 | 15458 of 29830 | 29799 | 300 s | 5 | 5 |
| spacy-limit | 1 | 36 to 99 | 0 of 29830 | 0 | 0 s | 4 | 4 |
| spacy-limit | 2 | 36 to 99 | 0 of 29830 | 0 | 0 s | 4 | 4 |
| spacy-request | 1 | 35 to 98 | 0 of 29266 | 0 | 0 s | 5 | 5 |
| spacy-request | 2 | 35 to 98 | 0 of 29266 | 0 | 0 s | 5 | 5 |
| spacy-webhook | 1 | 36 to 99 | 12489 of 29830 | 29802 | 300 s | 5 | 5 |
| spacy-webhook | 2 | 36 to 99 | 12002 of 29830 | 29815 | 300 s | 6 | 6 |

## Laptop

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

The pod stayed at 2000m. The webhook now refuses such a boost and returns a warning.

## Limitations

- One instance type in one region, plus one laptop.
- The full node is a deliberate worst case with one synthetic neighbor.
- Scale-out was tested on the Python service only, with two rounds per variant and spare CPU on the nodes.
- The workloads are demonstrations; the spaCy warm-up repeats four short texts.
- Cluster Autoscaler behavior was not measured.

## Reproduction

```sh
git clone https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s
cd zero-waste-cold-starts-k8s
make cluster && make images && make load && make deploy
python3 tools/full_benchmark.py results/my-runs.jsonl     # about an hour
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```

On AWS (about four hours and a few dollars; a timer deletes the cluster even if your machine goes offline):

```sh
bash deploy/aws/up.sh
bash deploy/aws/down.sh results/aws      # when the driver log says ALL DONE
python3 tools/summarize_aws.py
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
