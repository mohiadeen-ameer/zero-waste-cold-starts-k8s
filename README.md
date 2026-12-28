# Zero-Waste Cold Starts on Kubernetes

**Taming Java & AI startup CPU spikes with In-Place Pod Vertical Scaling.**

Java (Spring Boot) and Python AI services often need far more CPU while they start than while they
serve traffic. Sizing pods for the peak leaves ~75% of reserved vCPU idle; sizing for steady state causes CFS
throttling and slow scale-outs. This project decouples boot-time CPU from runtime CPU: a
mutating admission webhook inflates pod CPU before scheduling, and a controller shrinks it
back in place once readiness passes. No pod is restarted or evicted.

Builds on the pattern popularized by Google's
[kube-startup-cpu-boost](https://github.com/google/kube-startup-cpu-boost); this is an independent
implementation with added measurements and Kubernetes guidance.

> 🎯 **Measured in 75 runs:** a higher CPU limit alone starts Java **3.4×** and Python **2.1×** faster on an
> idle node. On a **busy node**, the webhook's larger request starts them **1.9×** and **1.7×** faster
> than the limit alone. **0 restarts.** See [RESULTS.md](RESULTS.md).

---

## Architecture

```mermaid
sequenceDiagram
    autonumber
    participant U as User / Deployment
    participant API as kube-apiserver
    participant WH as Mutating Webhook
    participant SCH as Scheduler
    participant KL as Kubelet
    participant CTL as Resize Controller

    U->>API: CREATE Pod (baseline 500m/500m, label boost=java-startup)
    API->>WH: AdmissionReview (CREATE)
    WH->>WH: Match StartupCPUBoost policy (selector + target CPU + release)
    WH-->>API: JSONPatch: inflate requests/limits to 2000m + record originals
    API->>SCH: Schedule pod (sees 2000m request → node with spare CPU)
    SCH->>KL: Bind pod
    KL->>KL: Start container @ 2 vCPU → fast boot
    Note over KL: readinessProbe passes → Ready=True
    CTL->>API: watch: pod is Ready
    CTL->>API: PATCH pods/resize → 500m/500m
    API->>KL: UpdateContainerResources
    KL->>KL: cgroup cpu.max = 50000/100000 (no restart)
    Note over KL: steady state @ baseline CPU, 0 restarts, 0 evictions
```

Components:

| Component | Role |
|-----------|------|
| **StartupCPUBoost** (CRD) | Declarative policy: pod selector, target CPU, release trigger |
| **Mutating admission webhook** | Inflates CPU at pod CREATE (before scheduling) |
| **Resize controller** | Watches pods and shrinks CPU back via `pods/resize` on Ready |
| **Demo apps** | Spring Boot (Java) and spaCy (Python AI) services used for the benchmark |

## Repository layout

```
controller/       Node.js webhook + resize controller (zero third-party deps)
springboot-demo/  Real Spring Boot (JVM) benchmark workload
deploy/           CRD, RBAC, controller, webhook, boost policy, demo manifests
tools/            Benchmark, summary and deck scripts + live demo observer
results/          Raw benchmark data (75 runs)
deliverables/ Conf42 DevOps 2027 paper (.pdf, .docx) and 16-slide diagram deck (.pptx)
CFP.md        Conf42 DevOps 2027 session details
BLOG.md       Blog post
RESULTS.md    Full benchmark results and raw evidence
```

## Quick start

```sh
make cluster   # local kind cluster (K8s >=1.33 — pods/resize subresource)
make images    # build controller + demo images
make load      # load images into kind
make deploy    # CRD + RBAC + controller + TLS cert + webhook
make demo      # boost policy + boosted & control workloads
make observe   # watch BOOST → RELEASE lifecycle in the controller logs
```

See the [paper](deliverables/zero-waste-cold-starts-paper.pdf) and
[deck](deliverables/zero-waste-cold-starts-deck.pptx) for the full technical write-up.

## How it works

1. **Baseline manifests** — the Deployment declares CPU for steady state only (e.g., 500m/500m).
2. **Boost policy** — a `StartupCPUBoost` CR selects pods by label and defines the target CPU
   (e.g., `2000m`) and a release trigger (`Ready` condition and/or fixed duration).
3. **Pre-scheduling mutation** — on pod CREATE, the webhook emits a JSONPatch that raises
   `resources.requests.cpu` and `resources.limits.cpu` and records the original values in
   annotations, so the scheduler places the pod on a node with genuine spare capacity.
4. **In-place scale-down** — once the pod's `Ready` condition is True, the controller PATCHes
   the `pods/resize` subresource; the kubelet updates the container's cgroup quota live without
   restarting the container or dropping connections.

## Measured results

Mean seconds from pod creation to Ready, on kind (Kubernetes 1.34). Full data in [RESULTS.md](RESULTS.md).

| CPU setting | Java, idle node | Python AI, idle node | Java, busy node | Python AI, busy node |
| --- | --- | --- | --- | --- |
| Control (500m) | 53.8 | 28.4 | not run | not run |
| Limit only (500m request, 2000m limit) | 16.0 | 13.8 | 135.8 | 78.4 |
| Webhook + resize (2000m, then 500m) | 15.9 | 13.4 | **71.8** | **45.4** |

The limit provides the speed, and the request protects it when CPU is scarce. If your nodes always have
spare CPU, raise the limit and skip the webhook. Use in-place resize when pods start on busy nodes, or must
be capped once they are running.

Python's startup uses about one core, so a 1000m limit is enough for it. Java uses about 1.7.

## Production guardrails

- **RBAC** — run the controller in a dedicated namespace under non-root container; grant a
  ClusterRole scoped to `pods`, `pods/resize`, and `startupcpuboosts` only.
- **QoS class** — a boost must not change the pod's QoS class. If it does, Kubernetes rejects the shrink and
  the pod stays boosted (tested; see [RESULTS.md](RESULTS.md)).
- **JVM sizing** — the JVM sizes its GC and thread pools from the boosted CPU and keeps them after the
  shrink. `-XX:ActiveProcessorCount=<steady-state-cores>` avoids that and cost about one second here
  (16.8 s vs 15.9 s). Measure it on your service.
- **HPA** — CPU scaling already discounts pods that are not Ready. Make readiness wait for warm-up, and add
  `behavior.scaleUp.stabilizationWindowSeconds` only if you still see false scale-outs.
- **Memory** — boost CPU only; memory limits cannot safely shrink in place (OOM risk).
- **Cluster Autoscaler** — prefer static node pools or deliberate headroom; boosted requests can
  otherwise trigger node churn.

## Kubernetes feature gate

In-place resize requires `InPlacePodVerticalScaling` (alpha 1.27–1.32 → beta, default-on, 1.33 → GA
1.35 upstream). The `pods/resize` subresource this controller uses is available since Kubernetes 1.33
(default-on). On Kubernetes 1.27–1.32 it is alpha and must be enabled via the feature gate. This repo
enables it on kind via `kind-config.yaml`.

## License

Apache License 2.0 — see [LICENSE](LICENSE).
