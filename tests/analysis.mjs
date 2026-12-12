import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../desk/lab/analysis.js';
import '../desk/lab/vol.js';
import '../desk/lab/hedges.js';
const {compare,execute}=globalThis.QLAnalysis;
const params={spot:100,forward:100,T:1/365,sigma:.2,steps:24,n:512,seed:42};
test('P in rendimenti e scenari in prezzi, livelli coincidenti, massa e primo tocco',()=>{
  const {rows}=compare([
    {key:'q',terminal:[-.01,0,.01,.02],exact:.25},
    {key:'base',paths:[[0,.01,0],[0,-.02,.02]],weights:[.25,.75]},
    {key:'heston',spot:100,paths:[[100,101,100],[100,98,102]],weights:[.25,.75]}
  ],.01);
  assert.equal(rows[0].touch,null);
  assert.equal(rows[0].close,.25);
  for(const row of rows.slice(1)){
    assert.equal(row.touch,1);
    assert.deepEqual(row.corridor.hits,[0,.25,1]);
    assert.ok(Math.abs(row.mean-.015)<1e-10);
    assert.equal(row.close,.75);
    assert.equal(row.hist.reduce((a,b)=>a+b),1);
  }
  assert.throws(()=>compare([{key:'p',paths:[[0,.1]],weights:[.9]}],0),/Pesi/);
});
test('P non riscalata due volte, minimi intrabar e controllo FFT',()=>{
  const p={spot:params.spot,paths:[[0,.01],[0,.03]],weights:[.5,.5],lows:[[0,-.05],[0,0]]};
  const {comparison,h}=execute({type:'models',params,market:{p},barrier:-.05,rv:[]});
  assert.equal(comparison.rows[0].mean,.02);
  assert.equal(comparison.rows[0].touch,.5);
  assert.ok(Math.abs(h.stats.fft-h.stats.referenceCall)<1e-6);
  assert.equal(p.spot,100);
});
test('Percorsi di stress limitati ai test e confronto con hedge dinamico',()=>{
  const result=execute({type:'hedge',params:{...params,model:'rough'},csv:globalThis.QLHedge.template(100,.2),
    costs:{moveBps:10,epochs:3},barrier:.005});
  assert.equal(result.impact.rows[0].count,result.testN);
  assert.equal(result.impact.rows[1].count,result.testN);
  assert.equal(result.example.length,params.steps+1);
  assert.ok(Number.isFinite(result.difference.rmse.estimate));
});

test('Corridoio completo a 1 minuto e primo tocco intrabar conservato a ogni minuto',()=>{
  const path=Array(376).fill(0),high=path.slice();
  high[172]=.008;
  const {corridor}=compare([{key:'p',paths:[path],highs:[high]}],.005).rows[0];
  assert.equal(corridor.x.length,376);
  assert.equal(corridor.x[172],172/375);
  assert.deepEqual(corridor.hits.slice(171,174),[0,1,1]);
});
