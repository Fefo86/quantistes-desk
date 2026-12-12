import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {correctReports} from '../scripts/correct-reports.mjs';
import '../desk/lab/flow.js';

const read=file=>readFileSync(new URL('../desk/'+file,import.meta.url),'utf8');
const paths=JSON.parse(gunzipSync(Buffer.from(read('data/qt-dynamic-p-history.txt'),'base64'))).days;
const near=(x,y,tol=1e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol,x+' != '+y);
function setup(patch=true){
 const w={dispatchEvent(){},CustomEvent:class{}};
 w.window=w;
 for(const p of ['volatility/quant-core-script','scoreboard/desk-measures','research/systematic-core',
    'reports/report-core','reports/report-intel','reports/report-bofa','reports/report-engine',
    'reports/report-signals','reports/daily-markets','reports/report-tape','reports/report-history']){
   const file=p+'.js',src=read(file);
   let code=patch?correctReports(file,src):src;
   // Private index exposed to this in-memory fixture only, no IndexedDB.
   if(p==='reports/daily-markets')code=code.replace('w.DeskMarkets={','w.DeskMarkets={index,');
   runInNewContext(code,w,{filename:file});
 }
 w.CVIData={csv:text=>w.QuantCore.records(text.trim(),',')};
 return w;
}
const w=setup(),old=setup(false),C=w.InstCore,S=w.SystematicCore,E=w.InstEngine;
const date='2026-07-14',pub=Date.parse(date+'T12:50:00Z');
const mk=(k,v,opts={})=>({k,v,doc:'A',seg:1,provider:'Pub',series:'Test',g:'cta',scope:'SPX',
  asof:date,pub,currency:['aum','position','flow','cashflow'].includes(k)?'USD':'',enabled:true,review:'',
  term:'',mode:'published',h:'',scenario:'',...opts});
const derive=(items,g='cta')=>{
 const results=[];E.derive(items.map((r,i)=>({...r,id:i+1,g})),results);return results;
};
const cfg={target:.1,floor:.03,cap:2,lambda:.94,shock:.015,current:.75,leverage:-2,flow:.01};

test('Correzioni vincolate ai frammenti riconosciuti',()=>{
 assert.equal(correctReports('reports/other.js','original'),'original');
 assert.throws(()=>correctReports('reports/report-core.js','drift'),/frammento/);
 assert.equal(old.InstCore.dateIn(date+'T12:50:00Z'),null);
});
test('Pubblicazioni ISO e clock ET nei passaggi fra ora solare e legale',()=>{
 assert.equal(C.dateIn(date+'T12:50:00Z').ms,pub);
 assert.equal(C.dateIn(date+'T12:50:00.789Z').ms,pub+789);
 assert.equal(C.dateIn(date+'T00:50Z').day,'2026-07-13');
 assert.equal(C.dateIn('2026-02-31T12:00Z'),null);
 assert.equal(C.dateIn('2026-03-08 03:15 ET').ms,Date.parse('2026-03-08T07:15Z'));
 assert.equal(C.dateIn('2026-03-08 02:15 ET'),null);
 assert.equal(C.dateIn('2026-11-01 01:15 ET'),null);
 assert.equal(C.dateIn('2026-11-01 01:15 EDT').ms,Date.parse('2026-11-01T05:15Z'));
 assert.equal(C.dateIn('2026-11-01 01:15 EST').ms,Date.parse('2026-11-01T06:15Z'));
 assert.equal(C.dateIn('2026-11-01 02:15 ET').ms,Date.parse('2026-11-01T07:15Z'));
 assert.equal(C.dateIn('2026-11-01 24:00 ET'),null);
 assert.equal(C.dateIn('2026-01-03 15:10 PM ET'),null);
 assert.equal(C.dateIn('2026-01-03').ms,Date.parse('2026-01-04T04:59:59Z'));
});
test('CTA a breve termine, direzione esplicita, unità e contratto ES',()=>{
 function facts(c,line){
   const b=c.book();
   c.parsePage(b,1,['Publisher: Desk','Published: 2026-07-14 08:55 ET',line]);
   return b.facts[0];
 }
 const s='CTA short-term net position SPX USD 12 bn';
 assert.equal(facts(old.InstCore,s).v,-12e9);
 assert.equal(facts(C,s).v,12e9);
 assert.equal(facts(C,'CTA long-term net short position SPX USD 40 mn').v,-40e6);
 assert.equal(facts(C,'CTA short-term buy SPX $1bn next week').review,'');
 assert.ok(facts(C,'CTA short-term buy SPX -$1bn next week').review);
 assert.equal(C.horizonOf('5TD'),'5TD');
 assert.equal(C.scopeOf('E-mini S&P 500'),'ES');
 assert.equal(C.scopeOf('S&P 500'),'SPX');
 assert.equal(C.scopeOf('Non-US stocks'),'OTHER');
});
test('BofA, gamma in USD e osservazione di dicembre pubblicata a gennaio',()=>{
 const gamma=ending=>w.InstBofa.extract('cover','SPX hedger gamma ending '+ending+' at -$1.7bn','2026-01-02')[0];
 assert.equal(gamma('31-Dec').asof,'2025-12-31');
 assert.equal(gamma('29-Dec-24').asof,'2024-12-29');
 assert.equal(gamma('01-Jan').v,-1.7e9);
 const example=JSON.parse(read('data/ir-bofa-example.json'));
 const facts=E.loadFacts(example),t=example.segments[0].pub;
 assert.equal(E.at(facts,t-1).active.length,0);
 const view=E.at(facts,t);
 assert.ok(view.active.length>10);
 assert.equal(view.active.find(f=>f.k==='weight'&&f.scope==='US').v,-3);
 assert.equal(view.derived.find(f=>f.id==='SYS_RANGE').v,37e9);
 assert.equal(view.derived.some(f=>['H215','H221'].includes(f.id)),false);
});
test('Disponibilità delle revisioni, conflitti, orizzonti di flusso',()=>{
 const rows=[mk('weight',25),mk('weight',60,{pub:pub+1000})];
 assert.equal(E.at(rows,pub-1).active.length,0);
 assert.equal(E.at(rows,pub).active[0].v,25);
 assert.equal(E.at(rows,pub+1000).active[0].v,60);
 assert.equal(E.at([...rows,mk('weight',30)],pub).conflicts.length,2);
 assert.equal(E.at([mk('weight',1,{asof:'2026-02-31'})],pub).active.length,0);
 const test=h=>E.at([mk('flow',100,{h,mode:'scenario',scenario:'down'})],pub+2*86400000).active.length;
 assert.equal(test('1TD'),0);
 assert.equal(test('3TD'),1);
 assert.equal(test('10000000TD'),0);
});
test('Perimetro e unità dei gap CTA, vol control e reset ETF',()=>{
 const a=mk('aum',100e6),t=mk('target',75),cur=mk('weight',45);
 assert.equal(derive([a,t,cur])[0].v,30e6);
 assert.equal(derive([a,mk('targetLev',1.25),mk('leverage',.75)],'vc')[0].v,50e6);
 assert.equal(derive([a,t,cur,mk('position',-45e6)]).length,0);
 assert.equal(derive([a,t,cur,mk('targetLev',1.75)]).length,0);
 assert.equal(derive([a,t,cur,mk('leverage',.55)]).length,0);
 const scenario=(side,v,term)=>mk('flow',v,{mode:'scenario',scenario:side,h:'1W',term});
 assert.equal(derive([scenario('up',3e9,'medium'),scenario('down',-7e9,'short')]).length,0);
 assert.equal(derive([scenario('up',3e9,'medium'),scenario('down',-7e9,'medium')])[0].v,10e9);
 const reset=(r=1)=>[a,mk('leverage',-2),mk('dailyReturn',r),mk('cashflow',1e6,{h:'1D'})];
 near(derive(reset(),'letf')[0].v,4e6);
 assert.equal(derive(reset(70),'letf').length,0);
 assert.equal(derive(reset().map((f,i)=>({...f,term:i?'ETF:AAA':'ETF:BBB'})),'letf').length,0);
 const rp=derive([mk('eqWeight',60),mk('bondWeight',40),mk('eqVol',20),mk('bondVol',10),mk('correlation',-.5)],'rp');
 near(rp.find(x=>x.id==='RP_VOL').v,100*Math.sqrt(.12**2+.04**2-.12*.04));
});
test('Soglia di prezzo e conferma della rottura solo dopo la pubblicazione',()=>{
 const now=pub+120000,original=w.DeskMarkets;
 try{
   w.DeskMarkets={state:t=>({spx:{day:date,t,price:t===now?6901:6899}})};
   const level=mk('triggerBuy',6900,{mode:'threshold'});
   const view=E.at([level],now);
   const item=w.ReportSignals.integrate(view,{cutMs:now},{SPX:{spot:6901,at:now}})[0];
   assert.equal(item.distance,-1);
   assert.equal(E.gates('P11',view).gates[0],true);
   assert.equal(E.gates('P11',E.at([{...level,pub:now}],now)),null);
 }finally{w.DeskMarkets=original}
});
test('Esempi e serie sintetiche isolati da prezzi, close, path e prior cash',()=>{
 const m=w.DeskMarkets,t=Date.parse('2026-11-20T14:45:00Z'),day='2026-11-20';
 const rows=m.parse(m.template(),t);
 m.index(day,rows.filter(x=>x.day===day));
 m.index('2026-11-19',rows.filter(x=>x.day!==day));
 assert.ok(!m.state(t).spx);
 assert.equal(m.demo.state(t).spx.price,6898.36);
 assert.ok(!m.closes('2026-11-19',t).SPX);
 assert.equal(m.demo.closes('2026-11-19',t).SPX.price,6894.75);
 assert.ok(!m.origin(20261120,585).spot);
 assert.equal(m.paths({before:20261123,start:585,h:0,vix:20.1,band:1},new Set()).length,0);
 const current=rows.filter(x=>x.day===day);
 m.index(day,current.map(r=>({...r,dataOrigin:undefined})));
 assert.ok(!m.state(t).spx);
 m.index(day,current.map(r=>({...r,dataOrigin:'synthetic'})));
 assert.ok(!m.state(t).spx);
 m.index(day,current.map(r=>({...r,dataOrigin:'observed'})));
 assert.equal(m.state(t).spx.price,6898.36);
 assert.ok(!m.state(t-1).spx);
 assert.equal(m.origin(20261120,585).spot,6900.25);
 assert.equal(m.paths({before:20261123,start:585,h:0,vix:20.1,band:1},new Set()).length,1);
});
test('Nastro opzioni, unità, disponibilità e cancellazioni',()=>{
 const tape=w.InstTape,r=tape.parseCSV(tape.template())[0],t=Date.parse(r.available_at);
 tape.install([r]);assert.equal(tape.at(t).length,0);
 const trade={...r,source:'Observed',data_origin:'observed'};
 assert.throws(()=>tape.install([{...trade,last_trade_at:'2026-11-20T14:59:00Z'}]));
 assert.throws(()=>tape.install([{...trade,expiry:'2026-11-19'}]));
 assert.throws(()=>tape.install([{...trade,expiry:'2026-11-31'}]));
 tape.install([trade]);assert.equal(tape.at(t-1).length,0);
 const v=tape.at(t)[0].values;
 near(v.H003,200*6805*.52);
 near(v.H004,200*.01*6805**2*.002);
 near(v.H005,360);near(v.H006,200*6805*.012);
 near(v.H007,-200*6805*.00001);
 tape.install([{...trade,action:'cancel',revision:1,available_at:new Date(t+1000).toISOString()}]);
 assert.equal(tape.at(t).length,1);
 assert.equal(tape.at(t+1000).length,0);
});
test('Chiusure ThetaData, revisioni e festività',()=>{
 const csv=(day,time)=>'created,last_trade,close\n'+day+'T17:10:00,'+day+'T'+time+',6850.8';
 assert.throws(()=>S.readDaily(csv(date,'12:00:00')),/minuto/);
 const day=S.readDaily(csv(date,'15:59:59'))[0];
 assert.equal(day.available,Date.parse(date+'T21:15:00Z'));
 assert.equal(S.readDaily(csv('2026-11-27','12:59:59'))[0].day,'2026-11-27');
 assert.equal(S.nextDay('2026-07-02'),'2026-07-06');
 assert.equal(S.nextDay('2025-01-08'),'2025-01-10');
 const rows=[day,{...day,close:7000,available:day.available+60e3}];
 assert.equal(S.select(rows,day.available).used[0].close,6850.8);
 assert.equal(S.select(rows,day.available+60e3).used[0].close,7000);
});
test('Volatilità annualizzata, roll-off e soglie EMA e momentum',()=>{
 const used=paths.slice(0,132).map(r=>({day:r.d,close:r.a})),p=used.map(x=>x.close);
 const m=S.metrics({used},cfg);
 const returns=p.slice(1).map((a,i)=>Math.log(a/p[i]));
 near(m.v20,returns.slice(-20).reduce((s,r)=>s+r*r,0)/20);
 for(const a of m.scenarios){
   const rv=[...returns.slice(-19),Math.log1p(a.move)].reduce((s,r)=>s+r*r,0)/20;
   near(a.rolling,rv);
   near(a.weights[0],Math.min(cfg.cap,cfg.target/Math.max(cfg.floor,Math.sqrt(252*rv))));
   near(a.letf.gap,a.reset+a.flowTerm);
   near(a.gap.gap,(1+cfg.current*a.move)*a.weights[0]-cfg.current*(1+a.move));
 }
 for(const [j,row] of m.current.rows.slice(0,5).entries()){
   const level=row.trigger[0];
   if(level>0)near(S.cta([...p,level],.01,cfg).rows[j].signal,0);
 }
 near(m.drop[4].vol,Math.sqrt(252*returns.slice(-15).reduce((s,r)=>s+r*r,0)/20));
});
test('Flussi, scarto medio di calibrazione e risultati pubblicati dopo il replay',()=>{
 const f=globalThis.QLFlow,rows=f.parse(f.archiveTemplate(paths.slice(0,181)));
 for(const [i,r] of rows.entries()){
   r.observed_at=r.available_at=r.cutoff;
   r.released_at=r.cutoff.replace('09:45','16:01');
   r.dealer=Math.cos(i);
   r.cta=Math.sin(i);
   r.vol_control=Math.cos(5*i);
 }
 const target=rows.at(-1),late=rows.at(-2);
 target.path=target.released_at='';
 late.released_at=target.cutoff;
 const report=f.run(rows,{days:paths});
 const t=report.test;
 assert.ok(t.n>60 && t.coverage===t.n/(t.n+t.skipped));
 assert.ok(!t.history.some(x=>x.date===late.cutoff.slice(0,10)));
 for(const k of ['base','flow']){
   const {bins,meanAbsoluteGap}=t.calibration[k];
   assert.equal(bins.reduce((s,b)=>s+b.n,0),t.n);
   near(meanAbsoluteGap,bins.reduce((s,b)=>s+Math.abs(b.expected-b.realized)*b.n,0)/t.n);
 }
});
test('Replay indicativo su ultimo prezzo ricostruito nelle sole sedute consecutive',()=>{
 const p=paths.map(d=>({day:d.d,close:d.a*(1+d.c.at(-1)/100000)}));
 // At each close, use only observations up to and including that day.
 let used=[];
 const hits=[],alwaysUp=[],volLoss=[],ewLoss=[];
 for(const [i,row] of p.entries()){
   if(i && S.nextDay(p[i-1].day)!==row.day)used=[];
   used.push(row);
   const next=p[i+1];
   if(used.length<21||!next||S.nextDay(row.day)!==next.day)continue;
   const m=S.metrics({used},cfg),r=Math.log(next.close/row.close);
   const qlike=v=>Math.log(v)+r*r/v;
   volLoss.push(qlike(m.v20));ewLoss.push(qlike(m.ew));
   if(!m.current||m.current.w===0||r===0)continue;
   hits.push(Number(m.current.w*r>0));alwaysUp.push(Number(r>0));
 }
 assert.ok(hits.length>100 && volLoss.length>500);
 const mean=v=>v.reduce((s,x)=>s+x,0)/v.length;
 const diff=(a,b)=>w.DeskMeasures.riskSummary(a.map((x,i)=>x-b[i]));
 const summary={start:p[0].day,end:p.at(-1).day,ctaN:hits.length,cta:mean(hits),up:mean(alwaysUp),
    gap:diff(hits,alwaysUp),volN:volLoss.length,ewmaMinusRolling:diff(ewLoss,volLoss)};
 console.log('Replay proxy SPX',JSON.stringify(summary));
});
