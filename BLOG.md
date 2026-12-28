# Zero-Waste Cold Starts on Kubernetes

*How In-Place Pod Vertical Scaling stops you from paying for CPU you only need for 30 seconds.*

A Spring Boot service might peg 3.5 cores for 30 seconds while it scans the classpath, wires beans, and
lets the JIT warm up, then idle at 0.3 cores for the rest of the day. A PyTorch inference service
does something similar while it imports Transformers and builds a model graph. That startup spike is
the most expensive half-minute in your cluster.

You have a few options, all imperfect. Size for the peak and most of those reserved cores sit idle
after boot. Size for steady state and the Linux CFS throttles the pod to 0.5 cores during boot, so
readiness probes crawl, rolling updates stall, and the HPA scales out late. You can raise the limit
alone (Burstable QoS) and get the fast boot, but then the pod keeps its 2 vCPU limit forever and its
500m request under-reports the burst to the scheduler.

There is a cleaner option: give the pod the CPU it needs to boot, then take it back as soon as it
becomes ready, without a restart. That is what Kubernetes In-Place Pod Vertical Scaling (the
`pods/resize` subresource) makes possible.

## The mechanism in one diagram

```mermaid
sequenceDiagram
    autonumber
    participant API as kube-apiserver
    participant WH as Mutating Webhook
    participant KL as Kubelet
    participant CTL as Resize Controller

    API->>WH: Pod CREATE (500m/500m)
    WH-->>API: inflate to 2000m + save originals
    API->>KL: schedule @ 2 vCPU
    Note over KL: readiness passes → Ready=True
    CTL->>API: PATCH pods/resize → 500m/500m
    API->>KL: cgroup cpu.max = 50000/100000
    Note over KL: no restart, no eviction
```

1. Your Deployment declares CPU for steady state only: a 500m request and a 500m limit.
2. A `StartupCPUBoost` custom resource targets that workload by label and says: inflate to 2000m,
   release on `Ready`.
3. A mutating admission webhook intercepts pod creation and bumps the CPU before the scheduler runs,
   so the pod lands on a node with real spare capacity.
4. A controller watches the pod and PATCHes `pods/resize` the moment readiness passes. The kubelet
   updates the container's `cpu.max` live.

No drain, no eviction, no reconnect storm. The container is never restarted.

## The result, measured on a real Spring Boot app

I built an implementation that follows Google's `kube-startup-cpu-boost` pattern (a mutating webhook
and controller in ~370 lines of dependency-free Node.js) and benchmarked it against a real Spring Boot 3.3.5 (Java 21) + JPA + H2
service that seeds 2,000,000 reference records and warms an in-memory index at startup, on a local
`kind` cluster running Kubernetes v1.34.

Three runs each; means reported:

| Workload | CPU during startup | Time to Ready | Restarts |
| --- | --- | --- | --- |
| Boosted (500m → 2000m → 500m) | 2 vCPU | **20.3 s** (σ 2.3) | 0 |
| Control (500m, CFS-throttled) | 0.5 vCPU | **62.3 s** (σ 2.1) | 0 |

That is a ~3× faster cold start, and after boot the boosted pod was back at `cpu.max = 50000/100000`
(500m) with `restartCount = 0`.

> Scope honesty: validated on kind (Kubernetes 1.34), not a production multi-node cluster.

There is a detail in those logs worth noting. The JVM logs `Runtime.availableProcessors()`, the value
OpenJDK uses as its `ActiveProcessorCount` to size GC, JIT, and ForkJoin pools:

```
springboot-boosted  seed start: availableProcessors=2   # 2000m boost
springboot-control  seed start: availableProcessors=1   # 500m
```

## The gotchas that bite in production

**JVM thread-pool bloat.** OpenJDK reads the cgroup quota at startup to size its thread pools. Boot
with 2 vCPU and shrink to 0.5, and those pools don't shrink. The usual fix, `-XX:ActiveProcessorCount=<steady-state-cores>`,
also caps the JVM's parallelism during the boost. In this benchmark it slowed boot (34.3 s vs 20.3 s),
because even largely single-threaded seeding needs a second core for GC/JIT. Whether that cost is worth
avoiding post-shrink pool bloat depends on your workload. Measure both.

**HPA false scale-out.** Boosted pods look like load to the autoscaler. Tune
`behavior.scaleUp.stabilizationWindowSeconds` so a 20-second boot burst doesn't trigger a cascading
scale-out.

**Memory can't safely shrink.** Lower a container's memory limit below its usage and you get an OOM
kill. Boost CPU only.

**Cluster Autoscaler.** Boosted requests make a pod temporarily heavy, which can trigger node
provisioning that is wasteful after the shrink. Prefer static node pools or deliberate headroom.

## Boost vs VPA vs Quarkus

- **Startup CPU boost** fits existing Spring Boot/.NET/Node apps where code changes aren't feasible
  and zero-eviction resizing is required.
- **VPA** fits long-term right-sizing across days or weeks, not 30-second spikes.
- **Quarkus / build-time initialization** fits greenfield Java where you can remove the startup work
  entirely.

## Try it yourself

```sh
git clone https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s
cd zero-waste-cold-starts-k8s
make cluster && make images && make load && make deploy && make demo
python3 tools/benchmark.py springboot-boosted 3
python3 tools/benchmark.py springboot-control 3
```

The full paper, slide deck, and benchmark evidence are in the repo. If you are still sizing Java or
AI pods for their startup spike, you can stop now.
