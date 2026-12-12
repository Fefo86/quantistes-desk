import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { correctDealer } from '../scripts/correct-dealer.mjs';
import { ladderTemplate, eligibleLadder, dealerStress } from '../src/ui/lab/dealer-stress.mjs';

const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-10,'Atteso '+y+', trovato '+x);
const asof='2026-03-16T10:29:00-04:00', available_at='2026-03-16T10:30:00-04:00';
const now=Date.parse(available_at), lastTrade='2026-03-16T16:00:00-04:00';
const raw={...ladderTemplate(),source:'Controllo', asof, available_at,
  option_class:'SPXW',expiry:'2026-03-16',last_trade_at:lastTrade,es_basis:40,es_contract:'ESM26',spot_spx:6000,
  rows:[
    {strike:6005,gamma:1,vanna:0,charm:0},
    {strike:5995,gamma:2,vanna:-2,charm:0},
    {strike:6000,gamma:-3,vanna:0,charm:1}
  ]};
const snapshot={asof:available_at,es:{asof:available_at,last:6040,contract:'ESM26'}};
const c={document:{readyState:'loading',addEventListener(){},getElementById(){return {}}},CustomEvent:class{},dispatchEvent(){}};
c.window=c;
const source=file=>readFileSync(new URL('../desk/'+file,import.meta.url),'utf8');
const file='terminal/quantistes-v13-runtime.js';
runInNewContext(source('scoreboard/desk-measures.js'),c);
runInNewContext(correctDealer(file,source(file)).replace('root.QuantistesConfluence=', 'root.importJSON=applyDealerObject;root.QuantistesConfluence='),c);
assert.throws(()=>c.importJSON(ladderTemplate()));
const ladder=c.importJSON(raw);
const input=eligibleLadder({ladder,snapshot},{now});
assert.equal(input.reference,'ES');
assert.equal(input.observed,false);
assert.equal(eligibleLadder({ladder},{now}).reference,'LADDER');
const verified=eligibleLadder({ladder:{...ladder,provenance:'PROVIDER_OBSERVED',dealer_position_identified:true}},{now});
assert.equal(verified.observed,true);

// Contributions by strike: (-4+2), (+6-1), (-2). The offset in
// each strike precedes the offset across strikes.
const config={ds:2,dv:1,minutes:1};
const r=dealerStress(input,config);
near(r.net,1);
assert.equal(r.neutral.ds,null);
near(r.neutral.dv,.5);
near(dealerStress(input,{...config,dv:r.neutral.dv}).net,0);
const {neutral}=dealerStress({...input,rows:input.rows.map((r,i)=>i===0?{...r,gamma:1}:r)},config);
near(neutral.ds,-1);
near(r.gross,9);
near(r.unoffset,15);
near(r.within,1-9/15);
near(r.between,1-1/9);
near(r.top3,1);
near(r.effective,81/33);
near(r.sums.gamma,0);
near(r.sums.vanna,2);
near(r.sums.charm,-1);
near(r.positive,5);
near(r.negative,-4);
near(r.rows.at(-1).cumNet,r.net);
assert.deepEqual(Array.from(r.signChanges),[6000]);
for(const row of r.rows)near(row.excluded,r.rows.filter(x=>x!==row).reduce((a,v)=>a+v.net,0));
const unshocked=dealerStress(input,{ds:0,dv:0,minutes:0});
assert.equal(unshocked.between,null);
assert.equal(unshocked.within,null);
assert.equal(unshocked.top3,null);
assert.equal(unshocked.effective,null);
const offset=dealerStress(input,{ds:2,dv:0,minutes:0});
near(offset.net,0);
near(offset.between,1);
assert.deepEqual(Array.from(offset.signChanges),[]);
const late=new Date(now+1000).toISOString();
for(const patch of [
  {dealer_position_identified:false,provenance:'PROVIDER_OBSERVED'},
  {provenance:'SYNTHETIC'},{signed:false},{units:'OPEN_INTEREST'},
  {rows:[ladder.rows[0],ladder.rows[0],ladder.rows[2]]},
  {rows:[ladder.rows[0],ladder.rows[1],{...ladder.rows[2],charm:NaN}]},
  {asof:'2026-03-16T10:24:59-04:00'},{available_at:late},{available_at:'2026-03-16T10:30:00'},
  {asof:late},{expiry:'2026-03-15'},{expiry:'2026-04-31'},{lastTradeAt:now},{es_contract:'ESZ26'}]){
  assert.throws(()=>eligibleLadder({ladder:{...ladder,...patch},snapshot},{now:now+2000}));
}
assert.throws(()=>eligibleLadder({ladder},{now:now-1}));
assert.throws(()=>eligibleLadder({ladder,snapshot:{...snapshot,es:{...snapshot.es,asof:late}}},{now}));
for(const patch of [{ds:301},{dv:-5.01},{minutes:61},{minutes:-1},{ds:NaN}]){
  assert.throws(()=>dealerStress(input,{...config,...patch}));
}
const expirySoon=eligibleLadder({ladder},{now,fixing:()=>({verified:true,isSession:true,epochMs:now+60000})});
near(dealerStress(expirySoon,config).net,1);
assert.throws(()=>dealerStress(expirySoon,{...config,minutes:2}));
const unknown=eligibleLadder({ladder:{...ladder,lastTradeAt:null}},{now});
assert.throws(()=>dealerStress(unknown,config));
console.log('Dealer stress • import JSON nativo, orari, tre greche, segni, compensazione, concentrazione e orizzonte verificati.');
