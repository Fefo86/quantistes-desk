import assert from 'node:assert/strict';
import '../desk/lab/vol.js';
import '../desk/lab/hedges.js';
const H = globalThis.QLHedge;

function near(a, b, tol = 1e-8) {
  assert.ok(Math.abs(a - b) <= tol, 'Atteso ' + b + ', ottenuto ' + a);
}
function series(pattern, count = 64) {
  return Array.from({ length: count }, (_, i) => Float64Array.from(i % 2 ? pattern.map(s => 200 - s) : pattern));
}
const fixture = {
  paths: series([100, 103, 105, 92, 102]),
  vols: Array.from({ length: 64 }, () => Float64Array.of(.2, .24, .17, .21, .22)),
  spot: 100, forward: 101, T: 0.25, costBps: 0, epochs: 4, seed: 43,
  book: [{ side: 'C', qty: 1, strike: 99, iv: .2 }]
};

assert.equal(H.parse(H.template()).length, 2);
assert.deepEqual(H.parse('\uFEFFqty;iv;side;strike\r\n"1";0,20;call;99\r\n'), fixture.book);
assert.throws(() => H.parse('strike,side,qty,iv\n100,C,1,18'));
assert.throws(() => H.parse('strike,side,qty,iv\n100,P,1,'));
assert.throws(() => H.parse('strike,side,qty,iv\n100,P,,0.12'));
assert.throws(() => H.parse('strike,side,qty,side\n100,P,1,0.12'));
assert.throws(() => H.parse('strike,side,qty,iv\n100,Q,1,0.12'));
assert.throws(() => H.parse('strike,side,qty,iv\n100,P,0.5,0.12'));
for (const opts of [{ limit: NaN }, { turnLimit: -1 }, { spot: 0 }, { T: 0 },
  { forward: Infinity }, { costBps: -1 }, { epochs: -2 }, { impactBps: NaN },
  { vols: fixture.vols.slice(1) }, { paths: fixture.paths.slice(0, 62), vols: fixture.vols.slice(0, 62) },
  { paths: series([100, 103, Infinity, 92, 102]) }, { paths: series([100, 101, 100]) }]) {
  assert.throws(() => H.run({ ...fixture, ...opts }));
}

const result = H.run(fixture);
assert.deepEqual(result, H.run(fixture));
assert.equal(result.parameterCount, 97);
assert.equal(result.weights.length, result.parameterCount);
assert.equal(result.difference.rmse.low, null);
assert.equal(result.trainN + result.valN + result.testN, 64);
for (const n of [result.trainN, result.valN, result.testN]) assert.ok(n > 0 && n % 2 === 0);
assert.ok(result.weights.slice(-5).some(w => Math.abs(w) > 1e-6));
assert.ok(result.example.some(r => Math.abs(r.neural - r.hedge) > 1e-6));
assert.ok(result.selectedEpoch >= 1 && result.selectedEpoch <= fixture.epochs);
assert.equal(result.timeline.length, 5);
assert.equal(result.example[1].byStrike[0].iv, .24);
for (const k of ['delta', 'gamma', 'vanna', 'charm', 'neural', 'hedge']) near(result.example.at(-1)[k], 0);
near(result.example.reduce((acc, r) => acc + r.demand, 0), 0);
assert.equal(result.hedgePaths.length, result.testN);
assert.ok(result.delta.es95 >= result.delta.var95 - 1e-8);
assert.ok(result.neural.es95 >= result.neural.var95 - 1e-8);
near(result.delta.mean ** 2 + result.delta.sd ** 2, result.delta.rmse ** 2, 1e-7);

// At nonzero carry, the long call/short put replicates a long forward.
// A short unit of the reference asset cancels all risk on arbitrary paths.
const parity = { ...fixture, book: [fixture.book[0], { ...fixture.book[0], side: 'P', qty: -1 }] };
const p = H.run(parity);
near(p.initial.value, 100 - 99 * 100 / 101);
near(p.initial.delta, 1);
near(p.initial.gamma, 0);
near(p.initial.vanna, 0);
near(p.initial.charm, 0);
near(p.delta.rmse, 0);
near(p.delta.turnover, 2);
const paid = H.run({ ...parity, costBps: 1.7, impactBps: 20 });
const expectedCost = (100 + 100 * 100 / 101) * 100 * (1.7 + 20 / 1000) / 1e4;
near(paid.delta.cost, expectedCost);
near(paid.delta.mean, -expectedCost);
near(paid.example[0].impactBps, -.02);
near(paid.example.at(-1).impactBps, .02);

// Central differences at fixed annual rate, spot, or annual IV.
function initial(spot, vol, T) {
  return H.run({ ...fixture, epochs: 1, paths: series([100, 103, 105, 92, 102]).map(s => s.map(x => x * spot / 100)),
    spot, forward: spot * Math.pow(1.01, T / .25), T, book: [{ ...fixture.book[0], iv: vol }] }).initial;
}
const plus = initial(100.01, .2, .25), minus = initial(99.99, .2, .25);
near((plus.value - minus.value) / .02, result.initial.delta, 5e-5);
near((plus.delta - minus.delta) / .02, result.initial.gamma, 1e-6);
near((initial(100, .2001, .25).delta - initial(100, .1999, .25).delta) / .02, result.initial.vanna, 1e-6);
near((initial(100, .2, .2499).delta - initial(100, .2, .2501).delta) / .0002 / 365, result.initial.charm, 1e-7);
const frozen = H.run({ ...fixture, turnLimit: 0 });
assert.deepEqual(frozen.delta, frozen.neural);
near(frozen.delta.turnover, 0);
const limited = H.run({ ...fixture, limit: .25, turnLimit: .08 });
for (let i = 0; i < limited.example.length - 1; i++) {
  const x = limited.example[i];
  assert.ok(Math.abs(x.demand) <= .080001 && Math.abs(x.neural - (limited.example[i - 1]?.neural || 0)) <= .080001);
  assert.ok(Math.abs(x.hedge) <= .250001 && Math.abs(x.neural) <= .250001);
}

// Changing future test-set payoffs cannot change fitted weights or any action.
const altered = structuredClone(fixture);
for (const r of altered.paths.slice(-result.testN)) r[4] = 140;
const diff = H.run(altered);
assert.deepEqual(diff.weights, result.weights);
assert.equal(diff.selectedEpoch, result.selectedEpoch);
assert.deepEqual(diff.example.slice(0, -1), result.example.slice(0, -1));
assert.notEqual(diff.neural.mean, result.neural.mean);

// No contemporaneous feedback. The first repricing after the opening hedge
// only affects S2. With constrained or zero trades the shift is bounded.
assert.deepEqual(H.stress(fixture).paths, fixture.paths);
assert.deepEqual(H.stress({ ...fixture, moveBps: 10, limit: 0 }).paths, fixture.paths);
const moved = H.stress({ ...fixture, moveBps: 20 });
near(moved.paths[0][1], fixture.paths[0][1]);
near(moved.paths[0][2], fixture.paths[0][2] * Math.exp(20 * result.example[1].demand / 1e7));
assert.ok(moved.paths[0][2] < fixture.paths[0][2]);
assert.throws(() => H.stress({ ...fixture, moveBps: -1 }));
assert.throws(() => H.stress({ ...fixture, moveBps: 100, book: [{ ...fixture.book[0], qty: 1e7 }] }));
const zeros = structuredClone(fixture);
zeros.vols[0][1] = 0;
assert.ok(Number.isFinite(H.run(zeros).neural.rmse));

// Paired Monte Carlo smoke tests on both desk engines, including zeros in QE.
for (const model of ['heston', 'rough']) {
  const params = { model, n: 256, steps: 24, spot: 6500, forward: 6501, T: 1 / 365,
    sigma: .2, seed: 38, epochs: 3, book: H.parse(H.template(6500)) };
  const sim = globalThis.QLVol.simulate(params);
  const out = H.run({ ...params, ...sim });
  assert.equal(out.testN, 66);
  assert.equal(out.difference.pairs, 33);
  for (const k of ['rmse', 'cost', 'mean']) {
    const d = out.difference[k];
    near(d.estimate, out.neural[k] - out.delta[k]);
    assert.ok(d.low < d.estimate && d.high > d.estimate);
  }
  assert.ok(out.delta.rmse > 0 && out.delta.rmse < 4000);
  assert.ok(out.neural.rmse > 0 && out.neural.rmse < 4000);
  assert.equal(out.example[12].spot, sim.paths[out.trainN + out.valN][12]);
  assert.ok(out.timeline.every(row => Object.values(row).every(Number.isFinite)));
}

console.log('SPXW • Hedge dinamico, parità, greche, costi, rete, separazione del test e impatto verificati.');
