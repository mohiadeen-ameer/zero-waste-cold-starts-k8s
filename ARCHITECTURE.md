# Architecture

This document details the design of the startup-CPU-boost controller (an independent implementation). It shares the
*concept* with Google's `kube-startup-cpu-boost` but shares **no code**.

## Component diagram

```mermaid
flowchart TB
    subgraph Control Plane
        API[kube-apiserver]
        SCH[Scheduler]
    end
    subgraph startup-cpu-boost-system
        WH[Mutating Webhook<br/>HTTPS :8443]
        CTL[Resize Controller<br/>watch + reconcile]
        CR[(StartupCPUBoost CRD)]
    end
    subgraph Worker Node
        KL[Kubelet]
        CG[Linux cgroup<br/>cpu.max]
        P1[Boosted pod]
        P2[Control pod]
    end

    CR -->|policy: selector, target CPU, release| WH
    CTL -->|list/watch StartupCPUBoost| CR
    P1 -->|CREATE| API -->|AdmissionReview| WH
    WH -->|JSONPatch: inflate CPU| API --> SCH --> KL
    KL --> CG
    CTL -->|watch pods| API
    CTL -->|PATCH pods/resize| API --> KL --> CG
```

## Sequence: boost → ready → shrink

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant API as kube-apiserver
    participant WH as Mutating Webhook
    participant SCH as Scheduler
    participant KL as Kubelet
    participant CTL as Resize Controller

    U->>API: CREATE Pod (500m/500m, label boost=java-startup)
    API->>WH: AdmissionReview (CREATE)
    WH->>WH: match StartupCPUBoost, compute target CPU
    WH-->>API: patchType=JSONPatch (inflate to 2000m + annotations)
    API->>SCH: schedule (request=2000m)
    SCH->>KL: bind to node with spare CPU
    KL->>KL: start container @ 2 vCPU
    Note over KL: readinessProbe passes → Ready=True
    CTL->>API: watch: pod Ready=True
    CTL->>API: PATCH pods/resize (strategic-merge-patch)
    API->>KL: UpdateContainerResources
    KL->>KL: cpu.max = 50000/100000
    Note over KL: container never restarted
```

## Mutating admission webhook

- **Protocol:** HTTPS, `POST /mutate`, `admissionReviewVersions: [v1]`.
- **Scope:** `operations: [CREATE]`, `resources: [pods]`, gated by an opt-in `namespaceSelector`
  (`matchLabels: startup-cpu-boost: enabled`). Only namespaces the platform team explicitly labels are
  intercepted, so `kube-*` and the controller's own namespace stay out of scope.
- **Failure policy:** `Ignore`, so an outage of the webhook never blocks pod creation; pods are then
  created without the boost.
- **Refused boosts:** the webhook leaves the pod unchanged, and returns a warning, if the boost would
  change the pod's QoS class (Kubernetes would then reject the shrink) or if the container restarts on a
  CPU resize. It never lowers a request or limit that is already above the boost target.
- **Matching:** the pod's labels are checked against each `StartupCPUBoost` in its namespace.
- **Mutation:** a JSONPatch raises `spec.containers[i].resources.requests.cpu` and `.limits.cpu`
  (fixed target or percentage), and stores the originals plus the release policy in annotations:

```yaml
annotations:
  scaling.example.com/boost-name: java-startup-boost
  scaling.example.com/original-resources: '{"app":{"request":"500m","limit":"500m"}}'
  scaling.example.com/release-policy: '{"podCondition":{"type":"Ready","status":"True"}}'
  scaling.example.com/boosted: "true"
```

## Resize controller

- Watches all pods (streaming watch + a 15 s resync safety net) and filters by the boost
  annotations.
- When the release condition is met (`Ready=True` and/or fixed duration), issues the in-place
  resize. It marks the pod reverted only after the kubelet reports the original CPU on the running
  container, and logs `WAITING` with the reason if that takes longer than 30 seconds:

```http
PATCH /api/v1/namespaces/demo/pods/<name>/resize
Content-Type: application/strategic-merge-patch+json

{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"500m"}}}]}}
```

- The `/resize` subresource accepts only `spec.containers[*].resources` (plus init-container
  resources and `resizePolicy`). Progress is surfaced via `PodResizePending` and
  `PodResizeInProgress` conditions.

## Availability

Two replicas run by default, spread across nodes, with a PodDisruptionBudget. Both serve the webhook and
both reconcile. Every step is idempotent and all state is stored on the pod, so there is no leader to elect
and no failover delay. On shutdown a replica keeps serving for 8 seconds while the Service removes it.

`node --test controller/` runs the unit tests, and `python3 tools/controller_e2e.py` checks the behavior on
a live cluster, including the loss of one replica.

## Demo workload

A **real Spring Boot 3.3.5 (Java 21) service** using `spring-boot-starter-web` + Spring Data JPA + H2 +
Actuator. On startup it seeds 2,000,000 reference records and warms an in-memory index (a normal
"reference-data load + cache warm" step), then serves a REST API. Because this runs before the
readiness state flips to `ACCEPTING_TRAFFIC`, time-to-ready includes the full boot. The JVM's
`Runtime.availableProcessors()` (its cgroup-derived `ActiveProcessorCount`) reports `2` while
boosted and `1` for the control pod. See [RESULTS.md](RESULTS.md) for the full benchmark.

## TLS

A self-signed CA + serving certificate (SANs for the in-cluster service) is generated by
`deploy/cert-gen.sh`, installed as a `Secret`, and its CA bundle is embedded in the
`MutatingWebhookConfiguration`.
