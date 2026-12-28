# Zero-Waste Cold Starts on Kubernetes

*How In-Place Pod Vertical Scaling stops you from paying for CPU you only need for 30 seconds.*

Java and Python services often need far more CPU while they start than while they serve traffic. A Spring
Boot app scans the classpath, wires beans and warms up the JIT. A Python AI service imports its libraries
and loads a model. Then both go quiet.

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

## The result, measured on real services

I built an implementation that follows Google's `kube-startup-cpu-boost` pattern (a mutating webhook and
controller in dependency-free Node.js) and ran it 75 times on a local `kind` cluster (Kubernetes v1.34).
There were two services: a Spring Boot app that seeds 2,000,000 rows at startup, and a Python AI service
that loads a spaCy model and warms it up.

Mean seconds from pod creation to Ready:

| CPU setting | Java, idle node | Python AI, idle node | Java, busy node | Python AI, busy node |
| --- | --- | --- | --- | --- |
| Control (500m) | 53.8 | 28.4 | not run | not run |
| Limit only (500m request, 2000m limit) | 16.0 | 13.8 | 135.8 | 78.4 |
| Webhook + resize (2000m, then 500m) | 15.9 | 13.4 | **71.8** | **45.4** |

On an idle node, the higher limit does all the work: 3.4× faster for Java, 2.1× for Python. The webhook
adds nothing. If your nodes always have spare CPU, raise the limit and stop there.

On a busy node, the kernel shares CPU by request, so a limit-only pod is stuck with its 500m share. The
boosted pod asks for 2000m and starts 1.9× faster (Java) or 1.7× faster (Python) than with the limit alone.

Every boosted pod went back to 500m within about two seconds of Ready, and nothing restarted.

Python's startup used about one core, so a 1000m limit was enough. Java used about 1.7. Measure yours, and
set the limit to that number.

> Scope: one laptop with a single worker node, not a production cluster.

## The gotchas that bite in production

**A boost can get stuck.** Kubernetes will not let a resize change a pod's QoS class. I boosted a pod with
500m / 1000m CPU and equal memory request and limit to 2000m / 2000m. It became Guaranteed, every shrink was
rejected, and it stayed at 2000m. Check the class before you enable a boost.

**The JVM remembers the boost.** OpenJDK sizes its garbage collector and thread pools from the CPU it sees at
startup, and keeps them after the shrink. `-XX:ActiveProcessorCount=1` avoids that and cost about one second
here (16.8 s vs 15.9 s). Your service may lose more, so measure it.

**HPA false scale-out.** The autoscaler already discounts pods that are not Ready. The risk is a pod that
reports Ready while still warming up, so make the readiness probe wait. Add
`behavior.scaleUp.stabilizationWindowSeconds` only if you still see false scale-outs.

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
make cluster && make images && make load && make deploy
python3 tools/full_benchmark.py results/my-runs.jsonl
python3 tools/summarize_benchmark.py results/my-runs.jsonl
```

The full paper and benchmark data are in the repo.
