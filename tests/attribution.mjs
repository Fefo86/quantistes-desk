import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import '../desk/lab/flow.js';
import '../desk/lab/analysis.js';

const F=globalThis.QLFlow;
const days=JSON.parse(gunzipSync(Buffer.from(readFileSync(new URL('../desk/data/qt-dynamic-p-history.txt',import.meta.url),'utf8'),'base64'))).days;
const keys=['dealer','cta','vol_control'];
const near=(x,y,tol=1e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<tol,x+' != '+y);
function fixture(n){
  const rows=F.parse(F.archiveTemplate(days.slice(0,n+1),'15:57'));
  for(const [i,row] of rows.entries()){
    row.spot=100;
    row.observed_at=row.available_at=row.cutoff;
    row.released_at=row.cutoff.replace('15:57','16:01');
    row.dealer=Math.sin(i);
    row.cta=Math.cos(i);
    row.vol_control=Math.cos(5*i);
    row.path=row.dealer>0 ? '102|101|103' : '101|99|98';
  }
  rows.at(-1).released_at=rows.at(-1).path='';
  rows.at(-1).cta=rows.at(-1).vol_control=0;
  rows.at(-1).dealer=.25;
  return rows;
}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
// Independent evaluation for two-point terminal laws. Both supports lie on
// opposite sides of the event. CRPS = support distance × Brier.
function reference(hist,target,omit){
  const features=keys.filter(k=>k!==omit);
  const vars=features.map(k=>{
    const values=hist.map(r=>r[k]),m=mean(values);
    return values.reduce((s,v)=>s+(v-m)**2,0)/(values.length-1);
  });
  const w=hist.map(r=>Math.exp(-.5*features.reduce((s,k,j)=>s+(r[k]-target[k])**2/vars[j],0)));
  const total=w.reduce((s,x)=>s+x,0);
  return hist.reduce((s,row,i)=>s+(row.path.endsWith('103') ? .65/hist.length+.35*w[i]/total : 0),0);
}
test('Sensibilità al cutoff di chiusura, tocco, media e Wasserstein verificata per ciascun segnale',()=>{
  const rows=fixture(160),hist=rows.slice(0,-1),target=rows.at(-1);
  const result=F.run(rows,{barrier:.015});
  const full=reference(hist,target);
  near(full,result.current.close.flow);
  for(const r of result.attribution.readings){
    const d=full-reference(hist,target,r.signal);
    near(r.current.close,d);
    near(r.current.touch,d);
    near(r.current.mean,.05*d);
    near(r.current.wasserstein,.05*Math.abs(d));
    assert.ok(r.current.localESS>=20);
  }
  assert.ok(result.attribution.readings[0].current.close>0);
  const shifted=rows.map(r=>({...r,cta:r.cta*10000+900}));
  const again=F.run(shifted,{barrier:.015});
  for(let i=0;i<3;i++)near(again.attribution.readings[i].crps.delta,result.attribution.readings[i].crps.delta);
});
test('Stessi giorni, CRPS, Brier e intervallo HAC simultaneo verificati separatamente',()=>{
  const rows=fixture(180).slice(0,-1);
  const {attribution:a,test}=F.run(rows,{barrier:.015});
  assert.ok(a.n>30);
  assert.equal(a.n+a.skippedBase+a.skippedReduced,a.candidates);
  assert.equal(a.candidates,rows.length-60);
  assert.equal(a.n,test.n-a.skippedReduced);
  assert.ok(a.readings.every(r=>!r.current));
  const tests=new Set(test.history.map(x=>x.date));
  for(const r of a.readings){
    const diff=a.history.map(event=>{
      assert.ok(tests.has(event.date));
      const i=rows.findIndex(x=>x.cutoff.startsWith(event.date));
      const hist=rows.slice(0,i),target=rows[i],y=Number(target.path.endsWith('103'));
      const score=k=>(reference(hist,target,k)-y)**2;
      const d=score()-score(r.signal);
      near(event[r.signal],.05*d);
      return d;
    });
    near(r.close.delta,mean(diff));
    near(r.touch.delta,mean(diff));
    near(r.crps.delta,.05*mean(diff));
    near(r.crps.delta,r.crps.full-r.crps.without);
    const lag=Math.floor(4*(a.n/100)**(2/9)),avg=mean(diff);
    let variance=0;
    for(let i=0;i<a.n;i++)for(let j=0;j<a.n;j++)
      variance+=(diff[i]-avg)*(diff[j]-avg)*Math.max(0,1-Math.abs(i-j)/(lag+1));
    const width=2.772921294608662*Math.sqrt(variance)/a.n;
    near(r.close.lo,avg-width);near(r.close.hi,avg+width);
  }
  assert.ok(a.readings[0].crps.hi<0);
});
test('Esclusioni abbinate se una variante ha pochi analoghi',()=>{
  const rows=fixture(61);
  rows.forEach((r,i)=>{
    r.dealer=i<10?2:i<60?0:-1;
    r.cta=r.vol_control=i<10?0:i<60?2:0;
  });
  const noHistory=F.run(rows.slice(0,60).concat(rows.at(-1)));
  assert.equal(noHistory.attribution.coverage,null);
  assert.match(noHistory.attribution.readings[0].current.error,/20 analoghi/);
  assert.ok(noHistory.attribution.readings[1].current.localESS>=20);
  rows.at(-1).dealer=0;
  rows.at(-1).cta=rows.at(-1).vol_control=2;
  const {attribution:a,test,current}=F.run(rows);
  assert.ok(current);assert.equal(test.n,1);
  assert.equal(a.n,0);assert.equal(a.skippedReduced,1);assert.equal(a.excluded.dealer,1);
  assert.equal(a.coverage,0);assert.equal(a.readings[0].crps.delta,null);
  assert.ok(a.readings[0].current.localESS>=20);
});
test('Esiti oltre il replay e segnali futuri non modificano le stime precedenti',()=>{
  const rows=fixture(175);
  rows[135].released_at=rows.at(-1).cutoff;
  const before=F.run(rows,{barrier:.015}).attribution;
  assert.ok(!before.history.some(s=>rows[135].cutoff.startsWith(s.date)));
  rows[135].path='99|100|100';
  assert.deepEqual(F.run(rows,{barrier:.015}).attribution,before);
  rows[122].dealer=400;
  const past=r=>r.date<rows[122].cutoff.slice(0,10);
  assert.deepEqual(F.run(rows,{barrier:.015}).attribution.history.filter(past),before.history.filter(past));
});
test('Cronologia breve, controlli mancanti e integrazione del worker',()=>{
  const rows=fixture(75);
  const csv=F.template()+rows.map(r=>Object.values(r).join(',')).join('\n');
  const r=globalThis.QLAnalysis.execute({type:'flow',csv,barrier:.015});
  assert.ok(r.attribution.n<30 && r.attribution.n>0);
  assert.equal(r.attribution.readings[0].crps.hi,null);
  assert.ok(Number.isFinite(r.attribution.readings[0].current.wasserstein));
  assert.equal(r.current.paths,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(r.attribution)),r.attribution);
  const none=F.run(rows.map(r=>({...r,dealer:0})));
  assert.equal(none.attribution.n,0);
  assert.equal(none.attribution.readings[0].current,null);
});
