import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { observe,fitRV,study } from '../scripts/audit-rv-signal.mjs';

const blank=()=>({d:'2026-03-16',c:Array(375).fill(0),l:Array(375).fill(0),h:Array(375).fill(0)});
for(const k of [285,345]){
  const d=blank();
  const a=observe(d,k);
  assert.deepEqual(a.obs,[1,0,0]);assert.equal(a.rv,0);
  d.c[374]=100;d.l[k]=-250;d.h[k]=250;
  const b=observe(d,k);
  assert.deepEqual(b.obs,[0,1,1]);
  assert.deepEqual(b.v,a.v);assert.equal(b.rv,a.rv);
  d.c[374]=-100;d.l[k]=-249;d.h[k]=249;
  assert.deepEqual(observe(d,k).obs,[0,0,0]);
  d.c[374]=99;d.l[k-1]=-500;d.h[k-1]=500;
  assert.deepEqual(observe(d,k).obs,[1,0,0]);
  d.c[k-1]=100;
  assert.ok(Math.abs(observe(d,k).rv-Math.log(1.001)**2)<1e-16);
  d.c[k]=10000;d.c[k+4]=-30000;
  assert.ok(Math.abs(observe(d,k).rv-Math.log(1.001)**2)<1e-16);
}
const train=[1,2,3,4,5,6,7].map(rv=>({rv,date:'2025-01-0'+rv,obs:[1,0,0]}));
const result=fitRV(train);
assert.deepEqual(result.cut,[3,5]);
assert.deepEqual([2,3,5].map(result.group),[0,1,2]);
assert.throws(()=>fitRV([...train,{...train[0],date:'2026-01-02'}]));

const audit=study();
assert.deepEqual(audit,JSON.parse(readFileSync(new URL('../docs/audit-rv-signal.json',import.meta.url))));
assert.deepEqual([audit.trainN,audit.trainedThrough,audit.n,audit.first,audit.last],[639,'2025-12-31',220,'2026-01-02','2026-11-16']);
assert.ok(audit.critical>=2.8652602385321333);
for(const c of audit.cutoffs){
  assert.deepEqual(c.groups.map(g=>g.n),[213,213,213]);
  assert.equal(c.counts.reduce((x,y)=>x+y),220);
}
const metrics=audit.cutoffs.flatMap(x=>x.metrics);
assert.equal(metrics.length,6);
assert.equal(metrics.filter(m=>m.vsTime.hi<0).length,1);
assert.ok(metrics.every(m=>m.vsPrefix.hi>=0));
for(const m of metrics){
  for(const [delta,baseline] of [[m.vsTime,m.brierTime],[m.vsPrefix,m.brierPrefix]]){
    assert.ok(Math.abs(m.brierRV-baseline-delta.delta)<2e-12);
    assert.ok(Math.abs((delta.firstHalf+delta.secondHalf)/2-delta.delta)<2e-12);
    assert.ok(Math.abs(delta.hi-delta.delta-audit.critical*delta.se)<3e-12);
  }
}
console.log('RV5 · 639 sedute di stima, 220 di valutazione, 12 confronti appaiati verificati.');
