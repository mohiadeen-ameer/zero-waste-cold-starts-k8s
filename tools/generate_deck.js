// Conf42 DevOps 2027 deck. Measured numbers come from results/aws via tools/summarize_aws.py:
//   npm install pptxgenjs jszip
//   python3 tools/summarize_aws.py --json > aws.json && node tools/generate_deck.js aws.json deck.pptx
const fs = require("fs");
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");
const D = JSON.parse(fs.readFileSync(process.argv[2]));
const OUT = process.argv[3];

// Colors carry meaning: green = CPU reserved, amber = CPU limit, coral = trouble.
const THEME = { name: "Cold Starts Dark", colors: { dk1: "0F1420", lt1: "FFFFFF", dk2: "1C2436", lt2: "A9B4CC", accent1: "3DDC97", accent2: "FFB547",
  accent3: "FF6F61", accent4: "33405C", accent5: "7C8BB0", accent6: "163B33", hlink: "3DDC97", folHlink: "3DDC97" } };
const pres = new pptxgen(), S = pres.SchemeColor;
const BG = S.text1, PANEL = S.text2, WHITE = S.background1, MUTED = S.background2, GREEN = S.accent1, AMBER = S.accent2, CORAL = S.accent3, EMPTY = S.accent4, BUSY = S.accent5, DEEP = S.accent6;
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5
pres.title = "Zero-Waste Cold Starts on Kubernetes: When In-Place Pod Resize Actually Pays";
pres.author = "Mohiadeen Ameerkhan";
pres.theme = { headFontFace: "Arial", bodyFontFace: "Arial" };

const ph = (name, type, x, y, w, h, o) => ({ placeholder: { options: { name, type, x, y, w, h, margin: 0, align: "left", ...o }, text: "" } });
const num = { x: 12.1, y: 6.95, w: 0.6, h: 0.3, fontSize: 11, color: MUTED, align: "right" };
pres.defineSlideMaster({ title: "COVER", background: { color: BG }, objects: [ph("title", "title", 0.8, 1.5, 6.6, 2.3, { fontSize: 46, bold: true, color: WHITE, valign: "bottom" }), ph("sub", "body", 0.8, 4.05, 6.6, 1.9, { fontSize: 20, color: MUTED, valign: "top" })] });
pres.defineSlideMaster({ title: "CONTENT", background: { color: BG }, slideNumber: num, objects: [ph("title", "title", 0.8, 0.55, 11.7, 0.9, { fontSize: 34, bold: true, color: WHITE, valign: "middle" })] });
pres.defineSlideMaster({ title: "STATEMENT", background: { color: BG }, slideNumber: num, objects: [ph("title", "title", 0.8, 2.0, 11.7, 2.4, { fontSize: 48, bold: true, color: WHITE, valign: "middle" }), ph("sub", "body", 0.8, 4.55, 11.0, 1.2, { fontSize: 24, color: MUTED, valign: "top" })] });

let section;
const sec = (title) => { pres.addSection({ title }); section = title; };
function slide(title, notes, masterName = "CONTENT", sub) {
  const s = pres.addSlide({ masterName, sectionTitle: section });
  s.addText(title, { placeholder: "title" });
  if (sub) s.addText(sub, { placeholder: "sub" });
  s.addNotes(notes.trim().replace(/\s*\n\s*/g, "\n"));
  return s;
}
const text = (s, t, x, y, w, h, o = {}) => s.addText(t, { x, y, w, h, isTextBox: true, margin: 0, fontSize: 20, color: WHITE, valign: "top", ...o });
const rect = (s, x, y, w, h, fill, o = {}) => s.addShape(pres.ShapeType.rect, { x, y, w, h, fill: fill ? { color: fill } : { type: "none" }, line: o.line ? { color: o.line, width: o.lw || 2.25, dashType: o.dash || "solid" } : { type: "none" }, objectName: o.name || "Block" });
const panel = (s, x, y, w, h, o = {}) => s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: o.fill || PANEL }, line: o.line ? { color: o.line, width: 2 } : { type: "none" }, objectName: o.name || "Panel" });
const line = (s, x1, y1, x2, y2, o = {}) => s.addShape(pres.ShapeType.line, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipV: y2 < y1, flipH: x2 < x1, line: { color: o.color || MUTED, width: o.width || 2, dashType: o.dash || "solid", endArrowType: o.arrow === false ? "none" : "triangle" }, objectName: o.name || "Arrow" });
const source = (s, t) => text(s, t, 0.8, 6.95, 11, 0.3, { fontSize: 12, color: MUTED, valign: "middle" });
const big = (s, t, x, y, w, color, label, size = 66) => { text(s, t, x, y, w, 1.05, { fontSize: size, bold: true, color, valign: "middle" }); text(s, label, x, y + 1.1, w, 0.8, { fontSize: 18, color: MUTED }); };

// The recurring picture: a server with 4 cores, each cut into two halves of 500m.
// res = halves reserved by our pod, lim = halves it may use, busy = halves taken by other pods.
function server(s, x, y, w, h, { res = 0, lim = 0, busy = 0 }) {
  const gap = w * 0.035, core = (w - 3 * gap) / 4, half = core / 2;
  const left = (i) => x + Math.floor(i / 2) * (core + gap) + (i % 2) * half;
  for (let i = 0; i < 8; i++) rect(s, left(i) + 0.015, y, half - 0.03, h, i < res ? GREEN : i >= 8 - busy ? BUSY : EMPTY, { name: "Half core" });
  if (lim) rect(s, x - 0.08, y - 0.1, left(lim - 1) + half - x + 0.16, h + 0.2, null, { line: AMBER, dash: "dash", name: "CPU limit" });
}
function legend(s, x, y, items) {
  for (const [kind, label, w] of items) {
    if (kind === "lim") rect(s, x, y + 0.05, 0.28, 0.2, null, { line: AMBER, dash: "dash", lw: 1.75, name: "Legend" }); else rect(s, x, y + 0.05, 0.28, 0.2, kind, { name: "Legend" });
    text(s, label, x + 0.4, y, w - 0.4, 0.3, { fontSize: 14, color: MUTED, valign: "middle" }); x += w;
  }
}
const face = (o) => Object.fromEntries(["catAxisLabel", "valAxisLabel", "dataLabel", "legend"].map((k) => [k + "FontFace", "+mn-lt"]).concat(Object.entries(o)));
const chart = face({ catAxisLabelColor: WHITE, catAxisLabelFontSize: 16, valAxisLabelColor: MUTED, valAxisLabelFontSize: 13, dataLabelColor: WHITE, dataLabelFontSize: 18, dataLabelFontBold: true, legendColor: WHITE, legendFontSize: 16,
  valGridLine: { style: "none" }, catGridLine: { style: "none" }, valAxisLineShow: false, valAxisMinVal: 0 });
// Horizontal bars drawn from one series per color, so that each bar can carry its meaning.
function hbars(s, rows, x, y, w, h, fmt, alt) {
  const r = [...rows].reverse(), colors = [...new Set(r.map((v) => v[2]))];
  s.addChart(pres.ChartType.bar, colors.map((c, i) => ({ name: "Series " + (i + 1), labels: r.map((v) => v[0]), values: r.map((v) => (v[2] === c ? v[1] : null)) })), {
    x, y, w, h, ...chart, barDir: "bar", barGrouping: "clustered", barOverlapPct: 100, barGapWidthPct: 45, chartColors: colors, showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: fmt, valAxisHidden: true, showLegend: false, altText: alt });
}

const code = (s, t, x, y, w, h, size = 15) => { panel(s, x, y, w, h); s.addText(t.map(([v, c]) => ({ text: v, options: { color: c || WHITE, breakLine: true } })), { x: x + 0.3, y: y + 0.2, w: w - 0.5, h: h - 0.4, isTextBox: true, margin: 0, fontFace: "Courier New", fontSize: size, valign: "top", paraSpaceAfter: 2 }); };
const up = (v, l) => D.startup[v][l].mean;
const cores = (v, l) => D.startup[v][l].cores;
const used = (app) => ["limit", "webhook", "request"].reduce((a, v) => a + cores(`${app}-${v}`, "idle"), 0) / 3; // the three setups with a 2000m limit
const p99 = (v) => D.latency["java-" + v].after_30s.p99;
const failed = (v, m) => { const r = D.scaleout["spacy-" + v].map((x) => (m === undefined ? x.all : x.by_minute[m])); return r.reduce((a, x) => a + x.failed, 0) / r.reduce((a, x) => a + x.n, 0); };
const r0 = Math.round, X = (v) => v.toFixed(1) + "×";
const runs = Object.values(D.startup).flatMap((v) => Object.values(v)).reduce((a, v) => a + v.n, 0) + Object.values(D.latency).reduce((a, v) => a + v.n, 0) + Object.values(D.scaleout).reduce((a, v) => a + v.length, 0);

// ================================================================================ The problem
sec("The problem");
{
  const s = slide("Zero-Waste Cold Starts on Kubernetes", `Hi, I'm Mohiadeen Ameerkhan, a Principal Software Engineer at Dell Technologies.
    This talk is about services that are slow to start on Kubernetes, and a popular way to fix that: give the pod extra CPU while it starts, then take it back without a restart.
    I built it, and I measured it on AWS. Some of what I found was not what I expected. That is what I want to share with you.`, "COVER",
    [{ text: "When In-Place Pod Resize Actually Pays", options: { breakLine: true, color: GREEN, bold: true, fontSize: 24 } }, { text: "Mohiadeen Ameerkhan", options: { breakLine: true, color: WHITE } }, { text: "Principal Software Engineer, Dell Technologies", options: { breakLine: true, fontSize: 16 } }, { text: "Conf42 DevOps 2027", options: { fontSize: 16 } }]);
  for (let c = 0; c < 8; c++) for (let r = 0; r < 8; r++) { const on = r >= (c < 3 ? 1 : 6); rect(s, 8.2 + c * 0.54, 1.55 + r * 0.54, 0.47, 0.47, on ? GREEN : PANEL, { name: "CPU block" }); }
}
const jc = up("java-control", "idle"), jl = up("java-limit", "idle");
{
  const s = slide("Most of this Java start was just waiting", `Let me start with one number. ${r0(jc)} seconds. That is how long this Spring Boot service took before it could answer its first request.
    It had a CPU limit of half a core, which is a very common setting.
    When I let the same service use up to two cores, it started in ${r0(jl)} seconds. So ${r0(jc - jl)} of those seconds were not real work. They were waiting for CPU.
    Now think about a rollout, or a crash at three in the morning. Every new pod pays this price.`);
  const W = 11.7, a = W * jl / jc;
  text(s, `${r0(jc)} s`, 0.8, 1.75, 5.2, 2.0, { fontSize: 130, bold: true, valign: "middle" });
  text(s, "from container start until the service could answer its first request", 6.3, 1.75, 5.6, 2.0, { fontSize: 24, color: MUTED, valign: "middle" });
  rect(s, 0.8, 4.2, a, 1.3, GREEN, { name: "Work" }); rect(s, 0.8 + a + 0.05, 4.2, W - a - 0.05, 1.3, CORAL, { name: "Waiting" });
  text(s, `${r0(jl)} s with enough CPU`, 0.8, 5.7, a, 0.8, { fontSize: 22, bold: true, color: GREEN });
  text(s, `${r0(jc - jl)} s spent waiting for CPU`, 0.8 + a + 0.05, 5.7, 7, 0.5, { fontSize: 22, bold: true, color: CORAL });
  source(s, "Spring Boot on Amazon EKS, mean of 12 runs. Limit of 500m against a limit of 2000m.");
}
{
  const s = slide("One busy minute, then a quiet life", `Why does this happen? Because starting and running are two different jobs.
    When Java starts, it loads classes, connects everything together and compiles code. A Python AI service imports its libraries and loads a model. That takes a lot of CPU.
    Then it is over. For the rest of the day, the service needs only a little.
    The problem is that we normally give Kubernetes one CPU number for both.`);
  const base = 6.0, x0 = 0.8;
  const hs = [2.6, 3.6, 3.9, 3.7, 3.2, 0.6, 0.5, 0.7, 0.5, 0.6, 0.45, 0.65, 0.55, 0.5, 0.7, 0.5, 0.6, 0.5, 0.55, 0.6, 0.5, 0.65, 0.5, 0.55, 0.6, 0.5];
  hs.forEach((h, i) => rect(s, x0 + i * 0.45, base - h, 0.4, h, i < 5 ? AMBER : GREEN, { name: "CPU use" }));
  text(s, "Starting", 0.8, 6.15, 2.2, 0.4, { fontSize: 20, bold: true, color: AMBER });
  text(s, "Serving traffic", 3.1, 6.15, 5, 0.4, { fontSize: 20, bold: true, color: GREEN });
  text(s, [{ text: "Java: ", options: { bold: true } }, { text: "load classes, connect parts, compile", options: { breakLine: true, color: MUTED } }, { text: "Python AI: ", options: { bold: true } }, { text: "import libraries, load a model", options: { color: MUTED } }], 4.6, 2.2, 7.9, 1.2, { fontSize: 22, paraSpaceAfter: 8 });
  source(s, "Illustration of CPU use over time, not to scale");
}
{
  const s = slide("Two settings, two very different jobs", `Before we go on, one minute on the two CPU settings, because the whole talk depends on them.
    Think of a restaurant. The request is the table you reserve. It is yours, even if you sit there alone, and you pay for it.
    The limit is how far you may spread out if the tables next to you are empty. It costs nothing, but it is not guaranteed.
    In this picture, one server has four cores. Green is what our pod reserves. The dashed line is how much it may use if the space is free.
    Green is money. The dashed line is only permission. Please remember that.`);
  server(s, 0.95, 1.95, 11.3, 1.6, { res: 1, lim: 4 });
  text(s, "One server with 4 cores", 0.8, 3.75, 6, 0.35, { fontSize: 14, color: MUTED });
  panel(s, 0.8, 4.35, 5.7, 2.2); panel(s, 6.8, 4.35, 5.7, 2.2);
  text(s, "Request", 1.1, 4.55, 5, 0.5, { fontSize: 26, bold: true, color: GREEN }); text(s, "The table you reserve. It is yours, and you pay for it, used or not.", 1.1, 5.15, 5.1, 1.2, { fontSize: 20 });
  text(s, "Limit", 7.1, 4.55, 5, 0.5, { fontSize: 26, bold: true, color: AMBER }); text(s, "How far you may spread out if nobody is sitting there. Free, but not guaranteed.", 7.1, 5.15, 5.1, 1.2, { fontSize: 20 });
}
{
  const month = 0.145 / 4 * 730 * 100, usd = (v) => "$" + r0(v).toLocaleString("en-US");
  const s = slide("Every fixed setting makes you give something up", `So what can you choose?
    You can reserve for the peak. It is fast, but for a hundred pods that is about five thousand dollars a month at list price, mostly for CPU that sits idle.
    You can reserve for normal running. That is a quarter of the price, but you get the ${r0(jc)} second start.
    Or you can keep the small reservation and raise only the limit. Cheap, and fast, but only if there happens to be free CPU at that moment.
    Three choices, and each one gives something up.`);
  [["Reserve for the peak", { res: 4, lim: 4 }, `${usd(2 * month)} a month`, "Fast, but mostly idle", CORAL], ["Reserve for normal running", { res: 1, lim: 1 }, `${usd(0.5 * month)} a month`, "Cheap, but slow to start", CORAL], ["Raise only the limit", { res: 1, lim: 4 }, `${usd(0.5 * month)} a month`, "Fast, if CPU happens to be free", AMBER]].forEach(([h, v, p, b, c], i) => {
    const x = 0.8 + i * 4.0; panel(s, x, 1.75, 3.7, 4.75);
    text(s, h, x + 0.3, 1.95, 3.2, 0.85, { fontSize: 22, bold: true, valign: "middle" }); server(s, x + 0.35, 3.05, 3.0, 1.05, v);
    text(s, p, x + 0.3, 4.5, 3.2, 0.6, { fontSize: 25, bold: true }); text(s, b, x + 0.3, 5.2, 3.2, 0.9, { fontSize: 20, color: c });
  });
  legend(s, 0.8, 6.58, [[GREEN, "Reserved", 1.6], ["lim", "Limit", 1.3]]);
  source(s, "CPU cost for 100 pods, calculated from the list price of c7g.xlarge ($0.145 an hour, 730 hours)");
}
// ================================================================================ The idea
sec("The popular idea");
{
  const s = slide("The popular fix: start big, then shrink", `There is a fourth way, and it has become popular. It is called a startup boost.
    When the pod is created, a small webhook raises its CPU, so it gets a big reservation. The pod starts fast. When it is ready, a controller shrinks it again.
    The important part: the container is not restarted. Kubernetes changes the CPU while the service is running. That feature is called in-place pod resize, and it is stable since version 1.35.
    I did not invent this. Google has an open source project for it, and people have shown it at KubeCon. My question was a different one.`);
  [["Created", "Webhook raises the CPU", { res: 4, lim: 4 }], ["Starting", "Full speed, space reserved", { res: 4, lim: 4 }], ["Ready", "Controller shrinks it", { res: 1, lim: 1 }]].forEach(([h, b, v], i) => {
    const x = 0.8 + i * 4.2; text(s, h, x, 1.8, 3.3, 0.5, { fontSize: 26, bold: true, color: i === 2 ? GREEN : WHITE }); server(s, x + 0.1, 2.65, 3.1, 1.5, v); text(s, b, x, 4.45, 3.4, 0.5, { fontSize: 20, color: MUTED });
    if (i < 2) line(s, x + 3.42, 3.4, x + 4.05, 3.4);
  });
  panel(s, 0.8, 5.4, 11.7, 1.1, { fill: DEEP }); text(s, "No restart. Same container. Stable since Kubernetes 1.35.", 1.1, 5.4, 11, 1.1, { fontSize: 24, bold: true, color: GREEN, valign: "middle" });
  source(s, "The pattern comes from Google's kube-startup-cpu-boost. This is an independent implementation.");
}
{
  const s = slide("How it works: three steps, no restart", `Let me show you exactly how this works, step by step.
    Step one. You create a pod that asks for half a core. Before Kubernetes places it, the webhook changes the request to two cores, and writes the original numbers on the pod as a note.
    Step two. The scheduler now looks for a server with two free cores. The pod starts there with that space reserved.
    Step three. The pod reports Ready. The controller reads the note and asks Kubernetes to put the original request back. Kubernetes changes one number inside Linux, while your service keeps running.
    That is the whole trick. The process is never stopped, so connections and memory stay as they are.`);
  [["1", "Create", "Webhook raises the request and saves your original numbers on the pod", "request", "500m → 2000m", AMBER], ["2", "Start", "Scheduler finds a server with 2 free cores, and the pod starts there", "reserved", "2000m", GREEN], ["3", "Ready", "Controller restores your numbers through the pods/resize API", "request", "2000m → 500m", GREEN]].forEach(([n, h, b, k, v, c], i) => {
    const x = 0.8 + i * 4.0; panel(s, x, 1.75, 3.7, 3.75);
    s.addText(n, { shape: pres.ShapeType.ellipse, x: x + 0.3, y: 2.0, w: 0.6, h: 0.6, fill: { color: c }, color: BG, bold: true, fontSize: 22, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: "Step" });
    text(s, h, x + 1.1, 2.0, 2.4, 0.6, { fontSize: 26, bold: true, valign: "middle" }); text(s, b, x + 0.3, 2.85, 3.15, 1.35, { fontSize: 18, color: MUTED });
    text(s, k, x + 0.3, 4.3, 3.1, 0.35, { fontSize: 15, color: MUTED }); text(s, v, x + 0.3, 4.65, 3.2, 0.55, { fontSize: 23, bold: true, color: c, valign: "middle" });
  });
  panel(s, 0.8, 5.8, 11.7, 0.95, { fill: DEEP }); text(s, [{ text: "Inside Linux:  ", options: { color: MUTED } }, { text: "the request sets cpu.weight (your share), the limit sets cpu.max (your ceiling)" }], 1.1, 5.8, 11.2, 0.95, { fontSize: 19, valign: "middle" });
}
{
  slide("Many people show how to do it. When is it worth it?", `Many talks and articles show you how to do this. I found very few that tell you when it is worth it.
    It adds a webhook and a controller to your cluster. That is one more thing to run, and one more thing that can break.
    So I had two questions. When does it really help? And when the pod is ready, what exactly should it give back?
    To answer them, I stopped reading and started measuring.`, "STATEMENT", "And when the pod is ready, what exactly should it give back?");
}
{
  const s = slide(`I tested it ${runs} times on AWS`, `Here is the test. Amazon EKS, with three identical servers, four cores each.
    Two services: a Spring Boot app that loads two million rows when it starts, and a Python service that loads a spaCy language model.
    Each server was either idle, half busy, or completely full, with another pod fighting for every core.
    I measured three things: how fast a pod starts, how fast it answers afterwards, and what happens when traffic suddenly jumps.
    In total, ${runs} runs. All the code and all the raw results are public.`);
  text(s, String(runs), 0.8, 1.7, 4.4, 1.7, { fontSize: 115, bold: true, color: GREEN, valign: "middle" }); text(s, "test runs on Amazon EKS, all public", 0.8, 3.45, 4, 0.8, { fontSize: 20, color: MUTED });
  text(s, [{ text: "Java", options: { bold: true, breakLine: true } }, { text: "Spring Boot, 2 million rows", options: { color: MUTED, breakLine: true } }, { text: "Python AI", options: { bold: true, breakLine: true } }, { text: "spaCy language model", options: { color: MUTED } }], 0.8, 4.6, 4.4, 1.9, { fontSize: 20 });
  [["Idle server", 0], ["Half busy", 4], ["Completely full", 8]].forEach(([h, busy], i) => { const y = 1.75 + i * 1.65; panel(s, 5.7, y, 6.8, 1.45); text(s, h, 6.0, y, 2.3, 1.45, { fontSize: 20, bold: true, valign: "middle" }); server(s, 8.4, y + 0.35, 3.8, 0.75, { busy }); });
  source(s, "Kubernetes 1.36, three c7g.xlarge servers in us-east-1. Gray-blue = cores kept busy by another pod.");
}
// ================================================================================ Findings
sec("What I found");
{
  const s = slide("Finding 1: with free CPU, you don't need the boost", `First finding. When the server has free CPU, look at the two lower bars. They are the same.
    Just raising the limit makes Java ${X(jc / jl)} faster. Adding the webhook, the controller and the reservation adds nothing. Zero.
    Python gives the same picture: from 62 seconds to 31, with or without the boost.
    So if your servers normally have free CPU, change one number in your YAML and go home early. You do not need this tool.`);
  hbars(s, [["500m only", jc, CORAL], ["Higher limit", jl, AMBER], ["Boost", up("java-webhook", "idle"), GREEN]], 0.6, 1.7, 8.2, 4.9, '0" s"', "Java start time on an idle server in seconds");
  big(s, X(jc / jl), 9.2, 1.9, 3.4, AMBER, "faster, by changing one number"); big(s, "+0 s", 9.2, 4.2, 3.4, WHITE, "gained by adding the boost");
  source(s, "Java, seconds to Ready on an idle server, mean of 12 runs. A half-busy server gave the same picture.");
}
{
  const s = slide("How much CPU can your startup really use?", `So how high should the limit be? You can measure that.
    My Java service used about 1.7 cores while starting, because part of the work runs in parallel. The Python service used one core. Not more, even when I offered two.
    So for Python, a limit of one core is enough. Giving it four would change nothing.
    You can check your own service in five minutes. Take the CPU seconds it used until it was ready, and divide by the time it took. That is your number.`);
  [["Java", used("java"), 1.9], ["Python AI", used("spacy"), 3.95]].forEach(([h, v, y]) => {
    text(s, h, 0.8, y, 2.4, 1.5, { fontSize: 28, bold: true, valign: "middle" });
    for (let i = 0; i < 2; i++) { const x = 3.3 + i * 2.6, f = Math.max(0, Math.min(1, v - i)); rect(s, x, y, 2.4, 1.5, EMPTY, { name: "Core" }); if (f > 0.02) rect(s, x, y, 2.4 * f, 1.5, AMBER, { name: "Core used" }); }
    text(s, v.toFixed(1), 8.9, y, 1.8, 1.5, { fontSize: 60, bold: true, color: AMBER, valign: "middle" }); text(s, "cores used", 10.75, y, 1.8, 1.5, { fontSize: 20, color: MUTED, valign: "middle" });
  });
  panel(s, 0.8, 5.75, 11.7, 0.95); text(s, [{ text: "Your number  =  ", options: { color: MUTED } }, { text: "CPU seconds used until Ready  ÷  seconds until Ready", options: { bold: true } }], 1.1, 5.75, 11.2, 0.95, { fontSize: 22, valign: "middle" });
  source(s, "Average cores used from container start to Ready with a 2000m limit, idle server");
}
{
  const l = up("java-limit", "full"), w = up("java-webhook", "full");
  const s = slide("Finding 2: on a full server, the boost wins", `Second finding. Now the server is completely full.
    The higher limit alone is suddenly much weaker: ${r0(l)} seconds. The boosted pod needs only ${r0(w)}. That is ${r0(100 * (1 - w / l))} percent less.
    Python gains less, about 14 percent, because it needs only one core anyway.
    This is where the boost earns its place. Large rollouts on packed servers, or many pods starting again after a server has failed.`);
  hbars(s, [["500m only", up("java-control", "full"), CORAL], ["Higher limit", l, AMBER], ["Boost", w, GREEN]], 0.6, 1.7, 8.2, 4.9, '0" s"', "Java start time on a full server in seconds");
  big(s, `−${r0(100 * (1 - w / l))}%`, 9.2, 1.9, 3.4, GREEN, "start time for Java, against the limit alone"); big(s, `−${r0(100 * (1 - up("spacy-webhook", "full") / up("spacy-limit", "full")))}%`, 9.2, 4.2, 3.4, WHITE, "for Python, which needs only one core");
  source(s, "Java, seconds to Ready with every core busy, mean of 12 runs");
}
{
  const s = slide("When it's crowded, only reservations count", `Why? Go back to the restaurant. When the place is full, permission to spread out is worth very little. The table you reserved is what counts.
    Linux does the same. When every core is busy, it shares the CPU by reservation.
    With the limit only, my pod got 0.8 cores. With the boost, it got almost 1.4. Same server, same neighbors.
    One honest note: that extra CPU comes from the neighbors. The boost moves CPU. It does not create it.`);
  [["Higher limit", cores("java-limit", "full"), AMBER], ["Boost", cores("java-webhook", "full"), GREEN]].forEach(([h, v, c], i) => {
    const y = 1.95 + i * 2.05, W = 8.9; text(s, h, 0.8, y, 2.5, 1.35, { fontSize: 26, bold: true, valign: "middle" });
    rect(s, 3.5, y, W * v / 4, 1.35, c, { name: "Our pod" }); rect(s, 3.5 + W * v / 4 + 0.05, y, W * (1 - v / 4) - 0.05, 1.35, EMPTY, { name: "Neighbors" });
    text(s, v.toFixed(1), 3.6, y, W * v / 4 - 0.1, 1.35, { fontSize: 36, bold: true, color: BG, valign: "middle", align: "center" }); text(s, "Everyone else on the server", 3.5 + W * v / 4 + 0.35, y, 5, 1.35, { fontSize: 18, color: MUTED, valign: "middle" });
  });
  text(s, "The boost moves CPU from the neighbors. It does not create any.", 0.8, 6.05, 11.7, 0.55, { fontSize: 22, bold: true });
  source(s, "Average cores that Java received while starting on a full 4-core server");
}
{
  const s = slide("The pod is ready. What should it give back?", `So the boost has its place. But now comes the question that most examples skip.
    The pod is ready. What do you take back?
    The usual answer is: everything. The reservation goes back to 500m, and the limit too. I call that boost and cap.
    But you could also take back only the reservation, and leave the limit high.
    Remember: the reservation is the part you pay for. The limit is free. So both of these cost the same, and both start equally fast.
    So does it matter which one you choose? It does, and more than you might expect.`);
  [["Boost and cap", { res: 1, lim: 1 }, "Take back the reservation and the limit", "The usual way", 0.8, false], ["Boost, keep the limit", { res: 1, lim: 4 }, "Take back only the reservation", "Same price, same start time", 6.8, true]].forEach(([h, v, b, c, x, on]) => {
    panel(s, x, 1.8, 5.7, 4.7, on ? { line: GREEN } : {}); text(s, h, x + 0.4, 2.05, 5, 0.6, { fontSize: 28, bold: true, color: on ? GREEN : WHITE }); server(s, x + 0.45, 3.1, 4.8, 1.3, v);
    text(s, b, x + 0.4, 4.85, 5, 0.5, { fontSize: 20 }); text(s, c, x + 0.4, 5.5, 5, 0.5, { fontSize: 20, color: MUTED });
  });
  legend(s, 0.8, 6.6, [[GREEN, "Reserved", 1.6], ["lim", "Limit", 1.3]]);
}
{
  const s = slide(`Finding 3: capped pods failed ${r0(100 * failed("webhook"))}% of requests`, `Third finding, and for me the most important one.
    I ran two Python pods with a normal autoscaler. Then I made the traffic jump to almost three times the normal level, and kept it there for five minutes.
    The coral line shows the capped pods. In the first minute, about two out of three requests failed. After five minutes, one in four was still failing.
    The green line at the bottom shows the pods that kept their limit. Nothing failed. Not one request out of more than fifty-eight thousand.
    Same reservation. Same price. One setting is different.
    To be fair: the servers had free CPU in this test. On full servers, the high limit helps less.`);
  s.addChart(pres.ChartType.line, [["Boost and cap", "webhook"], ["Boost, keep the limit", "request"]].map(([name, v]) => ({ name, labels: [1, 2, 3, 4, 5].map((m) => "Minute " + m), values: [0, 1, 2, 3, 4].map((m) => failed(v, m)) })), { x: 0.6, y: 1.6, w: 8.4, h: 5.1, ...chart, chartColors: [CORAL, GREEN], lineSize: 5, lineDataSymbolSize: 11, valAxisMaxVal: 0.8, valAxisMajorUnit: 0.2, valAxisLabelFormatCode: "0%", showLegend: true, legendPos: "t", showValue: false, altText: "Share of failed requests per minute after a traffic jump" });
  big(s, `${r0(100 * failed("webhook"))}%`, 9.4, 1.9, 3.2, CORAL, "of requests failed with boost and cap"); big(s, `${r0(100 * failed("request"))}%`, 9.4, 4.2, 3.2, GREEN, "failed when the limit was kept");
  source(s, "Failed requests after a 2.8× traffic jump. Python AI service, 2 pods with an autoscaler, 2 rounds, servers with free CPU.");
}
{
  const s = slide("A capped pod can't show how busy it is", `Why did the capped pods do so badly? Two reasons.
    First, they had no room. There was free CPU right next to them, and they were not allowed to touch it.
    The second reason is less obvious. The autoscaler looks at how much of its reservation a pod is using. My traffic needed about 140 percent. But a capped pod can never use more than 100. So that is all the autoscaler ever sees.
    It thinks: a little busy, let me add one pod. Then it waits, looks again, and adds one more.
    The cap does not only slow the pod down. It hides the problem from the tool that should fix it.`);
  const W = 7.2, x = 4.6, u = W / 150;
  [["What the traffic needed", 140, AMBER], ["What the autoscaler saw", 100, CORAL], ["The autoscaler's target", 70, BUSY]].forEach(([h, v, c], i) => { const y = 1.95 + i * 1.2; text(s, h, 0.8, y, 3.6, 0.85, { fontSize: 20, bold: true, valign: "middle" }); rect(s, x, y, v * u, 0.85, c, { name: "Bar" }); text(s, `${v}%`, x + v * u + 0.15, y, 1.2, 0.85, { fontSize: 26, bold: true, valign: "middle" }); });
  panel(s, 0.8, 5.6, 5.7, 1.1); panel(s, 6.8, 5.6, 5.7, 1.1);
  text(s, [{ text: "No room: ", options: { bold: true, color: CORAL } }, { text: "it can't use the free CPU beside it" }], 1.1, 5.6, 5.2, 1.1, { fontSize: 19, valign: "middle" }); text(s, [{ text: "No signal: ", options: { bold: true, color: CORAL } }, { text: "the autoscaler adds pods too slowly" }], 7.1, 5.6, 5.2, 1.1, { fontSize: 19, valign: "middle" });
  source(s, "CPU use as a share of the reservation, for two pods just after the jump. Need calculated from 14 ms of CPU per request.");
}
{
  const s = slide("Finding 4: one Java setting froze the app for 2.7 s", `The fourth finding is for the Java people.
    You will often read this advice: when you shrink the CPU, tell Java to use one processor. I had that advice in an early version of this project myself.
    Then I measured it. With one processor, Java quietly picks its oldest garbage collector, called Serial. It stops the whole application while it cleans up. In my service, one full cleanup took 2.7 seconds. For 2.7 seconds, nobody got an answer.
    With two processors, Java picked G1, and the longest pause during traffic was 17 milliseconds.
    If you keep the limit high, Java always sees two processors, and you never have this problem.`);
  hbars(s, [["1 processor (Serial)", 2747, CORAL], ["2 processors (G1)", 17, GREEN]], 0.6, 1.6, 11.9, 3.3, '#,##0" ms"', "Longest garbage collection pause during traffic, in milliseconds");
  panel(s, 0.8, 5.2, 11.7, 1.4); text(s, [{ text: "-XX:ActiveProcessorCount=1", options: { fontFace: "Courier New", bold: true, color: CORAL, breakLine: true } }, { text: "Common advice for shrinking pods. Test it before you use it.", options: { color: MUTED, fontSize: 20 } }], 1.1, 5.2, 11, 1.4, { fontSize: 24, valign: "middle" });
  source(s, "Longest garbage collection pause during two minutes of traffic, from one logged run of each setup");
}
// ================================================================================ What to do
sec("What to do");
{
  const s = slide("Only one setup passed all three tests", `Here is everything on one slide.
    500 millicores only: slow to start, long pauses, and it fails under a jump.
    Higher limit only: a very good default. It is weak in one place, starting on a full server.
    Boost and cap: starts fast, but falls over when traffic jumps.
    And the last row: boost, but keep the limit. It starts fast on a full server, it answers quickly, and nothing failed.
    All four reserve the same 500 millicores once they are running. So this is not about paying more. It is about choosing better.`);
  const cell = (t, o = {}) => ({ text: t, options: { fontSize: 20, color: WHITE, fill: { color: PANEL }, ...o } });
  const row = (n, v, ok, on) => [n, `${r0(up("java-" + v, "full"))} s`, `${r0(p99(v)).toLocaleString("en-US")} ms`, `${r0(100 * failed(v))}%`].map((t, i) => cell(t, { bold: true, color: i === 0 ? (on ? GREEN : WHITE) : ok[i - 1] ? GREEN : CORAL, fill: { color: on ? DEEP : PANEL } }));
  const head = (t) => cell(t, { fontSize: 16, color: MUTED, fill: { color: BG } });
  s.addTable([[head("Setup"), head("Java start, full server"), head("Slowest 1% of requests (Java)"), head("Failed in traffic jump (Python)")], row("500m only", "control", [0, 0, 0]), row("Higher limit only", "limit", [0, 1, 1]), row("Boost and cap", "webhook", [1, 1, 0]), row("Boost, keep the limit", "request", [1, 1, 1], true)],
    { x: 0.8, y: 1.7, w: 11.7, colW: [3.9, 2.4, 2.7, 2.7], rowH: [0.75, 0.92, 0.92, 0.92, 0.92], valign: "middle", border: { type: "solid", pt: 3, color: BG }, objectName: "Scorecard" });
  source(s, "Amazon EKS. The traffic test ran on servers with free CPU. All four setups reserve 500m once running.");
}
{
  slide([{ text: "Give back the reservation. ", options: { breakLine: true } }, { text: "Keep the limit.", options: { color: GREEN } }], `If you remember only one sentence from this talk, please take this one.
    Give back the reservation. Keep the limit.
    The reservation is what you pay for. The limit is what saves you when something unexpected happens.`, "STATEMENT", "The reservation costs money. The limit is your safety margin.");
}
{
  const s = slide("Which setup is right for you?", `So what should you do on Monday?
    First question: is your startup really slow because of CPU? If it is waiting for a database, more CPU will not help.
    If it is CPU, measure your number and raise the limit to match. For many teams, that is the end of the story.
    Second question: do your pods start on full servers? If not, stop there. If yes, add the boost, and keep the limit.
    You may have a rule that every pod must be capped. That is fine, but then please test your autoscaler with a real traffic jump first.`);
  const q = (y, t) => { panel(s, 0.8, y, 6.0, 1.05); text(s, t, 1.1, y, 5.5, 1.05, { fontSize: 22, bold: true, valign: "middle" }); };
  const a = (y, t, b, c) => { panel(s, 8.3, y, 4.2, 1.05, { line: c }); text(s, [{ text: t, options: { bold: true, breakLine: true, color: c } }, { text: b, options: { fontSize: 15, color: MUTED } }], 8.55, y, 3.8, 1.05, { fontSize: 20, valign: "middle" }); line(s, 6.9, y + 0.52, 8.2, y + 0.52); text(s, "No", 7.25, y + 0.12, 0.6, 0.3, { fontSize: 15, color: MUTED, align: "center" }); };
  const down = (y) => { line(s, 2.0, y, 2.0, y + 0.55); text(s, "Yes", 2.2, y + 0.1, 0.8, 0.3, { fontSize: 15, color: MUTED }); };
  q(1.75, "Is startup slow because of CPU?"); a(1.75, "Leave it", "Fix the real cause instead", MUTED); down(2.85);
  q(3.45, "Do pods start on full servers?"); a(3.45, "Raise the limit", "To the cores your startup uses", AMBER); down(4.55);
  panel(s, 0.8, 5.2, 11.7, 1.35, { fill: DEEP, line: GREEN }); text(s, [{ text: "Boost, and keep the limit", options: { bold: true, fontSize: 28, color: GREEN, breakLine: true } }, { text: "Fast starts on full servers, and room for a traffic jump", options: { fontSize: 18 } }], 1.1, 5.2, 11, 1.35, { valign: "middle" });
}
{
  const s = slide("Before and after: you change two lines", `This is what changes for you in practice.
    On the left is the deployment before. Half a core requested, half a core as the limit. On a full server, this Java service took ${r0(up("java-control", "full"))} seconds to start.
    On the right is the same deployment after. I added one label, so the boost policy can find it. And I raised the limit to two cores, because my measurement said this startup can use almost two.
    The request did not change. That is important. You still reserve, and pay for, half a core.
    The code did not change. The image did not change. And it starts in ${r0(up("java-request", "full"))} seconds.`);
  const col = (x, h, c, rows, n, b) => { text(s, h, x, 1.6, 5.7, 0.45, { fontSize: 22, bold: true, color: c }); code(s, rows, x, 2.15, 5.7, 3.35, 17); text(s, n, x, 5.65, 2.3, 1.0, { fontSize: 48, bold: true, color: c, valign: "middle" }); text(s, b, x + 2.35, 5.65, 3.3, 1.0, { fontSize: 18, color: MUTED, valign: "middle" }); };
  const top = [["metadata:", MUTED], ["  labels:", MUTED], ["    app: orders", MUTED]];
  col(0.8, "Before", CORAL, [...top, ["resources:", MUTED], ["  requests:", MUTED], ["    cpu: 500m"], ["  limits:", MUTED], ["    cpu: 500m", CORAL]], `${r0(up("java-control", "full"))} s`, "Java start on a full server");
  col(6.8, "After", GREEN, [...top, ["    boost: java-startup   # new", GREEN], ["resources:", MUTED], ["  requests:", MUTED], ["    cpu: 500m             # same"], ["  limits:", MUTED], ['    cpu: "2"              # raised', AMBER]], `${r0(up("java-request", "full"))} s`, "same code, same image, same reservation");
  source(s, `Amazon EKS, mean of 12 runs. Raising the limit without the boost gives ${r0(up("java-limit", "full"))} s on a full server, and ${r0(up("java-limit", "idle"))} s when there is free CPU.`);
}
{
  const s = slide("The policy, and what it adds to your cluster", `The label needs a policy behind it. This is the whole policy. For pods with this label, give the container two cores, until the pod is Ready.
    You write it once, and every deployment with that label gets the boost.
    On the right is what you add to your cluster. A webhook and a controller, running as two copies, so one can fail.
    It does not run as root. It may read pods, change pods, and resize them. It works only in namespaces that you switch on.
    And if it is down, your pods are still created. They just start without the boost.
    If you use Google Kubernetes Engine, a startup boost is built in, so you may not need your own.`);
  text(s, "The boost policy", 0.8, 1.6, 5.7, 0.45, { fontSize: 20, bold: true });
  code(s, [["kind: StartupCPUBoost"], ["spec:", MUTED], ["  selector:", MUTED], ["    matchLabels:", MUTED], ["      boost: java-startup", GREEN], ["  resourcePolicy:", MUTED], ["    containerPolicies:", MUTED], ["      - containerName: app"], ["        cpu:", MUTED], ['          request: "2000m"', AMBER], ['          limit: "2000m"', AMBER], ["  durationPolicy:", MUTED], ["    podCondition:", MUTED], ["      type: Ready", GREEN], ['      status: "True"', GREEN]], 0.8, 2.15, 5.7, 4.55);
  text(s, "What runs in your cluster", 6.8, 1.6, 5.7, 0.45, { fontSize: 20, bold: true });
  [["Two copies", "One can fail without stuck pods"], ["Few permissions", "Not root. Reads, changes and resizes pods"], ["Only where you allow it", "You switch it on per namespace"], ["Safe if it is down", "Pods still start, without the boost"]].forEach(([h, b], i) => { const y = 2.15 + i * 1.16; panel(s, 6.8, y, 5.7, 1.07); text(s, [{ text: h, options: { bold: true, fontSize: 20, breakLine: true } }, { text: b, options: { fontSize: 17, color: MUTED } }], 7.1, y, 5.2, 1.07, { valign: "middle" }); });
}
{
  const s = slide("Why not just use Karpenter?", `You may be wondering: why not just use Karpenter? Good question. It solves a different problem.
    Karpenter changes your servers. If pods are waiting because there is no space, it adds a server. If servers are half empty, it moves pods together and removes one.
    But look at my slow Java service. It already had a server, with free cores. It was slow because its own limit said half a core. A new server does not change that limit. The pod would be just as slow there.
    That is the part this setup fixes. It changes the pod, not the server.
    And it is true in the other direction. If your cluster has no space at all, my setup cannot help. Then you need Karpenter.
    So use both. When pods give back their reservation, Karpenter has less to pay for. I did not test the two together, so please check that in your own cluster.`);
  const cell = (t, o = {}) => ({ text: t, options: { fontSize: 19, color: WHITE, fill: { color: PANEL }, ...o } }), head = (t, c) => cell(t, { bold: true, fontSize: 21, color: c, fill: { color: BG } });
  const yes = (t) => cell(t, { bold: true, color: GREEN }), no = (t) => cell(t, { color: MUTED });
  s.addTable([[head("Your problem", MUTED), head("In-place resize", GREEN), head("Karpenter", BUSY)],
    [cell("What it changes", { color: MUTED }), cell("The CPU of one pod", { bold: true }), cell("The number of servers", { bold: true })],
    [cell("Pod is slow because its limit is low"), yes("Fixes it"), no("Same limit, same slow start")],
    [cell("No space left for new pods"), no("Can't help"), yes("Adds a server")],
    [cell("Servers are half empty"), no("Can't help"), yes("Moves pods and removes servers")],
    [cell("Running pods reserve too much"), yes("Gives it back, no restart"), no("Keeps paying for the reservation")]],
    { x: 0.8, y: 1.6, w: 11.7, colW: [4.3, 3.5, 3.9], rowH: [0.6, 0.68, 0.68, 0.68, 0.68, 0.68], valign: "middle", border: { type: "solid", pt: 3, color: BG }, objectName: "Karpenter comparison" });
  panel(s, 0.8, 5.95, 11.7, 0.8, { fill: DEEP }); text(s, "Different levels, so use both: resize the pod, let Karpenter manage the servers.", 1.1, 5.95, 11.2, 0.8, { fontSize: 20, bold: true, color: GREEN, valign: "middle" });
  source(s, "Compared by design. We did not test the two together.");
}
{
  const s = slide("Where it fits among the other options", `Here are the other tools people ask about.
    The pod autoscaler adds more pods. It helps with traffic, but every new pod still has the same slow start.
    The Vertical Pod Autoscaler learns the right size of a pod over days. That is very useful, but it was not made for one busy minute. A startup boost is being added to it now.
    You can also make the startup itself smaller, for example with Quarkus or a native image. If you can do that, it is the best answer. But it means changing the application.
    A startup boost is for the services you already have and cannot rewrite.`);
  const cell = (t, o = {}) => ({ text: t, options: { fontSize: 19, color: WHITE, fill: { color: PANEL }, ...o } }), head = (t) => cell(t, { fontSize: 16, color: MUTED, fill: { color: BG } });
  const row = (a, b, c, on) => [cell(a, { bold: true, color: on ? GREEN : WHITE, fill: { color: on ? DEEP : PANEL } }), cell(b, { fill: { color: on ? DEEP : PANEL } }), cell(c, { color: on ? WHITE : MUTED, fill: { color: on ? DEEP : PANEL } })];
  s.addTable([[head("Option"), head("What it is good at"), head("What it leaves open")], row("Pod autoscaler (HPA)", "More pods when traffic grows", "Each new pod still starts slowly"), row("Vertical Pod Autoscaler", "The right size over days", "Startup boost is still an early feature"), row("Karpenter", "The right number of servers", "Does not change a pod's own limit"), row("Quarkus, native image", "Removes the startup work itself", "You have to change the application"), row("Startup boost, keep the limit", "Fast starts for services you already have", "Needs a webhook and a controller", true)],
    { x: 0.8, y: 1.65, w: 11.7, colW: [3.9, 3.9, 3.9], rowH: [0.55, 0.85, 0.85, 0.85, 0.85, 0.85], valign: "middle", border: { type: "solid", pt: 3, color: BG }, objectName: "Options" });
}
{
  const s = slide("Know these limits before you try it", `Before you try this, let me be open about what can go wrong, and about what I did not test.
    On the left, three traps. If the boost makes request and limit equal for both CPU and memory, the pod changes its quality of service class. Kubernetes then refuses to shrink it, and it stays big. My webhook now refuses that kind of boost.
    A bigger request may not fit on a full cluster, so the pod can stay pending.
    And if a container crashes later, it starts again without the boost.
    On the right, what I did not test. This was one server type in one region, with two demo services. The traffic test used only Python. So take the method, and measure your own service.`);
  const list = (t, x, h, c) => { panel(s, x, 1.8, 5.7, 4.75); text(s, h, x + 0.4, 2.1, 5, 0.5, { fontSize: 26, bold: true, color: c }); text(s, t.flatMap(([a, b], i) => [{ text: a, options: { bold: true, breakLine: true } }, { text: b, options: { color: MUTED, fontSize: 18, breakLine: i < t.length - 1, paraSpaceAfter: 16 } }]), x + 0.4, 2.9, 4.95, 3.5, { fontSize: 22 }); };
  list([["The pod stays big", "If the boost changes its QoS class, the shrink is refused"], ["The pod stays pending", "The bigger request may not fit on a full cluster"], ["Crashes are slow", "A restarted container gets no boost"]], 0.8, "What can go wrong", CORAL);
  list([["Other hardware", "One server type, in one region"], ["Your service", "Two demo apps, Java and Python"], ["Traffic jumps on full servers", "Tested with Python only, with free CPU"]], 6.8, "What I did not test", AMBER);
}
{
  const s = slide("Three things to do this week", `To finish, three things you can do this week.
    One: measure how many cores your startup uses, and set the limit to that number.
    Two: if your pods start on full servers, reserve that CPU, but only while they start.
    Three: when they are ready, give back the reservation, and keep the limit.
    The paper, the code and all ${runs} test results are in the repository on the screen. Try to prove me wrong. I would love to see your numbers.
    Thank you for watching.`);
  [["Measure", "how many cores your startup uses, and set the limit to match", AMBER], ["Boost", "the reservation, only if pods start on full servers", GREEN], ["Keep the limit", "when you give the reservation back", GREEN]].forEach(([h, b, c], i) => { const y = 1.8 + i * 1.2; panel(s, 0.8, y, 11.7, 1.0); text(s, h, 1.15, y, 3.1, 1.0, { fontSize: 25, bold: true, color: c, valign: "middle" }); text(s, b, 4.3, y, 8.0, 1.0, { fontSize: 20, valign: "middle" }); });
  text(s, "Paper, code and every test result", 0.8, 5.65, 11, 0.4, { fontSize: 18, color: MUTED });
  text(s, [{ text: "github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s", options: { hyperlink: { url: "https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s" }, color: GREEN, bold: true } }], 0.8, 6.05, 11.7, 0.6, { fontSize: 26 });
}

// pptxgenjs cannot write theme colors, so put them into the finished file.
async function applyTheme(file, theme) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file)), out = new JSZip(); // copied without folder entries, which some readers reject
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    let body = await f.async("nodebuffer");
    if (/^ppt\/theme\/theme\d+\.xml$/.test(f.name)) {
      let xml = body.toString("utf8");
      for (const [slot, hex] of Object.entries(theme.colors)) xml = xml.replace(new RegExp(`<a:${slot}>.*?</a:${slot}>`, "s"), `<a:${slot}><a:srgbClr val="${hex}"/></a:${slot}>`);
      body = xml.replace(/<a:clrScheme name="[^"]*"/, `<a:clrScheme name="${theme.name}"`);
    }
    out.file(f.name, body, { createFolders: false });
  }
  fs.writeFileSync(file, await out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
(async () => { await pres.writeFile({ fileName: OUT }); await applyTheme(OUT, THEME); console.log("wrote", OUT); })();
