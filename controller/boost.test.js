import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuantity, planBoost, qosClass, resizeBody, shouldRelease, shrinkState } from './boost.js';

const boost = (cpu = { request: '2000m', limit: '2000m' }, extra = {}) => ({
  spec: { resourcePolicy: { containerPolicies: [{ containerName: 'app', cpu, ...extra }] } },
});
const pod = (req, lim, { memReq = '1Gi', memLim = '2Gi', ...rest } = {}) => ({
  spec: {
    containers: [{
      name: 'app',
      resources: {
        requests: { ...(req && { cpu: req }), memory: memReq },
        limits: { ...(lim && { cpu: lim }), memory: memLim },
      },
      ...rest,
    }],
  },
});
const values = (r) => Object.fromEntries(r.patches.map((p) => [p.path.split('/').at(-2), p.value]));

test('quantities', () => {
  assert.equal(parseQuantity('500m'), 0.5);
  assert.equal(parseQuantity('1Gi'), parseQuantity('1024Mi'));
  assert.equal(parseQuantity(undefined), null);
  assert.throws(() => parseQuantity('abc'));
});

test('boosts request and limit, and records the originals', () => {
  const r = planBoost(pod('500m', '500m'), boost());
  assert.deepEqual(values(r), { requests: '2', limits: '2' });
  assert.deepEqual(r.originals, { app: { request: '500m', limit: '500m' } });
});

test('percentage boost', () => {
  const r = planBoost(pod('500m', '500m'), boost(undefined, { percentageIncrease: { value: 100 } }));
  assert.deepEqual(values(r), { requests: '1', limits: '1' });
});

test('never lowers a pod that is already bigger', () => {
  assert.match(planBoost(pod('3', '4'), boost()).skip, /below the boost target/);
  assert.deepEqual(values(planBoost(pod('500m', '4'), boost())), { requests: '2' }); // limit stays at 4
});

test('limit is never left below the boosted request', () => {
  assert.deepEqual(values(planBoost(pod('500m', '500m'), boost({ request: '2000m' }))), { requests: '2', limits: '2' });
});

test('no CPU limit: only the request is boosted and restored', () => {
  const r = planBoost(pod('500m', null), boost());
  assert.deepEqual(values(r), { requests: '2' });
  assert.deepEqual(resizeBody(r.originals).spec.containers[0].resources, { requests: { cpu: '500m' } });
});

test('refuses a boost that changes the QoS class', () => {
  const p = pod('500m', '1000m', { memLim: '1024Mi' });
  assert.equal(qosClass(p.spec), 'Burstable');
  assert.match(planBoost(p, boost()).skip, /from Burstable to Guaranteed/);
  // Guaranteed stays Guaranteed: fine
  assert.ok(planBoost(pod('500m', '500m', { memLim: '1Gi' }), boost()).patches);
  // Guaranteed to Burstable is refused too
  assert.match(planBoost(pod('500m', '500m', { memLim: '1Gi' }), boost({ limit: '2000m' })).skip, /to Burstable/);
});

test('a sidecar without limits keeps the pod Burstable, so the boost is allowed', () => {
  const p = pod('500m', '1000m', { memLim: '1Gi' });
  p.spec.containers.push({ name: 'side', resources: {} });
  assert.ok(planBoost(p, boost()).patches);
});

test('refuses a container that restarts on CPU resize', () => {
  const p = pod('500m', '500m', { resizePolicy: [{ resourceName: 'cpu', restartPolicy: 'RestartContainer' }] });
  assert.match(planBoost(p, boost()).skip, /would restart/);
});

test('release conditions', () => {
  const p = { metadata: { creationTimestamp: '2026-01-01T00:00:00Z' }, status: { conditions: [{ type: 'Ready', status: 'False' }] } };
  const at = (s) => Date.parse('2026-01-01T00:00:00Z') + s * 1000;
  assert.equal(shouldRelease(p, { podCondition: { type: 'Ready', status: 'True' } }), false);
  assert.equal(shouldRelease(p, { fixedDuration: { value: 60, unit: 'Seconds' } }, at(59)), false);
  assert.equal(shouldRelease(p, { fixedDuration: { value: 60, unit: 'Seconds' } }, at(61)), true);
});

test('shrink is done only when the kubelet reports the original CPU', () => {
  const orig = { app: { request: '500m', limit: '500m' } };
  const cpu = (v) => ({ requests: { cpu: v }, limits: { cpu: v } });
  const p = (spec, status) => ({
    spec: { containers: [{ name: 'app', resources: cpu(spec) }] },
    status: { containerStatuses: [{ name: 'app', resources: status && cpu(status) }] },
  });
  assert.equal(shrinkState(p('2', '2'), orig), 'needed');
  assert.equal(shrinkState(p('500m', '2'), orig), 'waiting');
  assert.equal(shrinkState(p('500m'), orig), 'waiting');
  assert.equal(shrinkState(p('0.5', '500m'), orig), 'done');
});
