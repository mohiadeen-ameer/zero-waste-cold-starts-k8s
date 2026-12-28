// Conf42 DevOps 2027 deck. Numbers come from results/aws via tools/summarize_aws.py --json:
//   npm install pptxgenjs jszip
//   python3 tools/summarize_aws.py --json > aws.json && node tools/generate_deck.js aws.json deck.pptx
const fs = require("fs");
const pptxgen = require("pptxgenjs");
const D = JSON.parse(fs.readFileSync(process.argv[2]));
const OUT = process.argv[3];
const JSZip = require("jszip");

// pptxgenjs cannot write theme colors, so put them into the finished file.
async function applyTheme(file, theme) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/theme\/theme\d+\.xml$/.test(n))) {
    let xml = await zip.file(name).async("string");
    for (const [slot, hex] of Object.entries(theme.colors))
      xml = xml.replace(new RegExp(`<a:${slot}>.*?</a:${slot}>`, "s"), `<a:${slot}><a:srgbClr val="${hex}"/></a:${slot}>`);
    zip.file(name, xml.replace(/<a:clrScheme name="[^"]*"/, `<a:clrScheme name="${theme.name}"`));
  }
  const out = new JSZip(); // without folder entries, which some readers reject
  for (const f of Object.values(zip.files)) if (!f.dir) out.file(f.name, await f.async("nodebuffer"), { createFolders: false });
  fs.writeFileSync(file, await out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

const THEME = { name: "Cold Starts", headFontFace: "Calibri", bodyFontFace: "Calibri", colors: {
  dk1: "14231F", lt1: "FFFFFF", dk2: "4B5B56", lt2: "EEF3F1", accent1: "0E7C66", accent2: "E08A00", accent3: "A9B8B3",
  accent4: "B3392F", accent5: "CFE7E0", accent6: "FCEBCB", hlink: "0E7C66", folHlink: "4B5B56" } };
const pres = new pptxgen();
const C = pres.SchemeColor;
pres.layout = "LAYOUT_16x9";
pres.title = "Zero-Waste Cold Starts on Kubernetes: When In-Place Pod Resize Actually Pays";
pres.author = "Mohiadeen Ameerkhan";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };

const ph = (name, type, x, y, w, h, o) => ({ placeholder: { options: { name, type, x, y, w, h, margin: 0, ...o }, text: "" } });
const num = { x: 9.1, y: 5.2, w: 0.45, h: 0.25, fontSize: 10, color: C.text2, align: "right" };
pres.defineSlideMaster({ title: "COVER", background: { color: C.text1 }, objects: [
  ph("title", "title", 0.6, 1.35, 8.6, 1.5, { fontSize: 38, bold: true, color: C.background1, valign: "bottom", align: "left" }),
  ph("sub", "body", 0.6, 3.05, 8.6, 1.4, { fontSize: 17, color: C.accent5, valign: "top", align: "left" })] });
pres.defineSlideMaster({ title: "CONTENT", background: { color: C.background1 }, slideNumber: num, objects: [
  ph("title", "title", 0.5, 0.35, 9.0, 0.7, { fontSize: 27, bold: true, color: C.text1, valign: "middle", align: "left" })] });
pres.defineSlideMaster({ title: "CLOSE", background: { color: C.text1 }, objects: [
  ph("title", "title", 0.6, 0.45, 8.8, 0.8, { fontSize: 32, bold: true, color: C.background1, valign: "middle", align: "left" })] });

let section;
const sec = (title) => { pres.addSection({ title }); section = title; };
function slide(title, notes, masterName = "CONTENT") {
  const s = pres.addSlide({ masterName, sectionTitle: section });
  s.addText(title, { placeholder: "title" });
  s.addNotes(notes);
  return s;
}
const text = (s, t, x, y, w, h, o = {}) => s.addText(t, { x, y, w, h, isTextBox: true, margin: 0, fontSize: 15, color: C.text1, valign: "top", ...o });
const box = (s, x, y, w, h, o = {}) => s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.07, fill: { color: o.fill || C.background2 }, line: o.line ? { color: o.line, width: 1.5 } : { type: "none" }, objectName: o.name || "Card" });
function card(s, x, y, w, h, head, body, o = {}) {
  box(s, x, y, w, h, o);
  text(s, head, x + 0.18, y + 0.13, w - 0.36, 0.34, { fontSize: o.headSize || 16, bold: true, color: o.headColor || C.text1, valign: "middle" });
  text(s, body, x + 0.18, y + 0.52, w - 0.36, h - 0.62, { fontSize: o.size || 14, color: C.text1 });
}
const arrow = (s, x1, y1, x2, y2) => s.addShape(pres.ShapeType.line, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH: x2 < x1, flipV: y2 < y1, line: { color: C.text2, width: 1.5, endArrowType: "triangle" }, objectName: "Arrow" });
const source = (s, t) => text(s, t, 0.5, 5.2, 8.3, 0.25, { fontSize: 10, color: C.text2, valign: "middle" });
const axis = { catAxisLabelColor: C.text1, valAxisLabelColor: C.text2, catAxisLabelFontSize: 13, valAxisLabelFontSize: 11, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
  dataLabelFontFace: "+mn-lt", dataLabelFontSize: 13, dataLabelColor: C.text1, legendFontFace: "+mn-lt", legendFontSize: 13, legendColor: C.text1,
  valGridLine: { style: "none" }, catGridLine: { style: "none" }, valAxisHidden: true, valAxisLineShow: false };
const bars = (s, labels, series, colors, x, y, w, h, o = {}) => s.addChart(pres.ChartType.bar, series.map((v) => ({ name: v[0], labels, values: v[1] })), {
  x, y, w, h, ...axis, barDir: "col", barGapWidthPct: 45, chartColors: colors, showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0", valAxisMinVal: 0,
  showLegend: series.length > 1, legendPos: "t", altText: o.alt, ...o });
const up = (v, l) => D.startup[v][l];
const x1 = (a, b) => (a / b).toFixed(1) + "×";
const r0 = (v) => Math.round(v);


// ---------------------------------------------------------------------------------------------
sec("The question");
{
  const s = pres.addSlide({ masterName: "COVER", sectionTitle: section });
  s.addText("Zero-Waste Cold Starts on Kubernetes", { placeholder: "title" });
  s.addText([{ text: "When In-Place Pod Resize Actually Pays", options: { breakLine: true, bold: true, fontSize: 24 } },
    { text: "Mohiadeen Ameerkhan, Principal Software Engineer, Dell Technologies", options: { breakLine: true } }, { text: "Conf42 DevOps 2027" }], { placeholder: "sub" });
  s.addNotes("Welcome. This talk is about a popular Kubernetes pattern: give a pod extra CPU while it starts, then take it back without a restart. I built it, measured it, and the result was not quite what I expected.");
}
{
  const s = slide("Services need far more CPU to start than to run", "Java scans classes, wires beans and compiles code. Python AI services import libraries and load a model. Then both go quiet. We measured both on AWS: with a small CPU limit, Java took almost two minutes to become Ready, and most of that was waiting for CPU.");
  card(s, 0.5, 1.4, 4.3, 1.3, "Java (Spring Boot)", "Scans classes, wires beans, compiles hot code, then loads reference data");
  card(s, 0.5, 3.25, 4.3, 1.3, "Python AI (spaCy)", "Imports libraries, loads a language model, then warms it up");
  text(s, `${r0(up("java-control", "idle").mean)} s`, 5.3, 1.35, 4.2, 0.85, { fontSize: 54, bold: true, color: C.accent4 });
  text(s, "for Java to become Ready with a 500m CPU limit", 5.3, 2.2, 4.2, 0.6, { fontSize: 15 });
  text(s, `${r0(up("spacy-control", "idle").mean)} s`, 5.3, 3.2, 4.2, 0.85, { fontSize: 54, bold: true, color: C.accent4 });
  text(s, "for the Python AI service, at the same limit", 5.3, 4.05, 4.2, 0.6, { fontSize: 15 });
  source(s, "Mean of 12 runs each on Amazon EKS, c7g.xlarge nodes");
}
{
  const s = slide("Every fixed CPU size gives something up", "Peak sizing is fast but keeps CPU booked all day. Small sizing is cheap but slow. Raising only the limit is fast when the node has spare CPU, but reserves nothing. A startup boost with in-place resize promises both: reserve the CPU for startup, then hand it back.");
  const W = 3.75, bootW = 1.0;
  [["Peak-sized", "2000m all day: fast, but wasteful", 1, 1, 0], ["Steady-state", "500m all day: cheap, but slow", 0.25, 0.25, 0],
   ["Limit only", "books 500m, may use up to 2000m", 0.25, 1, 0], ["Startup boost", "2000m to start, then 500m", 1, 1, 1]].forEach(([h, b, req, lim, resize], i) => {
    const x = 0.5 + (i % 2) * 4.75, y = 1.25 + Math.floor(i / 2) * 1.95, base = y + 1.65, H = 0.95;
    text(s, [{ text: h, options: { bold: true, color: resize ? C.accent1 : C.text1 } }, { text: `   ${b}`, options: { fontSize: 13, color: C.text2 } }], x, y, 4.5, 0.32, { valign: "middle" });
    const f = (xx, w, hh) => s.addShape(pres.ShapeType.rect, { x: xx, y: base - hh, w, h: hh, fill: { color: resize ? C.accent1 : C.accent3 }, line: { type: "none" }, objectName: "Reserved CPU" });
    const l = (xx, yy, w, hh) => s.addShape(pres.ShapeType.line, { x: xx, y: yy, w, h: hh, line: { color: C.accent2, width: 2, dashType: "dash" }, objectName: "CPU limit" });
    if (resize) { f(x, bootW, H); f(x + bootW, W - bootW, H / 4); l(x, base - H - 0.03, bootW, 0); l(x + bootW, base - H - 0.03, 0, H * 0.75); l(x + bootW, base - H / 4 - 0.03, W - bootW, 0); }
    else { f(x, W, H * req); l(x, base - H * lim - 0.03, W, 0); }
  });
  s.addShape(pres.ShapeType.rect, { x: 0.5, y: 5.22, w: 0.2, h: 0.14, fill: { color: C.accent3 }, line: { type: "none" }, objectName: "Legend" });
  text(s, "CPU reserved (request)", 0.78, 5.17, 1.9, 0.25, { fontSize: 11, valign: "middle", color: C.text2 });
  s.addShape(pres.ShapeType.line, { x: 2.75, y: 5.29, w: 0.35, h: 0, line: { color: C.accent2, width: 2, dashType: "dash" }, objectName: "Legend" });
  text(s, "CPU limit.  Left part of each chart: startup.  Not to scale.", 3.2, 5.17, 5, 0.25, { fontSize: 11, valign: "middle", color: C.text2 });
}
{
  const s = slide("Request and limit do two different jobs", "This is the key to the whole talk. The limit is a ceiling. The request is your place in the queue: it books space on a node, and it decides your share when everybody wants CPU at once. If you remember one slide, remember this one.");
  card(s, 0.5, 1.35, 4.35, 2.2, "Limit: the speed cap", [
    { text: "The most CPU a container may use", options: { bullet: true, breakLine: true } }, { text: "Above it, the kernel makes the container wait", options: { bullet: true, breakLine: true } },
    { text: "A higher limit helps only if the node has CPU to spare", options: { bullet: true } }], { fill: C.accent6, size: 15, headSize: 19 });
  card(s, 5.15, 1.35, 4.35, 2.2, "Request: the reservation", [
    { text: "What the scheduler sets aside on a node", options: { bullet: true, breakLine: true } }, { text: "Your share of CPU when the node is busy", options: { bullet: true, breakLine: true } },
    { text: "Costs money all day, used or not", options: { bullet: true } }], { fill: C.accent5, size: 15, headSize: 19 });
  text(s, "So which one makes startup fast?", 0.5, 4.0, 9, 0.5, { fontSize: 21, bold: true, color: C.accent1, valign: "middle" });
}
sec("How it works");
{
  const s = slide("The pod starts large, then shrinks without a restart", "A webhook sees the new pod and raises its CPU before it is scheduled, so the scheduler finds a node with real space. When the pod is Ready, a controller asks Kubernetes to resize it. The kubelet changes the CPU quota on the running container. Nothing restarts. The feature is stable since Kubernetes 1.35.");
  const st = [["1  Pod created", "asks for 500m"], ["2  Webhook", "raises CPU to 2000m"], ["3  Scheduler", "finds room for 2000m"], ["4  Container", "starts at full speed"], ["5  Controller", "sees Ready, resizes"], ["6  Steady state", "500m, same container"]];
  st.forEach(([h, b], i) => {
    const row = i < 3 ? 0 : 1, col = row ? 5 - i : i, x = 0.5 + col * 3.1, y = 1.4 + row * 1.75;
    box(s, x, y, 2.6, 1.1, { fill: i === 5 ? C.accent5 : C.background2, line: i === 5 ? C.accent1 : undefined, name: "Step" });
    text(s, h, x + 0.15, y + 0.15, 2.3, 0.35, { fontSize: 17, bold: true, valign: "middle" });
    text(s, b, x + 0.15, y + 0.55, 2.3, 0.4, { fontSize: 14, color: C.text2, valign: "middle" });
  });
  arrow(s, 3.14, 1.95, 3.56, 1.95); arrow(s, 6.24, 1.95, 6.66, 1.95); arrow(s, 8.0, 2.54, 8.0, 3.11); arrow(s, 6.66, 3.7, 6.24, 3.7); arrow(s, 3.56, 3.7, 3.14, 3.7);
  text(s, "The pattern comes from Google's kube-startup-cpu-boost. This talk adds the measurements.", 0.5, 4.55, 9, 0.4, { fontSize: 14, color: C.text2, valign: "middle" });
}
{
  const s = slide("We measured it on AWS, at three node loads", "Four setups. Two of them boost: one takes everything back after startup, the other takes back only the reservation. Three identical test servers on Amazon EKS, with the controller and load generator on a fourth. Each combination ran 12 times, in random order. The noise pod books almost all the CPU that is left, and keeps half or all of the cores busy.");
  card(s, 0.5, 1.3, 2.8, 1.85, "4 setups", "500m only\nHigher limit only: 2000m\nBoost and cap: back to 500m\nBoost, keep the 2000m limit");
  card(s, 3.6, 1.3, 2.8, 1.85, "3 node loads", "Idle\nHalf busy: 2 of 4 cores\nFull: every core busy");
  card(s, 6.7, 1.3, 2.8, 1.85, "2 services", "Java: Spring Boot, loading 2 million rows\nPython AI: spaCy, 20,000 documents");
  text(s, String(Object.values(D.startup).flatMap((v) => Object.values(v)).reduce((a, v) => a + v.n, 0)), 0.5, 3.6, 2.6, 0.95, { fontSize: 60, bold: true, color: C.accent1, valign: "middle" });
  text(s, "startup runs on 3 servers, with no restarts and no failed shrinks", 3.0, 3.6, 6.0, 0.95, { fontSize: 19, valign: "middle" });
  source(s, "Amazon EKS, Kubernetes 1.36, 3 × c7g.xlarge (4 vCPU). An earlier 75-run laptop test gave the same pattern.");
}
sec("What we found");
const L = ["Java", "Python AI"];
const pair = (v, l) => [up("java-" + v, l).mean, up("spacy-" + v, l).mean];
{
  const s = slide("With spare CPU, a higher limit does all the work", "On an idle node, raising the limit makes Java 2.7 times faster and Python twice as fast. The boost adds nothing at all. If your nodes always have spare CPU, you can stop here: change one number in your YAML.");
  bars(s, L, [["500m only", pair("control", "idle")], ["Higher limit only", pair("limit", "idle")], ["Startup boost", pair("webhook", "idle")]], [C.accent3, C.accent2, C.accent1], 0.4, 1.15, 5.9, 3.95, { alt: "Seconds to Ready on an idle node" });
  text(s, x1(up("java-control", "idle").mean, up("java-limit", "idle").mean), 6.6, 1.4, 2.9, 0.8, { fontSize: 50, bold: true, color: C.accent2 });
  text(s, "faster Java, from the limit alone", 6.6, 2.2, 2.9, 0.35);
  text(s, x1(up("spacy-control", "idle").mean, up("spacy-limit", "idle").mean), 6.6, 2.75, 2.9, 0.8, { fontSize: 50, bold: true, color: C.accent2 });
  text(s, "faster Python", 6.6, 3.55, 2.9, 0.35);
  text(s, "The boost adds nothing", 6.6, 4.2, 2.9, 0.4, { bold: true });
  source(s, "Seconds from container start to Ready, idle node, mean of 12 runs");
}
{
  const s = slide("Measure the cores your startup uses", "Why did Python gain less? Because its startup is mostly one thread. It cannot use more than one core, so a 2000m limit is no better than 1000m. Java uses about 1.7 cores. Measure yours: CPU seconds used, divided by start time.");
  bars(s, ["Java, 500m", "Java, 2000m", "Python, 500m", "Python, 2000m"], [["Cores used", [up("java-control", "idle").cores, up("java-limit", "idle").cores, up("spacy-control", "idle").cores, up("spacy-limit", "idle").cores]]], [C.accent2], 0.4, 1.2, 5.6, 3.85, { alt: "Average cores used during startup", dataLabelFormatCode: "0.0" });
  card(s, 6.3, 1.35, 3.2, 1.25, "At 500m", "Both use their whole allowance. CPU is the bottleneck.");
  card(s, 6.3, 2.9, 3.2, 1.5, "At 2000m", "Java uses about 1.7 cores. Python stops at 1, so a 1000m limit is enough.", { fill: C.accent6 });
  source(s, "Average CPU cores used from container start to Ready, idle node, Amazon EKS");
}
{
  const jl = up("java-limit", "full").mean, jw = up("java-webhook", "full").mean, pl = up("spacy-limit", "full").mean, pw = up("spacy-webhook", "full").mean;
  const s = slide("On a full node, the reservation protects startup", "Now the node is full. The limit-only pod still asks for just 500m, so it gets a small share, and its high limit is of little use. The boosted pod asked for 2000m, so it keeps its share. This is where the boost pays.");
  bars(s, L, [["500m only", pair("control", "full")], ["Higher limit only", [jl, pl]], ["Startup boost", [jw, pw]]], [C.accent3, C.accent2, C.accent1], 0.4, 1.15, 5.9, 3.95, { alt: "Seconds to Ready on a full node" });
  text(s, x1(jl, jw), 6.6, 1.4, 2.9, 0.8, { fontSize: 50, bold: true, color: C.accent1 });
  text(s, "faster Java than the limit alone", 6.6, 2.2, 2.9, 0.35);
  text(s, x1(pl, pw), 6.6, 2.75, 2.9, 0.8, { fontSize: 50, bold: true, color: C.accent1 });
  text(s, "faster Python than the limit alone", 6.6, 3.55, 2.9, 0.35);
  source(s, "Seconds from container start to Ready, every core busy, mean of 12 runs");
}
{
  const s = slide("The boost speeds up startup only on a full node", "This puts it together for Java. At idle and at half load the two lines are the same. Only when every core is busy do they split: the limit-only pod takes twice as long, and the boosted pod barely notices.");
  s.addChart(pres.ChartType.line, [["Higher limit only", "java-limit"], ["Startup boost", "java-webhook"]].map(([name, v]) => ({ name, labels: ["Idle", "Half busy", "Full"], values: ["idle", "half", "full"].map((l) => up(v, l).mean) })), {
    x: 0.4, y: 1.15, w: 6.0, h: 3.95, ...axis, chartColors: [C.accent2, C.accent1], lineSize: 3, lineDataSymbolSize: 10, valAxisMinVal: 0, valAxisMaxVal: 100, showLegend: true, legendPos: "t",
    showValue: false, valAxisHidden: false, valAxisLabelFormatCode: "0", altText: "Java startup seconds by node load" });
  card(s, 6.7, 1.4, 2.8, 1.05, "Idle or half busy", "Both take about 40 s");
  card(s, 6.7, 2.75, 2.8, 1.35, "Full", `Limit only: ${r0(up("java-limit", "full").mean)} s\nStartup boost: ${r0(up("java-webhook", "full").mean)} s`, { fill: C.accent5 });
  source(s, "Java, seconds from container start to Ready, Amazon EKS, mean of 12 runs");
}
sec("After startup");
{
  const s = slide("After startup, what should the pod give back?", "Here is a choice most examples skip. When the pod is Ready, you can take back everything, so the pod is held at 500m. Or you can take back only the reservation and leave the high limit in place. The reservation is what you pay for. The limit is free. Both start equally fast. So does it matter? We tested it.");
  card(s, 0.5, 1.35, 4.35, 2.05, "Boost and cap", [
    { text: "Request back to 500m", options: { bullet: true, breakLine: true } }, { text: "Limit back to 500m", options: { bullet: true, breakLine: true } },
    { text: "The pod can never use more than half a core", options: { bullet: true } }], { size: 16, headSize: 20 });
  card(s, 5.15, 1.35, 4.35, 2.05, "Boost, keep the limit", [
    { text: "Request back to 500m", options: { bullet: true, breakLine: true } }, { text: "Limit stays at 2000m", options: { bullet: true, breakLine: true } },
    { text: "The pod can still use spare CPU when it needs it", options: { bullet: true } }], { fill: C.accent5, size: 16, headSize: 20 });
  text(s, "Same startup speed, same reservation. The difference shows up later.", 0.5, 3.8, 9, 0.5, { fontSize: 19, bold: true, color: C.accent1, valign: "middle" });
}
const lat = (v) => D.latency["java-" + v].after_30s.p99;
{
  const s = slide("One processor gave Java pauses of almost 3 seconds", "These are the slowest one percent of Java requests, after the first thirty seconds. The two bad ones have the same cause. With one processor, Java picks its old Serial garbage collector, and one full collection stopped the service for 2.7 seconds. A lot of advice, including my own early version of this talk, says to force one processor with ActiveProcessorCount. Here that brought the pause back. If you keep the limit, Java always sees two processors, and the problem does not arise.");
  bars(s, ["Limit only", "Boost, keep limit", "Boost and cap", "500m only", "Boost, 1 processor"], [["p99 in ms", ["limit", "request", "webhook", "control", "webhook-1p"].map(lat)]], [C.accent2], 0.4, 1.15, 5.9, 3.95, { alt: "Java p99 response time in ms after the first 30 seconds", dataLabelFormatCode: "#,##0", catAxisLabelFontSize: 12 });
  card(s, 6.6, 1.35, 2.9, 1.6, "Why", "With one processor, Java picks the Serial collector. One full pass took 2.7 s.");
  card(s, 6.6, 3.2, 2.9, 1.6, "Be careful with", "-XX:ActiveProcessorCount=1\nIt is common advice, and it hurt here.", { fill: C.accent6, size: 14 });
  source(s, "Slowest 1% of requests (p99) in ms, after the first 30 s, 100 requests/s, median of 6 runs");
}
const fail = (v) => { const r = D.scaleout["spacy-" + v]; return r.reduce((a, x) => a + x.all.failed, 0) / r.reduce((a, x) => a + x.all.n, 0); };
{
  const s = slide("Capped pods failed when traffic jumped", "Now the autoscaler. Two Python pods, then traffic jumps 2.8 times. Capped pods have no room to absorb it, and they also hide the problem: a pod capped at its request can never report more than 100 percent. With a 70 percent target the autoscaler can only grow about 1.4 times per step. Pods that kept the high limit absorbed the jump and lost nothing. These nodes had spare CPU. On full nodes the high limit would help less.");
  bars(s, ["500m only", "Boost and cap", "Limit only", "Boost, keep limit"], [["Failed requests", ["control", "webhook", "limit", "request"].map(fail)]], [C.accent2], 0.4, 1.15, 5.9, 3.95, { alt: "Share of failed requests after a traffic jump", dataLabelFormatCode: "0%" });
  card(s, 6.6, 1.35, 2.9, 1.6, "No room", "A capped pod cannot use the spare CPU next to it.");
  card(s, 6.6, 3.2, 2.9, 1.6, "No signal", "It never reports more than 100%, so the autoscaler adds pods slowly.");
  source(s, "Failed requests in the 5 minutes after a 2.8× traffic jump, Python AI service, 2 rounds per setup");
}
sec("What to do");
{
  const s = slide("Give back the reservation, keep the limit", "This is the whole talk in one table. The last row is the only one with no weak spot in our tests. It starts fast on a full node, it keeps Java's slow requests under control, and it survives a traffic jump. And it reserves the same 500m as the others once it is running.");
  const H = (t) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.text1 } } });
  const good = (t) => ({ text: t, options: { color: C.accent1, bold: true } }), bad = (t) => ({ text: t, options: { color: C.accent4, bold: true } });
  const f = (v) => `${r0(up("java-" + v, "full").mean)} s`, l = (v) => `${r0(lat(v)).toLocaleString("en-US")} ms`, p = (v) => `${r0(fail(v) * 100)}%`;
  const row = (n, v, c, last) => [{ text: n, options: { bold: true } }, c[0](f(v)), c[1](l(v)), c[2](p(v))].map((x) => { x.options = { ...x.options, fill: { color: last ? C.accent5 : C.background1 } }; return x; });
  s.addTable([[H("Setup"), H("Java start, full node"), H("Java slowest 1%"), H("Failed in traffic jump")],
    row("500m only", "control", [bad, bad, bad]), row("Higher limit only", "limit", [bad, good, good]), row("Boost and cap", "webhook", [good, good, bad]), row("Boost, keep the limit", "request", [good, good, good], true)],
    { x: 0.5, y: 1.35, w: 9.0, colW: [2.85, 2.15, 1.85, 2.15], rowH: 0.56, fontSize: 16, color: C.text1, valign: "middle", border: { type: "solid", pt: 0.75, color: C.accent3 }, objectName: "Scorecard" });
  text(s, "All four reserve 500m once running. If nodes always have spare CPU, the higher limit alone is enough.", 0.5, 4.4, 9, 0.5, { fontSize: 15, valign: "middle" });
  source(s, "Amazon EKS. Autoscaling was tested on the Python AI service, on nodes with spare CPU.");
}
{
  const price = 0.145 / 4 * 730, peak = 200 * price, small = 50 * price, usd = (v) => "$" + r0(v).toLocaleString("en-US");
  const s = slide("Not sizing for the peak cuts reserved CPU by 75%", "The money comes from not sizing for the peak. For a hundred pods, that is 200 virtual CPUs against 50. This is arithmetic on list prices, not a measured bill, and it assumes CPU decides how many pods fit on a node. The boost itself is almost free: a forty second start costs less than a tenth of a cent.");
  bars(s, ["Peak-sized (2000m)", "500m after startup"], [["USD per month", [peak, small]]], [C.accent2], 0.4, 1.2, 4.9, 3.85, { alt: "Monthly CPU cost for 100 pods", dataLabelFormatCode: "$#,##0" });
  text(s, usd(peak - small), 5.7, 1.4, 3.8, 0.85, { fontSize: 50, bold: true, color: C.accent1 });
  text(s, "less per month, for 100 pods", 5.7, 2.25, 3.8, 0.35);
  text(s, "< $0.001", 5.7, 2.95, 3.8, 0.85, { fontSize: 50, bold: true, color: C.accent1 });
  text(s, "to boost one pod for a 40-second start", 5.7, 3.8, 3.8, 0.35);
  source(s, "Calculated from list prices: c7g.xlarge on demand, us-east-1, $0.145/hour, 730 hours. Assumes CPU is the constraint.");
}
{
  const s = slide("Check four things before you roll it out", "Four things to check. First, QoS class: if the boost makes requests equal limits for both CPU and memory, the pod becomes Guaranteed, and Kubernetes then refuses every shrink. The pod stays large. Second, a 2000m request may not fit on a full cluster. Third, a container that crashes later restarts without the boost. Fourth, memory: never shrink a memory limit in place.");
  [["QoS class", "If the boost changes it, Kubernetes rejects every shrink and the pod stays large"], ["Scheduling", "A 2000m request can leave the pod Pending, or add a node you soon do not need"],
   ["Crashes", "The boost applies to new pods only. A restarted container starts slowly"], ["Memory", "Boost CPU only. Cutting a memory limit risks an out-of-memory kill"]].forEach(([h, b], i) =>
    card(s, 0.5 + (i % 2) * 4.65, 1.35 + Math.floor(i / 2) * 1.8, 4.35, 1.5, h, b, { size: 16, headSize: 19, fill: i === 0 ? C.accent6 : C.background2 }));
}
{
  const s = slide("Start with the limit, add the boost if nodes run full", "How to decide. Is startup limited by CPU at all? If not, leave it. If yes, measure the cores used and raise the limit to match. If your nodes have spare CPU, stop there. If pods start on full nodes, add the boost and keep the limit. Only cap pods if a policy says you must, and load-test the autoscaler first.");
  const q = (y, t) => { box(s, 0.5, y, 4.4, 0.78, { name: "Question" }); text(s, t, 0.68, y, 4.05, 0.78, { fontSize: 16, bold: true, valign: "middle" }); };
  const a = (y, t, b, fill) => { box(s, 5.9, y, 3.6, 0.78, { fill, name: "Answer" }); text(s, [{ text: t, options: { bold: true, fontSize: 16, breakLine: true } }, { text: b, options: { fontSize: 13 } }], 6.05, y, 3.35, 0.78, { valign: "middle" }); };
  q(1.25, "Is startup limited by CPU?"); q(2.4, "Do pods start on full nodes?"); q(3.55, "Must running pods be capped?");
  a(1.25, "Leave CPU as it is", "More will not help", C.background2); a(2.4, "Raise the limit only", "To the cores that startup uses", C.accent6); a(3.55, "Boost and cap", "Load-test the autoscaler first", C.background2);
  [1.25, 2.4, 3.55].forEach((y, i) => { arrow(s, 4.95, y + 0.39, 5.85, y + 0.39); text(s, i === 2 ? "yes" : "no", 5.15, y + 0.1, 0.5, 0.25, { fontSize: 12, color: C.text2, align: "center" });
    arrow(s, 1.2, y + 0.8, 1.2, y + 1.13); text(s, i === 2 ? "no" : "yes", 1.35, y + 0.83, 0.5, 0.25, { fontSize: 12, color: C.text2, valign: "middle" }); });
  box(s, 0.5, 4.7, 8.4, 0.6, { fill: C.accent1, name: "Recommended" }); text(s, "Boost, keep the limit: fast starts, and room to absorb traffic", 0.68, 4.7, 8.0, 0.6, { fontSize: 17, bold: true, color: C.background1, valign: "middle" });
}
{
  const s = slide("Take these three things home", "Three things. Measure the cores your startup uses, and set the limit to that. If pods start on full nodes, reserve that CPU for startup only. And afterwards give back the reservation, not the limit. The code, the paper and every raw result are in the repository. Thank you.", "CLOSE");
  ["Measure the cores your startup uses, and set the limit to match", "Reserve that CPU at startup if pods start on full nodes", "Then give back the reservation, and keep the limit"].forEach((t, i) => {
    s.addText(String(i + 1), { shape: pres.ShapeType.ellipse, x: 0.6, y: 1.55 + i * 0.85, w: 0.55, h: 0.55, fill: { color: C.accent1 }, color: C.background1, bold: true, fontSize: 18, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: "Number" });
    text(s, t, 1.4, 1.55 + i * 0.85, 8.0, 0.55, { fontSize: 20, color: C.background1, valign: "middle" });
  });
  text(s, [{ text: "Code, paper and all raw results", options: { breakLine: true, color: C.accent5 } }, { text: "github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s", options: { bold: true, hyperlink: { url: "https://github.com/mohiadeen-ameer/zero-waste-cold-starts-k8s" }, color: C.background1 } }], 0.6, 4.35, 8.8, 0.7, { fontSize: 16 });
}

(async () => { await pres.writeFile({ fileName: OUT }); await applyTheme(OUT, THEME); console.log("wrote", OUT); })();
