import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { sources,summarize,empiricalCRPS,continuousCRPS,replay } from '../scripts/replay-qp.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const archive=id=>JSON.parse(gunzipSync(Buffer.from(read('desk/data/'+id+'.txt'),'base64')));
const near=(x,y,tol=2e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<tol,x+' ≠ '+y);

// Independent score checks. A uniform law on 90–110 has a closed form CRPS.
const cap=x=>Math.min(1,Math.max(0,x));
const uniform={quantile:u=>90+20*u,cdf:x=>cap((x-90)/20),survival:x=>cap((110-x)/20)};
for(const y of [-.08,0,.03,.095]){
  const expected=((y+.1)**2+(.1-y)**2)/.4-.2/6;
  near(continuousCRPS(y,uniform,100),10000*expected,1e-6);
}
const atoms=[[-.012,.12],[.005,.48],[.008,.4]];
for(const y of [-.1,0,.005,.015]){
  const expected=atoms.reduce((s,[x,w])=>s+w*(Math.abs(x-y)-.5*atoms.reduce((a,[z,p])=>a+p*Math.abs(x-z),0)),0);
  near(empiricalCRPS(y,atoms),10000*expected);
}
assert.throws(()=>empiricalCRPS(0,atoms.slice().reverse()));
assert.throws(()=>continuousCRPS(0,uniform,100,101));

const stored=JSON.parse(read('docs/replay-qp.json'));
const {rows}=stored;
const physical=archive('qt-physical-data'),history=archive('qt-dynamic-p-history');
const dated=physical.snapshots.filter(x=>x.hasOutcome);
assert.deepEqual(stored.sources,sources());
assert.deepEqual(rows.map(r=>r.date),dated.slice(physical.min_training_sessions).map(r=>r.date));
for(const [i,r] of rows.entries()){
  assert.equal(r.train,physical.min_training_sessions+i);
  assert.equal(r.trainedThrough,dated[r.train-1].date);
  assert.ok(r.trainedThrough<r.date && r.ess>0 && r.ess<=r.train+1e-9);
  const day=history.days.find(x=>x.d===r.date);
  near(r.y,day.a*(1+day.c.at(-1)/history.returnScale)/r.spot-1);
  assert.equal(r.spot,dated[r.train].spot_quote);
  assert.equal(Boolean(r.qq),!r.warning);
  if(!r.qq)assert.ok(r.crpsQ==null&&r.warning.includes('CVI'));
  for(const vector of [r.pp,r.qq].filter(Boolean)){
    const [up,plus,minus]=vector;
    assert.ok(0<=plus&&plus<=up&&up<=minus&&minus<=1);
  }
}
const check=summarize(rows);
assert.deepEqual([check.total,check.matched],[145,125]);
assert.throws(()=>summarize([...rows,rows.at(-1)]));
for(const [i,metric] of [...check.metrics,check.sensitivity].entries()){
  const wanted=[...stored.metrics,stored.sensitivity][i];
  for(const k of ['q','p','delta','lo','hi','winsP'])near(metric[k],wanted[k]);
  assert.ok(metric.lo<0&&metric.hi>0);
}
near(check.p09All,physical.walkforward.close_up.P_conditional.brier,1e-6);
near(check.metrics[0].q,29.34016122779237);
near(check.metrics[0].p,29.452556593563028);
near(check.sensitivity.delta,.1092465055273);
assert.ok(check.maxQuadratureDiff<.0001);

// One certified day and one excluded day run through the pricing code in CI.
// The full replay runs explicitly using node scripts/replay-qp.mjs --write.
const sample=[rows[0],rows.find(r=>!r.qq)];
const fresh=await replay({only:sample.map(r=>r.date)});
assert.equal(fresh.length,sample.length);
for(const [i,row] of fresh.entries()){
  const ref=sample[i];
  assert.equal(row.date,ref.date);
  assert.equal(row.warning,ref.warning);
  near(row.crpsP,ref.crpsP,1e-7);
  for(const [j,v] of row.pp.entries())near(v,ref.pp[j]);
  if(ref.qq){
    near(row.crpsQ,ref.crpsQ,1e-6);
    for(const [j,v] of row.qq.entries())near(v,ref.qq[j],1e-7);
  }
}
console.log('SPXW 09:45 · 125 confronti Q/P09, 20 esclusioni documentate, due replay di controllo.');
