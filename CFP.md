# Red Hat Summit 2027 — Complete Session Proposal

> Copy-paste ready. Each section maps to a Red Hat Summit CFP portal field.

---

## 1. Session Title

**Zero-Waste Cold Starts on Kubernetes: Taming Java & AI Spikes via In-Place Pod Vertical Scaling**

---

## 2. Session Format

**Spotlight / Lightning Talk (5–25 minutes)** — also deliverable as a **Breakout Session (40 minutes)**.

---

## 3. Primary Topic Area

**Application of Red Hat technologies**

---

## 4. Secondary Topic Area

**Development trends**

---

## 5. Technical Level

**Intermediate / Advanced**

---

## 6. Abstract (copy-paste ready)

Enterprise workloads on Spring Boot, .NET, Node.js, and Python AI frameworks share a costly trait:
intense, short-lived CPU spikes at startup, often several times the steady-state rate, followed by
near-idle operation. On Kubernetes, teams face a losing trade-off. Over-provision CPU to survive the
peak and most of it sits idle; size for steady state and boot suffers CFS throttling, slow readiness
probes, and delayed HPA scale-outs.

This session removes startup over-provisioning on Kubernetes without evicting pods or churning nodes.
It adapts the startup-CPU-boost pattern popularized by Google's `kube-startup-cpu-boost` to Kubernetes,
using In-Place Pod Vertical Scaling (the `pods/resize` subresource): a mutating webhook injects extra
vCPU at pod creation, and a controller reverts it once the readiness probe goes green. You will learn
the feature gate, RBAC setup, the JVM thread-pool trade-off after scale-down, and HPA
stabilization tuning. We share measured results on real workloads: a Spring Boot service (~3× faster
cold start: 20.3 s vs 62.3 s) and a Python spaCy NLP service (~1.7×: 18.3 s vs 30.7 s), with no
restarts or evictions.

> **Scope note:** the benchmark is a real Spring Boot (JVM) workload, validated on **kind (Kubernetes
> 1.34)**. The same boost is measured on a real Python NLP (spaCy) service: 18.3 s vs 30.7 s (~1.7×). kind is a
> lab cluster, not a production multi-node Kubernetes deployment.

---

## 7. What Attendees Will Learn (Learning Outcomes)

By the end of this session, attendees will be able to:

1. **Diagnose** bimodal CPU usage and CFS throttling from pod metrics, and quantify the idle-vCPU
   waste caused by peak sizing.
2. **Configure** In-Place Pod Vertical Scaling (`pods/resize`) on Kubernetes (GA since 4.20), with
   least-privilege RBAC, plus a startup-CPU-boost mutating webhook and controller.
3. **Manage** the JVM thread-pool trade-off after CPU scale-down, including when `-XX:ActiveProcessorCount`
   helps and when it must be measured first.
4. **Tune** HPA stabilization windows so a boot burst doesn't trigger cascading scale-outs, and
   **choose** the right strategy with a decision matrix (startup boost vs VPA vs Quarkus).

---

## 8. Target Audience

Platform engineers, SREs, Kubernetes administrators, and performance-minded application architects who
run (or pay for) Java, .NET, and Python/AI microservices at scale. Attendees should be comfortable
with pods, Deployments, and the basics of Kubernetes resource management; deeper Kubernetes internals
are explained as we go.

---

## 9. Prerequisites

- Familiarity with Kubernetes pods, CPU requests/limits, and readiness probes.
- Optional: a laptop with `kind`, `kubectl`, and Docker to follow the live demo locally (all manifests
  are public).

---

## 10. Session Outline

| # | Section | Focus |
|---|---------|-------|
| 1 | The bimodal resource problem | Spring Boot/AI pods spike to several cores for 30 s, then idle for hours (illustrative) |
| 2 | The operational lose-lose | Peak sizing leaves ~75% of reserved vCPU idle; steady-state sizing causes CFS throttling |
| 3 | Why node consolidation isn't enough | Evictions break stateful and long-lived connections |
| 4 | In-Place Pod Vertical Scaling | `pods/resize` updates Linux cgroups live, no restart |
| 5 | Startup-CPU-boost architecture | Webhook inflates, scheduler places, readiness, controller shrinks |
| 6 | Kubernetes implementation & security | StartupCPUBoost CRD, non-root container, scoped RBAC |
| 7 | **Live demo** | Real Spring Boot pod: creation, 4× CPU allocation (500m → 2000m = 2 vCPU), instant post-ready shrink |
| 8 | Gotcha #1: JVM thread bloat | `ActiveProcessorCount` and the measured trade-off |
| 9 | Gotcha #2: HPA & memory limits | Stabilization windows; why memory can't shrink in place |
| 10 | Benchmark & decision matrix | Static sizing vs Burstable vs boost vs VPA vs Quarkus |
| 11 | Takeaways & Q&A | 3 bullets + open-source repo |

---

## 11. Why This Session Stands Out

- **It is an operational playbook, not a new mechanism.** Google's `kube-startup-cpu-boost` already
  exists, so we make no novelty claim there. The value is the Kubernetes specifics: the exact
  feature gate, RBAC setup, the failure modes, and a decision matrix, backed by our own
  measurements of where the pattern helps and where it does not.
- **We ran the benchmark so you don't have to trust a slide.** A real Spring Boot workload, three runs
  each, mean and standard deviation reported. We also measured the `-XX:ActiveProcessorCount`
  trade-off rather than asserting it.
- **It covers the failure modes a demo skips.** RBAC, JVM thread-pool bloat, HPA
  stabilization, memory-limit OOM risk, and Cluster Autoscaler interaction.
- **The timing is good, and it is useful before you upgrade.** In-Place Pod Vertical Scaling is
  generally available since Kubernetes 1.33 (GA upstream in 1.35). On Kubernetes 1.27–1.32
  it was a Technology Preview enabled with a feature gate. Even on an older release, the diagnosis, the
  sizing math, the JVM `ActiveProcessorCount` mechanism, and the HPA tuning apply today; the in-place
  resize path is the concrete new option once you upgrade.
- **It fits either slot.** A 40-minute breakout with a live demo, or a tight 20-minute lightning talk.

---

## 12. Demo & Evidence

- **Kind** (Kubernetes v1.34.0, containerd 2.1.3): boosted Ready in **20.3 s** (mean of 3, σ 2.3) vs
  control **62.3 s** (σ 2.1) → **~3.1×**, `restartCount = 0`.
- **Python AI (spaCy NLP, FastAPI)**: **~1.7×** on kind (18.3 s vs 30.7 s) and **~1.8×** on OpenShift
  Local (20.0 s vs 36.3 s) — same spike, smaller gain, possibly because of the GIL.
- Boost policy: 500m → 2000m, release on `Ready=True`; the real JVM's
  `Runtime.availableProcessors()` reports `2` while boosted and `1` for control.
- **Scope:** validated on kind (single-node lab); not yet on a multi-node
  production Kubernetes cluster.
- **Measured** (benchmark): time-to-ready and the in-place CPU shrink with zero restarts.
  **Discussed, not measured:** CPU waste, HPA stabilization, Cluster Autoscaler churn, and the
  VPA/Quarkus comparison.

---

## 13. Speaker Bio

**Mohiadeen Ameerkhan** is a Principal Software Engineer at **Dell Technologies** (Round Rock, Texas)
with 14 years building backend and cloud platforms. He sets the technical direction for the
distributed job orchestration engine behind Dell OpenManage Enterprise: Go microservices on k3s,
coordinated through Kafka and backed by Valkey and PostgreSQL, running 10,000 concurrent jobs in
production. He has also built and operated Java services and Python AI workloads on Kubernetes. He
focuses on the parts that make platforms trustworthy: clean service boundaries, failure handling,
secrets management, and systems that are easy to operate at 3 a.m. He has spoken at Conf42 Cloud
Native 2026, STAI 2026, and AIC 2026.

- LinkedIn: https://www.linkedin.com/in/mohiadeen-ameer/
- GitHub: https://github.com/mohiadeen-ameer
- Google Scholar: https://scholar.google.com/citations?user=u-GiG08AAAAJ
- White paper: [Visualizing OpenManage Enterprise alerts and telemetry in Grafana through Kafka](https://dl.dell.com/content/manual4185069-visualizing-openmanage-enterprise-alerts-and-telemetry-in-grafana-through-kafka.pdf)

---

## 14. Keywords / Tags

`Kubernetes`, `In-Place Pod Vertical Scaling`, `pods/resize`, `startup CPU boost`,
`Spring Boot`, `JVM`, `ActiveProcessorCount`, `HPA`, `VPA`, `Quarkus`, `cost optimization`,
`CFS throttling`
