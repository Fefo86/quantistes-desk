import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {correctVol} from '../scripts/correct-vol.mjs';
import {termStudy} from '../src/ui/lab/term-monitor.mjs';

const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-10,a+' ≠ '+b);
const read=name=>readFileSync(new URL('../desk/'+name,import.meta.url),'utf8');
const memo={}, handlers={};
const node=id=>memo[id]??={addEventListener(){}};
const state={valid:true,bundle:{diagnostics:{quality:'green'},settings:{coordinate:'native'}},rows:[]};
const env=vm.createContext({
  structuredClone, document:{getElementById:node}, addEventListener:(name,f)=>handlers[name]=f,
  DistributionUI:{getState:()=>state}, DistributionCore:{sourceFailure:()=>null},
  Desk:{state:{files:[]}}, DeskCalendar10:{fixing:()=>({etClose:'16:00'})}
});
for (const name of ['volatility/core-data','volatility/core-fit','volatility/core-cert','volatility/quant-core-script',
  'research/research-engine','volatility/surface','research/research-ui']) {
  const path=name+'.js';
  vm.runInContext(correctVol(path,read(path)),env,{filename:path});
}
assert.throws(()=>correctVol('research/research-ui.js','invalid'),/Rivedere/);
assert.equal(env.QuantistesTermSnapshot(),null);
assert.ok(termStudy(null).reason);

// Feed controlled, independently certified flat slices into the native button
// handler. Mock the asynchronous fit and the DOM, keeping the calendar, IV
// evaluation, report lifecycle and term projection real.
const asof='2026-02-02T16:00:00',symbol='SPXW';
const terms=['2026-02-03','2026-02-04','2026-02-06'];
const stamp=env.QuantCore.nyEpoch(asof);
function curve(expiry,i){
  const fixMs=env.QuantCore.nyEpoch(expiry+'T16:00:00');
  const T=(fixMs-stamp)/31536000000,F=6000,D=.99, w=[.0001,.0005,.0008][i];
  const context={asof,asofMs:stamp,symbol,F,D,T,expiry,fixMs};
  const canonical=env.CVIFit.fromNodes([-.1,0,.1],[w,w,w]);
  const certificate=env.CVICert.slice(canonical,{context});
  const fitted=[5900,6000,6100].map(K=>({K,time:asof}));
  const model={F,D,cvi:{context,canonical,certificate},fitted};
  return {cfg:{asof,expiry,expiryTime:'16:00',symbol,forward:0,maxAge:300},quality:{level:i===1?'amber':'green'},
    T,forward:{F},ws:{qAudit:{passed:true},nativeLiquid:[5900,6100],model},quoteAudit:{used:fitted.length}};
}
const slices=terms.map(curve);
state.result=slices[0];
state.rows=terms.map(expiry=>({symbol,expiry,time:asof}));
env.computeAsync=async(_rows,cfg)=>slices[terms.indexOf(cfg.expiry)];
handlers['quantistes:distribution']({detail:state});
await node('rsSurface').onclick();
const snapshot=env.QuantistesTermSnapshot();
assert.ok(snapshot,node('rsSurfaceOut').textContent);
assert.equal(snapshot.slices.length,3);
const result=termStudy(snapshot);
assert.ok(!result.reason,result.reason);
assert.equal(result.quotes,9);
assert.equal(result.amber,1);
assert.equal(result.peak,1);
near(result.rows[0].share,.125);
near(result.rows[1].ratio,2);
near(result.rows[2].elapsed,.5);
near(result.rows[2].amplitude,Math.sqrt(.0003));
near(result.rows.reduce((sum,z)=>sum+z.share,0),1);
near(result.rows.at(-1).cumulative,1);
assert.ok(!termStudy(snapshot,-.01).reason);
assert.match(termStudy(snapshot,-.05).reason,/copertura/);
function deny(edit,pattern){
  const invalid=structuredClone(snapshot);
  edit(invalid.slices[1],invalid);
  assert.match(termStudy(invalid).reason,pattern);
}
deny(s=>s.stamp++,/allineati/);
deny(s=>s.verified=false,/verificata/);
deny(s=>s.quality='red',/verificata/);
deny(s=>s.T*=1.1,/allineati/);
deny(s=>s.newest=-1,/Orari/);
deny(s=>s.oldest=301,/Orari/);
deny(s=>s.implied.find(p=>p.k===0).w=.00001,/negativa/);
deny((_,g)=>g.excluded.push(['2026-02-05','fit']),/interrompe/);
deny((_,g)=>g.pairs[1].cal.passes=false,/certificato/);
snapshot.slices[0].verified=false;
assert.ok(env.QuantistesTermSnapshot().slices[0].verified);
node('rsSurface').disabled=true;
assert.equal(env.QuantistesTermSnapshot(),null);
node('rsSurface').disabled=false;
state.valid=false;
assert.equal(env.QuantistesTermSnapshot(),null);
state.valid=true;
handlers['quantistes:research-stale']({detail:{all:true}});
assert.equal(env.QuantistesTermSnapshot(),null);
console.log('TERM · 3 scadenze certificate · intensità massima 2× · blocchi e invalidazione OK');
