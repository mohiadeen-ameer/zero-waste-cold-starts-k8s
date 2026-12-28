// Pure decision logic for the webhook and controller. No I/O, so it can be unit tested:
//   node --test controller/

const SUFFIX = {
  m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15,
  Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50,
};

// Kubernetes quantity ("500m", "2", "1Gi") -> number, or null when unset.
export function parseQuantity(q) {
  if (q == null) return null;
  const m = /^([0-9.]+(?:[eE][+-]?[0-9]+)?)([a-zA-Z]*)$/.exec(String(q).trim());
  if (!m || (m[2] && !(m[2] in SUFFIX))) throw new Error(`invalid quantity: ${q}`);
  return parseFloat(m[1]) * (m[2] ? SUFFIX[m[2]] : 1);
}
export function parseCpu(q) {
  const v = parseQuantity(q);
  return v == null ? null : Math.round(v * 1000);
}
export function fmtCpu(m) {
  return m % 1000 === 0 ? String(m / 1000) : `${m}m`;
}

export function matchesSelector(labels, selector) {
  return Object.entries(selector?.matchLabels || {}).every(([k, v]) => labels?.[k] === v);
}

// QoS class as Kubernetes computes it from container CPU and memory.
export function qosClass(spec) {
  let any = false;
  let guaranteed = true;
  for (const c of [...(spec.containers || []), ...(spec.initContainers || [])]) {
    for (const r of ['cpu', 'memory']) {
      const lim = parseQuantity(c.resources?.limits?.[r]) || 0;
      const req = parseQuantity(c.resources?.requests?.[r] ?? c.resources?.limits?.[r]) || 0;
      if (lim || req) any = true;
      if (!lim || lim !== req) guaranteed = false;
    }
  }
  return !any ? 'BestEffort' : guaranteed ? 'Guaranteed' : 'Burstable';
}

// Boosted millicores for one field. Never lower than what the pod already has.
function target(cp, field, original) {
  const pct = cp.percentageIncrease?.value;
  const t = pct != null ? Math.ceil(original * (1 + pct / 100)) : parseCpu(cp.cpu?.[field]);
  return Math.max(original, t ?? original);
}

// Decide what to do with a new pod. Returns { patches, originals } to boost it, or
// { skip: reason } to leave it alone. Only CPU fields that already exist are changed,
// because a resize cannot remove a field again.
export function planBoost(pod, boost) {
  const spec = structuredClone(pod.spec || {});
  if (spec.resources) return { skip: 'pod-level resources are not supported' };
  const before = qosClass(spec);
  const patches = [];
  const originals = {};
  for (const cp of boost.spec?.resourcePolicy?.containerPolicies || []) {
    for (const [i, c] of (spec.containers || []).entries()) {
      if (cp.containerName && c.name !== cp.containerName) continue;
      if (originals[c.name]) continue; // first matching policy wins
      const req = parseCpu(c.resources?.requests?.cpu);
      const lim = parseCpu(c.resources?.limits?.cpu);
      if (req == null) continue; // nothing to boost
      const newReq = target(cp, 'request', req);
      const newLim = lim == null ? null : Math.max(target(cp, 'limit', lim), newReq);
      if (newReq === req && newLim === lim) continue; // already at or above the boost
      const policy = (c.resizePolicy || []).find((p) => p.resourceName === 'cpu');
      if (policy?.restartPolicy === 'RestartContainer') {
        return { skip: `container ${c.name} restarts on CPU resize, so the shrink would restart it` };
      }
      originals[c.name] = { request: c.resources.requests.cpu, limit: c.resources.limits?.cpu ?? null };
      const set = (kind, value) => {
        patches.push({ op: 'replace', path: `/spec/containers/${i}/resources/${kind}/cpu`, value: fmtCpu(value) });
        c.resources[kind].cpu = fmtCpu(value);
      };
      if (newReq !== req) set('requests', newReq);
      if (newLim !== lim) set('limits', newLim);
    }
  }
  if (!patches.length) return { skip: 'no container has CPU below the boost target' };
  const after = qosClass(spec);
  if (after !== before) {
    return { skip: `boost would change the QoS class from ${before} to ${after}, and Kubernetes would then reject the shrink` };
  }
  return { patches, originals };
}

export function shouldRelease(pod, policy, now = Date.now()) {
  const pc = policy?.podCondition;
  if (pc && (pod.status?.conditions || []).some((c) => c.type === pc.type && c.status === pc.status)) return true;
  const fd = policy?.fixedDuration;
  if (fd && pod.metadata?.creationTimestamp) {
    const ms = (fd.value || 0) * (fd.unit === 'Minutes' ? 60000 : 1000);
    if (Date.parse(pod.metadata.creationTimestamp) + ms < now) return true;
  }
  return false;
}

export function resizeBody(originals) {
  return {
    spec: {
      containers: Object.entries(originals).map(([name, r]) => ({
        name,
        resources: {
          ...(r.request != null && { requests: { cpu: r.request } }),
          ...(r.limit != null && { limits: { cpu: r.limit } }),
        },
      })),
    },
  };
}

// Where a pod is in the shrink:
//   'needed'  the pod spec still asks for the boosted CPU
//   'waiting' the API server accepted the shrink, but the kubelet has not applied it
//   'done'    the running container has the original CPU
export function shrinkState(pod, originals) {
  const same = (actual, want) =>
    (want.request == null || parseCpu(actual?.requests?.cpu) === parseCpu(want.request)) &&
    (want.limit == null || parseCpu(actual?.limits?.cpu) === parseCpu(want.limit));
  let state = 'done';
  for (const [name, want] of Object.entries(originals)) {
    const spec = (pod.spec?.containers || []).find((c) => c.name === name);
    if (!spec) continue;
    if (!same(spec.resources, want)) return 'needed';
    const status = (pod.status?.containerStatuses || []).find((c) => c.name === name);
    if (!same(status?.resources, want)) state = 'waiting';
  }
  return state;
}

export function resizeProblem(pod) {
  const c = (pod.status?.conditions || []).find(
    (x) => (x.type === 'PodResizePending' || x.type === 'PodResizeInProgress') && x.status === 'True',
  );
  return c ? [c.type, c.reason, c.message].filter(Boolean).join(': ') : 'no status from the kubelet yet';
}
