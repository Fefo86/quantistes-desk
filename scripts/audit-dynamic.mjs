import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

// Paired losses by test date. HAC with Bartlett weights and five lags.
// A conservative normal critical value of 3.08 covers 24 comparisons
// at family level 95% (four non-trivial cutoffs, six events each).
export function pairedHAC(samples){
  const n=samples.length, mean=samples.reduce((a,b)=>a+b,0)/n;
  const centered=samples.map(v=>v-mean);
  let sum=centered.reduce((a,v)=>a+v*v,0);
  for(let k=1;k<=5;k++){
    let cross=0;
    for(let i=k;i<n;i++)cross+=centered[i]*centered[i-k];
    sum+=2*(1-k/6)*cross;
  }
  const se=Math.sqrt(Math.max(0,sum))/n;
  return {delta:mean,se,low:mean-3.08*se,high:mean+3.08*se};
}

export function replayDynamic(){
  const read=file=>readFileSync(new URL('../desk/'+file,import.meta.url),'utf8');
  const days=JSON.parse(gunzipSync(Buffer.from(read('data/qt-dynamic-p-history.txt'),'base64'))).days;
  assert.ok(days.every((d,i)=>!i||d.d>days[i-1].d));
  const close=(v,expected,tol)=>assert.ok(Math.abs(v-expected)<tol);
  const report=[];
  // Re-evaluate the reported directional and barrier scores without copying
  // model probabilities. Integer cross-products keep exact grid hits.
  const scores=JSON.parse(read('data/qt-dynamic-p-validation.json')).metrics;
  for(const [time,index] of [['09:45',0],['10:30',45],['12:00',135],['14:30',285],['15:30',345]]){
    const events=['close_up','close_up_0p25','close_down_0p25','touch_up_0p25','touch_down_0p25','pin_0p1'];
    const values=days.map(d=>{
      const base=index?d.c[index-1]:0,deviation=100000+base;
      const c=d.c.at(-1)-base,lo=Math.min(...d.l.slice(index))-base,hi=Math.max(...d.h.slice(index))-base;
      const vector=[base,Math.max(0,...d.h.slice(0,index)),Math.min(0,...d.l.slice(0,index))];
      return {day:d.d,v:vector,obs:[c>0,400*c>deviation,400*c< -deviation,400*hi>=deviation,400*lo<= -deviation,Math.abs(c)*1000<deviation].map(Number)};
    });
    const loss=events.map(()=>[0,0]);const paired=events.map(()=>[]);let n=0;
    for(let i=0;i<values.length;i++){
      const current=values[i];
      if(!current.day.startsWith('2026-'))continue;
      const earlier=values.slice(0,i);
      const scale=[0,1,2].map(j=>{
        const mu=earlier.reduce((s,r)=>s+r.v[j],0)/i;
        return Math.max(40,Math.sqrt(earlier.reduce((s,r)=>s+(r.v[j]-mu)**2,0)/i));
      });
      const k=earlier.map(r=>Math.exp(-.5*Math.min(300,r.v.reduce((s,x,j)=>s+((x-current.v[j])/scale[j])**2*(j===0?1:.25),0))));
      const total=k.reduce((s,x)=>s+x,0),weights=k.map(x=>total>1e-12?.65/i+.35*x/total:1/i);
      const fallback=weights.reduce((s,x)=>s+x*x,0)>1/60;
      for(let j=0;j<events.length;j++){
        const pooled=earlier.reduce((s,r)=>s+r.obs[j],0)/i;
        const prediction=fallback?pooled:earlier.reduce((s,r,id)=>s+weights[id]*r.obs[j],0);
        paired[j].push((prediction-current.obs[j])**2-(pooled-current.obs[j])**2);
        loss[j][0]+=(pooled-current.obs[j])**2;
        loss[j][1]+=(prediction-current.obs[j])**2;
      }
      n++;
    }
    for(const [j,event] of events.entries()){
      const archived=scores.find(x=>x.event===event&&x.cutoff_et===time);
      assert.equal(n,archived.n_test);
      const result=pairedHAC(paired[j]);
      close(result.delta,(loss[j][1]-loss[j][0])/n,1e-12);
      report.push({...archived,...result});
      close(loss[j][0]/n,archived.brier_pooled,5.1e-7);
      close(loss[j][1]/n,archived.brier_prefix,5.1e-7);
    }
  }
  return JSON.parse(JSON.stringify(report,(_,v)=>typeof v==='number'?Number(v.toFixed(9)):v));
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const text=JSON.stringify(replayDynamic(),null,2)+'\n';
  if(process.argv.includes('--write'))writeFileSync(new URL('../docs/audit-dynamic.json',import.meta.url),text);
  else process.stdout.write(text);
}
