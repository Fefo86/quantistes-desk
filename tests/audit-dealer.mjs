import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import assert from 'node:assert/strict';
import { correctDealer } from '../scripts/correct-dealer.mjs';

const read = path => readFileSync(new URL('../desk/' + path, import.meta.url), 'utf8');
const env = () => {
  const values = {};
  const win = {
    values, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById: id => values[id] ||= { value: '' }
    }
  };
  win.window = win;
  return createContext(win);
};
function load(c, file, corrected, anchor = '', expose = '') {
  let src = read(file);
  if (corrected) src = correctDealer(file, src);
  if (anchor) {
    assert.ok(src.includes(anchor));
    src = src.replace(anchor, 'window.probe={' + expose + '};\n' + anchor);
  }
  runInContext(src, c, { filename: file });
  return c.probe;
}
function near(x, y, tol = 1e-10) {
  assert.ok(Math.abs(x - y) <= tol, 'Atteso ' + y + ', ottenuto ' + x);
}
const flowFile = 'dealer/flow-probability-engine.js';
const advanced = 'dealer/flow-advanced-v3.js';
const signed = 'terminal/quantistes-v13-runtime.js';
for (const f of [flowFile, advanced, signed]) {
  const src = read(f);
  assert.throws(() => correctDealer(f, src + src));
  assert.throws(() => correctDealer(f, 'Sorgente diverso'));
  assert.equal(correctDealer('other.js', src), src);
}

const prices = [99.45, 99.5, 99.5, 100, 100.5, 100.5, 100.55, 100.8];
function scenario(corrected = true) {
  const c = env();
  const x = load(c, flowFile, corrected, 'root.FlowProbability=', corrected ? 'build,bridgeMinCDF,bridgeHits' : 'build');
  // Uniform terminal prices [99,102]. The two ATM close tails differ.
  const cdf = k => Math.min(1, Math.max(0, (k - 99) / 3));
  const q = { F: 100.5, cdf, survival: k => 1 - cdf(k), quantile: p => 99 + 3 * p };
  const flow = { spots: [95, 105], reference: 100, gamma: [0.2, 1], charm: [-0.5, 3],
    levels: prices.map(price => ({ price, z: price - 100 })),
    result: { T: 1 / 365, cfg: { settlement: 100 }, ws: { model: q } } };
  c.FlowDesk = { scenarioSnapshot: () => flow };
  const values = { fpN: 1000, fpSteps: 24, fpBridge: 1, fpSeed: 20261120, fpTarget: 100.5, fpStop: 99.5 };
  for (const [k, v] of Object.entries(values)) c.document.getElementById(k).value = String(v);
  return { c, x, flow, result: x.build() };
}
function inconsistencies(r) {
  let repeated = 0, order = 0, barrier = 0, atZero = 0;
  for (const rec of r.records) {
    const first = Array.from(rec.firstAt, i => i < 0 ? Infinity : i);
    const stop = first[1], target = first[4];
    if (stop !== first[2] || target !== first[5]) repeated++;
    if (stop > first[0] || target > first[6] || first[6] > first[7]) order++;
    if (rec.targetFirst !== (target < stop) || rec.stopFirst !== (stop < target) ||
        rec.tie !== (Number.isFinite(stop) && stop === target)) barrier++;
    if (first[3] !== 0) atZero++;
  }
  return { repeated, order, barrier, atZero };
}
const original = scenario(false).result;
const before = inconsistencies(original);
assert.ok(before.repeated && before.order && before.barrier && before.atZero);
const { c, x, flow, result } = scenario();
assert.deepEqual(inconsistencies(result), { repeated: 0, order: 0, barrier: 0, atZero: 0 });
near(result.levels[3].qClose, result.qUp);
near(result.levels[3].qCloseAnalytic, 2 / 3);
near(result.levels[3].qTouch, 1);
near(result.ESS, result.n, 1e-7);
for (const group of [result.qFirst, result.flowFirst]) near(Object.values(group).reduce((a,b) => a+b, 0), 1);
const derived = load(c, advanced, true, 'root.FlowAdvanced=', 'derive').derive(result);
assert.ok(derived.invariants.every(k => k.pass));
near(derived.levels[3].tail, 2 / 3);
near(derived.atStep[3].Q[0], 1);
for (const row of result.levels) {
  near(row.qTouch, row.flowTouch);
  near(row.qClose, row.flowClose);
  assert.ok(row.qTouch + 1e-12 >= row.qClose);
}
flow.levels = flow.levels.slice(1, 5);
c.values.fpTarget.value = '101.8';
c.values.fpStop.value = '99.8';
c.document.getElementById('fpGamma').value = '0.8';
c.document.getElementById('fpCharm').value = '0.6';
const changed = x.build();
assert.ok(changed.ESS < result.n);
near(changed.weights.reduce((a, b) => a+b, 0), 1);
for (let i = 0; i < result.n; i++) {
  assert.deepEqual(result.records[i].path, changed.records[i].path);
  for (let j = 0; j < 4; j++) assert.equal(result.records[i].firstAt[j+1], changed.records[i].firstAt[j]);
}
for (const row of changed.levels) assert.ok(row.flowTouch + 1e-12 >= row.flowClose);

// Independent reference via the sine expansion of the killed heat kernel
// divided by the unrestricted transition density. This uses no image sum.
function stayInside(lo, hi, y) {
  const width = hi - lo;
  let p = 0;
  for (let n = 1; n <= 80; n++) {
    const a = n * Math.PI / width;
    p += Math.sin(-lo * a) * Math.sin((y - lo) * a) * Math.exp(-a * a / 2);
  }
  return 2 * p / width * Math.sqrt(2 * Math.PI) * Math.exp(y * y / 2);
}
let worstJointError = 0, worstMinError = 0;
for (const y of [-2, -.5, 0, .5, 2]) {
  for (const [a, b] of [[.1, .1],[.5, .5],[.23, .79],[1.2, .5],[1.75, 1.8]]) {
    const lo = Math.min(0,y) - a, hi = Math.max(0,y) + b, n = 2048;
    let survival = 0, minCDF = 0;
    for (let j = 0; j < n; j++) {
      const u = (j + .5) / n;
      const h = (y + Math.sqrt(y*y - 2*Math.log(u))) / 2;
      const p = x.bridgeMinCDF(lo, h, y, u);
      assert.ok(p >= 0 && p <= 1);
      if (h < hi) survival += (1 - p) / n;
      minCDF += p / n;
    }
    const exact = stayInside(lo, hi, y);
    const exactMin = Math.exp(-2 * lo * (lo - y));
    worstJointError = Math.max(worstJointError, Math.abs(survival - exact));
    worstMinError = Math.max(worstMinError, Math.abs(minCDF - exactMin));
  }
}
assert.ok(worstJointError < 0.0004 && worstMinError < 0.0004);
const flat = x.bridgeHits([100,100,99], flow.levels,100,100.5,99.5,0,()=>.5);
assert.equal(flat.firstStop, 2);
assert.equal(flat.firstTarget, -1);

const now = '2026-03-16T10:30:00-04:00';
const snap = { asof: now, es:{last:6040}, vix:{value:22} };
const ladder = { schema:'quantistes.dealer_strikes.v1', option_class:'SPXW', signed:true,
  dealer_position_identified:true, provenance:'PROVIDER_OBSERVED', units:'ES_DELTA_EQUIVALENT', spot_spx:6000,
  es_basis:40, asof:'2026-03-16T10:29:00-04:00', available_at:now, expiry:'2026-03-16',
  iv_slope_volpoints_per_spx:-.05, rows:[
    {strike:5995, gamma:2, vanna:-6, charm:1},
    {strike:6000, gamma:-5, vanna:3, charm:-2},
    {strike:6005, gamma:8, vanna:9, charm:4}
  ] };
const legacy = corrected => {
  const w = env();
  w.QuantistesV12 = {snapshot:()=>snap};
  load(w,'scoreboard/desk-measures.js',false);
  return load(w, signed, corrected,'root.QuantistesConfluence=', 'R,sources,applyDealerObject,hedgeForPath,mapPathMass,getScore');
};
const wrong = legacy(false), d = legacy(true);
const later = { ...ladder, available_at:'2026-03-16T10:30:01-04:00' };
wrong.applyDealerObject(later);
wrong.R.spot = 6010;
assert.ok(wrong.getScore().hasDealer);
assert.equal(wrong.R.spot,6040);
d.applyDealerObject(later);
d.R.spot = 6010;
d.R.vix = 13;
assert.equal(d.getScore().hasDealer,false);
assert.equal(d.R.spot,6010);
assert.equal(d.R.vix,13);
const row = [2200,630,1,-1,2,-3,8,8,3,20260313];
d.R.prototype = [{ mass:.25, row },{ mass:.75, row:[...row.slice(0,2),1,2,3,4,5,5,0,20260313] }];
d.R.scenarioTilt = .6;
const unchanged = d.mapPathMass();
assert.ok(unchanged.every(p=>p.adj===p.mass && p.hedge===null));
for (const invalid of [{spot_spx:'Infinity'}, {expiry:'2026-02-31'}, {iv_slope_volpoints_per_spx:'nan'}]) {
  assert.throws(()=>d.applyDealerObject({...ladder,...invalid}));
}
d.applyDealerObject({...ladder,last_trade_at:'2026-03-16T10:34:59-04:00'});
assert.ok(d.mapPathMass().every(p=>p.hedge===null));
d.applyDealerObject(ladder);
assert.ok(d.getScore().hasDealer);
const hedge=d.hedgeForPath(row);
near(hedge.net,-5*2-6*(-.05)*2-3*5);
near(hedge.components.gamma,-10);
near(hedge.components.vanna,.6);
near(hedge.components.charm,-15);
near(hedge.perStrike.reduce((s,z)=>s+z.gamma+z.vanna+z.charm,0),hedge.net);
near(hedge.perMinute.reduce((s,z)=>s+z.hedge,0),hedge.net);
near(hedge.perMinute.at(-1).price,6012);
const bare=d.mapPathMass();
assert.ok(bare.every(p=>p.adj===p.mass));
d.R.scenarioTilt=.6;
const tilt=d.mapPathMass();
near(tilt.reduce((s,p)=>s+p.adj,0),1);
assert.ok(tilt.some(p=>Math.abs(p.adj-p.mass)>1e-8));
console.log(JSON.stringify({before,after:inconsistencies(result),worstJointError,worstMinError,hedge:hedge.net}));

// End-to-end scalp calculations from a timestamped full dealer inventory.
// Fields in USD expose a possible factor-of-50 or factor-of-100 mistake.
const w=env(), min=60_000, cut=Date.parse(now);
for(const path of ['scoreboard/desk-measures.js','scalping/scalp-engine.js','scalping/scalp-sources.js',
  'scalping/oa-metrics.js','scalping/oa-panels.js'])load(w,path,true);
const unit=w.ScalpSources.unit;
const factor=w.ScalpSources.factor;
near(factor('gamma','USD/1% SPX',6000)*(.01*50*6000**2),1);
near(factor('delta','USD delta',6000)*(50*6000),1);
near(factor('charm','USD delta / min',6000)*(50*6000),1);
near(factor('vanna','USD delta / pt vol',6000)*(50*6000),1);
assert.equal(factor('gamma','USD/1% SPX',null),null);
assert.equal(factor('gamma','N/A',6000),null);
const fields={
  label:'Audit',source:'Fictif',participant:'dealer',dataOrigin:'observed',kind:'inventory',coverage:'full_book',
  gammaSign:'dealer_long_positive',charmClock:'time_to_expiry',expiry:'ALL',timeframe:'daily',units:unit,
  times:[],available:new Map(),meta:new Map(),per:new Map()
};
for(let i=0;i<61;i++){
  const ts=cut+(i-60)*min,iso=new Date(ts).toISOString(),spot=5985+i/4;
  fields.times.push(iso);
  fields.available.set(iso,ts);
  fields.meta.set(iso,{cash:{v:spot,ts},es:{v:spot+40,ts},esContract:'ESM26'});
  fields.per.set(iso,new Map([0,1,2,3,4].map(j=>[5900+j*50,{gamma:2+j,delta:-5,vanna:-6,charm:2+i/60}])));
}
w.DeskFields={strikeBooks:()=>[fields]};
const pack=w.ScalpSources.at(cut)[0], frame=pack.frames.at(-1), options={cutoff:cut,ds:2,div:-.2,dt:1,focus:6000};
const scalp=w.ScalpEngine.analyze(pack,options), reading=scalp.rows.find(p=>p.strike===6000);
assert.ok(scalp.ok && !scalp.stale);
near(scalp.globalGamma,20);
near(scalp.gammaBalancePct,100);
near(scalp.basis,40);
near(reading.localGamma,4);
near(reading.gammaPerTick,-1);
near(reading.stockHedge,5);
near(reading.net,-8-1.2+3);
near(reading.cp,3);
near(reading.dp,reading.net);
const metrics=w.OAMetrics.calculate(pack,frame,scalp,options), target=metrics.rows.find(r=>r.strike===6000);
near(target.cpt,-1);
near(target.gamma,4);
near(target.charm,-3);
near(target.esgFlow,-60);
near(target.escFlow,149.5);
near(metrics.panels.momentum.windows[0].velocity,-1/60);
near(metrics.panels.charmDaily.levels[0].value,-149.5/60);
near(metrics.panels.projections.rows[0].charm,-3.25);
const late={...frame,availableAt:cut+1,rows:[{strike:6000,delta:200,gamma:1e6,charm:50,vanna:0}]};
const revised={...pack,frames:[...pack.frames,late]};
near(w.ScalpEngine.analyze(revised,options).globalGamma,20);
const stale=w.ScalpEngine.analyze(pack,{...options,cutoff:cut+11*min});
assert.ok(stale.stale&&stale.rows.every(r=>r.status==='sospeso'&&r.direction===null));
const gap={...pack,frames:pack.frames.filter(f=>f.ts!==cut-8*min)};
const gapModel=w.OAMetrics.calculate(gap,frame,w.ScalpEngine.analyze(gap,options),options);
assert.equal(gapModel.rows[0].esgFlow,null);
assert.equal(gapModel.rows[0].escFlow,null);
assert.equal(gapModel.panels.momentum.windows[0].velocity,null);
const ambiguity={...pack,frames:[...pack.frames,{...frame}]};
assert.equal(w.ScalpEngine.analyze(ambiguity,options).ok,false);
const labels=new Set();
for(const regime of [-1,1])for(const local of [-1,1])for(const dp of [-1,1])for(const cp of [-1,1]){
  labels.add(w.ScalpEngine.caseId(regime,local,dp,cp));
}
assert.equal(labels.size,16);
assert.equal(w.ScalpEngine.caseId(-1,1,0,1),null);
console.log('Scalp • 16 condizioni, fattori ES, esposizioni firmate, 60 minuti, interruzioni, revisioni e scadenza dello snapshot verificati.');

// A level must have a sign transition or a genuine local maximum.
const topology = corrected => load(env(),'dealer/quantistes-flow-engine.js',corrected,
  "if(document.readyState==='loading')", 'crossings,localPeaks,cliffs,parsedMatrix,withMatrix,sampleAt');
const priorTopo=topology(false), topo=topology(true);
const strikes=[90,95,100,105,110], zeros=[0,0,0,0,0];
assert.ok(priorTopo.crossings(strikes,zeros).length && priorTopo.localPeaks(strikes,zeros).length);
assert.equal(topo.crossings(strikes,zeros).length,0);
assert.equal(topo.localPeaks(strikes,zeros).length,0);
assert.equal(topo.cliffs(strikes,zeros).length,0);
assert.equal(topo.crossings(strikes,[1,0,1,2,3]).length,0);
assert.equal(topo.crossings(strikes,[1,0,0,-1,-2])[0],97.5);
assert.equal(topo.crossings(strikes,[-1,1,2,3,4])[0],92.5);
assert.equal(topo.localPeaks(strikes,[1,2,2,2,1])[0].x,100);
flow.levels=[];
flow.spots=strikes;
flow.gamma=flow.charm=zeros;
flow.positions=[['SPX','P',6070,'2026-03-16',0]];
assert.equal(x.build().levels.length,0);
flow.gamma=[-2,-1,0,1,2];
const exact=x.build();
assert.equal(exact.levels.length,1);
assert.equal(exact.levels[0].family,'GAMMA FLIP');
assert.equal(exact.levels[0].price,100);
near(exact.levels[0].qTouch,1);
const csv='sim_datetime,price,value\n2026-03-16 10:30,101,5\n2026-03-16 10:30,99,-5';
const g=topo.parsedMatrix(csv,'gamma'),ch=topo.parsedMatrix(csv,'charm');
near(topo.sampleAt(g.spots,g.values,100.5),2.5);
assert.throws(()=>topo.parsedMatrix(csv+'\n2026-03-16 10:30,99,-5','gamma'));
assert.throws(()=>topo.parsedMatrix(csv+'\n2026-03-16 10:31,99,-5','gamma'));
const initial=topo.withMatrix({times:[],spots:[]},g);
assert.equal(topo.withMatrix(initial,ch).pairConfirmed,true);
assert.equal(topo.withMatrix(initial,{...ch,date:'2026-03-17'}).pairConfirmed,false);
console.log('Dealer • Zero, picchi, griglie, date e interpolazione verificati.');
