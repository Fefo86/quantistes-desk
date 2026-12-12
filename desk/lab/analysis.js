/* Common comparisons. Price returns, never log returns. The terminal Q law
   does not identify a path distribution, so its intraday fields stay null. */
(function(root){
'use strict';
function summarize({key,paths,weights,highs,lows,terminal,spot,exact},barrier) {
  const count=paths?.length ?? terminal?.length;
  if (!count || (spot!=null && !(spot>0)) || !Number.isFinite(barrier) || barrier<=-1) throw Error('Campione o livello non valido.');
  const w=weights ?? new Float64Array(count).fill(1/count);
  if(w.length!==count || w.some(x=>!Number.isFinite(x)||x<0) || Math.abs(w.reduce((a,b)=>a+b,0)-1)>1e-5)
    throw Error('Pesi dei percorsi non validi.');
  const steps=paths ? paths[0].length-1 : 0;
  const toReturn=x=>spot==null ? x : x/spot-1;
  const end=terminal || paths.map(r=>toReturn(r[steps]));
  if(end.some(v=>!Number.isFinite(v) || v<=-1)) throw Error('Prezzi fuori dominio. Riduci l’orizzonte o la volatilità.');
  const order=Array.from(w,(_,i)=>i);
  function quantiles(values) {
    order.sort((i,j)=>values[i]-values[j]);
    const q=[];
    let mass=0;
    for(const i of order){
      mass+=w[i];
      while(q.length<3 && mass+1e-12>=[.05,.5,.95][q.length]) q.push(values[i]);
      if(q.length===3) break;
    }
    return q;
  }
  const [low,median,high]=quantiles(end);
  let mean=0,close=0;
  for(let i=0;i<count;i++){
    mean+=w[i]*end[i];
    if(end[i]>barrier+1e-12)close+=w[i];
  }
  let touch=null, corridor=null;
  if(paths){
    if(steps<=0 || paths.some(p=>p.length!==steps+1)) throw Error('Percorsi non allineati.');
    corridor={x:[],low:[],values:[],high:[],hits:[]};
    const values=new Float64Array(count), hit=new Uint8Array(count);
    touch=0;
    let last=-1;
    const points=steps;
    for(let k=0;k<=points;k++){
      const step=Math.round(k*steps/points);
      for(let i=0;i<count;i++){
        const check=(barrier<0?lows:highs)?.[i] ?? paths[i];
        if(!hit[i]) for(let j=last+1;j<=step;j++){
          const v=toReturn(check[j]);
          if(barrier<0 ? v<=barrier+1e-12 : v>=barrier-1e-12){hit[i]=1;touch+=w[i];break;}
        }
        values[i]=toReturn(paths[i][step]);
      }
      last=step;
      const [a,b,c]=quantiles(values);
      corridor.x.push(step/steps);
      corridor.low.push(a);corridor.values.push(b);corridor.high.push(c);corridor.hits.push(Math.min(1,touch));
    }
  }
  return {key,count,steps,mean,close:exact??Math.min(1,close),touch:touch==null?null:Math.min(1,touch),low,median,high,corridor,end,w};
}
function compare(items,barrier) {
  const rows=items.map(d=>summarize(d,barrier));
  const half=Math.max(1e-5,...rows.flatMap(r=>[Math.abs(r.low),Math.abs(r.high)]))*1.65;
  const dx=half/30, bins=Array.from({length:61},(_,i)=>(i-30)*dx);
  for(const row of rows){
    row.hist=Array(61).fill(0);
    row.end.forEach((v,i)=>{row.hist[Math.max(0,Math.min(60,Math.round(v/dx)+30))]+=row.w[i];});
    // Retain the terminal marginal only, so PFLOW and DIST can use identical
    // bin edges and evaluate an actual option payoff without resampling paths.
    if(['p','base','flow'].includes(row.key)){
      row.sample={returns:Array.from(row.end),weights:Array.from(row.w)};
    }
    delete row.end; delete row.w;
  }
  return {rows,bins,barrier};
}
function execute(job) {
  const {params,barrier,market}=job;
  switch(job.type){
  case 'flow': {
    const result=root.QLFlow.run(root.QLFlow.parse(job.csv),{barrier,days:job.days});
    const p=result.current;
    if(p){
      const samples=['base','flow'].map(key=>({key,paths:p.paths,weights:p[key],highs:p.highs,lows:p.lows}));
      result.comparison=compare(samples,barrier);
      for(const field of ['paths','highs','lows','dates','flow','base'])delete p[field];
    }
    return result;
  }
  case 'hedge': {
    const {paths,vols}=root.QLVol.simulate(params);
    const book=root.QLHedge.parse(job.csv);
    const input={...params,paths,vols,book,...job.costs};
    const result=root.QLHedge.run(input);
    delete result.hedgePaths;
    if(job.costs.moveBps>0){
      const held={...input,paths:paths.slice(-result.testN),vols:vols.slice(-result.testN)};
      const stress=root.QLHedge.stress(held);
      result.impact=compare([{key:params.model,paths:held.paths,spot:params.spot},{key:'stress',paths:stress.paths,spot:params.spot}],barrier);
    }
    return result;
  }
  case 'models': {
    const fit=job.fit ? root.QLVol.fit({...params,smile:market.smile}) : null;
    const hestonParams={...params,...fit?.params,model:'heston'};
    const h=root.QLVol.simulate(hestonParams);
    try{
      const check=root.QLVol.fft(hestonParams);
      h.stats.fft=check.atmCall;
      h.stats.fftError=check.errorEstimate;
    }catch(error){h.warnings.push('Controllo FFT non disponibile. '+error.message);}
    const roughParams={...params,model:'rough'};
    const r=root.QLVol.simulate(roughParams);
    const series=[];
    if(market.q)series.push({key:'q',...market.q});
    if(market.p)series.push({...market.p,key:'p',spot:undefined});
    series.push({key:'heston',paths:h.paths,spot:params.spot},{key:'rough',paths:r.paths,spot:params.spot});
    const comparison=compare(series,barrier);
    let hurst=null, issue='';
    try{hurst=root.QLVol.hurst(job.rv);}catch(err){issue=err.message;}
    return {comparison,warnings:[...new Set([...(fit?.warnings||[]),...h.warnings,...r.warnings])],h:{stats:h.stats,params:hestonParams},r:{stats:r.stats,params:roughParams},fit,hurst,issue};
  }
  default: throw Error('Calcolo sconosciuto.');
  }
}
root.QLAnalysis=Object.freeze({execute,compare});
})(globalThis);
