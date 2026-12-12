// Independent replay. Read the immutable bundled snapshots and original P09
// implementation, never current UI state, localStorage or market APIs.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { gunzipSync } from 'node:zlib';
import '../desk/lab/vol.js';

const read = file => readFileSync(new URL('../desk/' + file, import.meta.url), 'utf8');
const archive = name => JSON.parse(gunzipSync(Buffer.from(read('data/' + name + '.txt'), 'base64')));
const p = archive('qt-physical-data');
const h = archive('qt-dynamic-p-history');
const stepMinutes = 5, n = 2048, barrier = .005;
const config = {rho:-.65,kappa:2,volvol:.45,hurst:.1,eta:1.4};
assert.equal(p.feature_cutoff,'09:45 America/New_York');
assert.deepEqual([h.timeZone,h.firstMinute,h.lastMinute,h.minuteCount,h.returnScale],
  ['America/New_York','09:45','15:59',375,100000]);
assert.ok(h.days.every((d,i)=> !i || d.d > h.days[i-1].d));
assert.ok(p.snapshots.every((s,i)=> !i || s.date > p.snapshots[i-1].date));
const events = ['closeUp','closePlus50bp','touchPlus50bp','touchMinus50bp'];
const models = ['P_TIME','P09','black','heston','rough'];
const mean = xs => xs.reduce((sum,x)=>sum+x,0)/xs.length;
const square = x=>x*x;
const steps = h.minuteCount / stepMinutes;

// Only run the model and path decoder from the repository, without browser
// bootstrap. The calling context supplies strictly earlier outcomes only.
const source = read('probability/quantistes-physical-runtime.js');
const first = source.indexOf('function decodePath('), last = source.indexOf('function wsum(');
assert.ok(first>=0 && last>first, 'Controllare il formato del motore P09');
const past = [];
const predict = runInNewContext(source.slice(first,last)+'\ncomputeModel;', {
  ST:{data:{snapshots:past, min_training_sessions:p.min_training_sessions,
    quantization_per_sigma:p.quantization_per_sigma}},
  clamp:(x,a,b)=>Math.max(a,Math.min(x,b))
});

function summarize(returns) {
  assert.equal(returns.length,steps);
  const close=returns.at(-1), high=Math.max(...returns), low=Math.min(...returns);
  assert.ok(Number.isFinite(high+low) && low > -1);
  return {close, flags:[close>0,close>barrier,high>=barrier,low<=-barrier].map(Number)};
}

function grid(r) {
  assert.equal(r.length,h.minuteCount);
  return Array.from({length:steps}, (_,j)=>r[(j+1)*stepMinutes-1]);
}
const data=h.days.map(d=>({date:d.d, spot:d.a,
  ...summarize(grid(d.c).map(x=>x/h.returnScale))}));

// Put-call parity near the money. Ignore discounting over the same session.
function parity({quotes,spot_quote,q_sigma_pts}) {
  const values=quotes.filter(([k,b,a,pb,pa])=>Math.abs(k-spot_quote)<=q_sigma_pts &&
    b>0 && pb>0 && a>=b && pa>=pb).map(([k,b,a,pb,pa])=>k+(a+b-pa-pb)/2).sort((a,b)=>a-b);
  assert.ok(values.length>=5);
  const i=Math.floor(values.length/2);
  return (values[i]+values[values.length-1-i])/2;
}

// Weighted empirical CRPS, in basis points. The second term uses ordered
// prefix sums for half the expected distance of two independent draws.
function score(sample,target,weights) {
  const a=sample.map((r,i)=>({...r,w:weights?.[i] ?? 1/sample.length})).sort((x,y)=>x.close-y.close);
  const probabilities=events.map((_,j)=>a.reduce((s,x)=>s+x.w*x.flags[j],0));
  const brier=probabilities.map((v,j)=>square(v-target.flags[j]));
  let mass=0, prefix=0, crps=0;
  for (const {w,close} of a) {
    crps += w*(Math.abs(close-target.close)-close*mass+prefix);
    mass += w;
    prefix += w*close;
  }
  assert.ok(Math.abs(mass-1)<1e-8 && crps>=-1e-12 && Number.isFinite(crps));
  return {probabilities,brier,crpsBp:1e4*crps};
}
assert.equal(score([summarize(Array(steps).fill(0)),summarize(Array(steps).fill(.01))],
  summarize(Array(steps).fill(0)),[.5,.5]).crpsBp,25);

const rows=[];
for(const s of p.snapshots.filter(x=>x.hasOutcome)) {
  if(past.length>=p.min_training_sessions) {
    const {date,spot_quote:spot,iv_atm:sigma,q_sigma_pts,rr25,rr10,q_sigma_pct}=s;
    const hist=data.filter(d=>d.date<date);
    const target=data.find(d=>d.date===date);
    assert.ok(target && Math.abs(spot-target.spot)<.001);
    const m=predict({date,spot_quote:spot,q_sigma_pts,rr25,rr10,q_sigma_pct},'conditional');
    assert.ok(!m.blocked && m.n===past.length && m.prior.every(x=>x.date<date));
    const historical=Array.from(m.p,r=>summarize(grid(r.c).map(x=>x*q_sigma_pts/spot)));
    const forward=parity(s);
    const input={spot,forward,sigma,T:h.minuteCount/(365*24*60),steps,n,
      seed:Number(date.replaceAll('-','')),theta:sigma**2,...config};
    const row={date,spot,forward,sigma,trainThrough:hist.at(-1).date,historyN:hist.length,
      priorN:m.n,ess:m.ess,target,P_TIME:score(hist,target),P09:score(historical,target,m.w)};
    for(const model of ['black','heston','rough']) {
      // Black benchmark uses the same forward and IV with constant variance.
      const spec = model==='black' ? {model:'heston',volvol:0} : {model};
      const {paths,warnings,stats}=globalThis.QLVol.simulate({...input,...spec});
      const sims=paths.map(path=>summarize(path.subarray(1).map(x=>x/spot-1)));
      row[model]={...score(sims,target),warnings,stats};
    }
    rows.push(row);
  }
  past.push(s);
}
assert.equal(rows.length,p.walkforward.close_up.n_test);
assert.ok(Math.abs(mean(rows.map(r=>r.ess))-p.walkforward.close_up.mean_ESS)<=.051);

// Paired daily HAC interval, Newey-West / Bartlett, fixed five lags.
function comparison(xs,base) {
  const d=xs.map((x,i)=>x-base[i]), delta=mean(d), N=d.length;
  const u=d.map(x=>x-delta);
  let longRun=mean(u.map(square));
  for(let k=1;k<=5;k++) {
    let v=0;
    for(let i=k;i<N;i++)v+=u[i]*u[i-k];
    longRun+=2*(1-k/6)*v/N;
  }
  const half=1.96*Math.sqrt(Math.max(0,longRun)/N);
  return {score:mean(xs),delta,lo:delta-half,hi:delta+half};
}
const metrics={};
for(const [i,name] of [...events,'crpsBp'].entries()) {
  const values=model=>rows.map(r=>i<events.length?r[model].brier[i]:r[model].crpsBp);
  const baseline=values('P_TIME');
  metrics[name]={baseRate:i<events.length?mean(rows.map(r=>r.target.flags[i])):null,
    ...Object.fromEntries(models.map(model=>[model,comparison(values(model),baseline)])),
    vsP09:Object.fromEntries(models.slice(2).map(model=>[model,comparison(values(model),values('P09'))])),
    vsBlack:Object.fromEntries(models.slice(3).map(model=>[model,comparison(values(model),values('black'))]))};
}
// The P09 directional score can be checked against the original archive even
// though touch is intentionally sampled at a coarser common frequency.
assert.ok(Math.abs(metrics.closeUp.P09.score-p.walkforward.close_up.P_conditional.brier)<.000001);
const diagnostics={
  feller:rows.filter(r=>2*config.kappa*r.sigma**2<config.volvol**2).length,
  hestonForward3SE:rows.filter(({heston:{stats:s}})=>Math.abs(s.forwardError)>3*s.forwardSE).length,
  hestonCall3SE:rows.filter(({heston:{stats:s}})=>Math.abs(s.atmCall-s.referenceCall)>3*s.atmSE).length
};
const summary={first:rows[0].date,last:rows.at(-1).date,count:rows.length,n,stepMinutes,
  pTimeN:[rows[0].historyN,rows.at(-1).historyN],p09MeanEss:mean(rows.map(r=>r.ess)),
  p09MinEss:Math.min(...rows.map(r=>r.ess)),config,diagnostics,metrics};
if(process.argv.includes('--write')) {
  const ui=new URL('../src/ui/lab/benchmark.json',import.meta.url);
  const rounded=(_,v)=>typeof v==='number'?Number(v.toFixed(6)):v;
  writeFileSync(ui,JSON.stringify(summary,rounded,2)+'\n');
  console.log('Benchmark generato su',rows.length,'sedute.');
} else {
  console.log(JSON.stringify(process.argv.includes('--daily')?{...summary,rows}:summary,null,2));
}
