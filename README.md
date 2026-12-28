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

> 🎯 **Measured on Amazon EKS:** with spare CPU, a higher limit alone starts Java **2.7×** and Python **2.0×** faster,
> and the webhook adds nothing. On a **full node**, reserving the startup CPU cuts Java's start by a further **42%**.
> Afterwards, give back the reservation but **keep the limit**: capped pods failed 41% of requests in a traffic jump,
> and uncapped pods failed none. See [RESULTS.md](RESULTS.md).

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
deploy/           CRD, RBAC, controller, webhook, boost policy, demo manifests, AWS test cluster
tools/            Benchmark, summary and deck scripts + live demo observer
results/          Raw benchmark data (AWS and laptop)
deliverables/ Conf42 DevOps 2027 paper and 26-slide deck (.pdf), spoken script (practice.md)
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
[deck](deliverables/zero-waste-cold-starts-deck.pdf) for the full technical write-up.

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

Mean seconds from container start to Ready on Amazon EKS, 12 runs each. Full data in [RESULTS.md](RESULTS.md).

| Setup | Java, idle node | Python AI, idle node | Java, full node | Python AI, full node | Requests failed in a traffic jump (Python AI) |
| --- | --- | --- | --- | --- | --- |
| Control (500m) | 108.6 | 61.6 | 109.8 | 61.8 | 53% |
| Limit only (500m request, 2000m limit) | 39.5 | 30.8 | 81.8 | 35.7 | **0%** |
| Boost and cap (2000m, then 500m) | 39.5 | 30.7 | **47.3** | **30.8** | 41% |
| **Boost, keep the limit** (request 2000m then 500m, limit 2000m) | 39.8 | 31.1 | **47.8** | **31.2** | **0%** |

**Which setup to use**

1. Measure the cores your startup uses, and raise the limit to match. Here Java used about 1.7 and Python 1.
2. If your nodes always have spare CPU, stop there. You do not need this project.
3. If pods start on full nodes, add the boost and keep the high limit in the manifest:

```yaml
resources:
  requests: { cpu: 500m }    # boosted to 2000m during startup, then given back
  limits:   { cpu: "2" }     # kept, so the pod can absorb a traffic jump
```

A manifest with a 500m limit gets boost and cap instead. Use that only if a policy requires it, and load-test the
autoscaler first.

## Production guardrails

- **RBAC** — run the controller in a dedicated namespace under non-root container; grant a
  ClusterRole scoped to `pods`, `pods/resize`, and `startupcpuboosts` only.
- **QoS class** — a boost must not change the pod's QoS class, because Kubernetes would reject the shrink
  and the pod would stay boosted. The webhook refuses such boosts and returns a warning.
- **Availability** — two controller replicas run by default. A pod counts as released only after the kubelet
  confirms the original CPU.
- **JVM sizing** — with one processor, Java picks the Serial collector, and one full collection stopped our service
  for about 2.7 s. `-XX:ActiveProcessorCount=1` causes this too. Keeping the 2000m limit avoids the question.
- **HPA** — a pod capped at its request never reports more than 100%, so the autoscaler adds pods slowly. Keep the
  limit high. CPU scaling already discounts pods that are not Ready, so make readiness wait for warm-up.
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
