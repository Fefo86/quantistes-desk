import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchedComparison,flowAlignment,payoffBounds,optionValue,rebinned,survival} from '../src/ui/lab/marginals.mjs';
import {readRV5} from '../src/ui/lab/rv5.mjs';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const sample={returns:[-.02,0,.01,.03],weights:[.25,.25,.3,.2]};
const quote={strike:100,side:'CALL',bid:1,ask:1.10};
const close=(v,w)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<1e-8,JSON.stringify([v,w]));
const meta={spot:100,expiry:'2026-04-22',asof:'2026-04-22T09:45:00',target:'2026-04-22T16:00',
  curve:{x:[-.01,0,.01],q:[.8,.5,.3]}};
const a={meta,comparison:{bins:[-.01,0,.01],barrier:.01,rows:[{key:'q'},{key:'p',sample},{key:'heston'}]}};
const f={current:{date:meta.expiry,spot:100.0001},cutoff:'09:45',barrier:.01,comparison:{rows:[{key:'base',sample},{key:'flow',sample}]},test:{n:41}};
test('Solo fixing e soglie coerenti abilitano il confronto dei flussi',()=>{
  assert.equal(flowAlignment(a,f),'');
  const aligned=matchedComparison(a,f);
  assert.deepEqual(aligned.rows.map(r=>r.key),['q','p','flow','heston']);
  assert.deepEqual(aligned.tails.flow,[.75,.5,.2]);
  assert.equal(aligned.conditioning.n,41);
  assert.ok(!f.comparison.rows[1].hist);
  for(const exception of [{spot:98},{asof:'2026-04-22T09:45:00.001'},{referenceOnly:true},{demo:true},
    {expiry:'2026-04-23'},{target:'2026-04-22T13:00'}]){
    const b={...a,meta:{...meta,...exception}};
    assert.ok(flowAlignment(b,f));
    assert.equal(matchedComparison(b,f).conditioning,null);
  }
  assert.ok(flowAlignment(a,{...f,barrier:-.01}));
  assert.ok(flowAlignment(a,{...f,current:null}));
  assert.equal(survival(sample,.01),.2);
  assert.deepEqual(rebinned(sample,[-.01,0,.01]),[.25,.25,.5]);
});
test('Payoff SPXW, lato del book, attualizzazione, costi e campioni sparsi',()=>{
  const buy=optionValue(sample,quote,100,.99,'buy',3),sell=optionValue(sample,quote,100,.99,'sell',3);
  close(buy.fair,.9*.99);close(buy.net,-23.9);close(buy.win,.2);
  close(sell.net,7.9);close(buy.net+sell.net,-16);
  close(buy.effective,.25/(.09+.04));
  const put=optionValue(sample,{...quote,side:'PUT'},100,1,'sell',0);
  close(put.fair,.5);close(put.net,50);close(put.win,.75);
  const none=optionValue(sample,{...quote,strike:110},100,1,'buy',0);
  assert.equal(none.effective,0);
  for(const fields of [{bid:5},{ask:NaN},{bid:null},{side:'x'},{strike:0}])
    assert.equal(optionValue(sample,{...quote,...fields},100,1,'sell',0),null);
  assert.equal(optionValue(sample,quote,100,-1,'buy',1),null);
  assert.equal(optionValue(sample,quote,100,1,'buy',-1),null);
});

test('RV5 · solo barre chiuse fino al cutoff e coerenza con il replay',()=>{
  const study=JSON.parse(readFileSync(new URL('../docs/audit-rv-signal.json',import.meta.url)));
  const data=JSON.parse(gunzipSync(Buffer.from(readFileSync(new URL('../desk/data/qt-dynamic-p-history.txt',import.meta.url),'utf8'),'base64')));
  for(const c of study.cutoffs){
    const t=c.time==='14:30'?285:345;
    const counts=[0,0,0];
    for(const d of data.days.slice(-220)){
      const bars=d.c.map((ret,minute)=>({minute,open:d.a,high:d.a*2,low:d.a/2,close:d.a*(1+ret/1e5)}));
      const session={cutoff:c.time+':00',date:d.d,expiry:d.d,spot:bars[t-1].close};
      const state={session,model:{...session,kind:'P_PREFIX',H:375-t},prefix:{date:d.d,bars}};
      const actual=readRV5(state,study);
      counts[actual.group]++;
      bars[t].close=Infinity;
      assert.deepEqual(readRV5(state,study),actual);
      bars[t-1].minute=-1;
      assert.equal(readRV5(state,study),null);
    }
    assert.deepEqual(counts,c.counts);
  }
});

test('Pareggio a scadenza e perdita massima indipendenti dalla coda campionaria',()=>{
  const long=payoffBounds(quote,.95,'buy',4);
  close(long.breakEven,101.2);close(long.maxLoss,114);
  const naked=payoffBounds(quote,.95,'sell',5);
  close(naked.breakEven,101);assert.equal(naked.unbounded,true);assert.equal(naked.maxLoss,null);
  const put=payoffBounds({...quote,side:'PUT'},.95,'sell',5);
  close(put.breakEven,99);close(put.maxLoss,9405);
  assert.equal(payoffBounds(quote,1,'sell',101).breakEven,null);
});
