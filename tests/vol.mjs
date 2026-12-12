import assert from 'node:assert/strict';
import '../desk/lab/vol.js';

const { simulate, call, fit, hurst, fft } = globalThis.QLVol;
const near = (a, b, tol) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol,
  'observed ' + a + ', expected ' + b + ' ± ' + tol);

const p = { spot: 100, forward: 100, T: .25, sigma: .25, rho: -.55, kappa: 2, theta: .04, volvol: .65 };
// Independent Heston P1/P2 inversion (SciPy quad of the unshifted and
// share-measure CFs, then brentq of forward Black calls).
const smile = [.2987889974318463,.2805207295693108,.2619401062430894,
  .2431831831171268,.2250599778212842,.20978385856601428,
  .20029767229399972,.19705223180438242,.19790128047568506]
  .map((iv, i) => ({ iv, strike: 80 + i * 5 }));
const reference = [20.39650593464583,15.787830257498484,11.479976379262439,
  7.640436211868021,4.486929498270534,2.242313008324963,
  .9578993025699027,.3715668597028383,.13879274536732655];
smile.forEach(({ strike }, i) => near(call({ ...p, strike }), reference[i], 1e-9));
const short = { spot: 6123.42, T: 2 / 24 / 365, sigma: .147, kappa: 1.9, theta: .05, volvol: 1.7, rho: -.82 };
near(call({ ...short, strike: 6110 }), 14.69232415136321, 1e-8);
near(call({ ...short, strike: short.spot }), 5.420865084219258, 1e-8);
near(call({ ...short, strike: 6140 }), .6224079625507102, 1e-8);
const flat = { spot: 100, sigma: .2, T: 1, volvol: 0 };
near(call({ ...flat, strike: 100 }), 7.965567455405804, 1e-11);
const fx = { ...flat, volvol: .3, rho: -.7, strike: 100, forward: 100 * Math.exp(.05) };
near(call(fx) * Math.exp(-.05), 10.394218565150162, 1e-9);

// Carr–Madan frequency grid versus independent strike-by-strike inversion.
for (const x of [p, short, flat, fx, { ...short, rho: -.98, volvol: 4 }]) {
  const { atmCall, n, alpha, grid, errorEstimate } = fft(x);
  assert.ok(n >= 1024 && alpha > 0 && errorEstimate < 1e-8);
  assert.ok(grid.length >= 5);
  near(atmCall, call({ ...x, strike: x.forward ?? x.spot }), 1e-8);
  for (const point of grid) near(point.call, call({ ...x, strike: point.strike }), 1e-8);
}

const result = fit({ ...p, rho: -.65, volvol: .45, sigma: .225, smile });
assert.ok(result.rmse < 1e-7 && result.initialRmse > .01 && result.maxError < 1e-6);
for (const name of ['sigma','rho','volvol','theta','kappa']) near(result.params[name], p[name], 1e-6);
assert.ok(result.warnings.some(w => w.includes('Feller')));
assert.equal(result.points.length, 9);
assert.throws(() => fit({ ...p, smile: smile.slice(0, 5) }), /lati/);
assert.throws(() => fit({ ...p, smile: [...smile, smile[0]] }), /duplicati/);

for (const model of ['heston','rough']) {
  const x = { ...p, model, n: 8192, steps: 48, seed: 56 };
  const r = simulate(x), { stats } = r;
  const again = simulate({ ...x, n: 4 });
  assert.deepEqual(r.paths.slice(0, 4), again.paths);
  assert.deepEqual(r.vols.slice(0, 4), again.vols);
  assert.notDeepEqual(again.paths, simulate({ ...x, n: 4, seed: 57 }).paths);
  assert.equal(r.paths.length, x.n);
  assert.equal(r.paths[0].length, x.steps + 1);
  assert.equal(r.paths[0][0], x.spot);
  assert.equal(r.vols[0][0], x.sigma);
  near(stats.mean, p.forward, 3 * stats.forwardSE);
  const meanV = r.vols.reduce((s, v) => s + v.at(-1) ** 2, 0) / x.n;
  if (model === 'heston') {
    near(stats.atmCall, reference[4], 3 * stats.atmSE);
    near(meanV, p.theta + (p.sigma ** 2 - p.theta) * Math.exp(-p.kappa * p.T), .004);
  } else {
    assert.equal(stats.referenceCall, null);
    near(meanV, p.sigma ** 2, .004);
    const first = r.vols.map(v => Math.log(v[1] ** 2 / p.sigma ** 2));
    near(first.reduce((a, b) => a + b, 0) / x.n, -.5 * 1.4 ** 2 * (x.T / x.steps) ** .2, 1e-10);
  }
  // Estimate uncertainty from pair means, not from correlated single paths.
  const half = x.n / 2;
  const pair = Array.from({ length: half }, (_, i) =>
    (r.paths[i * 2].at(-1) + r.paths[i * 2 + 1].at(-1)) / 2);
  near(stats.forwardSE, Math.sqrt(pair.reduce((s, v) => s + (v - stats.mean) ** 2, 0) / (half * (half - 1))), 1e-11);
  const z = simulate({ ...flat, model, n: 2, steps: 12, eta: 0, forward: 103 });
  for (const vol of z.vols) for (const v of vol) near(v, flat.sigma, 1e-12);
  near(z.paths[0].at(-1) * z.paths[1].at(-1), 103 ** 2 * Math.exp(-.04), 1e-9);
  assert.equal(z.stats.forwardSE, null);
}
assert.throws(() => simulate({ ...p, model: 'heston', n: 9 }), /pari/);
assert.throws(() => simulate({ ...p, model: 'rough', hurst: 0 }), /intervallo/);
assert.throws(() => simulate({ ...p, model: 'rough', sigma: NaN }), /intervallo/);
assert.throws(() => simulate({ ...p, model: 'rough', n: 65536, steps: 512 }), /milioni/);
assert.throws(() => hurst(Array(64).fill(1)), /degenere/);
assert.throws(() => hurst(Array(63).fill(1)), /64/);
assert.throws(() => hurst([...Array(64).fill(1), NaN]), /RV/);
const trend = hurst(Array.from({ length: 200 }, (_, i) => Math.exp(.01 * i)));
near(trend.hurst, 1, 1e-11); // Deliberately not clipped to the rough range.
near(trend.r2, 1, 1e-11);
console.log('QLVol OK · prezzi, FFT, fit, MC antitetico, H e limiti');
