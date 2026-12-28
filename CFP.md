# Conf42 DevOps 2027: Session Details

## Title

**Zero-Waste Cold Starts on Kubernetes: When In-Place Pod Resize Actually Pays**

## Abstract

Java and Python services often need far more CPU while they start than while they serve traffic. Size a pod
for startup and that CPU sits idle for the rest of its life. Size it for steady state and every start is slow.
In-place pod resize offers a third way: start the pod large, then shrink it without a restart.

We built an admission webhook and controller that does this, and measured it on Amazon EKS with a Spring Boot
service and a Python AI (spaCy) service. The result was not what the pattern promises. When the node has spare
CPU, a higher CPU limit alone starts Java 2.7× faster and Python 2.0× faster, and the webhook adds nothing. On a
full node, reserving the startup CPU cuts Java's start by a further 42%. What you do next matters just as much:
pods capped after startup failed 41% of requests when traffic jumped, while pods that gave back only the
reservation failed none.

You will learn how to measure the CPU your startup really uses, when a higher limit is enough, when in-place
resize pays, and why you should give back the reservation but keep the limit.

## What attendees will learn

1. How CPU requests and limits each affect startup time.
2. How to measure the cores a service uses during startup, and set its limit from that.
3. When to add in-place resize, and when to skip it.
4. Why capping a pod after startup hurts autoscaling and Java response times.
5. The production risks: QoS class, scheduling, JVM sizing and a stuck boost.

## Audience and level

Intermediate. Platform engineers, SREs and developers who run Java or Python services on Kubernetes.

## Evidence and scope

Measured on Amazon EKS (Kubernetes 1.36, three `c7g.xlarge` test nodes, 320 runs), after 75 runs on a laptop. One
instance type, one region, demonstration workloads. See [RESULTS.md](RESULTS.md) and the
[paper](deliverables/zero-waste-cold-starts-paper.pdf).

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
