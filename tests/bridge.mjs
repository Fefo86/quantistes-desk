import {readFileSync as file} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const tags={};
for(const name of ['qt-dynamic-p-history','qt-physical-data']){
  tags[name]={textContent:file(new URL('../desk/data/'+name+'.txt',import.meta.url),'utf8')};
}
const env={Blob,Response,DecompressionStream,atob,document:{getElementById:name=>tags[name]}};
env.window=env;env.self=env;
const context=vm.createContext(env);
for (const name of ['volatility/core-data','volatility/core-fit','volatility/core-cert','volatility/core-lab-engine',
  'volatility/core-marks','volatility/core-bounds','volatility/core-intraday','volatility/quant-core-script',
  'probability/qt-dynamic-p-core','lab/bridge']){
  vm.runInContext(file(new URL('../desk/'+name+'.js',import.meta.url),'utf8'),context,{filename:name+'.js'});
}
const B=env.QLBridge,Q=env.QuantCore;
assert.throws(()=>B.snapshot(),/Calcola/);
await Promise.all([B.ready(),B.ready()]);
assert.equal(B.dates().length,224);
const days=B.days();
assert.equal(days.length,859);
assert.equal(B.rv('2023-06-01').length,0);
assert.equal(B.rv('2023-06-02T09:45:00').length,1);
assert.equal(B.rv().length,859);
const first=days[0].c;
let expected=0;
for(let t=4;t<375;t+=5)expected+=Math.log((1+first[t]/1e5)/(1+(t>4?first[t-5]/1e5:0)))**2;
assert.ok(Math.abs(B.rv()[0]-expected)<1e-14);
first[5]=Infinity;
assert.equal(B.rv().length,859);
const real=Q.compute;
let last;
Q.compute=(rows,cfg)=>{
  const report=Q.report(real(rows,cfg));
  last={parsed:{rows},stale:false,result:Q.hydrate(report)};
  return last.result;
};
const snap=await B.historical();
assert.equal(snap.expiry,'2026-11-19');
assert.ok(snap.q&&snap.p&&snap.smile.length>=10);
assert.equal(snap.spot,7400.81);
assert.ok(Math.abs(snap.forward-7399.55)<.01);
assert.ok(Math.abs(snap.sigma-.375855)<.00001);
assert.ok(Math.abs(snap.q.survival(snap.q.quantile(.4))-.6)<1e-7);
assert.equal(snap.p.n,220);
assert.equal(snap.p.trainedThrough,'2026-11-16');
assert.equal(snap.p.paths[0].length,376);
assert.ok(Math.abs(snap.p.weights.reduce((a,b)=>a+b)-1)<1e-9);
assert.ok(snap.p.ess>75);
const data=JSON.parse(gunzipSync(Buffer.from(tags['qt-physical-data'].textContent,'base64')));
const test=data.snapshots.at(-2);
assert.ok(Math.abs(snap.p.paths[0].at(-1)-data.snapshots[0].outcome*test.q_sigma_pts/test.spot_quote)<1e-12);

// Reproduce the original 09:45 engine on a private copy. Any change to its
// weights or the path quantization should be caught here before publication.
const priorSource=file(new URL('../desk/probability/quantistes-physical-runtime.js',import.meta.url),'utf8');
const kernel=vm.runInNewContext(priorSource.slice(priorSource.indexOf('function decodePath('),priorSource.indexOf('function wsum('))+'\ncomputeModel;',
  {ST:{data},clamp:(x,a,b)=>Math.max(a,Math.min(x,b))});
const native=kernel(test,'kernel');
assert.equal(native.n,snap.p.n);
assert.ok(Math.abs(native.ess-snap.p.ess)<1e-8);
for(let i=0;i<native.n;i++){
  assert.ok(Math.abs(native.w[i]-snap.p.weights[i])<1e-12);
  for(let j=0;j<375;j++)for(const [field,k] of [['paths','c'],['highs','h'],['lows','l']])
    assert.ok(Math.abs(snap.p[field][i][j+1]-native.p[i][k][j]*native.sigma/test.spot_quote)<1e-12);
}

// Check the active desk independently. Future quotes cannot affect the spot.
env.Desk={state:last};
const earlier=B.snapshot();
assert.equal(earlier.p,null);
last.parsed.rows.push(...last.parsed.rows.map(row=>({...row,spot:1,time:'2026-11-19T10:00:00'})));
const state=env.QuantistesDynamicCore.state;
const m=state.model={kind:'P09_OPTION',date:snap.expiry,expiry:snap.expiry,spot:snap.spot,
  cutoff:'09:45:00',H:375,weights:snap.p.weights,
  records:snap.p.paths.map((path,i)=>({d:data.snapshots[i].date,c:path.slice(1),l:snap.p.lows[i].slice(1),h:snap.p.highs[i].slice(1)}))};
assert.equal(B.snapshot().p,null);
last.parsed.rows.splice(last.parsed.rows.length/2);
const iso='2026-11-19T14:45:00Z';
env.DeskMeasures={stamp:Date.parse};
const ladder={signed:true,dealer_position_identified:true,option_class:'SPXW',expiry:snap.expiry,pmSettled:true,
  units:'ES_DELTA_EQUIVALENT',spot_spx:snap.spot,asof:iso,available_at:iso,
  rows:[7350,7400,7450].map(strike=>({strike,gamma:1,charm:-1,vanna:0}))};
env.QuantistesConfluence={evidence:()=>({ladder})};
const report={g:'cta',scope:'SPX',k:'flow',mode:'published',enabled:true,verified:'manual',currency:'USD',
  v:-1200000,asof:snap.expiry,pub:Date.parse(iso)};
env.SystematicUI={snapshot:()=>({publishedAllocators:{cut:Date.parse(iso),readings:[report]}})};
const current=B.snapshot();
assert.equal(current.context.dealer.rows.length,3);
assert.equal(current.context.allocators.length,1);
ladder.available_at='2026-11-19T14:45:01Z';report.pub++;
assert.equal(B.snapshot().context.dealer,null);
assert.equal(B.snapshot().context.allocators.length,0);
assert.equal(current.spot,earlier.spot);
assert.equal(current.p.n,snap.p.n);
current.p.paths[0][1]=100;
assert.notEqual(m.records[0].c[0],100);
m.cutoff='09:46:00';
assert.equal(B.snapshot().p,null);
m.cutoff='09:45:00';
m.records.at(-1).d=snap.expiry;
assert.equal(B.snapshot().p,null);
last.stale=true;
assert.throws(()=>B.snapshot(),/Calcola/);
last.stale=false;
last.result.ws.qAudit.passed=false;
assert.throws(()=>B.snapshot(),/Calcola/);
const blocked=await B.historical('2026-11-20');
assert.equal(blocked.q,null);
assert.ok(blocked.smile.length>=5);
assert.ok(blocked.p);
await assert.rejects(B.historical('2026-11-22'),/assente/);
console.log('Bridge SPXW OK ·',snap.asof,'· σ',snap.sigma,'· P',snap.p.n,'· ESS',snap.p.ess,'·',days.length,'RV');
