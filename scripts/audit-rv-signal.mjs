// Fixed 5m realized variance, computed from SPX closes known by the cutoff.
// Freeze all candidate parameters before the first 2026 observation.
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { pairedHAC } from './audit-dynamic.mjs';

const read=file=>readFileSync(new URL('../desk/data/'+file,import.meta.url),'utf8');
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const events=['pin_0p1','touch_up_0p25','touch_down_0p25'];
// Two-sided 95% family coverage across 6 x 2 paired tests, rounded up.
const critical=2.866;
export function observe(d,k){
  assert.ok(k>0&&k<375&&k%5===0);
  let rv=0,last=100000;
  for(let i=4;i<k;i+=5){
    const value=100000+d.c[i];
    rv+=Math.log(value/last)**2;
    last=value;
  }
  const base=d.c[k-1],den=100000+base;
  const v=[base,Math.max(0,...d.h.slice(0,k)),Math.min(0,...d.l.slice(0,k))];
  const end=d.c.at(-1)-base,up=Math.max(...d.h.slice(k))-base,down=Math.min(...d.l.slice(k))-base;
  const obs=[1000*Math.abs(end)<den,400*up>=den,400*down<=-den].map(Number);
  return {date:d.d,rv,v,obs};
}
export function fitRV(train){
  assert.ok(train.length>=3&&train.every(r=>Number.isFinite(r.rv)&&r.date<'2026-01-01'));
  const xs=train.map(r=>r.rv).sort((a,b)=>a-b);
  const cut=[1/3,2/3].map(p=>{
    const f=p*(xs.length-1),i=Math.floor(f);
    return xs[i]+(f-i)*(xs[i+1]-xs[i]);
  });
  const group=v=>v<cut[0]?0:v<cut[1]?1:2;
  const groups=[0,1,2].map(g=>{
    const rows=train.filter(r=>group(r.rv)===g);
    assert.ok(rows.length>0);
    return {n:rows.length,p:events.map((_,j)=>mean(rows.map(r=>r.obs[j])))};
  });
  return {cut,groups,group};
}
// Original expanding comparators in audit-dynamic.mjs.
function comparators(past,current){
  const n=past.length;
  const scale=[0,1,2].map(j=>{
    const m=mean(past.map(r=>r.v[j]));
    return Math.max(40,Math.sqrt(mean(past.map(r=>(r.v[j]-m)**2))));
  });
  const kernel=past.map(r=>Math.exp(-.5*Math.min(300,r.v.reduce((s,x,j)=>
    s+((x-current.v[j])/scale[j])**2*(j===0?1:.25),0))));
  const sum=kernel.reduce((s,x)=>s+x,0);
  const w=kernel.map(x=>sum>1e-12?.65/n+.35*x/sum:1/n);
  const use=w.reduce((s,x)=>s+x*x,0)<=1/60;
  const time=events.map((_,j)=>mean(past.map(r=>r.obs[j])));
  const prefix=use?events.map((_,j)=>past.reduce((s,r,i)=>s+w[i]*r.obs[j],0)):time;
  return {time,prefix};
}
function pair(model,baseline){
  const d=model.map((v,i)=>v-baseline[i]);
  const {delta,se}=pairedHAC(d);
  return {delta,se,lo:delta-critical*se,hi:delta+critical*se,
    firstHalf:mean(d.slice(0,d.length/2)),secondHalf:mean(d.slice(d.length/2))};
}
export function study(){
  const data=JSON.parse(gunzipSync(Buffer.from(read('qt-dynamic-p-history.txt'),'base64')));
  assert.equal(data.returnScale,100000);assert.equal(data.firstMinute,'09:45');
  const days=data.days;
  assert.ok(days.every((d,i)=>(!i||d.d>days[i-1].d)&&[d.l,d.h,d.c].every(a=>a.length===375)));
  const start=days.findIndex(d=>d.d>='2026-01-01');
  assert.equal(start,639);assert.equal(days.length-start,220);
  const archived=JSON.parse(read('qt-dynamic-p-validation.json')).metrics;
  const summary={trainN:start,trainFrom:days[0].d,trainedThrough:days[start-1].d,n:days.length-start,
    first:days[start].d,last:days.at(-1).d,secondHalfFrom:days[start+110].d,critical,cutoffs:[]};
  for(const [time,index] of [['14:30',285],['15:30',345]]){
    const series=days.map(d=>observe(d,index));
    const {cut,groups,group}=fitRV(series.slice(0,start));
    const counts=[0,0,0],loss=events.map(()=>({rv:[],time:[],prefix:[]}));
    for(let i=start;i<series.length;i++){
      const row=series[i],g=group(row.rv);
      counts[g]++;
      const pred={rv:groups[g].p,...comparators(series.slice(0,i),row)};
      for(const [j,out] of loss.entries()){
        for(const [key,probs] of Object.entries(pred))out[key].push((probs[j]-row.obs[j])**2);
      }
    }
    const metrics=events.map((event,j)=>{
      const reference=archived.find(r=>r.event===event&&r.cutoff_et===time);
      const {rv,time:base,prefix}=loss[j];
      assert.equal(rv.length,reference.n_test);
      assert.ok(Math.abs(mean(base)-reference.brier_pooled)<5.1e-7);
      assert.ok(Math.abs(mean(prefix)-reference.brier_prefix)<5.1e-7);
      return {event,observed:mean(series.slice(start).map(r=>r.obs[j])),
        brierRV:mean(rv),brierTime:mean(base),brierPrefix:mean(prefix),
        vsTime:pair(rv,base),vsPrefix:pair(rv,prefix)};
    });
    summary.cutoffs.push({time,varianceCutoffs:cut,groups,counts,metrics});
  }
  return JSON.parse(JSON.stringify(summary,(_,v)=>typeof v==='number'?Number(v.toFixed(12)):v));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const text=JSON.stringify(study(),null,2)+'\n';
  if(process.argv.includes('--write'))writeFileSync(new URL('../docs/audit-rv-signal.json',import.meta.url),text);
  else process.stdout.write(text);
}
