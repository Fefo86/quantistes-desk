import {replayDynamic,pairedHAC} from '../scripts/audit-dynamic.mjs';
// Tests on the generated probability code and immutable historical inputs.
// Only UI initializers are suppressed. Pure engines run in their original realm.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import { correctProbability } from '../scripts/correct-probability.mjs';

const read = path => readFileSync(new URL('../desk/'+path,import.meta.url),'utf8');
const archive = name => JSON.parse(gunzipSync(Buffer.from(read('data/'+name+'.txt'),'base64')));
const days = archive('qt-dynamic-p-history').days;
const pt = archive('qt-physical-data');
const es = archive('qt360-paths-data').rows;
const close = (x,y,tol=1e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<tol,'Distanza eccessiva fra '+x+' e '+y);
function setup(patch){
  const ui={};
  const env={document:{readyState:'loading',addEventListener(){},getElementById:id=>ui[id]??={value:''}},console};
  env.window=env;env.self=env;
  vm.createContext(env);
  function script(name,before,extra){
    const path=name+'.js';
    let s=read(path);
    if(patch)s=correctProbability(path,s);
    if(before){assert.ok(s.includes(before));s=s.replace(before,extra+'\n'+before);}
    vm.runInContext(s,env,{filename:path});
  }
  for(const name of ['core-data','core-fit','core-cert','core-lab-engine','core-marks','core-bounds','core-intraday','quant-core-script'])script('volatility/'+name);
  script('probability/distribution_core');
  script('probability/qt-dynamic-p-core');
  script('probability/qt-dynamic-p-runtime','root.QuantistesDynamic=','root.io={normalizeFromNative,parseSpXBars};');
  script('probability/quantistes-physical-runtime','root.QuantistesDailyBridge=','root.ph={ST,computeModel,backtestBefore,firstCDF,singleLevel,runPair};');
  script('probability/qt360-runtime','root.Quantistes360=','root.es={stats,S,filterRows};');
  script('probability/quantistes-v26-realized-multitf');
  env.QuantistesDynamicCore.state.days=days;
  env.ph.ST.data=pt;
  env.ui=ui;
  return env;
}
const old=setup(false),now=setup(true),Q=now.QuantCore,C=now.QuantistesDynamicCore,D=now.DistributionCore;
const date='2026-11-19',asof=date+'T09:45:00',expiry=date,target=date+'T16:00',cfg={asof,expiry,expiryTime:'16:00',symbol:'SPXW',maxAge:300,target};
const observed=pt.snapshots.find(s=>s.date===date);
const quotes=observed.quotes.flatMap(([strike,cb,ca,pb,pa])=>[['CALL',cb,ca],['PUT',pb,pa]].filter(([,b,a])=>a>0||b>0)
  .map(([right,bid,ask])=>({...cfg,time:asof,spot:observed.spot_quote,strike,right,bid,ask})));
const input=quotes.filter(x=>x.strike>=7350&&x.strike<=7450).map(x=>({...x,iv:.25,delta:x.right==='CALL'?.25:-.25}));
assert.ok(input.length>30);
const tail=input.map(q=>({...q,time:date+'T09:45:01.500',bid:q.bid+500,ask:q.ask+500,spot:7411}));
for (const obj of [old,now]){
  obj.Desk={state:{parsed:{rows:[...input,...tail],meta:{spot:7700}}}};
}
const a=old.io.normalizeFromNative({cfg}),b=now.io.normalizeFromNative({cfg});
assert.equal(a.spot,7700);
assert.equal(b.spot,observed.spot_quote);
assert.equal(b.quotes.length,input.length);
assert.ok(b.feature&&b.feature.q_sigma_pts<100&&a.feature.q_sigma_pts>1000);
assert.equal(b.by.get(input[0].strike)[input[0].right].bid,input[0].bid);
assert.equal(now.io.normalizeFromNative({cfg:{...cfg,asof:date+'T09:44'}}),null);
const clocked=now.io.normalizeFromNative({cfg:{...cfg,asof:date+'T09:45:01.500'}});
assert.equal(clocked.spot,7411);assert.equal(clocked.feature,null);
assert.equal(C.dayCutoff(clocked),1);
assert.equal(C.dayCutoff({cutoff:'15:59:00.001'}),375);
assert.equal(C.etTime('2026-11-19T14:45:00.501Z').time,'09:45:00.501');
assert.equal(C.etTime('2026-07-14T13:45:00Z').time,'09:45:00');
assert.equal(C.etTime('2026-02-31T12:00:00'),null);
const raw='symbol,expiration,strike,right,timestamp,bid,ask,underlying_price,underlying_timestamp\n'+
  tail.map(r=>[r.symbol,r.expiry,r.strike,r.right,r.time,r.bid,r.ask,r.spot,r.time].join(',')).join('\n');
assert.equal(C.quotesFromRaw(raw).cutoff,'09:45:01.500');
assert.throws(()=>C.quotesFromRaw(raw.replaceAll(',7411,'+tail[0].time,',7411,'+date+'T09:46:00')),/Spot/);
const header='date,minute_index,open,high,low,close\n',bar=date+',0,100,101,99,100\n';
assert.equal(now.io.parseSpXBars(header+bar,date).length,1);
assert.throws(()=>now.io.parseSpXBars(header+bar+bar,date),/duplicata/);
assert.throws(()=>now.io.parseSpXBars(header+date+',0,100,101,99,101.4',date),/OHLC/);
console.log('Cutoff SPXW · spot composito',a.spot,'→',b.spot,'· orari, DST, controlli OHLC verificati');

// Compare terminal and passage events on 859 archived sessions against
// direct integer comparisons, avoiding any reuse of the production code.
const q={date,expiry,cutoff:'09:45:00',spot:6000};
const m=C.makeModel(q),o=old.QuantistesDynamicCore.makeModel(q);
assert.equal(m.n,859);assert.equal(m.H,375);
assert.equal(m.kind,'P_TIME');
for(const ticks of [-500,-250,-100,0,100,250,500]){
  const strike=6000+ticks*.06;
  const crossings=days.map(d=>ticks===0?0:(ticks>0?d.h:d.l).findIndex(x=>ticks>0?x>=ticks:x<=ticks));
  const freq=f=>days.filter(f).length/days.length;
  const expected=freq((_,i)=>crossings[i]>=0);
  close(C.touch(m,strike),expected);
  close(C.touch(m,strike,30),freq((_,i)=>crossings[i]>=0&&crossings[i]<30));
  close(C.terminal(m,strike),freq(d=>d.c.at(-1)>ticks));
  const p=C.physicalEvent(m,strike);
  close(p.pTouch,expected);
  if(p.condValid)close(p.pReversal+p.pBreakout+p.pNeutral+p.pAmbiguous,1);
  if(Math.abs(ticks)===250){
    const before=old.QuantistesDynamicCore.touch(o,strike);
    console.log('Touch K',strike,'·',Math.round(before*m.n),'→',Math.round(expected*m.n));
    assert.ok(before<expected);
  }
}
const pair=C.pairEvents(m,6015,5985);
const sequence={target:0,stop:0,both:0,none:0};
for(const day of days){
  const t=day.h.findIndex(x=>x>=250),s=day.l.findIndex(x=>x<=-250);
  sequence[t<0&&s<0?'none':s===t?'both':t<0?'stop':s<0||t<s?'target':'stop']++;
}
for(const k in sequence)close(pair[k],sequence[k]/days.length);
const oosDate='2026-05-04',spx=days.find(x=>x.d===oosDate);
const ref={date:oosDate,cutoff:'10:30:00',spot:spx.a*(1+spx.c[44]/1e5),expiry:oosDate};
C.state.prefix={date:oosDate,bars:spx.c.slice(0,45).map((_,minute)=>({minute,open:spx.a,
  low:spx.a*(1+spx.l[minute]/1e5),high:spx.a*(1+spx.h[minute]/1e5),close:spx.a*(1+spx.c[minute]/1e5)}))};
const conditioned=C.makeModel(ref);
assert.equal(conditioned.kind,'P_PREFIX');
assert.ok(conditioned.records.every(x=>x.d<oosDate));
assert.equal(conditioned.H,330);
assert.ok(conditioned.ESS>=60);
close(conditioned.weights.reduce((a,b)=>a+b),1);
const prob=C.touch(conditioned,ref.spot+10);
C.state.days=days.filter(x=>x.d<oosDate);
close(C.touch(C.makeModel(ref),ref.spot+10),prob);

// P09 barrier distribution and out-of-sample results.
const ph=now.ph,model=ph.computeModel(observed,'conditional');
for(const k of [observed.spot_quote,7300,7450]){
  const hit=ph.firstCDF(model,k).hist;
  assert.ok(hit.every((x,j)=>j===0||x>=hit[j-1]));
  close(hit.at(-1),ph.singleLevel(model,k).pTouch);
  close(hit[0],Number(k===observed.spot_quote));
}
const score=ph.backtestBefore(observed.date);
assert.equal(score.close_up.n_test,145);
assert.equal(ph.backtestBefore('2026-04-22'),null);
for(const event of ['close_up','close_up_0p5','close_down_0p5','pin_0p25'])for(const method of ['P_conditional','P_pool'])
  close(score[event][method].brier,pt.walkforward[event][method].brier,1e-6);
// Legacy aggregate touch scores use different precision from the archived
// path grid. Recompute the live scores independently from the available paths.
const history=pt.snapshots.filter(x=>x.hasOutcome);
for (const direction of [1,-1]){
  const peaks=history.map(x=>Math.max(direction*x.outcome,...(direction>0?x.h:x.l).map(y=>direction*y/400)));
  let pool=0,local=0;
  for(let i=75;i<history.length;i++){
    const s=history[i],barrier=.005*s.spot_quote/s.q_sigma_pts;
    let hits=0,weightedHits=0,sum=0;
    for(let j=0;j<i;j++){
      const prev=history[j];
      const distance=(Math.log(prev.q_sigma_pct/s.q_sigma_pct)/.55)**2+
        .45*((prev.rr25-s.rr25)/.24)**2+.15*((prev.rr10-s.rr10)/.32)**2;
      const weight=Math.exp(-.5*Math.min(700,distance));
      sum+=weight;
      if(peaks[j]>=barrier){hits++;weightedHits+=weight;}
    }
    const y=Number(peaks[i]>=barrier);
    pool+=(hits/i-y)**2;
    local+=(.45*hits/i+.55*weightedHits/sum-y)**2;
  }
  const key=direction>0?'touch_up_0p5':'touch_down_0p5';
  close(score[key].P_pool.brier,pool/145);
  close(score[key].P_conditional.brier,local/145);
  console.log(key,'· runtime e verifica indipendente',local/145,'· aggregato storico',pt.walkforward[key].P_conditional.brier);
}
console.log('P09 ·',score.close_up.n_test,'test fino al',score.close_up.last_test,'· Brier',score.close_up.P_conditional.brier);
for(const env of [old,now]){
  const {ST,runPair}=env.ph;
  ST.model={spot:100,sigma:1,n:1,w:[1],p:[{min:-1,max:2,l:[-1],h:[2]}]};
  env.ui.qpTarget={value:100};env.ui.qpStop={value:101};
  runPair();
  assert.equal(env.ui.qpPairMetrics.innerHTML.split('STOP FIRST')[0].includes('≥'),env===now);
}

// Reconstruct the native CVI and test mass, moments, density, digital and
// entropy/CRRA identity. Exercise PIT eligibility with delayed publications.
const mark=Q.compute(quotes,{...cfg,settlement:observed.spot_quote,sensitivity:false,anchor:'native'});
assert.ok(mark.ws?.qAudit.passed);
// An explicit date without an intraday timestamp must not inherit quote freshness.
vm.runInContext(read('lab/bridge.js'),now);
now.Desk={state:{result:mark,stale:false,parsed:{rows:quotes.map(x=>({...x,spotDate:'2026-11-18'}))}}};
assert.throws(()=>now.QLBridge.snapshot(),/Spot/);
now.Desk.state.parsed.rows=quotes;
close(now.QLBridge.snapshot().spot,observed.spot_quote);
const entropy=D.build(mark,{physicalMode:'entropy',meanShift:.1,volRatio:.95});
const qlaw=entropy.q;
close(qlaw.mass,1);close(qlaw.mean,mark.ws.model.F,1e-6);
close((entropy.p.mean-qlaw.mean)/qlaw.sd,.1,1e-7);
close(entropy.p.sd/qlaw.sd,.95,1e-7);
const identity=D.build(mark,{physicalMode:'crra',gamma:0});
for(const p of [.001,.01,.05,.25,.5,.75,.9,.99,.999]){
  const k=qlaw.quantile(p),h=.005;
  close(qlaw.cdf(k),p,1e-8);
  close(identity.p.survival(k),1-p,1e-8);
  close((qlaw.cdf(k+h)-qlaw.cdf(k-h))/(2*h),qlaw.pdf(k),1e-7);
  const c=x=>mark.ws.model.price(x,'CALL');
  close((c(k-h)-c(k+h))/(2*h*mark.ws.model.D),1-p,1e-7);
}
const context={origin:Q.nyEpoch(asof),end:Q.nyEpoch(target),series:'SPXW@16:00ET-CVIMARK1'};
const iso=ms=>new Date(ms).toISOString();
const rows=days.slice(-90).map((x,i)=>{
  const end=Q.nyEpoch(x.d+'T16:00');
  return {asof_utc:iso(Q.nyEpoch(x.d+'T09:45')),expiry_utc:iso(end),available_utc:iso(end+3600000),series:context.series,
    pit_q:((i*37)%95+.5)/95,support_breach:0};
});
const fit=D.calibrate(rows,context);assert.equal(fit.n,90);assert.equal(fit.metrics.n,50);
const delayed=rows.map((r,j)=>j===4?{...r,available_utc:iso(context.origin)}:r);
const f=D.calibrate(delayed,context);
assert.equal(f.n,89);assert.equal(f.rejected.notKnown,1);
delayed[4].pit_q=.9999;
close(D.calibrate(delayed,context).metrics.brierP,f.metrics.brierP);
const overlap={...rows[5],asof_utc:iso(Date.parse(rows[5].asof_utc)-60000),pit_q:.55};
const distinct=D.calibrate([...rows,overlap],context);
assert.equal(distinct.rejected.overlap,1);
close(distinct.metrics.brierP,fit.metrics.brierP);
assert.throws(()=>D.mergeHistory(rows,[{...rows[5],pit_q:.1}]),/discordante/);
const empirical=D.build(mark,{history:rows,pitContext:context});
assert.equal(empirical.p?.status,'empirical_pit',empirical.diagnostics.pReason);
close(empirical.p.mass,1);
for(const p of [.05,.25,.50,.75,.95])close(empirical.p.cdf(qlaw.quantile(p)),fit.map.cdf(p),1e-8);
const bad=rows.map((r,i)=>i===0?{...r,support_breach:1}:r);
assert.equal(D.build(mark,{history:bad,pitContext:context}).p,null);
console.log('Q CVI · massa',qlaw.mass,'· PIT sintetici',fit.n,'· test cronologici',fit.metrics.n);

// ES: five-minute high/low passage includes sub-minute excursions. The
// multi-timeframe tool monitors closes only. Verify each definition.
const series=now.es.stats(es,{spot:5000,target:5004});
close(series.terminal,es.filter(r=>r[6]>=16).length/es.length);
close(series.touch,es.filter(r=>r[7]>=16).length/es.length);
assert.ok(es.every(r=>Math.max(...r.slice(2,7))<=r[7]&&Math.min(...r.slice(2,7))>=-r[8]));
now.es.S.rows=es;now.es.S.ready=true;
const esEnd=20261015;
const mt=now.QuantistesRealizedMulti.analyze({before:esEnd,start:605,h:5,spot:5000,vix:22,band:100,target:4});
assert.ok(mt.N>50&&mt.sel.every(x=>x.date<esEnd));
const original=es.filter(r=>r[9]<esEnd&&r[1]===605);
assert.equal(original.length,mt.N);
assert.equal(mt.touch,original.filter(r=>Math.max(...r.slice(2,7))>=16).length);
assert.equal(mt.terminal,original.filter(r=>r[6]>=16).length);
console.log('ES ·',es.length,'finestre ·',mt.N,'sedute prima del cutoff · passaggio intraminuto e close verificati');

const replay=replayDynamic();
assert.deepEqual(replay,JSON.parse(readFileSync(new URL('../docs/audit-dynamic.json',import.meta.url))));
assert.equal(replay.length,30);
assert.equal(replay.filter(x=>x.cutoff_et==='09:45' && x.low===0 && x.high===0).length,6);
assert.ok(replay.every(x=>x.n_test===220 && x.low<=x.delta && x.high>=x.delta));
close(pairedHAC([1,-1,1,-1,1,-1]).se,1/6);
console.log('P dinamica · 60 Brier replicati su 220 date e 30 differenze appaiate');
