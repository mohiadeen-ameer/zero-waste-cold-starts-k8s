// Zero-Waste Cold Starts — startup-cpu-boost controller
//
// A from-scratch implementation (no third-party runtime dependencies) of a
// mutating admission webhook + in-place pod resize controller:
//
//   1. Webhook (mutating admission, POST /mutate): on Pod CREATE, if the pod's
//      labels match a StartupCPUBoost in its namespace, inflate the container's
//      CPU requests/limits BEFORE scheduling and record the original values in
//      annotations.
//   2. Controller (reconcile loop over watched pods): once the pod is Ready
//      (or a fixed duration has elapsed), PATCH the pods/resize subresource to
//      shrink CPU back to the recorded baseline — no restart, no eviction. The
//      pod is marked reverted only after the kubelet reports the original CPU.
//
// Run two or more replicas. Every replica serves the webhook and every replica
// reconciles: all steps are idempotent and all state is on the pod, so there is no
// leader to elect and no failover delay.

import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import { matchesSelector, planBoost, resizeBody, resizeProblem, shouldRelease, shrinkState } from './boost.js';

// ---------------------------------------------------------------------------
// Configuration (overridable via env in the Deployment)
// ---------------------------------------------------------------------------
const WEBHOOK_PORT = Number(process.env.WEBHOOK_PORT || 8443);
const HEALTH_PORT = Number(process.env.HEALTH_PORT || 8080);
const TLS_CERT = process.env.TLS_CERT_PATH || '/etc/webhook/certs/tls.crt';
const TLS_KEY = process.env.TLS_KEY_PATH || '/etc/webhook/certs/tls.key';
const API = `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`;

const ANN = {
  boostName: 'scaling.example.com/boost-name',
  original: 'scaling.example.com/original-resources',
  policy: 'scaling.example.com/release-policy',
  boosted: 'scaling.example.com/boosted',
  reverted: 'scaling.example.com/reverted',
};
const BOOST_API = '/apis/scaling.example.com/v1alpha1';

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = () => fs.readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8');
const esc = (s) => String(s).replace(/~/g, '~0').replace(/\//g, '~1');

// ---------------------------------------------------------------------------
// Kubernetes API helper (uses in-cluster ServiceAccount credentials; the API
// server CA is trusted via the NODE_EXTRA_CA_CERTS env var in the container).
// ---------------------------------------------------------------------------
async function api(path, { method = 'GET', body, ctype } = {}) {
  const headers = { Authorization: `Bearer ${token()}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = ctype || 'application/json';
  const res = await fetch(API + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    const e = new Error(`API ${method} ${path} -> ${res.status}: ${text}`);
    e.status = res.status;
    throw e;
  }
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Boost CR cache (namespace-scoped, 3s TTL)
// ---------------------------------------------------------------------------
const boostCache = new Map();
async function getBoosts(ns) {
  const c = boostCache.get(ns);
  if (c && Date.now() - c.ts < 3000) return c.items;
  const data = await api(`${BOOST_API}/namespaces/${ns}/startupcpuboosts`);
  const items = data.items || [];
  boostCache.set(ns, { ts: Date.now(), items });
  return items;
}

// ---------------------------------------------------------------------------
// Admission webhook
// ---------------------------------------------------------------------------
function admissionResponse(uid, allowed, patch, msg, warnings) {
  const r = { apiVersion: 'admission.k8s.io/v1', kind: 'AdmissionReview', response: { uid, allowed } };
  if (patch && patch.length) {
    r.response.patchType = 'JSONPatch';
    r.response.patch = Buffer.from(JSON.stringify(patch)).toString('base64');
  }
  if (msg) r.response.status = { message: msg };
  if (warnings) r.response.warnings = warnings;
  return r;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}
function sendJson(res, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function handleMutate(req, res) {
  let review;
  try {
    review = JSON.parse(await readBody(req));
  } catch {
    return sendJson(res, admissionResponse('', true, null, 'bad request'));
  }
  const request = review.request || {};
  const pod = request.object || {};
  const uid = request.uid;
  try {
    const ns = request.namespace;
    const boosts = await getBoosts(ns);
    const matched = boosts.find((b) => matchesSelector(pod.metadata?.labels, b.spec?.selector));
    if (!matched) return sendJson(res, admissionResponse(uid, true));
    const who = `${ns}/${pod.metadata?.name || pod.metadata?.generateName}`;
    const { patches, originals, skip } = planBoost(pod, matched);
    if (skip) {
      log(`SKIP ${who} via ${matched.metadata.name}: ${skip}`);
      return sendJson(res, admissionResponse(uid, true, null, null, [`startup CPU boost skipped: ${skip}`]));
    }

    const hasAnnos = pod.metadata?.annotations !== undefined;
    if (!hasAnnos) patches.push({ op: 'add', path: '/metadata/annotations', value: {} });
    const setAnno = (k, v) => {
      patches.push({
        op: hasAnnos && pod.metadata.annotations[k] !== undefined ? 'replace' : 'add',
        path: `/metadata/annotations/${esc(k)}`,
        value: v,
      });
    };
    setAnno(ANN.boostName, matched.metadata.name);
    setAnno(ANN.original, JSON.stringify(originals));
    setAnno(ANN.policy, JSON.stringify(matched.spec?.durationPolicy || {}));
    setAnno(ANN.boosted, 'true');

    log(`BOOST ${who} via ${matched.metadata.name} (+${patches.length} patch ops)`);
    return sendJson(res, admissionResponse(uid, true, patches));
  } catch (e) {
    // Fail open: if we cannot evaluate the policy, allow the pod unmodified.
    log('admission error (failing open)', e.message);
    return sendJson(res, admissionResponse(uid, true, null, 'internal error: allowed without boost'));
  }
}

// ---------------------------------------------------------------------------
// Controller: revert boosted pods in place
// ---------------------------------------------------------------------------
async function revertPod(ns, name, original) {
  await api(`/api/v1/namespaces/${ns}/pods/${name}/resize`, {
    method: 'PATCH',
    ctype: 'application/strategic-merge-patch+json',
    body: resizeBody(original),
  });
}

async function markReverted(ns, name) {
  await api(`/api/v1/namespaces/${ns}/pods/${name}`, {
    method: 'PATCH',
    ctype: 'application/merge-patch+json',
    body: { metadata: { annotations: { [ANN.reverted]: 'true' } } },
  });
}

// In-memory guard against concurrent duplicate work in this replica (watch + resync races).
const releasing = new Set();
const lastWarned = new Map(); // pod UID -> time of the last "not applied yet" log line

async function reconcile(pod) {
  const meta = pod.metadata || {};
  const annos = meta.annotations || {};
  if (!annos[ANN.boostName] || annos[ANN.reverted] === 'true') return;
  if (meta.deletionTimestamp || ['Succeeded', 'Failed'].includes(pod.status?.phase)) return;
  const key = `${meta.namespace}/${meta.name}`;
  if (releasing.has(key)) return;
  releasing.add(key);
  try {
    if (!shouldRelease(pod, JSON.parse(annos[ANN.policy] || '{}'))) return;
    const original = JSON.parse(annos[ANN.original] || '{}');
    const state = shrinkState(pod, original);
    if (state === 'needed') {
      await revertPod(meta.namespace, meta.name, original);
      log(`SHRINK ${key}: requested ${JSON.stringify(original)}`);
    } else if (state === 'done') {
      await markReverted(meta.namespace, meta.name);
      lastWarned.delete(meta.uid);
      log(`RELEASE ${key}: kubelet confirmed ${JSON.stringify(original)}`);
    } else if (!lastWarned.has(meta.uid)) {
      lastWarned.set(meta.uid, Date.now()); // normal for a moment; warn only if it lasts
    } else if (Date.now() - lastWarned.get(meta.uid) > 30000) {
      lastWarned.set(meta.uid, Date.now());
      log(`WAITING ${key}: shrink accepted but not applied (${resizeProblem(pod)})`);
    }
  } catch (e) {
    if (e.status !== 404) log(`release failed ${key}: ${e.message}`); // 404: the pod is gone
  } finally {
    releasing.delete(key);
  }
}

// All pods, page by page. Returns the resourceVersion to watch from.
async function reconcileAll() {
  let cont = '';
  let rv;
  const seen = new Set();
  do {
    const data = await api(`/api/v1/pods?limit=500${cont && `&continue=${encodeURIComponent(cont)}`}`);
    for (const p of data.items || []) {
      seen.add(p.metadata.uid);
      await reconcile(p);
    }
    cont = data.metadata.continue || '';
    rv = data.metadata.resourceVersion;
  } while (cont);
  for (const k of lastWarned.keys()) if (!seen.has(k)) lastWarned.delete(k);
  return rv;
}

// Streaming watch of all pods, reconciled on ADDED/MODIFIED events.
async function watch() {
  const rv = await reconcileAll();

  const res = await fetch(`${API}/api/v1/pods?watch=true&resourceVersion=${rv}&allowWatchBookmarks=true&timeoutSeconds=600`, {
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`watch -> ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const evt = JSON.parse(line);
      if (evt.type === 'ERROR') throw new Error(`watch: ${evt.object?.message}`); // e.g. 410 Gone: list again
      if (evt.type !== 'DELETED' && evt.type !== 'BOOKMARK') await reconcile(evt.object);
    }
  }
}

async function runController() {
  setInterval(async () => {
    try {
      await reconcileAll();
    } catch (e) {
      log('resync error', e.message);
    }
  }, 15000).unref();

  for (;;) {
    try {
      await watch();
    } catch (e) {
      log('watch error, reconnecting', e.message);
      await sleep(3000);
    }
  }
}

// ---------------------------------------------------------------------------
// Servers + entrypoint
// ---------------------------------------------------------------------------
process.on('unhandledRejection', (e) => log('unhandledRejection', e));
process.on('uncaughtException', (e) => log('uncaughtException', e));

let ready = false; // true only while the webhook is listening

const health = http.createServer((req, res) => {
  if (req.url === '/healthz' || req.url === '/readyz') {
    const ok = req.url === '/healthz' || ready;
    res.writeHead(ok ? 200 : 503);
    res.end(ok ? 'ok\n' : 'not ready\n');
  } else {
    res.writeHead(404);
    res.end();
  }
});
health.listen(HEALTH_PORT, () => log(`health server on :${HEALTH_PORT}`));

const webhook = https.createServer(
  { cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) },
  (req, res) => {
    const pathname = (req.url || '').split('?')[0];
    if (req.method === 'POST' && pathname === '/mutate') return handleMutate(req, res);
    res.writeHead(404);
    res.end();
  },
);
webhook.listen(WEBHOOK_PORT, () => {
  ready = true;
  log(`webhook server on :${WEBHOOK_PORT}`);
});

// On shutdown, keep serving while the Service stops sending us requests, then exit.
process.on('SIGTERM', () => {
  log('SIGTERM: draining');
  ready = false;
  setTimeout(() => process.exit(0), 8000);
});

log('startup-cpu-boost controller + webhook started');
runController();
