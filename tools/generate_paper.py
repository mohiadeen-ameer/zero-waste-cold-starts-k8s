#!/usr/bin/env python3
"""Generate the earlier draft (v1) of the technical paper (.docx).

The current paper is deliverables/zero-waste-cold-starts-paper.docx/.pdf and is edited directly.
"""
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ACCENT = RGBColor(0xCC, 0x00, 0x00)   # Red Hat red
DARK = RGBColor(0x1A, 0x1A, 0x1A)
GRAY = RGBColor(0x55, 0x55, 0x55)

doc = Document()

# Base styles
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(10.5)
normal.paragraph_format.space_after = Pt(6)

for hname, sz, color in [("Heading 1", 16, ACCENT), ("Heading 2", 13, DARK), ("Heading 3", 11.5, GRAY)]:
    st = doc.styles[hname]
    st.font.name = "Calibri"
    st.font.size = Pt(sz)
    st.font.color.rgb = color

def H(text, level=1):
    return doc.add_heading(text, level=level)

def P(text="", bold=False, italic=False, size=None, color=None):
    p = doc.add_paragraph()
    r = p.add_run(text)
    r.bold = bold
    r.italic = italic
    if size:
        r.font.size = Pt(size)
    if color:
        r.font.color.rgb = color
    return p

def B(text, level=0):
    style = "List Bullet" if level == 0 else "List Bullet 2"
    return doc.add_paragraph(text, style=style)

def rich(parts):
    """parts: list of (text, bold, italic)"""
    p = doc.add_paragraph()
    for text, bold, italic in parts:
        r = p.add_run(text)
        r.bold = bold
        r.italic = italic
    return p

def code(text):
    for line in text.split("\n"):
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.left_indent = Inches(0.2)
        r = p.add_run(line)
        r.font.name = "Consolas"
        r._element.rPr.rFonts.set(qn("w:cs"), "Consolas")
        r.font.size = Pt(8.5)
        r.font.color.rgb = RGBColor(0x20, 0x20, 0x20)
        shd = OxmlElement("w:shd")
        shd.set(qn("w:val"), "clear")
        shd.set(qn("w:fill"), "F4F4F4")
        p._p.get_or_add_pPr().append(shd)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)

def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Light Grid Accent 1"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr = t.rows[0].cells
    for i, h in enumerate(headers):
        hdr[i].text = ""
        r = hdr[i].paragraphs[0].add_run(h)
        r.bold = True
        r.font.size = Pt(9.5)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            r = cells[i].paragraphs[0].add_run(str(v))
            r.font.size = Pt(9)
    if widths:
        for i, w in enumerate(widths):
            for row in t.rows:
                row.cells[i].width = Inches(w)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t

# =========================================================================
# TITLE
# =========================================================================
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Zero-Waste Cold Starts on Kubernetes")
r.bold = True
r.font.size = Pt(26)
r.font.color.rgb = ACCENT

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Taming Java & AI Startup Spikes with In-Place Pod Vertical Scaling")
r.font.size = Pt(15)
r.font.color.rgb = DARK

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Technical Paper — Red Hat Summit 2027 CFP\n"
              "With a proof of concept, containerized and run on a local Kubernetes cluster")
r.italic = True
r.font.size = Pt(11)
r.font.color.rgb = GRAY

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Mohiadeen Ameerkhan  ·  Dell Technologies  ·  Principal Software Engineer  ·  Round Rock, Texas")
r.bold = True
r.font.size = Pt(11)
r.font.color.rgb = DARK

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("linkedin.com/in/mohiadeen-ameer  ·  github.com/mohiadeen-ameer")
r.font.size = Pt(9.5)
r.font.color.rgb = GRAY

doc.add_paragraph()

# =========================================================================
# ABSTRACT
# =========================================================================
H("Abstract", 1)
P("Enterprise workloads built on Spring Boot, .NET, Node.js, and Python AI frameworks share a "
  "costly operational trait: intense, short-lived CPU spikes during initialization followed by low "
  "steady-state utilization. On Kubernetes, platform teams are forced into a losing trade-off — "
  "over-provisioning pod CPU requests to survive startup peaks (leaving massive compute idle post-boot) "
  "or sizing for steady state (causing CFS throttling, slow readiness probes, and delayed HPA scale-outs).")
P("This paper shows how to eliminate startup over-provisioning on Kubernetes without pod evictions or "
  "node churn. Using Kubernetes In-Place Pod Vertical Scaling (the pods/resize subresource) and a "
  "startup-CPU-boost mutating admission webhook, a pod's CPU is dynamically inflated at creation and "
  "reverted to its steady-state baseline the moment its readiness probe passes — zero restarts, zero "
  "evictions. We describe the architecture, an independent implementation of the startup-CPU-boost "
  "pattern, and a benchmark in which a real "
  "Spring Boot workload started ~3x faster when boosted, then settled back to its original 500m limit "
  "without a single container restart.")

# =========================================================================
# 1. EXEC SUMMARY
# =========================================================================
H("1. Executive Summary", 1)
B("Problem: modern runtimes (Spring Boot/OpenJDK, .NET, Node.js, PyTorch) show bimodal CPU — a 3x–8x "
  "burst for 15–60 s at startup, then near-idle steady state.")
B("Cost of today's sizing: peak-sized pods idle ~75% of reserved vCPU; steady-state-sized pods are "
  "CFS-throttled during boot, slowing rolling updates and HPA scale-outs.")
B("Solution: a mutating admission webhook inflates CPU requests and limits before scheduling; a "
  "controller shrinks them back in place via pods/resize once the pod is Ready.")
B("Proof: on a local kind cluster (Kubernetes v1.34, InPlacePodVerticalScaling enabled), a real Spring "
  "Boot workload boosted from 500m to 2000m became Ready in 20.3 s (mean of 3) versus 62.3 s unboosted — "
  "a ~3x speedup — and was reverted to 500m (cpu.max = 50000/100000) with zero restarts.")

# =========================================================================
# 2. PROBLEM
# =========================================================================
H("2. The Cold-Start Dilemma", 1)
H("2.1 Bimodal CPU demand", 2)
P("Containerized enterprise workloads rarely consume CPU uniformly. Their demand is sharply bimodal:")
B("Java / Spring Boot (Red Hat build of OpenJDK): classpath scanning, bean wiring, JIT compilation "
  "and connection-pool warming consume 3x–8x steady-state CPU for 15–60 s.")
B("AI/ML inference microservices: importing heavy C-extensions (PyTorch, Transformers) and building "
  "model graphs spike CPU before the process blocks on GPU/I/O.")
B(".NET / Node.js services: JIT warm-up, module loading, and pool initialization show the same "
  "brief, sharp CPU spike.")

H("2.2 CFS quotas and throttling", 2)
P("Kubernetes enforces CPU limits with the Linux Completely Fair Scheduler (CFS). A pod's cgroup is "
  "assigned a quota and period (cpu.max on cgroup v2); when the container exceeds quota across a period, "
  "it is throttled until the next period. For a pod capped at 500m, four busy threads can only consume "
  "0.5 cores of wall-clock CPU, regardless of idle cores on the node.")

H("2.3 The sizing lose-lose", 2)
table(
    ["Sizing strategy", "Startup behavior", "Steady-state cost"],
    [
        ["Peak-sized (e.g., 2 cores)", "Boots fast, no throttle", "~75% of reserved vCPU idle after boot"],
        ["Steady-state-sized (e.g., 500m)", "Severely CFS-throttled; slow readiness; HPA lags", "Efficient at runtime"],
        ["In-place boost (this paper)", "Boots fast (boosted), then shrinks", "Idle vCPU reclaimed; no eviction"],
    ],
    widths=[2.3, 2.6, 2.1],
)
P("Sizing for the peak reserves dead compute across worker nodes. Sizing for steady state starves "
  "concurrent booting pods during rolling updates or Horizontal Pod Autoscaler (HPA) scale-out events. "
  "Neither is acceptable; the fix is to decouple boot-time CPU from runtime CPU.")

# =========================================================================
# 3. BACKGROUND
# =========================================================================
H("3. In-Place Pod Vertical Scaling", 1)
H("3.1 What it is", 2)
P("Kubernetes In-Place Pod Vertical Scaling (KEP-1287, \"In-place Update of Pod Resources\") lets CPU and "
  "memory requests/limits of a running pod be changed without recreating the pod or restarting its "
  "containers. The kubelet actuates the change through the container runtime's UpdateContainerResources "
  "CRI call, which updates the container's Linux cgroup quotas live.")

H("3.2 Feature gate and version history", 2)
table(
    ["Release", "Stage", "Notes"],
    [
        ["Kubernetes 1.27–1.32", "Alpha", "Feature gate InPlacePodVerticalScaling (opt-in)"],
        ["Kubernetes 1.33", "Beta (default on)", "Enabled by default; /resize subresource"],
        ["Kubernetes 1.35", "GA", "Stable"],
    ],
    widths=[1.6, 1.6, 3.8],
)
P("Kubernetes 1.33 ships the subresource default-on (beta); 1.35 promotes it to GA. On 1.27–1.32 the "
  "feature is alpha and must be enabled explicitly via the InPlacePodVerticalScaling feature gate.")

H("3.3 The pods/resize subresource", 2)
P("Resource changes are accepted only through the /resize subresource, which supports the Update and "
  "Patch verbs. Only the following fields may be modified:")
code('spec:\n  containers:\n  - name: app\n    resources:          # <- only .spec.containers[*].resources\n      requests:\n        cpu: "500m"\n      limits:\n        cpu: "500m"\n  # and .spec.initContainers[*].resources and .spec.resizePolicy')
P("Resize progress is surfaced through two pod conditions — PodResizePending (Deferred or Infeasible) "
  "and PodResizeInProgress — rather than pod restarts. Requests may be raised or lowered freely; limits "
  "may be raised freely and lowered subject to constraints; lowering memory limits below current usage "
  "carries OOM risk.")

H("3.4 Why this matters for cold starts", 2)
P("In-place resize is the enabling primitive for the startup-boost pattern: the webhook can present a "
  "large request to the scheduler (so the pod lands on a node with genuine spare CPU) while the "
  "controller can later shrink the request and limit without restarting the container or dropping "
  "connections.")

# =========================================================================
# 4. ARCHITECTURE
# =========================================================================
H("4. Solution Architecture", 1)
H("4.1 StartupCPUBoost custom resource", 2)
P("Platform engineers declare a boost policy targeted at workloads via labels:")
code('apiVersion: scaling.example.com/v1alpha1\nkind: StartupCPUBoost\nmetadata:\n  name: java-startup-boost\n  namespace: demo\nspec:\n  selector:\n    matchLabels:\n      boost: java-startup\n  resourcePolicy:\n    containerPolicies:\n    - containerName: app\n      cpu: { request: "2000m", limit: "2000m" }   # or percentageIncrease.value: 300\n  durationPolicy:\n    podCondition: { type: Ready, status: "True" }  # and/or fixedDuration')

H("4.2 Mutating admission webhook (pre-scheduling inflation)", 2)
P("The webhook intercepts Pod CREATE. When a pod's labels match a StartupCPUBoost in its namespace, the "
  "webhook emits a JSONPatch that inflates the matched containers' CPU requests and limits before the "
  "scheduler runs — so the pod is placed on a node with real spare CPU capacity. The original values are "
  "recorded in annotations for later revert.")

H("4.3 Controller (in-place shrink)", 2)
P("A reconcile loop watches pods that carry the boost annotations. Once the release condition is met — "
  "the pod's Ready condition becomes True (readiness probe passes) and/or a fixed duration elapses — the "
  "controller PATCHes the pods/resize subresource to restore the recorded baseline. The kubelet updates "
  "the cgroup quota live; the container never restarts and connections are not dropped.")

H("4.4 End-to-end flow", 2)
code('Deployment (500m/500m)\n      |  CREATE pod\n      v\nMutating webhook  -- inflate to 2000m/2000m --> kube-scheduler (sees 2000m, places pod)\n      |\n      v\nPod boots fast (classpath scan / JIT runs at 2 vCPU)\n      |  readinessProbe passes -> Ready=True\n      v\nController  -- PATCH pods/resize -> 500m/500m --> kubelet updates cgroup (cpu.max 50000/100000)\n      |\n      v\nSteady state: baseline CPU, 0 restarts, 0 evictions')

# =========================================================================
# 5. IMPLEMENTATION
# =========================================================================
H("5. Implementation", 1)
P("The controller is an independent Node.js implementation of the startup-CPU-boost pattern (also "
  "implemented by Google's kube-startup-cpu-boost). It is a single Node.js process with no third-party "
  "runtime dependencies that serves the HTTPS webhook and runs the reconcile loop. It talks to the API "
  "server with its ServiceAccount token and trusts the in-cluster CA via NODE_EXTRA_CA_CERTS.")
H("5.1 Webhook: JSONPatch and annotations", 2)
P("For each matched container the webhook replaces requests.cpu and limits.cpu and stores the original "
  "values plus the release policy in annotations:")
code('annotations:\n  scaling.example.com/boost-name: java-startup-boost\n  scaling.example.com/original-resources: \'{"app":{"request":"500m","limit":"500m"}}\'\n  scaling.example.com/release-policy: \'{"podCondition":{"type":"Ready","status":"True"}}\'\n  scaling.example.com/boosted: "true"')
P("The webhook fails open: if policy evaluation errors, the pod is admitted unmodified. The "
  "MutatingWebhookConfiguration scopes the webhook to CREATE on pods in non-system namespaces "
  "(namespaceSelector NotIn kube-system, kube-public, kube-node-lease, and the controller's own namespace).")

H("5.2 Controller: reconcile loop and resize", 2)
P("The controller streams the pod watch and also runs a periodic full resync. For a boosted pod whose "
  "release condition is met, it issues the in-place resize:")
code('PATCH /api/v1/namespaces/demo/pods/<name>/resize\nContent-Type: application/strategic-merge-patch+json\n\n{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"500m"}}}]}}')
P("It then marks the pod reverted via an annotation so subsequent reconciles are no-ops.")

H("5.3 RBAC (least privilege)", 2)
code('rules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get","list","watch","patch"]\n- apiGroups: [""]\n  resources: ["pods/resize"]\n  verbs: ["get","patch"]\n- apiGroups: ["scaling.example.com"]\n  resources: ["startupcpuboosts"]\n  verbs: ["get","list","watch"]')
P("The ClusterRole is bound to a ServiceAccount in the dedicated startup-cpu-boost-system namespace, "
  "running as a non-root container under the cluster's default Pod Security Standards; no privileged "
  "access, hostPath, or hostNetwork is required.")

# =========================================================================
# 6. RESULTS
# =========================================================================
H("6. Live Proof of Concept and Results", 1)
H("6.1 Environment", 2)
B("Cluster: kind v0.30.0, Kubernetes v1.34.0 (2 nodes, 10 vCPU each), containerd 2.1.3, InPlacePodVerticalScaling enabled.")
B("Controller: Node.js 22 (alpine), no third-party dependencies; TLS via self-signed CA + Secret.")
B("Workload: a real Spring Boot 3.3.5 (Java 21) + Spring Data JPA + H2 + Actuator service that seeds "
  "2,000,000 reference records and warms an in-memory index before becoming ready.")
B("Validated on kind (Kubernetes 1.34, containerd 2.1.3); multi-node production clusters are not yet "
  "tested.")

H("6.2 Method", 2)
P("Three deployments run the same image and seed count. springboot-boosted carries boost: java-startup and "
  "is inflated to 2000m; springboot-control stays at 500m; springboot-boosted-apc1 is boosted with "
  "-XX:ActiveProcessorCount=1 to measure the JVM trade-off. Each ran 3 times (one at a time to avoid CPU "
  "interference); startup time is creation-to-Ready.")

H("6.3 Results", 2)
table(
    ["Workload", "CPU during startup", "Time to Ready", "CPU after Ready", "Restarts"],
    [
        ["Boosted (webhook + resize)", "2000m (2 vCPU)", "20.3 s (σ 2.3)", "500m (cpu.max 50000/100000)", "0"],
        ["Control (steady-state sized)", "500m (0.5 vCPU)", "62.3 s (σ 2.1)", "500m", "0"],
        ["Burstable (500m req / 2000m lim, no webhook)", "2000m (2 vCPU)", "30.0 s (σ 5.6)", "2000m (no revert)", "0"],
        ["Speedup", "", "~3x", "", ""],
    ],
    widths=[2.3, 1.7, 1.3, 2.1, 1.0],
)
P("Times are the mean of 3 runs (full mean/median/min/max/σ in Appendix A). The boosted pod's cgroup "
  "quota was observed at cpu.max = 50000/100000 (i.e., 500m) after the release, with restartCount = 0 "
  "and the Ready condition held True throughout — confirming a true in-place resize with no eviction "
  "or restart.")
P("The limit does most of the work; the inflated request does the rest. A Burstable pod (500m request, "
  "2000m limit, no webhook) started in 30.0 s — 2.1x faster than control (62.3 s) but 1.5x slower than "
  "boosted (20.3 s). A high CPU limit alone gets most of the speedup. What the webhook adds is the "
  "inflated request (so the scheduler, HPA, and Cluster Autoscaler correctly account for the burst) "
  "plus the automatic revert to the steady-state limit once Ready.")
P("The same boost on a real Python AI service (FastAPI + spaCy, loading en_core_web_sm and warming "
  "20,000 documents) gives the same pattern — 18.3 s vs 30.7 s on kind, 20.0 s vs 36.3 s on OpenShift "
  "(~1.7–1.8x). A possible "
  "explanation is Python's GIL (nlp.pipe runs a single process by default): the boost mostly removes "
  "CFS throttling rather than parallelizing the work — a smaller but real speedup than the JVM's ~3x. "
  "This run does not isolate the GIL as the cause.")

H("6.4 What the JVM actually saw", 2)
P("The real JVM's Runtime.availableProcessors() — the value OpenJDK derives from the cgroup cpu.max "
  "quota to size GC/JIT/ForkJoin pools (ActiveProcessorCount) — reflected the boost:")
code('springboot-boosted    seed start: availableProcessors=2   # 2000m boost\nspringboot-control    seed start: availableProcessors=1   # 500m\nspringboot-boosted-apc1  seed start: availableProcessors=1  # -XX:ActiveProcessorCount=1')
P("This is the thread-pool bloat mechanism addressed in Section 7.2: pools sized from the boot-time "
  "quota do not shrink after an in-place CPU scale-down.")

# =========================================================================
# 7. GUARDRAILS
# =========================================================================
H("7. Enterprise Guardrails and Production Pitfalls", 1)
H("7.1 Pod Security Standards and RBAC", 2)
P("Deploy the controller in a dedicated namespace (startup-cpu-boost-system) as a non-root container. "
  "Grant a ClusterRole strictly scoped to pods, pods/resize, and startupcpuboosts — nothing else. The "
  "webhook ServiceAccount needs no pod-exec or secret-read privileges.")

H("7.2 JVM thread-pool bloat and the ActiveProcessorCount trade-off", 2)
P("OpenJDK reads the cgroup CPU quota at startup to size GC/JIT/ForkJoin pools (ActiveProcessorCount). "
  "Since JDK-8281181 the JVM derives this from cpu.max (limits), not cpu.shares (requests). If a JVM "
  "boots with 2 vCPU and later shrinks to 0.5 vCPU, the oversized thread pools do not shrink in place — "
  "causing context-switching overhead at steady state.")
B("The fix has a trade-off: -XX:ActiveProcessorCount=<steady-state-cores> caps the JVM's parallelism "
  "during the boost as well as at steady state. In our Spring Boot benchmark it slowed boot (34.3 s vs "
  "20.3 s), because even largely single-threaded seeding needs a second core for GC/JIT. Measure both "
  "before applying; keep the boost delta modest (1–2 cores) as a lighter alternative.")
B("Always keep CPU limits intact for JVM workloads: removing limits (or booting without them) makes the "
  "JVM assume the node's total cores.")

H("7.3 HPA false scale-out protection", 2)
P("Boosted pods consume high CPU during initialization, which can look like load to the Horizontal Pod "
  "Autoscaler and trigger cascading scale-outs. Configure behavior.scaleUp.stabilizationWindowSeconds "
  "(or readiness-gated metrics) so transient boot bursts do not inflate replica counts.")

H("7.4 Memory limits cannot safely shrink", 2)
P("This pattern boosts CPU only. Lowering a container's memory limit below its current usage triggers an "
  "OOM kill, so memory requests and limits stay at their steady-state values throughout.")

H("7.5 Cluster Autoscaler interaction", 2)
P("Boosting requests makes a pod temporarily \"heavy\", which can spur the Cluster Autoscaler to provision "
  "a node that becomes idle after the shrink — and later re-evict the pod, creating a loop. This pattern "
  "is safest on static node pools, clusters with deliberate headroom, or where scale-down is conservative. "
  "Documenting this trade-off is essential before rollout.")

H("7.6 Webhook failure policy", 2)
P("failurePolicy: Fail guarantees every eligible pod is boosted but makes pod creation unavailable if the "
  "controller is down; failurePolicy: Ignore preserves availability but silently skips boosts. Most "
  "platforms choose Fail for a scoped namespaceSelector and a highly-available controller, or Ignore "
  "during rollout.")

# =========================================================================
# 8. DECISION MATRIX
# =========================================================================
H("8. Choosing the Right Strategy", 1)
table(
    ["Strategy", "Best for", "Mechanism", "Disruption"],
    [
        ["Startup CPU boost (this paper)", "Existing Spring Boot/.NET/Node apps; zero-eviction resize", "Mutating webhook + pods/resize", "None (in-place)"],
        ["VPA", "Long-term right-sizing over days/weeks", "Recommender + updater (recreate or in-place)", "None to pod recreate"],
        ["Quarkus / build-time init", "Greenfield/modernized Java; eliminate startup work", "Shift init to build time; native image", "None (application change)"],
    ],
    widths=[2.0, 2.6, 2.6, 1.4],
)
P("Kube-style startup boost is the only option that both preserves existing application binaries and "
  "resizes a pod in place with zero eviction. VPA targets the wrong time scale (30-second spikes vs "
  "multi-day trends), and Quarkus requires code/architecture changes that are not always feasible. "
  "Note: Google's managed VPA on GKE now ships a native startupBoost option; VPA does not, "
  "so this pattern is the equivalent on Kubernetes.")

# =========================================================================
# 9-11
# =========================================================================
H("9. Limitations and Future Work", 1)
B("Results are for one Spring Boot workload on kind; multi-node production Kubernetes "
  "is not yet tested.")
B("One pod per variant, run in isolation; no concurrent scale-out test and no post-shrink latency "
  "measurement. Time-to-ready is sampled at 1 s (readiness probe period).")
B("If the controller is down when a pod becomes Ready, the pod keeps its boosted CPU until the controller "
  "recovers.")
B("CPU-only boost in this POC; memory resize and per-resource ResizePolicy are left to the platform.")
B("Single-replica controller without leader election; production should run HA with leader election.")
B("Duplicate-release guard is in-memory; a production controller would re-read the pod or use optimistic "
  "concurrency to avoid redundant no-op resizes.")
B("Future: Prometheus metrics (boost_containers_active), boost-on-container-restart, percentage-based "
  "policies, and integration with VPA for the steady-state baseline.")

H("10. Conclusion", 1)
P("Startup over-provisioning is fixable today with primitives already in your cluster. By combining "
  "Kubernetes In-Place Pod Vertical Scaling with a mutating admission webhook and a resize controller, "
  "Kubernetes platform teams can give Java, .NET, and AI workloads the CPU they need to boot, then reclaim "
  "it once they become ready. The benchmark shows a ~3x faster cold start on a real Spring Boot workload "
  "with no pod restarts or evictions, and the pattern composes cleanly with Kubernetes RBAC, RBAC, and HPA. "
  "For workloads that cannot adopt Quarkus and for which VPA is too slow to react, in-place startup CPU "
  "boost is the option that needs no rewrite and no pod replacement.")

H("11. References", 1)
refs = [
    "Kubernetes — Resize CPU and Memory Resources assigned to Pods: https://kubernetes.io/docs/tasks/configure-pod-container/resize-pod-resources/",
    "Kubernetes KEP-1287 — In-place Update of Pod Resources: https://github.com/kubernetes/enhancements/tree/master/keps/sig-node/1287-in-place-update-pod-resources",
    "Kubernetes feature gate — InPlacePodVerticalScaling: https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates/",
    "Kubernetes documentation — Resize a Pod's CPU and Memory Resources: https://kubernetes.io/docs/tasks/configure-pod-container/resize-container-resources/",
    "Google — kube-startup-cpu-boost (prior art / side effects): https://github.com/google/kube-startup-cpu-boost",
    "OpenJDK — JDK-8281181 (processor count from cgroup quota): https://bugs.openjdk.org/browse/JDK-8281181",
    "Kubernetes — Horizontal Pod Autoscaling (stabilization windows): https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/",
    "Quarkus — build-time initialization: https://quarkus.io/",
]
for r_ in refs:
    p = doc.add_paragraph(style="List Number")
    run = p.add_run(r_)
    run.font.size = Pt(9)

# =========================================================================
# APPENDIX
# =========================================================================
H("Appendix A — Reproducing the Benchmark", 1)
code("""# 1. cluster (K8s >=1.33 — pods/resize subresource)
kind create cluster --name coldstarts --config kind-config.yaml

# 2. build + load images
docker build -t startup-cpu-boost:local controller
docker build -t springboot-demo:v1 springboot-demo
kind load docker-image startup-cpu-boost:local --name coldstarts
kind load docker-image springboot-demo:v1 --name coldstarts

# 3. deploy CRD + RBAC + controller + TLS + webhook
kubectl apply -f deploy/crd.yaml
kubectl apply -f deploy/rbac.yaml
kubectl apply -f deploy/controller.yaml
bash deploy/cert-gen.sh
kubectl apply -f deploy/webhook.yaml

# 4. boost policy + demo workloads
kubectl create namespace demo
kubectl apply -f deploy/demo/boost-policy.yaml
kubectl apply -f deploy/demo/springboot-boosted.yaml
kubectl apply -f deploy/demo/springboot-control.yaml

# 5. benchmark (3 runs each, one at a time)
python3 tools/benchmark.py springboot-boosted 3
python3 tools/benchmark.py springboot-control 3
python3 tools/benchmark.py springboot-boosted-apc1 3

# 6. observe: controller logs show BOOST then RELEASE
kubectl -n startup-cpu-boost-system logs -f deploy/startup-cpu-boost
kubectl -n demo logs deploy/springboot-boosted""")

doc.save("deliverables/zero-waste-cold-starts-paper-v1.docx")
print("saved deliverables/zero-waste-cold-starts-paper-v1.docx")
