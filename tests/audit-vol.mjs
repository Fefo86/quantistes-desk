import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import '../desk/lab/vol.js';
import { correctVol } from '../scripts/correct-vol.mjs';

const paths = [
  'volatility/core-data', 'volatility/core-fit', 'volatility/core-cert',
  'volatility/core-lab-engine', 'volatility/core-bounds', 'volatility/core-intraday',
  'volatility/quant-core-script', 'research/implied-research', 'research/research-engine', 'volatility/surface',
  'volatility/cvi-surface-canonical', 'terminal/quant-ssvi-global', 'volatility/qt-global-smooth', 'volatility/qt-global-cflex'
].map(name => name + '.js');
const raw = path => fs.readFileSync(new URL('../desk/' + path, import.meta.url), 'utf8');
function load(fix) {
  const box = vm.createContext({});
  for (const path of paths) {
    const source = raw(path);
    vm.runInContext(fix ? correctVol(path, source) : source, box, { filename: path });
  }
  return box;
}
const old = load(false), current = load(true);
const near = (x, y, error = 1e-10) => assert.ok(Number.isFinite(x) && Math.abs(x - y) <= error,
  String(x) + ' differs from ' + y + ' by more than ' + error);

// Exact flat Black slices with synthetic bid/ask. Include a gap between the last two tenors.
function book(env, { narrow = false, slope = false, regular = false } = {}) {
  const { CVIData: D, CVIFit: fit, CVICert: cert } = env;
  const asof = regular ? '2026-01-02T15:59:00' : '2026-01-05T15:59:00', symbol = 'SPXW';
  const times = ['2026-01-05','2026-01-06','2026-01-08'];
  const curves = times.map((expiry, i) => {
    const T = (D.epochET(expiry + 'T16:00:00') - D.epochET(asof)) / 31536000000;
    const w = .16 ** 2 * T, F = 6000 * Math.exp(.03 * T), discount = Math.exp(-.05 * T);
    const context = { asof, symbol, T, expiry, F, D: discount };
    const ks = [-.02,-.01,0,.01,.02];
    const canonical = fit.fromNodes(ks,ks.map(k => w * (1 + (slope ? 100 * k * k - 1.5 * k : 0))));
    const certificate = cert.slice(canonical, { context });
    assert.equal(certificate.status, 'CERTIFIED');
    const points = Array.from({ length: 13 }, (_, j) => {
      const k = (j - 6) * .4 * Math.sqrt(w), K = F * Math.exp(k), side = k < 0 ? 'PUT' : 'CALL';
      const mid = D.black(F,K,discount,fit.evaluate(canonical,k).w,side);
      const half = narrow ? 1e-10 : 10;
      return { K, k, side, mid, bid: Math.max(mid - half, 1e-9), ask: mid + half, kind:'MID' };
    });
    return { ...context, context, certificate, canonical, points, marketPass:true,
      lo:points[0].k, hi:points.at(-1).k, fingerprint:certificate.fingerprint };
  });
  const pairs = curves.slice(1).map((c, i) => ({ near:curves[i].expiry, far:c.expiry, status:'CERTIFIED' }));
  return { marketReady:true, curves, pairs, missing:['2026-01-07'], partial:true };
}

const { CVIData: D, QuantCore: Q, CVILab: lab, CVIFit: fit, CVICert: cert } = current;
assert.equal(correctVol('unrelated.js','abc'), 'abc');
for (const path of paths) {
  const source = raw(path);
  if (source !== correctVol(path, source)) {
    assert.throws(() => correctVol(path, ''), /Rivedere/);
    assert.throws(() => correctVol(path, source + source), /Rivedere/);
  }
}

// Independent derivatives of discounted Black with fixed F, D and volatility.
// mpmath 45 decimal digits, mp.diff on (F, sigma, T, K), passage = -d/dT / 365.
const derivatives = {
  value:130.527728860329123, deltaF:.435474591853805847, gammaF:.000933093519861423315,
  vegaUnit:746.418643659242994, vannaFVol:.398967748213574688, vommaVol2:117.661695947127111,
  speedF:1.89263461480403718e-7, snapF:-5.29506454228439675e-9, zommaF2Vol:-.00409424599286820782,
  ultimaVol3:-1660.57193602652574, forwardVol2:-3.00143285946098442, forwardVolPassage:.00358010247764166966,
  forwardPassage2:-.0000437309542137170346, timePassagePerDay:-2.24948084390456793,
  charmPassagePerDay:-.0012023685562600881, colorPassagePerDay:.0000123388235401507633,
  vetaPassagePerDay:-10.5795098187343967, dualDeltaBlack:-.408409829790199695,
  dualGammaBlack:.000908818956510060431
};
const greek = side => current.ImpliedResearch.frozen(6030,6110,.993,.1,.22,side);
const c = greek('CALL'), p = greek('PUT');
for (const [name, val] of Object.entries(derivatives)) near(c[name], val, Math.abs(val) * 1e-10);
near(c.deltaF-p.deltaF,.993);
near(c.dualDeltaBlack-p.dualDeltaBlack,-.993);
near(c.vegaVolPoint,p.vegaUnit/100);
near(c.discountRhoBP,-.1*c.value*1e-4);
near(D.vega(6030,Math.log(6110/6030),.993,.22**2*.1,.1),derivatives.vegaUnit);
near(D.black(6030,6110,.993,.22**2*.1,'CALL'),derivatives.value);
near(D.black(100,100,1,.04),7.965567455405804);
near(D.normalCDF(-8),6.220960574271784e-16,1e-29);
for (const sd of [1e-4,.001,.1,.2,1.5]) for (const z of [-5,-3,-1,0,1,3,5]) {
  const F=6010, K=F*Math.exp(sd*z), df=.992, side=z<0?'PUT':'CALL';
  const C=D.black(F,K,df,sd**2,'CALL'), P=D.black(F,K,df,sd**2,'PUT');
  near(C-P,df*(F-K),3e-9);
  near(D.implied(F,K,df,z<0?P:C,side),sd**2,1e-9);
  near(Q.black(F,K,sd,df,side),z<0?P:C,1e-8);
}
assert.equal(old.CVIData.implied(100,100,1,1,'bad'),.015625);
assert.equal(D.implied(100,100,1,1,'bad'),null);
assert.equal(D.implied(100,100,1,100,'CALL'),null);

// Infer both F and D from synchronous parity spreads. Future/stale prices are forbidden.
const expiry = '2026-02-04', date = '2026-01-05', timeMs = D.epochET(date+'T16:00:00');
const group = { symbol:'SPXW',date,timeMs,expiries:[expiry] };
const rows=[], rate=.039, F=6020, T=30/365, df=Math.exp(-rate*T);
for(let K=5800;K<=6240;K+=20) for(const side of ['CALL','PUT']){
  const mid = D.black(F,K,df,.2**2*T,side);
  rows.push({symbol:'SPXW',expiry,side,date,K,bid:mid-.05,ask:mid+.05,ms:timeMs,sourceIndex:0});
}
rows.push({...rows[0],bid:1000,ask:1100,ms:timeMs+1000},{...rows[0],K:5700,ms:timeMs-360001});
const data = { rows, files:[{name:'synthetic'}] };
const slice = D.buildSlice(data,group,expiry,{discountMode:'implied'});
near(slice.F,F,1e-8); near(slice.D,df); near(slice.anchor,.2);
assert.equal(slice.audit.future,1); assert.equal(slice.audit.stale,1);
assert.ok(slice.audit.parity.commonInterval);
const bounds = current.CVIBounds.compute(slice);
assert.equal(bounds.status,'FEASIBLE');
for(const row of bounds.digitals){
  const q = D.normalCDF(-Math.log(row.K/F)/(.2*Math.sqrt(T))-.1*Math.sqrt(T));
  assert.ok(row.lo<=q && q<=row.hi);
}
for(const row of bounds.rows){
  const quantile=F*Math.exp(-.5*.04*T+row.z*.2*Math.sqrt(T));
  assert.ok(row.payoffLo<=quantile && row.payoffHi>=quantile);
}
const crossed=structuredClone(slice);
crossed.points[0].bid=crossed.points[0].ask+1;
assert.equal(current.CVIBounds.compute(crossed).status,'INFEASIBLE');
const conflict={...data,rows:[...rows,{...rows[0],bid:rows[0].bid-1}]};
assert.throws(()=>D.buildSlice(conflict,group,expiry),/discordanti/);
assert.ok(Number.isNaN(D.epochET('2026-03-08T02:25')));
assert.ok(Number.isNaN(D.epochET('2026-11-01T01:25')));

// The same ET clock occurred twice on 2026-11-01. Preserve the instant across
// text normalization, option snapshot selection, OHLC deduplication and UTC input.
const firstHour='2026-11-01T01:30:00.125-04:00', secondHour='2026-11-01T01:30:00.125-05:00';
assert.equal(old.QuantCore.nyEpoch(secondHour),Date.parse(firstHour));
for (const stamp of [firstHour,secondHour,'2026-11-01T06:30:00.125Z','2026-07-14T12:15:00-0500',
  '2026-11-01T07:01:00+01:00','2026-01-01T00:01:00.038Z','2026-03-08T02:25:00-05:00']) {
  const ms=Date.parse(stamp);
  for(const raw of [stamp,ms,String(ms),String(ms/1000)]) {
    assert.equal(Q.nyEpoch(raw),ms);
    assert.equal(Q.nyEpoch(Q.timestampText(raw)),ms);
    assert.equal(D.epochET(Q.timestampText(raw)),ms);
  }
}
assert.equal(Q.timestampText('2026-01-01T00:01:00.038Z'),'2025-12-31T19:01:00.038');
assert.equal(Q.timestampText('2026-07-14T12:15:00'),'2026-07-14T12:15:00');
assert.equal(Q.nyEpoch('20261102'),D.epochET('2026-11-02T16:00:00'));
assert.equal(Q.nyEpoch('02/11/2026 9:30'),D.epochET('2026-11-02T09:30:00'));
assert.ok(Number.isNaN(Q.nyEpoch('2026-11-01T01:30:00')));
assert.ok(Number.isNaN(Q.nyEpoch('2026-03-08T02:30:00')));
const stamps=['2026-11-01T01:55:00-04:00','2026-11-01T01:05:00-05:00',firstHour,secondHour];
const csv=Q.parseCSV(['symbol,expiration,strike,right,bid,ask,timestamp',
  ...stamps.map((v,i)=>'SPXW,2026-11-02,6000,C,'+(i+1)+',9,'+v)].join('\n'));
assert.equal(csv.rows.length,4);
assert.equal(csv.meta.latest,secondHour);
assert.equal(Q.snapshotInfo(csv.rows).latest,secondHour);
const options={expiry:'2026-11-02',symbol:'SPXW'};
assert.equal(Q.selectSnapshot(csv.rows,{...options,asof:'2026-11-01T06:00:00Z'}).rows[0].bid,1);
assert.equal(Q.selectSnapshot(csv.rows,{...options,asof:'2026-11-01T06:10:00Z'}).rows[0].bid,2);
assert.throws(()=>Q.selectSnapshot(csv.rows,{...options,asof:'2026-11-01T01:25:00'}),/ambiguo/);
const bars=Q.parseOHLC(['time,close',secondHour+',12',firstHour+',11','2026-11-01T01:30:00,13'].join('\n'));
assert.equal(bars.rows.length,2);
assert.equal(bars.rows[1].ms-bars.rows[0].ms,3600000);
assert.equal(bars.rows[0].close,11);
assert.equal(bars.bad.length,1);

// A non-flat certified slice. Compare analytic density with the second
// derivative of the independently priced call, then integrate mass and mean.
const knots=[-.25,-.11,0,.11,.25], values=[.015,.009,.007,.008,.012];
const law={F:100,D:.996,T:.25,canonical:fit.fromNodes(knots,values)};
assert.equal(cert.slice(law.canonical).status,'CERTIFIED');
knots.forEach((k,i)=>near(fit.evaluate(law.canonical,k).w,values[i],1e-14));
for (const k of [-.19,-.09,.025,.15]) {
  const pt=lab.point(law,k), h=.001;
  const price = K => D.black(law.F,K,law.D,fit.evaluate(law.canonical,Math.log(K/law.F)).w);
  near(pt.probAbove,(price(pt.K-h)-price(pt.K+h))/(2*h*law.D),1e-8);
  near(pt.density,(price(pt.K-h)+price(pt.K+h)-2*pt.call)/(h*h*law.D),5e-8);
  near(pt.probAbove + pt.probBelow,1);
}
let mass=0, mean=0;
for(let j=-8000;j<=8000;j++) {
  const pt=lab.point(law,j/2000), weight=pt.K*pt.density/2000;
  assert.ok(weight>=0);
  mass+=weight; mean+=weight*pt.K;
}
near(mass,1,1e-6); near(mean,law.F,1e-4);
const flat = w => fit.fromNodes([-.1,0,.1],[w,w,w]);
assert.equal(cert.slice(flat(-.01)).status,'VIOLATION');
assert.equal(cert.calendar(flat(.01),flat(.02)).status,'CERTIFIED');
assert.equal(cert.calendar(flat(.02),flat(.01)).status,'VIOLATION');
assert.equal(cert.slice({...flat(.01),slope0:2.1}).status,'VIOLATION');

// Reproduce the one-minute fixed-bump error before testing the analytic slope.
const originalBook=book(old), critical=book(current);
const t=critical.curves[0].T, k=.16*Math.sqrt(t);
const expected=.15862855455177832; // Phi(-1 - 0.16 * sqrt(1/525600) / 2)
const before=old.CVISurfaceCanonical.get(originalBook).digital(t,k);
const after=current.CVISurfaceCanonical.get(critical).digital(t,k);
assert.ok(before.probabilityAbove-expected>.008);
near(after.probabilityAbove,expected,1e-13);
const models = (box,g) => [
  box.CVISurfaceCanonical.get(g), box.CVIModelRouter.analyze(g).model,
  box.CVISmoothGlobal.analyze(g).model
];
const oldModels=models(old,originalBook), newModels=models(current,critical);
for (const [i, m] of newModels.entries()) {
  assert.equal(m.status,'CERTIFIED');
  const w = m.forwardVarianceATM();
  assert.ok(oldModels[i].forwardVarianceATM()[1].forwardVariance>0);
  assert.equal(w[1].forwardVariance,null);
  assert.equal(w[1].nonnegative,false);
  assert.ok(w[0].nonnegative);
  const a=critical.curves[1].T,b=critical.curves[2].T;
  assert.equal(m.at((a+b)/2,0),null);
  assert.equal(m.digital((a+b)/2,0),null);
  assert.equal(m.at(t,.15),null);
  const digital = m.digital(t,k), x=Math.exp(k);
  const val = x => m.at(t,Math.log(x)).normalizedCall;
  near(digital.probabilityAbove+digital.probabilityBelow,1);
  // Ten times smaller than 1% of the total standard deviation.
  const h=1e-7;
  near(digital.probabilityAbove,(val(x-h)-val(x+h))/(2*h),1e-7);
}
near(newModels[0].forwardVarianceATM()[0].forwardVariance,.16**2);
const tenor=.4*t+.6*critical.curves[1].T;
const input=critical.curves.map(c=>lab.point(c,k));
near(newModels[0].digital(tenor,k).probabilityAbove,
  .4*input[0].probAbove+.6*input[1].probAbove);
near(newModels[0].at(tenor,k).normalizedCall,.4*input[0].call/(critical.curves[0].F*critical.curves[0].D)
  +.6*input[1].call/(critical.curves[1].F*critical.curves[1].D));
const tight = env => env.CVIModelRouter.analyze(book(env,{narrow:true,slope:true}));
const former=tight(old), now=tight(current);
assert.equal(former.promotable,false);
assert.equal(former.model.at(t,k).status,'CERTIFIED_MARK');
assert.equal(now.model.at(t,k).status,'BENCHMARK_ONLY');
assert.equal(now.model.at(t,k).pricingEligible,false);
assert.equal(now.model.digital(t,k).status,'BENCHMARK_ONLY');
assert.ok(now.stats.failures>0);

// Do not lose the entire OTM premium by subtracting intrinsic from a call.
const leftTail = -.0018;
assert.equal(oldModels[1].at(t,leftTail,{allowWings:true}).put,0);
const recovered=newModels[1].at(t,leftTail,{allowWings:true});
assert.ok(recovered.put>0 && !recovered.pricingEligible);
near(recovered.put,D.black(recovered.F,recovered.K,recovered.D,recovered.w,'PUT'),1e-24);
const wing=env=>{
  const g=book(env,{regular:true});
  return env.CVISmoothGlobal.analyze(g).model.at(g.curves.at(-1).T,-.16,{allowWings:true});
};
assert.equal(wing(old),null);
assert.ok(wing(current).put>0 && !wing(current).pricingEligible);

// Freeze the context included in the certified fingerprint, not just coefficients.
const mismatch = env => {
  const g=book(env);
  g.curves[0].F+=35;
  return env.CVISurfaceCanonical.get(g);
};
assert.ok(mismatch(old).ok);
assert.equal(mismatch(current).status,'CONTEXT_MISMATCH');
const badCurve=book(current);
badCurve.curves[0].canonical.v0*=1.1;
assert.equal(current.CVISurfaceCanonical.get(badCurve).status,'FINGERPRINT_MISMATCH');

// Two independent tenors, plus an outer tenor to exercise the time dimension.
const full=book(current,{regular:true,slope:true});
full.missing=[]; full.partial=false;
const flex = current.CVICFlexGlobal.analyze(full,{budget:75,degree:12});
assert.ok(flex.promotable);
const surfaces=[...models(current,full),flex.model];
for (const m of surfaces) {
  const [a,b]=full.curves;
  const T=(a.T+b.T)/2;
  for (const k of [-.01,0,.001,.012]) {
    const x=Math.exp(k), h=1e-6;
    const value=xx=>m.at(T,Math.log(xx)).normalizedCall;
    const pt=m.at(T,k);
    near(pt.call-pt.put,pt.D*(pt.F-pt.K),1e-10);
    near(m.price(T,pt.K,'PUT').price,pt.put,1e-9);
    near(m.digital(T,k).probabilityAbove,(value(x-h)-value(x+h))/(2*h),1e-7);
    assert.ok(m.at(a.T,k).normalizedCall<=pt.normalizedCall+1e-10);
    assert.ok(m.at(b.T,k).normalizedCall>=pt.normalizedCall-1e-10);
    if(m===flex.model){
      near(pt.densityNormalizedStrike,pt.density*pt.F);
      near(pt.densityNormalizedStrike,(value(x-h)-2*pt.normalizedCall+value(x+h))/h**2,1e-4);
      assert.ok(pt.density>=0);
    }
  }
}
assert.equal(surfaces[3].at(full.curves[0].T,.2,{allowWings:true}),null);
// Independent paths into the single-tenor risk-neutral model. No surface
// digital is used in this implementation, so verify inverse-CDF consistency.
const first=critical.curves[0], native=Q.cviModel(first,first.points,t);
near(native.survival(first.F*Math.exp(k)),expected,1e-10);
near(native.info.mass,1,1e-11);
near(native.info.mean,first.F,1e-8);
for(const z of [-5,-3,-1,0,1,3,5]) {
  const quantile=first.F*Math.exp(-k*k/2+k*z), tail=D.normalCDF(-Math.abs(z));
  near(z>0?native.isf(tail):native.quantile(tail),quantile,1e-8);
}
const smileSeries=Array.from({ length:24 }, (_, i)=>{
  const change=.00015*Math.sin(i), asof='2026-01-05T10:'+String(i).padStart(2,'0')+':00';
  const F=6000*Math.exp(change), w=(.2+change)**2*.2;
  return { T:.2, cfg:{asof}, forward:{F}, ws:{nativeLiquid:[5600,6400],
    model:{F,cvi:{canonical:flat(w)},fitted:[{time:asof}]}} };
});
const factors=current.SurfaceResearch.factors(smileSeries,1);
assert.equal(factors.n,23);
near(factors.pca[0].variance,1);
near(factors.ivBeta,1,1e-9);
near(factors.skewBeta,0,1e-10);
near(factors.lastResidual,0,1e-12);
smileSeries.at(-1).ws.model.fitted[0].time=smileSeries.at(-2).cfg.asof;
assert.equal(current.SurfaceResearch.factors(smileSeries,1).n,22);
const term=full.curves.map((c,i)=>({T:c.T,cfg:{expiry:c.expiry,expiryTime:'16:00'},
  ws:{nativeLiquid:[5600,6400],model:{F:c.F,cvi:{canonical:flat(c.T*.03+(i>0?.0003:0))}}}}));
const jump=current.SurfaceResearch.eventVariance(term,D.epochET('2026-01-06T09:00:00'));
near(jump.v,.03); near(jump.j,.0003); near(jump.err,0);
near(Q.forwardVariance(.01,.1,.02,.3).variance,.05);
assert.ok(Q.forwardVariance(.02,.1,.01,.3).error);

// Production controls in QLVol. These two Fourier implementations share the
// characteristic function, so retain the independent P1/P2 tests in vol.mjs.
let seed=123, fftAccepted=0, fftGuarded=0, worstFftGap=0;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
for(let j=0;j<320;j++){
  const sigma=.08+rand()*.4;
  const x={spot:6000,T:Math.exp(rand()*Math.log(525600))/525600,sigma,rho:-.95+rand()*1.7,
    kappa:.1+rand()*6,theta:sigma*sigma,volvol:.01+rand()*1.9};
  const reference=globalThis.QLVol.call({...x,strike:x.spot});
  try {
    const value=globalThis.QLVol.fft(x).atmCall;
    near(value,reference,.00001);
    worstFftGap=Math.max(worstFftGap,Math.abs(value-reference));
    fftAccepted++;
  } catch(error) {
    if(!error.message.includes('Coda della trasformata FFT oltre il limite'))throw error;
    fftGuarded++;
  }
}
assert.equal(fftAccepted,316);
assert.equal(fftGuarded,4);
console.log('Audit volatilità OK · Black, greche, CVI, SSVI, Smooth, C-FLEX, limiti e calendario');
console.log(JSON.stringify({ oneMinuteQ:{before:before.probabilityAbove,after:after.probabilityAbove}, mass, mean,
  fftAccepted,fftGuarded,worstFftGap,
  derivatives:Object.keys(derivatives).length-1, digitals:bounds.digitals.length, quantiles:bounds.rows.length }));
