# Conf42 DevOps 2027: Session Details

## Title

**Zero-Waste Cold Starts on Kubernetes: When In-Place Pod Resize Actually Pays**

## Abstract

Java and Python services often need far more CPU while they start than while they serve traffic. Size a pod
for startup and that CPU sits idle for the rest of its life. Size it for steady state and every start is slow.
In-place pod resize offers a third way: start the pod large, then shrink it without a restart.

We built an admission webhook and controller that does this, and measured it in 75 runs on a Spring Boot
service and a Python AI (spaCy) service. The result was not what the pattern promises. On an idle node, a
higher CPU limit alone starts Java 3.4× faster and Python 2.1× faster, and the webhook adds nothing. On a busy
node, the webhook's larger CPU request starts them 1.9× and 1.7× faster than the limit alone.

You will learn how to measure the CPU your startup really uses, when a higher limit is enough, when in-place
resize pays, and what can go wrong in production.

## What attendees will learn

1. How CPU requests and limits each affect startup time.
2. How to measure the cores a service uses during startup, and set its limit from that.
3. When to add in-place resize, and when to skip it.
4. The production risks: QoS class, scheduling, autoscaling, JVM sizing and a stuck boost.

## Audience and level

Intermediate. Platform engineers, SREs and developers who run Java or Python services on Kubernetes.

## Evidence and scope

Measured on kind (Kubernetes 1.34) on one laptop, not a production cluster. See [RESULTS.md](RESULTS.md) and
the [paper](deliverables/zero-waste-cold-starts-paper.pdf).

## Speaker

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
