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
//      shrink CPU back to the recorded baseline — no restart, no eviction.

import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';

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
// CPU quantity helpers ("500m" <-> millicores)
// ---------------------------------------------------------------------------
function parseCpu(q) {
  if (q == null) return null;
  q = String(q).trim();
  return q.endsWith('m') ? Math.round(parseFloat(q.slice(0, -1))) : Math.round(parseFloat(q) * 1000);
}
function fmtCpu(m) {
  return m % 1000 === 0 ? String(m / 1000) : `${m}m`;
}

// ---------------------------------------------------------------------------
// Boost policy evaluation
// ---------------------------------------------------------------------------
function matchesSelector(labels, selector) {
  const ml = selector?.matchLabels || {};
  return Object.entries(ml).every(([k, v]) => labels?.[k] === v);
}

// Returns the boosted CPU quantity for a policy. Supports percentage increase
// ("+300%") or a fixed absolute target ("2000m" / "2"). `field` is "request"
// or "limit".
function computeCpu(cp, field, originalCpu) {
  const pct = cp.percentageIncrease?.value;
  if (pct != null) {
    const o = parseCpu(originalCpu);
    return o == null ? null : fmtCpu(Math.ceil(o * (1 + pct / 100)));
  }
  if (cp.cpu?.[field] != null) return cp.cpu[field];
  return originalCpu;
}

// Build JSONPatch ops that inflate matched containers' CPU, and record the
// original request/limit values keyed by container name.
function buildPatches(pod, boost) {
  const patches = [];
  const originals = {};
  const containers = pod.spec?.containers || [];
  const policies = boost.spec?.resourcePolicy?.containerPolicies || [];
  for (const cp of policies) {
    containers.forEach((c, i) => {
      if (cp.containerName && c.name !== cp.containerName) return;
      const req = c.resources?.requests?.cpu;
      const lim = c.resources?.limits?.cpu;
      if (req == null && lim == null) return; // nothing to boost
      const newReq = computeCpu(cp, 'request', req);
      const newLim = computeCpu(cp, 'limit', lim);
      // NOTE: for the demo the workload always declares requests/limits, so a
      // straight `replace` is safe. A production build would ensure the
      // resources/requests/limits objects exist before patching.
      if (newReq != null && newReq !== req) {
        patches.push({ op: 'replace', path: `/spec/containers/${i}/resources/requests/cpu`, value: newReq });
      }
      if (newLim != null && newLim !== lim) {
        patches.push({ op: 'replace', path: `/spec/containers/${i}/resources/limits/cpu`, value: newLim });
      }
      originals[c.name] = { request: req ?? null, limit: lim ?? null };
    });
  }
  return { patches, originals };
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
function admissionResponse(uid, allowed, patch, msg) {
  const r = { apiVersion: 'admission.k8s.io/v1', kind: 'AdmissionReview', response: { uid, allowed } };
  if (patch && patch.length) {
    r.response.patchType = 'JSONPatch';
    r.response.patch = Buffer.from(JSON.stringify(patch)).toString('base64');
  }
  if (msg) r.response.status = { message: msg };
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
    let matched = null;
    let patches = [];
    let originals = {};
    for (const b of boosts) {
      if (matchesSelector(pod.metadata?.labels, b.spec?.selector)) {
        const r = buildPatches(pod, b);
        patches = r.patches;
        originals = r.originals;
        matched = b;
        break;
      }
    }
    if (!matched) return sendJson(res, admissionResponse(uid, true));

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

    log(`BOOST ${ns}/${pod.metadata?.name} via ${matched.metadata.name} (+${patches.length} patch ops)`);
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
  const containers = Object.entries(original).map(([cname, r]) => ({
    name: cname,
    resources: {
      requests: { cpu: r.request },
      limits: { cpu: r.limit },
    },
  }));
  await api(`/api/v1/namespaces/${ns}/pods/${name}/resize`, {
    method: 'PATCH',
    ctype: 'application/strategic-merge-patch+json',
    body: { spec: { containers } },
  });
}

async function markReverted(ns, name) {
  await api(`/api/v1/namespaces/${ns}/pods/${name}`, {
    method: 'PATCH',
    ctype: 'application/merge-patch+json',
    body: { metadata: { annotations: { [ANN.reverted]: 'true' } } },
  });
}

function shouldRelease(pod, policy) {
  if (policy?.podCondition) {
    const c = (pod.status?.conditions || []).find(
      (x) => x.type === policy.podCondition.type && x.status === policy.podCondition.status,
    );
    if (c) return true;
  }
  if (policy?.fixedDuration) {
    const v = policy.fixedDuration.value || 0;
    const unit = policy.fixedDuration.unit || 'Seconds';
    const ms = v * (unit === 'Minutes' ? 60000 : 1000);
    if (pod.metadata?.creationTimestamp && Date.parse(pod.metadata.creationTimestamp) + ms < Date.now()) return true;
  }
  return false;
}

// In-memory guard against concurrent duplicate releases (watch + resync races).
const releasing = new Set();

async function reconcile(pod) {
  const meta = pod.metadata || {};
  const annos = meta.annotations || {};
  if (!annos[ANN.boostName] || annos[ANN.reverted] === 'true') return;
  const ns = meta.namespace;
  const name = meta.name;
  const policy = JSON.parse(annos[ANN.policy] || '{}');
  if (!shouldRelease(pod, policy)) return;
  const original = JSON.parse(annos[ANN.original] || '{}');
  const key = `${ns}/${name}`;
  if (releasing.has(key)) return;
  releasing.add(key);
  try {
    await revertPod(ns, name, original);
    await markReverted(ns, name);
    log(`RELEASE ${ns}/${name}: CPU reverted to ${JSON.stringify(original)}`);
  } catch (e) {
    log(`release failed ${ns}/${name}: ${e.message}`);
  } finally {
    releasing.delete(key);
  }
}

// Full-cluster resync (safety net in addition to the watch).
async function resync() {
  const data = await api('/api/v1/pods?limit=1000');
  for (const p of data.items || []) await reconcile(p);
}

// Streaming watch of all pods, reconciled on ADDED/MODIFIED events.
async function watch() {
  const data = await api('/api/v1/pods?limit=1000');
  let rv = data.metadata.resourceVersion;
  for (const p of data.items || []) await reconcile(p);

  const res = await fetch(`${API}/api/v1/pods?watch=true&resourceVersion=${rv}&allowWatchBookmarks=true&timeoutSeconds=600`, {
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json' },
  });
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
      try {
        const evt = JSON.parse(line);
        if (evt.object) await reconcile(evt.object);
      } catch {
        /* skip malformed line */
      }
    }
  }
}

async function runController() {
  setInterval(async () => {
    try {
      await resync();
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

const health = http.createServer((req, res) => {
  if (req.url === '/healthz' || req.url === '/readyz') {
    res.writeHead(200);
    res.end('ok\n');
  } else {
    res.writeHead(404);
    res.end();
  }
});
health.listen(HEALTH_PORT, () => log(`health server on :${HEALTH_PORT}`));

const webhook = https.createServer(
  { cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) },
  (req, res) => {
    log(`REQ ${req.method} ${req.url}`);
    const pathname = (req.url || '').split('?')[0];
    if (req.method === 'POST' && pathname === '/mutate') return handleMutate(req, res);
    res.writeHead(404);
    res.end();
  },
);
webhook.listen(WEBHOOK_PORT, () => log(`webhook server on :${WEBHOOK_PORT}`));

log('startup-cpu-boost controller + webhook started');
runController();
