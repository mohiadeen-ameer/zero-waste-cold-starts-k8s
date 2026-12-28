# Zero-Waste Cold Starts on Kubernetes

*How In-Place Pod Vertical Scaling stops you from paying for CPU you only need for 30 seconds.*

Java and Python services often need far more CPU while they start than while they serve traffic. A Spring
Boot app scans the classpath, wires beans and warms up the JIT. A Python AI service imports its libraries
and loads a model. Then both go quiet.

You have a few options, all imperfect. Size for the peak and most of those reserved cores sit idle
after boot. Size for steady state and Linux throttles the pod to 0.5 cores during boot, so rolling updates
stall and the autoscaler reacts late. Raise only the limit and you get a fast boot, but only while the node
has CPU to spare.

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

## The result, measured on real services

I built an implementation that follows Google's `kube-startup-cpu-boost` pattern (a mutating webhook and
controller in dependency-free Node.js) and measured it on Amazon EKS, on three 4-vCPU servers. There were two
services: a Spring Boot app that seeds 2,000,000 rows at startup, and a Python AI service that loads a spaCy
model and warms it up.

Mean seconds from container start to Ready, 12 runs each:

| Setup | Java, idle node | Python AI, idle node | Java, full node | Python AI, full node | Requests failed in a traffic jump (Python AI) |
| --- | --- | --- | --- | --- | --- |
| Control (500m) | 108.6 | 61.6 | 109.8 | 61.8 | 53% |
| Limit only (500m request, 2000m limit) | 39.5 | 30.8 | 81.8 | 35.7 | **0%** |
| Boost and cap (2000m, then 500m) | 39.5 | 30.7 | **47.3** | **30.8** | 41% |
| **Boost, keep the limit** (request 2000m then 500m, limit 2000m) | 39.8 | 31.1 | **47.8** | **31.2** | **0%** |

**With spare CPU, the higher limit does all the work:** 2.7× faster for Java, 2.0× for Python. The webhook adds
nothing. If your nodes always have spare CPU, raise the limit and stop there.

**On a full node, the reservation matters.** The kernel shares CPU by request, so a limit-only pod is stuck with a
small share. The boosted pod asks for 2000m, and Java starts 42% sooner. Python gains less, 14%, because its startup
uses only one core.

**What surprised me came after startup.** The usual pattern takes back both the request and the limit. When I made
traffic jump 2.8×, those capped pods failed 41% of requests. They had no room to absorb the jump, and a pod capped at
its request never reports more than 100% CPU, so the autoscaler reacted slowly. Pods that gave back only the request
and kept the high limit started just as fast and failed nothing. (The nodes had spare CPU in that test.)

So: give back the reservation, keep the limit. The reservation is what you pay for.

Every boosted pod shrank within about a second of Ready, and nothing restarted.

> Scope: one instance type in one region, two demo services, and a synthetic noisy neighbor. An earlier set of 75
> laptop runs showed the same startup pattern.

## The gotchas that bite in production

**A boost can get stuck.** Kubernetes will not let a resize change a pod's QoS class. I boosted a pod with
500m / 1000m CPU and equal memory request and limit to 2000m / 2000m. It became Guaranteed, every shrink was
rejected, and it stayed at 2000m. Check the class before you enable a boost.

**One processor can hurt Java.** With one processor, OpenJDK picks its Serial collector, and one full collection
stopped my service for about 2.7 seconds. The common advice to set `-XX:ActiveProcessorCount=1` causes exactly that.
Keep the higher limit and Java always sees two processors.

**Readiness must wait for warm-up.** The autoscaler already discounts pods that are not Ready. A pod that reports
Ready while still warming up looks like load.

**Memory can't safely shrink.** Lower a container's memory limit below its usage and you get an OOM
kill. Boost CPU only.

**Cluster Autoscaler.** Boosted requests make a pod temporarily heavy, which can trigger node
provisioning that is wasteful after the shrink. Prefer static node pools or deliberate headroom.

## Boost vs VPA vs Quarkus

- **Startup CPU boost** fits existing Spring Boot or Python apps where code changes aren't feasible
  and zero-eviction resizing is required.
- **VPA** fits long-term right-sizing across days or weeks, not 30-second spikes.
- **Quarkus / build-time initialization** fits greenfield Java where you can remove the startup work
  entirely.

## Try it yourself

```sh
git clone https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s
cd zero-waste-cold-starts-k8s
make cluster && make images && make load && make deploy
python3 tools/full_benchmark.py results/my-runs.jsonl
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```

The full paper and benchmark data are in the repo.
