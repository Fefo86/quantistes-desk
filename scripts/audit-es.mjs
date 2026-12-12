// Fixed 5-minute endpoint and high/low excursion validation on bundled ES.
// No use of same-day closes to condition a forecast on the VIX regime.
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const get=name=>new URL('../desk/data/'+name,import.meta.url);
const intervals=[90,80,50];
const events=[8,16,32].flatMap(level=>[[7,level,'up'],[8,level,'down']]);
function quantile(sorted,p) {
  const x=p*(sorted.length-1), i=Math.floor(x);
  return sorted[i]+(x-i)*(sorted[Math.ceil(x)]-sorted[i]);
}
const sorted=x=>x.sort((a,b)=>a-b);
function fit(history) {
  const x=sorted(history.map(r=>r[6]));
  const bands=intervals.map(level=>{
    const tail=(100-level)/200;
    return [quantile(x,tail),quantile(x,1-tail),1/tail];
  });
  const probs=events.map(([i,k])=>history.filter(r=>r[i]>=k).length/history.length);
  return {bands,probs};
}
// Re-sample entire trading dates as blocks. Within-day paths share
// observations. A day with a gap contributes only its valid windows.
function bootstrap(days) {
  let seed=829734;
  const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const stats=[];
  for(let b=0;b<4000;b++) {
    let n=0, sum=0;
    for(let i=0;i<days.length;i++) {
      const row=days[Math.floor(days.length*next())];
      n+=row[0];sum+=row[1];
    }
    stats.push(sum/n);
  }
  sorted(stats);
  return [quantile(stats,.025),quantile(stats,.975)];
}
function summarize(results) {
  const n=results.length,avg=f=>results.reduce((a,r)=>a+f(r),0)/n;
  const score={},touch={};
  for(const [i,level] of intervals.entries()){
    const width=([lo,hi])=>hi-lo;
    const loss=([lo,hi,k],y)=>hi-lo+k*Math.max(0,lo-y,y-hi);
    const profile=model=>({
      coverage:avg(r=>Number(r.y>=r[model].bands[i][0]&&r.y<=r[model].bands[i][1])),
      mean_interval_width_ticks:avg(r=>width(r[model].bands[i])),
      mean_interval_score_ticks:avg(r=>loss(r[model].bands[i],r.y))
    });
    const base=profile('base'),regime=profile('regime'),days=new Map();
    for(const r of results) {
      if(!days.has(r.date))days.set(r.date,[0,0]);
      const day=days.get(r.date);
      day[0]++;
      day[1]+=loss(r.base.bands[i],r.y)-loss(r.regime.bands[i],r.y);
    }
    score[level+'pct_interval']={base,regime,
      interval_score_improvement_regime_vs_base:base.mean_interval_score_ticks-regime.mean_interval_score_ticks,
      improvement_day_bootstrap_95CI:bootstrap([...days.values()])};
  }
  for(const [j,[,level,side]] of events.entries()) {
    const brier=model=>avg(r=>(r[model].probs[j]-r.flags[j])**2);
    const base_brier=brier('base'),vix_regime_brier=brier('regime');
    touch[side+'_'+level+'_ticks']={event_rate:avg(r=>r.flags[j]),base_brier,vix_regime_brier,
      brier_improvement:base_brier-vix_regime_brier};
  }
  return {oos_samples:n,oos_days:new Set(results.map(r=>r.date)).size,score,touch};
}
export function replayES() {
  const input=readFileSync(get('qt360-paths-data.txt'));
  const data=JSON.parse(gunzipSync(Buffer.from(input.toString(),'base64')));
  assert.equal(data.tick,.25);assert.equal(data.horizon_min,5);
  assert.deepEqual(data.columns,['vix_x100','etminute','return_1','return_2','return_3','return_4','return_5','max_up','max_down','date_int']);
  const rows=data.rows,dates=[...new Set(rows.map(r=>r[9]))];
  let duplicateIncrements=0;
  const returns=new Map();
  for(const [i,r] of rows.entries()) {
    assert.ok(r.length===10&&r.every(Number.isSafeInteger)&&r[0]>0&&r[1]>=570&&r[1]<=954);
    assert.ok(!i || r[9]>rows[i-1][9] || r[9]===rows[i-1][9] && r[1]>rows[i-1][1]);
    for(let j=2;j<=6;j++) {
      assert.ok(r[7]>=r[j]&&r[8]>=-r[j]);
      const key=r[9]*10000+r[1]+j-2,d=r[j]-(j===2?0:r[j-1]);
      if(returns.has(key)){duplicateIncrements++;assert.equal(returns.get(key),d);}
      returns.set(key,d);
    }
  }
  const folds=[],results=[];
  for(let i=55;i<dates.length;i+=18) {
    const end=Math.min(dates.length,i+18);
    const train=rows.filter(r=>r[9]<dates[i]);
    const test=rows.filter(r=>r[9]>=dates[i]&&r[9]<(dates[end]??Infinity));
    const vix=sorted(train.map(r=>r[0]));
    const low=quantile(vix,1/3),high=quantile(vix,2/3);
    const group=r=>r[0]<low?0:r[0]<high?1:2;
    const base=fit(train),regimes=[0,1,2].map(g=>fit(train.filter(r=>group(r)===g)));
    for(const r of test)results.push({date:r[9],minute:r[1],y:r[6],base,regime:regimes[group(r)],
      flags:events.map(([field,k])=>Number(r[field]>=k))});
    folds.push({fold:folds.length,train_days:i,test_days:end-i,train_through:dates[i-1],
      first_test:dates[i],last_test:dates[end-1],vix_tercile_cutoffs:[low/100,high/100],oos_rows:test.length});
  }
  return {
    inputSha256:createHash('sha256').update(input).digest('hex'),
    rows:rows.length,sessions:dates.length,uniqueIncrements:returns.size,duplicateIncrements,
    calibration:{type:'empirical P (not Q->P)',forecast_horizon_minutes:5,train_only_terciles:true,
      folds,...summarize(results)},
    disjoint:summarize(results.filter(r=>(r.minute-570)%5===0))
  };
}
export const serializeES=result=>JSON.stringify(result,(_,v)=>typeof v==='number'?Number(v.toFixed(12)):v,2)+'\n';
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const text=serializeES(replayES());
  if(process.argv.includes('--write'))writeFileSync(new URL('../docs/audit-es.json',import.meta.url),text);
  else process.stdout.write(text);
}
