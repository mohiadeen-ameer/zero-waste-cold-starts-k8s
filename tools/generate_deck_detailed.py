#!/usr/bin/env python3
"""Generate the detailed 16-slide deck (10x5.625in, diagram-driven, Google-Slides style)."""
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.oxml.ns import qn

# ---- palette (Red Hat theme, sample's clean card style) ----
RED = RGBColor(0xCC, 0x00, 0x00)
DARK = RGBColor(0x1A, 0x1A, 0x1A)
GRAY = RGBColor(0x5A, 0x5A, 0x5A)
LIGHT = RGBColor(0xF4, 0xF4, 0xF4)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
BLUE = RGBColor(0x1F, 0x4E, 0x79)
GREEN = RGBColor(0x2E, 0x7D, 0x32)
ORANGE = RGBColor(0xEE, 0x68, 0x30)
BORDER = RGBColor(0xD9, 0xD9, 0xD9)
RED_BG = RGBColor(0xFB, 0xE9, 0xE9)
BLUE_BG = RGBColor(0xE8, 0xEE, 0xF7)
GREEN_BG = RGBColor(0xE6, 0xF2, 0xE6)
ORANGE_BG = RGBColor(0xFD, 0xEC, 0xE0)

prs = Presentation()
prs.slide_width = Inches(10)
prs.slide_height = Inches(5.625)
BLANK = prs.slide_layouts[6]

def slide():
    return prs.slides.add_slide(BLANK)

def title(s, text, sub=None):
    tb = s.shapes.add_textbox(Inches(0.3), Inches(0.06), Inches(8.7), Inches(0.66))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    r = p.add_run(); r.text = text
    r.font.size = Pt(20); r.font.bold = True; r.font.color.rgb = DARK
    if sub:
        p2 = tf.add_paragraph()
        r2 = p2.add_run(); r2.text = sub
        r2.font.size = Pt(11); r2.font.color.rgb = GRAY

def card(s, x, y, w, h, text, fill=WHITE, tc=DARK, size=10.5, bold=False,
         align=PP_ALIGN.CENTER, line=BORDER, anchor=MSO_ANCHOR.MIDDLE):
    shp = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid(); shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line; shp.line.width = Pt(0.75)
    shp.shadow.inherit = False
    tf = shp.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = Pt(5); tf.margin_right = Pt(5); tf.margin_top = Pt(3); tf.margin_bottom = Pt(3)
    lines = text.split("\n")
    for i, ln_ in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        r = p.add_run(); r.text = ln_
        r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = tc
    return shp

def rect(s, x, y, w, h, fill, line=None):
    shp = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid(); shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
    shp.shadow.inherit = False
    return shp

def arrow(s, x1, y1, x2, y2, color=DARK, w=1.75):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = color; c.line.width = Pt(w)
    ln = c.line._get_or_add_ln()
    tail = ln.makeelement(qn('a:tailEnd'), {'type': 'triangle', 'w': 'med', 'len': 'med'})
    ln.append(tail)
    return c

def line(s, x1, y1, x2, y2, color=DARK, w=1.0):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = color; c.line.width = Pt(w)
    return c

def bullets(s, x, y, w, h, items, size=11, gap=6, color=DARK):
    tb = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True
    first = True
    for it in items:
        if isinstance(it, tuple):
            lead, rest = it[0], it[1]
        else:
            lead, rest = None, it
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        p.space_after = Pt(gap)
        if lead:
            r = p.add_run(); r.text = "▪ " + lead
            r.font.bold = True; r.font.size = Pt(size); r.font.color.rgb = color
            r2 = p.add_run(); r2.text = rest
            r2.font.size = Pt(size); r2.font.color.rgb = color
        else:
            r = p.add_run(); r.text = "▪ " + rest
            r.font.size = Pt(size); r.font.color.rgb = color
    return tb

def notes(s, t):
    s.notes_slide.notes_text_frame.text = t

# ========================================================================
# SLIDE 1 — TITLE
# ========================================================================
s = slide()
rect(s, 0, 0, 10, 5.625, DARK)
rect(s, 0, 0, 0.18, 5.625, RED)
tb = s.shapes.add_textbox(Inches(0.7), Inches(1.55), Inches(8.8), Inches(2.0))
tf = tb.text_frame; tf.word_wrap = True
p = tf.paragraphs[0]; r = p.add_run(); r.text = "Zero-Waste Cold Starts on Kubernetes"
r.font.size = Pt(34); r.font.bold = True; r.font.color.rgb = WHITE
p = tf.add_paragraph(); r = p.add_run()
r.text = "Taming Java & AI Startup Spikes with In-Place Pod Vertical Scaling"
r.font.size = Pt(17); r.font.color.rgb = RGBColor(0xE0, 0xE0, 0xE0)
tb = s.shapes.add_textbox(Inches(0.7), Inches(4.35), Inches(8.8), Inches(1.0))
tf = tb.text_frame
for i, line_ in enumerate(["Red Hat Summit 2027  ·  Breakout Session",
                           "Mohiadeen Ameerkhan  ·  Dell Technologies  ·  Principal Software Engineer",
                           "Round Rock, Texas",
                           "linkedin.com/in/mohiadeen-ameer  ·  github.com/mohiadeen-ameer"]):
    p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
    r = p.add_run(); r.text = line_
    r.font.size = Pt(13); r.font.color.rgb = RGBColor(0xB8, 0xB8, 0xB8)
notes(s, "Hook: the resource dilemma every Java/AI platform team knows.")

# ========================================================================
# SLIDE 2 — STARTUP CHALLENGES (bimodal)
# ========================================================================
s = slide()
title(s, "Startup Challenges", "A brief, sharp CPU spike, then near-idle for hours")
bullets(s, 0.45, 1.15, 4.6, 4.0, [
    ("JVM (Red Hat build of OpenJDK):", " classpath scan, bean wiring, JIT = 3–8× steady-state CPU for 15–60 s."),
    ("AI inference:", " importing PyTorch/Transformers & building model graphs spikes CPU before GPU/I/O wait."),
    (".NET / Node.js:", " JIT warm-up + module loading show the same pattern."),
    ("Result:", " pods sized for the spike waste ~75% of their vCPU after boot."),
], size=11, gap=9)
chart = CategoryChartData()
chart.categories = ["Startup\n(~30 s)", "Steady state\n(next 24 h)"]
chart.add_series("vCPU", (3.5, 0.3))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(5.35), Inches(1.25), Inches(4.25), Inches(3.6), chart)
gf.chart.has_legend = False
ser = gf.chart.plots[0].series[0]
ser.format.fill.solid(); ser.format.fill.fore_color.rgb = RED
gf.chart.value_axis.maximum_scale = 4
gf.chart.value_axis.has_major_gridlines = True
card(s, 5.35, 4.95, 4.25, 0.4, "Illustrative: 3.5 cores for 30 s, then 0.3 cores", fill=RED_BG, tc=RED, size=10, bold=True)
notes(s, "Illustrative Spring Boot pod spiking to 3.5 cores for 30s, then 0.3 cores all day.")

# ========================================================================
# SLIDE 3 — LOSE-LOSE
# ========================================================================
s = slide()
title(s, "Challenges in Resource Allocation", "Sizing for the peak vs. the steady state — both lose")
card(s, 0.45, 1.35, 2.85, 3.3,
     "Peak Sizing\n\nRequests 2–4 cores to survive boot\n\n~75% of reserved vCPU sits idle post-boot",
     fill=ORANGE_BG, tc=DARK, size=10.5, bold=False)
card(s, 0.45, 1.05, 2.85, 0.3, "Option A — too expensive", fill=ORANGE, tc=WHITE, size=10, bold=True)
card(s, 3.65, 1.35, 2.85, 3.3,
     "Steady-State Sizing\n\nPod capped at 500m\n\nCFS-throttled boot · slow probes · late HPA",
     fill=BLUE_BG, tc=DARK, size=10.5)
card(s, 3.65, 1.05, 2.85, 0.3, "Option B — too slow", fill=BLUE, tc=WHITE, size=10, bold=True)
card(s, 6.85, 1.35, 2.85, 3.3,
     "In-Place Boost\n\nBoot at 2 vCPU, then shrink to 500m\n\nFast boot + idle vCPU reclaimed",
     fill=GREEN_BG, tc=DARK, size=10.5)
card(s, 6.85, 1.05, 2.85, 0.3, "Option C — the fix", fill=GREEN, tc=WHITE, size=10, bold=True)
card(s, 0.45, 4.85, 9.25, 0.45,
     "Decouple boot-time CPU from runtime CPU — inflate before scheduling, shrink on Ready",
     fill=LIGHT, tc=DARK, size=11, bold=True)
notes(s, "Peak = waste, steady-state = throttle; the fix decouples boot CPU from runtime CPU.")

# ========================================================================
# SLIDE 4 — WHY EXISTING TOOLS FALL SHORT (table)
# ========================================================================
s = slide()
title(s, "Why Existing Tools Fall Short", "None of them target the 30-second startup spike")
rows = [
    ("Strategy", "Startup", "Steady-state waste", "Disruption"),
    ("Static peak sizing", "Fast", "High (~75% idle)", "None"),
    ("Static steady-state sizing", "Throttled", "Low", "None"),
    ("VPA", "Slow to react", "Medium (days/weeks)", "Recreate / in-place"),
    ("Node consolidation (Karpenter)", "Fast-ish", "Low", "Evictions + re-warm"),
    ("Startup CPU boost (this talk)", "Fast (~3×)", "Low", "None (in-place resize)"),
]
tbl_shape = s.shapes.add_table(len(rows), 4, Inches(0.4), Inches(1.2), Inches(9.2), Inches(3.9))
tbl = tbl_shape.table
for i, row in enumerate(rows):
    for j, val in enumerate(row):
        c = tbl.cell(i, j)
        c.text = val
        for p in c.text_frame.paragraphs:
            for r in p.runs:
                r.font.size = Pt(11 if i else 11.5)
                if i == 0 or (i == len(rows)-1):
                    r.font.bold = True
                if i == len(rows)-1:
                    r.font.color.rgb = GREEN
notes(s, "VPA is for trends, consolidation evicts; only in-place resize is zero-disruption at boot scale.")

# ========================================================================
# SLIDE 5 — IN-PLACE POD VERTICAL SCALING (enabler)
# ========================================================================
s = slide()
title(s, "In-Place Pod Vertical Scaling", "pods/resize updates Linux cgroups live — no restart")
cards = [
    ("pods/resize", "PATCH/PUT only\nspec.containers[*].resources", BLUE_BG, BLUE),
    ("kubelet", "admits the resize\n(Deferred / Infeasible)", LIGHT, DARK),
    ("CRI", "UpdateContainerResources\n→ runc / cgroup", LIGHT, DARK),
    ("cgroup", "cpu.max updated live\n(e.g. 50000/100000)", GREEN_BG, GREEN),
]
x = 0.4
for h, d, bg, fg in cards:
    card(s, x, 1.7, 2.15, 1.5, f"{h}\n\n{d}", fill=bg, tc=fg, size=9.5)
    if x < 6.8:
        arrow(s, x + 2.15, 2.45, x + 2.55, 2.45, color=DARK)
    x += 2.4
bullets(s, 0.4, 3.7, 9.2, 1.7, [
    ("History:", " alpha 1.27–1.32 → beta (default-on) 1.33 → GA 1.35.", 0),
    ("Requires:", " Kubernetes 1.33+ for the /resize subresource.", 0),
    ("Progress:", " tracked by PodResizePending / PodResizeInProgress conditions — not restarts.", 0),
], size=11, gap=6)
notes(s, "The /resize subresource accepts only container resources; the kubelet actuates via CRI into cgroups.")

# ========================================================================
# SLIDE 6 — SOLUTION ARCHITECTURE
# ========================================================================
s = slide()
title(s, "Solution Architecture", "Mutating webhook inflates, controller shrinks in place")
steps = [
    ("1 · Baseline", "Deployment\n500m/500m", LIGHT, DARK),
    ("2 · Policy", "CR: selector\n+ 2000m + Ready", RED_BG, RED),
    ("3 · Webhook", "inflate CPU\nbefore schedule", BLUE_BG, BLUE),
    ("4 · Schedule", "node with\nspare CPU", LIGHT, DARK),
    ("5 · Boot", "fast start\n@ 2 vCPU", GREEN_BG, GREEN),
    ("6 · Shrink", "Ready → resize\n→ 500m", GREEN_BG, GREEN),
]
x = 0.30
for i, (h, d, bg, fg) in enumerate(steps):
    card(s, x, 1.6, 1.32, 1.55, f"{h}\n\n{d}", fill=bg, tc=fg, size=8.5)
    if i < len(steps) - 1:
        arrow(s, x + 1.32, 2.37, x + 1.59, 2.37, color=DARK)
    x += 1.59
card(s, 0.35, 3.6, 9.3, 1.6,
     "Zero restarts · zero evictions · reclaimed vCPUs return to the node's schedulable pool\n\n"
     "Boost policy is declarative: selector → target CPU (fixed or +%) → release (Ready and/or duration)",
     fill=LIGHT, tc=DARK, size=11, bold=False)
notes(s, "Six-step flow from baseline manifest to in-place shrink.")

# ========================================================================
# SLIDE 7 — LABEL-DRIVEN STARTUP BOOST (webhook)
# ========================================================================
s = slide()
title(s, "Label-Driven Startup Boost", "One label → automatic pre-flight resource inflation")
# left: workload
card(s, 0.4, 1.5, 2.0, 2.0, "Workload Pod\n\nlabels:\n  boost: java-startup\n\nrequest 500m / limit 500m", fill=WHITE, tc=DARK, size=9)
arrow(s, 2.4, 2.5, 3.0, 2.5)
card(s, 3.0, 1.5, 2.4, 2.0, "Mutating Webhook\n\n· match StartupCPUBoost\n· inflate to 2000m\n· save originals in annotations", fill=BLUE_BG, tc=BLUE, size=9)
arrow(s, 5.4, 2.5, 6.0, 2.5)
card(s, 6.0, 1.5, 2.0, 2.0, "Scheduler\n\nsees 2000m request →\nplaces on node with\nspare CPU", fill=LIGHT, tc=DARK, size=9)
# annotation snippet
card(s, 0.4, 3.9, 9.2, 1.35,
     "annotations written by the webhook (used later to revert):\n"
     '  scaling.example.com/original-resources: {"app":{"request":"500m","limit":"500m"}}\n'
     '  scaling.example.com/release-policy: {"podCondition":{"type":"Ready","status":"True"}}',
     fill=RGBColor(0x2B, 0x2B, 0x2B), tc=RGBColor(0xD8, 0xE7, 0xFF), size=9, align=PP_ALIGN.LEFT)
notes(s, "Webhook inflates CPU before scheduling and records originals for the revert.")

# ========================================================================
# SLIDE 8 — SAFE RESOURCE RELEASE (controller)
# ========================================================================
s = slide()
title(s, "Safe Resource Release", "Shrink only after the pod is Ready — never during boot")
cards = [
    ("Pod Ready", "readinessProbe\npasses (Ready=True)", GREEN_BG, GREEN),
    ("Controller", "watches pods ·\nrelease condition met", BLUE_BG, BLUE),
    ("pods/resize", "PATCH strategic-merge\n→ 500m / 500m", LIGHT, DARK),
    ("Kubelet", "cgroup cpu.max =\n50000/100000", GREEN_BG, GREEN),
]
x = 0.4
for h, d, bg, fg in cards:
    card(s, x, 1.7, 2.15, 1.5, f"{h}\n\n{d}", fill=bg, tc=fg, size=9.5)
    if x < 6.8:
        arrow(s, x + 2.15, 2.45, x + 2.55, 2.45)
    x += 2.4
bullets(s, 0.4, 3.6, 9.2, 1.6, [
    ("No restart, no eviction:", " the container never restarts; connections and state survive.", 0),
    ("Idempotent & guarded:", " a 'reverted' annotation + in-memory lock prevent duplicate no-op resizes.", 0),
    ("Memory stays put:", " CPU-only boost; memory limits are never shrunk (OOM risk).", 0),
], size=11, gap=6)
notes(s, "Release is triggered by Ready, actuated in place, with zero disruption.")

# ========================================================================
# SLIDE 9 — TWO-PHASE LIFECYCLE
# ========================================================================
s = slide()
title(s, "Two Main Phases", "Startup phase (boost), then post-ready phase (shrink)")
# phase labels (vertical)
card(s, 0.3, 1.2, 0.35, 2.0, "Start-Up\nPhase", fill=RED, tc=WHITE, size=10, bold=True)
card(s, 0.3, 3.4, 0.35, 2.0, "Post-Ready\nPhase", fill=GREEN, tc=WHITE, size=10, bold=True)
# start-up phase band
card(s, 0.85, 1.2, 3.3, 1.7, "Boot @ 2 vCPU (2000m)\nclasspath scan · JIT · model build", fill=RED_BG, tc=DARK, size=10)
arrow(s, 4.15, 2.05, 4.55, 2.05)
card(s, 4.55, 1.2, 3.3, 1.7, "ReadinessProbe passes\n→ pod Ready=True", fill=BLUE_BG, tc=BLUE, size=10)
arrow(s, 7.85, 2.05, 8.25, 2.05)
card(s, 8.25, 1.2, 1.3, 1.7, "~3×\nfaster", fill=GREEN, tc=WHITE, size=12, bold=True)
# post-ready phase band
card(s, 0.85, 3.4, 3.3, 1.7, "Controller shrinks to 500m\ncpu.max = 50000/100000", fill=GREEN_BG, tc=DARK, size=10)
arrow(s, 4.15, 4.25, 4.55, 4.25)
card(s, 4.55, 3.4, 3.3, 1.7, "Runtime sees 1 vCPU\n(JVM ActiveProcessorCount → 1)", fill=BLUE_BG, tc=BLUE, size=10)
arrow(s, 7.85, 4.25, 8.25, 4.25)
card(s, 8.25, 3.4, 1.3, 1.7, "0\nrestarts", fill=GREEN, tc=WHITE, size=12, bold=True)
notes(s, "Two phases: boot-time inflation, then post-ready shrink — the core lifecycle.")

# ========================================================================
# SLIDE 10 — LIVE DEMO END-TO-END (sequence)
# ========================================================================
s = slide()
title(s, "Live Demo — End-to-End", "real Spring Boot workload · kind · Kubernetes v1.34 · containerd")
seq = [
    ("CREATE", "Deployment (500m/500m, boost=java-startup)", LIGHT, DARK),
    ("WEBHOOK", "inflate → 2000m/2000m + annotations", BLUE_BG, BLUE),
    ("SCHEDULE", "node with spare CPU", LIGHT, DARK),
    ("BOOT", "fast start @ 2 vCPU", GREEN_BG, GREEN),
    ("READY", "readinessProbe passes", BLUE_BG, BLUE),
    ("SHRINK", "pods/resize → 500m, 0 restarts", GREEN_BG, GREEN),
]
y = 1.15
for h, d, bg, fg in seq:
    card(s, 0.4, y, 1.35, 0.55, h, fill=fg, tc=WHITE, size=9.5, bold=True)
    card(s, 1.85, y, 6.5, 0.55, d, fill=bg, tc=fg, size=10, align=PP_ALIGN.LEFT)
    if y < 4.2:
        arrow(s, 1.08, y + 0.55, 1.08, y + 0.75)
    y += 0.72
card(s, 8.55, 1.15, 1.05, 3.8, "Boosted\nReady\nin 20.3 s\n\nControl\nReady\nin 62.3 s", fill=GREEN_BG, tc=GREEN, size=9.5)
notes(s, "Real Spring Boot run (mean of 3): boosted 20.3s vs control 62.3s.")

# ========================================================================
# SLIDE 11 — BENCHMARK RESULTS
# ========================================================================
s = slide()
title(s, "Benchmark Results", "Same workload, same 500m baseline — only the boost label differs")
chart = CategoryChartData()
chart.categories = ["Boosted\n(500m→2000m→500m)", "Control\n(500m)"]
chart.add_series("Java (Spring Boot)", (20.3, 62.3))
chart.add_series("AI (spaCy NLP)", (18.3, 30.7))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.4), Inches(1.2), Inches(4.9), Inches(3.7), chart)
gf.chart.has_legend = True
ser = gf.chart.plots[0].series[0]
ser.format.fill.solid(); ser.format.fill.fore_color.rgb = GREEN
ser2 = gf.chart.plots[0].series[1]
ser2.format.fill.solid(); ser2.format.fill.fore_color.rgb = RGBColor(0x44, 0x72, 0xC4)
card(s, 0.4, 5.0, 4.9, 0.4, "~3.1× (Java) · ~1.7× (Python AI)", fill=GREEN_BG, tc=GREEN, size=11, bold=True)
rows = [
    ("Metric", "Boosted", "Control"),
    ("CPU during startup", "2000m", "500m"),
    ("Time to Ready", "20.3 s", "62.3 s"),
    ("CPU after Ready", "500m", "500m"),
    ("Restarts", "0", "0"),
]
tbl = s.shapes.add_table(5, 3, Inches(5.6), Inches(1.2), Inches(4.0), Inches(3.0)).table
for i, row in enumerate(rows):
    for j, v in enumerate(row):
        c = tbl.cell(i, j); c.text = v
        for p in c.text_frame.paragraphs:
            for r in p.runs:
                r.font.size = Pt(11)
                if i == 0: r.font.bold = True
card(s, 5.6, 4.5, 4.0, 0.9, "cpu.max after shrink: 50000/100000\nrestartCount = 0  ·  Ready held True", fill=LIGHT, tc=DARK, size=9.5)
notes(s, "Spring Boot: 20.3s vs 62.3s (~3.1x). spaCy NLP: 18.3s vs 30.7s (~1.7x) on kind, 20.0s vs 36.3s (~1.8x) on OpenShift. Zero restarts.")

# ========================================================================
# SLIDE 12 — JVM THREAD BLOAT
# ========================================================================
s = slide()
title(s, "Production Gotcha #1: JVM Thread Bloat", "The JVM sizes GC/JIT/ForkJoin pools from the boot-time quota")
cards = [
    ("OpenJDK reads cgroup", "cpu.max at startup →\nActiveProcessorCount", BLUE_BG, BLUE),
    ("Boot at 2 vCPU", "pools sized for 2\n(GC / JIT / ForkJoin)", RED_BG, RED),
    ("Shrink to 0.5 vCPU", "pools do NOT shrink\n→ context-switching", ORANGE_BG, ORANGE),
    ("Fix — measured", "-XX:ActiveProcessorCount=1\n→ no startup penalty here", GREEN_BG, GREEN),
]
x = 0.4
for h, d, bg, fg in cards:
    card(s, x, 1.7, 2.2, 1.7, f"{h}\n\n{d}", fill=bg, tc=fg, size=9.5)
    if x < 6.8:
        arrow(s, x + 2.2, 2.55, x + 2.6, 2.55, color=ORANGE)
    x += 2.4
bullets(s, 0.4, 3.8, 9.2, 1.5, [
    ("Trade-off:", " ActiveProcessorCount=1 caps JIT/GC parallelism during boost too — here it didn't hurt (34.3 s vs 20.3 s); measure for JIT-heavy apps.", 0),
    ("JDK-8281181:", " the JVM derives processor count from CPU limits (quota), not requests.", 0),
], size=11, gap=6)
notes(s, "Boot-time quota sizing + shrink = thread bloat; the ActiveProcessorCount fix has a measured trade-off.")

# ========================================================================
# SLIDE 13 — HPA + MEMORY + AUTOSCALER
# ========================================================================
s = slide()
title(s, "Production Gotcha #2: HPA, Memory & Autoscaler")
card(s, 0.4, 1.5, 3.0, 3.1,
     "HPA false scale-out\n\nBoot CPU looks like load\n→ cascading scale-out\n\nFix: behavior.scaleUp.\nstabilizationWindowSeconds",
     fill=BLUE_BG, tc=DARK, size=10)
card(s, 3.55, 1.5, 3.0, 3.1,
     "Memory can't shrink\n\nLower limit below usage\n→ OOM kill\n\nRule: boost CPU only;\nkeep memory steady",
     fill=ORANGE_BG, tc=DARK, size=10)
card(s, 6.7, 1.5, 3.0, 3.1,
     "Cluster Autoscaler\n\nBoosted request → new node;\nshrink → idle node\n\nPrefer static pools /\nheadroom",
     fill=RED_BG, tc=DARK, size=10)
card(s, 0.4, 4.85, 9.3, 0.45,
     "Scope the webhook (namespaceSelector) and pick failurePolicy: Fail vs Ignore deliberately",
     fill=LIGHT, tc=DARK, size=10.5, bold=True)
notes(s, "HPA stabilization windows, memory OOM risk, and Cluster Autoscaler interaction.")

# ========================================================================
# SLIDE 14 — SECURITY (RBAC)
# ========================================================================
s = slide()
title(s, "Implementation & Security", "non-root container + least-privilege RBAC")
bullets(s, 0.4, 1.3, 4.4, 3.8, [
    ("Namespace:", " startup-cpu-boost-system", 0),
    ("Security:", " non-root — no privileged, hostPath, or hostNetwork", 0),
    ("Webhook scope:", " namespaceSelector NotIn system namespaces", 0),
    ("TLS:", " self-signed CA + Secret; caBundle in webhook config", 0),
], size=11, gap=9)
card(s, 5.0, 1.3, 4.7, 3.9,
     "ClusterRole (scoped):\n"
     "rules:\n"
     '- apiGroups: [""]\n  resources: ["pods"]\n  verbs: [get,list,watch,patch]\n'
     '- apiGroups: [""]\n  resources: ["pods/resize"]\n  verbs: [get,patch]\n'
     '- apiGroups: ["scaling.example.com"]\n  resources: ["startupcpuboosts"]\n  verbs: [get,list,watch]',
     fill=RGBColor(0x2B, 0x2B, 0x2B), tc=RGBColor(0xD8, 0xE7, 0xFF), size=8.5, align=PP_ALIGN.LEFT)
notes(s, "Scoped ClusterRole + non-root container; no privileged access required.")

# ========================================================================
# SLIDE 15 — DECISION MATRIX
# ========================================================================
s = slide()
title(s, "Decision Matrix", "Choose the right strategy for the workload")
rows = [
    ("Strategy", "Best for", "Disruption"),
    ("Startup CPU boost", "Existing Spring Boot/.NET/Node — zero-eviction resize", "None"),
    ("VPA", "Long-term right-sizing (days/weeks)", "None → recreate"),
    ("Quarkus / build-time init", "Greenfield / modernized Java", "None (code change)"),
]
tbl = s.shapes.add_table(4, 3, Inches(0.4), Inches(1.3), Inches(9.2), Inches(2.9)).table
for i, row in enumerate(rows):
    for j, v in enumerate(row):
        c = tbl.cell(i, j); c.text = v
        for p in c.text_frame.paragraphs:
            for r in p.runs:
                r.font.size = Pt(12)
                if i == 0: r.font.bold = True
card(s, 0.4, 4.5, 9.2, 0.7,
     "Startup CPU boost is the only option that keeps existing binaries and resizes in place with zero eviction",
     fill=GREEN_BG, tc=GREEN, size=11, bold=True)
notes(s, "Boost vs VPA vs Quarkus: time scale and disruption decide.")

# ========================================================================
# SLIDE 16 — KEY TAKEAWAYS
# ========================================================================
s = slide()
rect(s, 0, 0, 10, 5.625, DARK)
rect(s, 0, 0, 0.18, 5.625, RED)
tb = s.shapes.add_textbox(Inches(0.7), Inches(0.7), Inches(8.8), Inches(0.7))
tf = tb.text_frame
p = tf.paragraphs[0]; r = p.add_run(); r.text = "Key Takeaways"
r.font.size = Pt(26); r.font.bold = True; r.font.color.rgb = WHITE
tb = s.shapes.add_textbox(Inches(0.7), Inches(1.9), Inches(8.8), Inches(2.6))
tf = tb.text_frame; tf.word_wrap = True
for i, t in enumerate([
    "Decouple boot-time CPU from runtime CPU — stop sizing for the startup spike.",
    "In-place resize (pods/resize) shrinks pods with zero restarts and zero evictions.",
    "A mutating webhook + controller delivers a ~3× faster cold start on a real Spring Boot workload.",
]):
    p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
    p.space_after = Pt(12)
    r = p.add_run(); r.text = "▪ " + t
    r.font.size = Pt(16); r.font.color.rgb = WHITE
tb = s.shapes.add_textbox(Inches(0.7), Inches(4.85), Inches(8.8), Inches(0.6))
tf = tb.text_frame
p = tf.paragraphs[0]; r = p.add_run()
r.text = "github.com/mohiadeen-ameer/zero-waste-cold-starts   ·   Q&A"
r.font.size = Pt(13); r.font.color.rgb = RGBColor(0xB8, 0xB8, 0xB8)
notes(s, "3 bullets + repo link + Q&A.")

prs.save("deliverables/zero-waste-cold-starts-deck.pptx")
print("saved 16-slide deck:", len(prs.slides._sldIdLst), "slides")
