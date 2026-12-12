import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import {correctScore} from '../scripts/correct-score.mjs';
import {replayES,serializeES} from '../scripts/audit-es.mjs';

const read=file=>readFileSync(new URL('../desk/'+file,import.meta.url),'utf8');
const copy=o=>JSON.parse(JSON.stringify(o));
const near=(x,y,tol=1e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<tol,x+' != '+y);
const audit=replayES();
assert.equal(serializeES(audit),readFileSync(new URL('../docs/audit-es.json',import.meta.url),'utf8'));
const valid='data/qt360-validation-data.json',original=JSON.parse(read(valid));
const revised=JSON.parse(correctScore(valid,read(valid)));
assert.deepEqual(original.regime_daily,revised.regime_daily);
assert.deepEqual([audit.rows,audit.sessions,audit.calibration.oos_samples,audit.calibration.oos_days,audit.disjoint.oos_samples],
  [60028,156,38880,101,7775]);
assert.deepEqual(audit.calibration.folds.map(f=>f.oos_rows),[6930,6928,6930,6930,6927,4235]);
assert.equal(audit.uniqueIncrements+audit.duplicateIncrements,5*audit.rows);
for(const f of audit.calibration.folds)assert.ok(f.train_through<f.first_test);
near(revised.calibration.score['90pct_interval'].regime.coverage,.897145061728);
near(audit.disjoint.score['90pct_interval'].regime.coverage,.894405144695);
near(audit.calibration.touch.up_16_ticks.vix_regime_brier,.204774050695);
assert.throws(()=>correctScore('scoreboard/institutional-desk.js','unknown'));
const archive=JSON.parse(gunzipSync(Buffer.from(read('data/qt360-paths-data.txt'),'base64')));
const box=vm.createContext({document:{readyState:'loading',addEventListener(){}},addEventListener(){},
  Quantistes360:{data:()=>archive}});
box.window=box;box.self=box;
for(const name of ['volatility/core-data','volatility/quant-core-script','probability/distribution_core',
  'scoreboard/desk-measures','probability/quantistes-v26-realized-multitf','scoreboard/decision-fusion',
  'research/time-research-core','research/regime-research-core','research/systematic-core','research/research-engine',
  'scoreboard/institutional-desk']) {
  const path=name+'.js';
  const src=correctScore(path,read(path)).replace('function replayAtOrigin(c) {','root.replayAtOrigin=function replayAtOrigin(c) {');
  vm.runInContext(src,box,{filename:path});
}
const {TimeResearchCore:T,QuantCore:Q,DeskMeasures:M,QuantistesRealizedMulti:ES,
  ResearchMath:R,SystematicCore:S,RegimeResearch:G,DeskFusion:F}=box;

// Raw terminal path reconstruction agrees at each horizon with every observed
// increment even when consecutive 5m windows overlap.
const reference={before:20261116,start:585,h:30,spot:0,vix:20,band:2,target:16,stop:12,cost:1};
const tape=new Map(archive.rows.map(r=>[10000*r[9]+r[1],r]));
const pool=ES.analyze({...reference,band:100}).sel;
assert.equal(new Set(pool.map(s=>s.date)).size,pool.length);
for(const r of pool) {
  assert.ok(r.date<reference.before);
  for(let j=0;j<reference.h;j++)near(r.values[j+1]-r.values[j],.25*tape.get(10000*r.date+reference.start+j)[2]);
}
assert.equal(ES.analyze({...reference,before:20260313}).N,0);
assert.throws(()=>ES.analyze({...reference,start:954,h:6}));
const sample=M.barriers([{date:1,values:[0,1.5,-4]},{date:2,values:[0,-2,4]},
  {date:3,values:[0,.25,.5]}],1,4,4,.5);
assert.deepEqual(copy(sample.count),{target:1,stop:1,timeout:1});
assert.deepEqual(sample.outcomes.map(x=>x.net).join(','),'5.5,-8.5,1.5');
assert.equal(M.choice(sample,sample),'ATTESA');
const replay=box.replayAtOrigin(reference);
let total=0,active=0,test=0;
for(const row of pool) {
  const prior=ES.analyze({...reference,before:row.date,vix:row.vix}).sel;
  if(prior.length<M.minSessions)continue;
  const pay=(paths,side)=>M.barriers(paths,side,16,12,1);
  const position=M.choice(pay(prior,1),pay(prior,-1));
  test++;
  if(position==='NEUTRALE')continue;
  active++;total+=pay([row],position==='LONG'?1:-1).outcomes[0].net;
}
assert.deepEqual([replay.test,replay.active,replay.total],[test,active,total]);
assert.deepEqual(copy(replay),copy(box.replayAtOrigin({...reference,vix:90})));
const originalWalk=vix=>{
  const {sel}=ES.analyze({...reference,vix});
  return M.foldTest(M.barriers(sel,1,16,12,1),M.barriers(sel,-1,16,12,1));
};
assert.notEqual(originalWalk(20).test,originalWalk(90).test);

// Closed-form CRPS, pinball, inverse CDF and support checks on U(90,110).
const doc={format:'quantistes-native-linear-density-v1',series:'SPXW@16:00ET-QSPLINE1',forward:100,x:[90,110],density:[.05,.05]};
const law=T.archiveLaw(doc);
near(law.inverse(.25),95);near(law.pdf(94),.05);near(law.cdf(101),.55);
for(const y of [81,90,93.2,100,109,110,114]){
  const expected=(y<90?100-y:y>110?y-100:((y-90)**2+(110-y)**2)/40)-20/6;
  const z=T.scores(doc,law,y);
  near(z.crps,expected);
  for(const u of [.05,.5,.95]) {
    const diff=y-90-u*20;
    near(z.pinball[u],Math.max(u*diff,(u-1)*diff));
  }
}
assert.throws(()=>T.archiveLaw({...doc,density:[.05,.1]}));
// One long call on the same uniform distribution has a 50% atom at −2.
const d={support:doc.x,cdf:law.cdf,integrate:(f,l,h)=>(h-l)*(f(l)+f(h))/40};
const book=R.prepareStrategy([{side:'CALL',n:1,price:2,K:100}],1,0,100);
const risk=R.strategyRisk(d,book);
near(risk.expected,.5);near(risk.probWin,.4);near(risk.probLoss,.6);near(risk.es95,2);near(risk.var95,2);
const shortRisk=R.strategyRisk(d,R.prepareStrategy([{side:'CALL',n:-1,price:2,K:100}],1,0,100));
near(shortRisk.expected,-.5);near(shortRisk.es95,7.5);near(shortRisk.var95,7);

// HAR must exclude unavailable labels, both at each training date and from
// the displayed results at an historical evaluation time.
const days=Array.from({length:95},(_,i)=>({day:i,windowOrigin:10*i,firstAvailable:10*i+2,
  firstRV:(1+.22*Math.sin(i/8)+.02*Math.cos(i))/10000}));
const early=T.har(days.slice(0,70),700);
assert.equal(early.tests.length,18);
assert.deepEqual(copy(T.har(days,700)),copy(early));
assert.ok(early.tests.every(x=>x.day<70 && x.pred>0));
for(const r of early.tests) {
  const ratio=r.actual/r.pred;
  near(r.quasiLoss,ratio-Math.log(ratio)-1);
}
const late=days.map(x=>x.day===68?{...x,firstAvailable:700}:x);
const asOf=T.har(late,700);
assert.equal(asOf.next,null);
assert.ok(asOf.tests.every(r=>r.day<68));
assert.throws(()=>T.har([...days,days.at(-1)]));
const oldBox=vm.createContext({QuantCore:Q});
vm.runInContext(read('research/time-research-core.js'),oldBox);
assert.equal(oldBox.TimeResearchCore.har(days,700).tests.length,43);

// Both barriers in the first OHLC bar have unknown ordering. A revision
// available at the cutoff must not be joined to the current session.
const from=Q.nyEpoch('2026-03-16T09:45:00');
const cfg={start:'09:45',end:'09:47',minutes:1,stamp:'open',until:from+180000,lower:1,upper:1};
const bars=[{ms:from,o:100,l:98,h:102,c:100},{ms:from+60000,o:100,l:99,h:101,c:100}];
const result=T.windowData([...bars,{...bars[1],h:120,c:120,available:cfg.until}],cfg);
assert.equal(result.good[0].first,'ambiguous');assert.equal(result.good[0].close,100);
assert.deepEqual(copy(T.summarize(result).firstU),[0,1]);
assert.equal(T.windowData(bars.slice(0,1),cfg).good.length,0);
assert.equal(T.windowData([...bars,{...bars[1],c:101}],cfg).good.length,0);

// A delayed PIT label cannot affect a regime forecast. Synthetic fixed UTC
// dates all in standard time prevent accidental changes of the ET cohort.
const table=[],pits=[],date=Date.UTC(2025,10,3,14,45);
for(let i=0;i<120;i++) {
  const start=date+i*86400000, end=start+375*60000, iso=t=>new Date(t).toISOString(), r=i%2?10:20;
  const row={...doc,asof_utc:iso(start),expiry_utc:iso(end),x:[100-r,100+r],density:[.5/r,.5/r]};
  table.push({doc:row,y:101});
  pits.push({series:doc.series,asof_utc:iso(start),expiry_utc:iso(end),available_utc:iso(i===10?date+100*86400000:end+1000),
    pit_q:.5+.5/r,support_breach:0});
}
const regimes=G.evaluate({table,pits});
assert.equal(regimes.rows[80].train,79);assert.equal(regimes.rows[80].forecast.regime,null);
assert.equal(regimes.rows[81].train,80);assert.equal(regimes.rows[100].train,99);
assert.equal(regimes.rows[101].train,101);
assert.throws(()=>G.evaluate({table:[...table,table[0]],pits}));
const hac=G.hac(Array(40).fill(1));near(hac.estimate,1);near(hac.standardError,0);
assert.equal(G.hac(Array(29).fill(1)).interval95,null);

// Daily close revisions, holiday calendar, volatility control and leverage reset.
const closeRows=[{day:'2026-07-02',available:1,close:100},{day:'2026-07-06',available:2,close:101},
  {day:'2026-07-06',available:4,close:104}];
assert.equal(S.select(closeRows,3).used.at(-1).close,101);
assert.equal(S.select(closeRows,4).used.at(-1).close,104);
assert.equal(S.nextDay('2026-07-02'),'2026-07-06');
assert.throws(()=>S.select([...closeRows,{day:'2026-07-06',available:4,close:106}],4));
const prices=Array.from({length:100},(_,i)=>({day:'2026-07-06',close:100*Math.exp(.01*i)}));
const vc=S.metrics({used:prices},{target:.1,floor:.03,cap:2,lambda:.96,shock:.02,leverage:2,flow:.03,current:1});
near(vc.v20,.0001);near(vc.ew,.0001);near(vc.scenarios[1].rolling,19e-5/2);
near(vc.scenarios[2].letf.gap,vc.scenarios[2].reset+vc.scenarios[2].flowTerm);
assert.ok(vc.current.rows.length===7 && vc.current.w>0 && vc.current.w<=2);

// Synthetic alternating VX regime. Only dated, distinct historical ES outcomes
// can change the market preference. A future sentinel is deliberately opposite.
const origin=Date.UTC(2026,1,1,12),encoded=i=>new Date(origin+i*86400000).toISOString().slice(0,10);
const settings={start:620,h:1,target:4,stop:4,cost:1,before:M.dateKey(encoded(120)),cutMs:Q.nyEpoch(encoded(120)+'T10:20:00')};
const supports=t=>M.dateKey(Q.nyFormat(t).slice(0,10));
const cohort=Array.from({length:120},(_,i)=>({date:M.dateKey(encoded(i)),values:[0,i%2?-1:1]}));
const signs=new Map(cohort.map((s,i)=>[s.date,i%2?-1:1]));
box.DeskPlaybooks={targetFirst:(path,side)=>path[1]*side>=1};
box.DeskMarkets={paths:()=>[],state:t=>({one:{contract:'M1'},two:{contract:'M2'},slope:signs.get(supports(t))??1})};
const fusion=sel=>F.measure([],{active:[],conflicts:[]},settings,{sel});
const a=fusion(cohort);
assert.equal(a.market.n,60);assert.equal(a.market.wf,35);assert.equal(a.market.preference,'LONG');
assert.ok(a.market.validated);assert.equal(F.decide('SHORT',a).signal,'LONG');
assert.deepEqual(copy(fusion([...cohort,cohort[0],{date:settings.before,values:[0,-1]},
  {date:M.dateKey(encoded(121)),values:[0,-1]}])),copy(a));
assert.equal(F.decide('SHORT',fusion(cohort.slice(0,28))).signal,'SHORT');
console.log('ES, P, decisioni e ricerca verificati.',JSON.stringify({replay,old:originalWalk(20),newDiagnostics:asOf.tests.length}));
