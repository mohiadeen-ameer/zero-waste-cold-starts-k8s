# Zero-Waste Cold Starts on Kubernetes

**Taming Java & AI startup CPU spikes with In-Place Pod Vertical Scaling.**

Enterprise Java (Spring Boot / Red Hat build of OpenJDK), .NET, Node.js, and Python AI
workloads need a large CPU burst for 15 to 60 seconds at startup, then sit nearly idle. Sizing
pods for the peak leaves ~75% of reserved vCPU idle; sizing for steady state causes CFS
throttling and slow scale-outs. This project decouples boot-time CPU from runtime CPU: a
mutating admission webhook inflates pod CPU before scheduling, and a controller shrinks it
back in place once readiness passes. No pod is restarted or evicted.

Builds on the pattern popularized by Google's
[kube-startup-cpu-boost](https://github.com/google/kube-startup-cpu-boost); this is an independent
implementation with added measurements and Kubernetes guidance.

> 🎯 **Measured result (real Spring Boot workload):** the same app starts **~3× faster**
> (20.3 s vs 62.3 s, mean of 3 runs) and is reverted to its 500m baseline with **0 restarts**.
> See [RESULTS.md](RESULTS.md).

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
| **Demo app** | Real Spring Boot (JVM) workload used for the benchmark |

## Repository layout

```
controller/       Node.js webhook + resize controller (zero third-party deps)
springboot-demo/  Real Spring Boot (JVM) benchmark workload
deploy/           CRD, RBAC, controller, webhook, boost policy, demo manifests
tools/        Paper/deck generators + live demo observer
deliverables/ Conf42 DevOps 2027 paper (.pdf, .docx) and 16-slide diagram deck (.pptx)
CFP.md        Complete copy-paste CFP submission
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

A real Spring Boot 3.3.5 (Java 21) + JPA + H2 service seeding 2,000,000 records at startup. Same
image and 500m baseline; only the resources and labels differ. Validated on kind
(see [RESULTS.md](RESULTS.md)).

| Workload | CPU during startup | Time to Ready (mean of 3) | CPU after Ready | Restarts |
| --- | --- | --- | --- | --- |
| Boosted (500m → 2000m → 500m) | 2000m (2 vCPU) | **20.3 s** (σ 2.3) | 500m (`cpu.max 50000/100000`) | **0** |
| Burstable (req 500m / lim 2000m, no webhook) | 2000m (2 vCPU) | **30.0 s** (σ 5.6) | 2000m (stays) | 0 |
| Control (500m) | 500m (0.5 vCPU) | **62.3 s** (σ 2.1) | 500m | 0 |

**~3× faster cold start vs the 500m control.** The speedup comes from the higher CPU *limit*: the
Burstable pod (no webhook) starts in 30.0 s, nearly matching the boosted pod. The webhook adds the
inflated *request* (correct scheduler/HPA/autoscaler accounting) plus the automatic revert to 500m on
Ready. No restarts, no evictions.

**Python AI (spaCy NLP, FastAPI):** ~1.7× on kind (18.3 s vs 30.7 s) and ~1.8× on OpenShift Local
(20.0 s vs 36.3 s) — same spike, smaller gain, possibly because Python's GIL caps parallelism.

## Production guardrails

- **RBAC** — run the controller in a dedicated namespace under non-root container; grant a
  ClusterRole scoped to `pods`, `pods/resize`, and `startupcpuboosts` only.
- **JVM thread-pool bloat** — OpenJDK sizes GC/JIT/ForkJoin pools from the boot-time quota, so a
  shrink can leave oversized pools. `-XX:ActiveProcessorCount=<steady-state-cores>` fixes that, but
  measure it first: in our Spring Boot test it slowed boot (34.3 s vs 20.3 s), so weigh the cost (see
  [RESULTS.md](RESULTS.md)).
- **HPA** — tune `behavior.scaleUp.stabilizationWindowSeconds` so boot bursts don't trigger
  cascading scale-outs.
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
