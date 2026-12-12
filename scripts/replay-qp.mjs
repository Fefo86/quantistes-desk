// Rebuild the historical, paired Q vs P09 study with the same pricing
// engine as the delivered terminal. No remote calls or browser state.
import vm from 'node:vm';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Worker,workerData,parentPort } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { deliveredSource } from './runtime-source.mjs';

const file=path=>readFileSync(new URL('../desk/'+path,import.meta.url),'utf8');
const models=['volatility/core-data','volatility/core-fit','volatility/core-cert','volatility/core-lab-engine',
  'volatility/core-marks','volatility/core-bounds','volatility/core-intraday','volatility/quant-core-script',
  'probability/qt-dynamic-p-core','lab/bridge'];
const inputs=['qt-dynamic-p-history','qt-physical-data'];
const thresholds=[0,.005,-.005];
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
export function sources(){
  return Object.fromEntries(inputs.map(id=>[id,createHash('sha256').update(file('data/'+id+'.txt')).digest('hex')]));
}

// E|X−y| − E|X−X'|/2, in bp of price return. Sorted weighted atoms.
export function empiricalCRPS(y,pairs){
  let score=0,mass=0,moment=0,last=-Infinity;
  for(const [x,w] of pairs) {
    assert.ok(x>=last && w>=0 && Number.isFinite(x+w));
    score+=w*(Math.abs(x-y)-x*mass+moment);
    mass+=w; moment+=w*x; last=x;
  }
  assert.ok(Math.abs(mass-1)<1e-8 && score>=-1e-11);
  return score*10000;
}

// Squared CDF residuals below the observation and survival residuals above.
// A quadratic log grid focuses quadrature nodes near the observed return.
export function continuousCRPS(y,q,spot,n=1024){
  assert.ok(n>0&&n%2===0&&spot>0&&y>-1);
  let score=0;
  for(const side of [-1,1]){
    const endpoint=q.quantile(side<0?1e-8:1-1e-8)/spot;
    const a=1+y,h=Math.max(0,side*Math.log(endpoint/a));
    for(let i=0;i<=n;i++){
      const t=i/n,z=a*Math.exp(side*h*t*t);
      const p=side<0?q.cdf(z*spot):q.survival(z*spot);
      score+=p*p*z*2*h*t*(i===0||i===n?1:i%2?4:2);
    }
  }
  return score*10000/(3*n);
}

export async function replay({index=0,workers=1,only}={}){
  const tags=Object.fromEntries(inputs.map(k=>[k,{textContent:file('data/'+k+'.txt')}]));
  const env={Blob,Response,DecompressionStream,atob,document:{getElementById:name=>tags[name]}};
  env.window=env;env.self=env;
  const context=vm.createContext(env),nodes=JSON.parse(file('document.json')).nodes;
  for(const name of models){
    const path=name+'.js',raw=file(path);
    vm.runInContext(name==='lab/bridge'?raw:deliveredSource(nodes.find(n=>n.path===path),raw),context,{filename:path});
  }
  const B=env.QLBridge,Q=env.QuantCore;
  await B.ready();
  // Mirror the browser worker report / hydrate boundary.
  const compute=Q.compute;
  Q.compute=(rows,cfg)=>Q.hydrate(Q.report(compute(rows,cfg)));
  const data=JSON.parse(gunzipSync(Buffer.from(tags['qt-physical-data'].textContent,'base64')));
  const days=B.days(),sessions=data.snapshots.filter(x=>x.hasOutcome).slice(data.min_training_sessions);
  const rows=[];
  for(const [i,s] of sessions.entries()){
    if(i%workers!==index || (only&&!only.includes(s.date)))continue;
    const date=s.date;
    const {q,p,spot,warnings,asof,expiry}=await B.historical(date);
    const d=days.find(r=>r.d===date);
    assert.ok(p&&p.trainedThrough<date&&d&&Math.abs(d.a-spot)<.001&&d.c.length===375);
    assert.equal(asof,date+'T09:45:00');assert.equal(expiry,date);
    const y=d.a*(1+d.c.at(-1)/1e5)/spot-1;
    const y2=s.outcome*s.q_sigma_pts/spot;
    const ys=p.paths.map((r,j)=>[r.at(-1),p.weights[j]]).sort((a,b)=>a[0]-b[0]);
    const pp=thresholds.map(v=>ys.reduce((sum,[x,w])=>sum+(x>v?w:0),0));
    const r={date,spot,trainedThrough:p.trainedThrough,train:p.n,ess:p.ess,
      y,y2,pp,crpsP:empiricalCRPS(y,ys),altP:empiricalCRPS(y2,ys)};
    if(!q) {
      assert.ok(warnings[0]?.startsWith('Q indisponibile.'));
      r.warning=warnings[0].split('mid OTM. ').at(-1);
    } else {
      r.qq=thresholds.map(v=>q.survival(spot*(1+v)));
      r.crpsQ=continuousCRPS(y,q,spot);
      r.diff=continuousCRPS(y,q,spot,512)-r.crpsQ;
      r.altQ=continuousCRPS(y2,q,spot,512);
      assert.ok([r.crpsQ,r.crpsP,r.diff,r.altP,r.altQ,...r.qq,...r.pp].every(Number.isFinite));
    }
    rows.push(r);
  }
  return rows;
}

// Newey-West variance of paired differences using Bartlett weights, five lags.
function paired(pairs){
  const n=pairs.length,delta=pairs.map(([p,q])=>p-q),mean=avg(delta);
  const u=delta.map(x=>x-mean);
  let variance=u.reduce((s,x)=>s+x*x,0);
  for(let k=1;k<=5;k++)for(let i=k;i<n;i++)variance+=2*(1-k/6)*u[i]*u[i-k];
  const half=1.96*Math.sqrt(Math.max(0,variance))/n;
  return {p:avg(pairs.map(r=>r[0])),q:avg(pairs.map(r=>r[1])),delta:mean,
    lo:mean-half,hi:mean+half,winsP:delta.filter(x=>x<0).length};
}
export function summarize(rows){
  assert.ok(rows.every((r,i)=>!i||r.date>rows[i-1].date));
  const ok=rows.filter(r=>r.qq);
  assert.ok(ok.length>5);
  const brier=(r,i,key)=>(r[key][i]-Number(r.y>thresholds[i]))**2;
  const metrics=[paired(ok.map(r=>[r.crpsP,r.crpsQ])),
    ...thresholds.map((_,i)=>paired(ok.map(r=>[brier(r,i,'pp'),brier(r,i,'qq')])))];
  return {first:rows[0].date,last:rows.at(-1).date,total:rows.length,matched:ok.length,
    thresholds,metrics,sensitivity:paired(ok.map(r=>[r.altP,r.altQ])),
    maxQuadratureDiff:Math.max(...ok.map(r=>Math.abs(r.diff))),p09All:avg(rows.map(r=>brier(r,0,'pp')))};
}
function shard(index,workers){
  return new Promise((resolve,reject)=>{
    const task=new Worker(new URL(import.meta.url),{workerData:{id:'qp',index,workers}});
    task.once('message',resolve);task.once('error',reject);
    task.once('exit',code=>{if(code)reject(Error('Replay interrotto ('+code+')'));});
  });
}
if(workerData?.id==='qp'){
  parentPort.postMessage(await replay(workerData));
} else if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  const count=4;
  const rows=(await Promise.all(Array.from({length:count},(_,i)=>shard(i,count)))).flat().sort((a,b)=>a.date.localeCompare(b.date));
  const summary=summarize(rows);
  const output={schema:'SPXW_0945_Q_P09_v1',sources:sources(),...summary,rows};
  const text=JSON.stringify(output,(_,v)=>typeof v==='number'?Number(v.toFixed(12)):v)+'\n';
  if(process.argv.includes('--write')){
    writeFileSync(new URL('../docs/replay-qp.json',import.meta.url),text);
    console.log(JSON.stringify(summary,null,2));
  } else process.stdout.write(text);
}
