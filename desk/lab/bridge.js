/* QLBridge · lettura locale. Nessuna selezione, importazione o ricalibrazione del desk attivo. */
(function(root){
'use strict';
const tag = id => root.document?.getElementById(id)?.textContent;
const fail = msg => {throw Error(msg)};
const positive = x => Number.isFinite(x) && x>0;
const dateOnly = s => /^\d{4}-\d\d-\d\d$/.test(s);
const engine = () => root.QuantCore || fail('Motore CVI non disponibile.');
const nativeDays = () => root.QuantistesDynamicCore?.state?.days;
let physical, backup, pending;

async function decode(id){
  const base64 = tag(id);
  if(!base64)fail('Archivio SPX assente.');
  if(root.QuantistesDynamicCore?.unzipBase64)return root.QuantistesDynamicCore.unzipBase64(base64);
  const bytes=Uint8Array.from(atob(base64.trim()),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
async function load(){
  const data=await decode('qt-physical-data');
  if(data.schema!=='quantistes.physical_0945.v1'||!data.snapshots?.length||
     data.quantization_per_sigma!==400||data.feature_cutoff!=='09:45 America/New_York')
    fail('Archivio opzioni 09:45 non riconosciuto.');
  if(!nativeDays()?.length){
    const raw=await decode('qt-dynamic-p-history');
    if(raw.schema!=='qt.dynamic.paths.v1'||raw.minuteCount!==375||raw.returnScale!==100000)
      fail('Archivio prezzi SPX non riconosciuto.');
    backup=raw.days;
  }
  physical=data;
}
function ready(){
  if(!pending)pending=load().catch(error=>{pending=null;throw error;});
  return pending;
}
function dates(){
  return (physical?.snapshots||[]).filter(s=>s.quotes?.length&&positive(s.spot_quote)).map(s=>s.date);
}
function series(){
  const source=nativeDays()?.length?nativeDays():backup;
  if(!source?.length)fail('Storico SPX non ancora disponibile.');
  return source;
}
function days(){
  return series().map(d=>({d:d.d,a:d.a,l:d.l.slice(),h:d.h.slice(),c:d.c.slice()}));
}
// 75 increments of five minutes. Exclude the entire forecast day, including after the close.
function rv(asof){
  const before=asof==null?'9999-12-31':String(asof).slice(0,10);
  if(!dateOnly(before))fail('Cutoff della varianza non valido.');
  const result=[];
  let previous='';
  for(const d of series()){
    if(d.d>=before)continue;
    if(!dateOnly(d.d)||d.d<=previous||!positive(d.a)||!['l','h','c'].every(k=>d[k]?.length===375))
      fail('Seduta SPX incompleta o non ordinata.');
    previous=d.d;
    let last=100000,sum=0;
    for(let i=0;i<375;i++){
      const lo=d.l[i],hi=d.h[i],c=d.c[i];
      if(![lo,hi,c].every(Number.isFinite)||lo<=-100000||lo>c||c>hi)fail('Barra SPX non valida.');
      if(i%5!==4)continue;
      sum+=Math.log((100000+c)/last)**2;
      last=100000+c;
    }
    if(!positive(sum))fail('Varianza intraday nulla o non valida.');
    result.push(sum);
  }
  return result;
}

function packP({records,weights,spot,asof,kind,steps}){
  if(!records?.length||weights?.length!==records.length||!positive(spot)||!Number.isInteger(steps)||steps<=0)return null;
  let mass=0,squares=0,trainedThrough='';
  const paths=[],highs=[],lows=[];
  for(const [i,r] of records.entries()){
    if(!dateOnly(r.d)||r.d>=asof.slice(0,10)||r.d<=trainedThrough||!Number.isFinite(weights[i])||weights[i]<0||
       !['c','l','h'].every(k=>r[k]?.length===steps))return null;
    trainedThrough=r.d;
    mass+=weights[i];squares+=weights[i]**2;
    const c=new Float64Array(steps+1),h=new Float64Array(steps+1),l=new Float64Array(steps+1);
    c.set(r.c,1);h.set(r.h,1);l.set(r.l,1);
    for(let j=1;j<=steps;j++)if(!(l[j]>-1&&l[j]<=c[j]&&c[j]<=h[j]&&Number.isFinite(h[j])))return null;
    paths.push(c);highs.push(h);lows.push(l);
  }
  if(Math.abs(mass-1)>1e-7)return null;
  return {paths,highs,lows,weights:Array.from(weights),spot,asof,kind,n:paths.length,ess:1/squares,trainedThrough};
}
// Equivalent to P09 in quantistes-physical-runtime. Avoid .select(), which mutates the selected session.
function replayP(s,asof){
  const past=physical.snapshots.filter(x=>x.date<s.date&&x.hasOutcome);
  if(past.length<physical.min_training_sessions)return null;
  const k=physical.kernel;
  const raw=past.map(x=>{
    const a=Math.log(x.q_sigma_pct/s.q_sigma_pct)/k.dist_log_qsig;
    const b=(x.rr25-s.rr25)/k.dist_rr25,c=(x.rr10-s.rr10)/k.dist_rr10;
    return Math.exp(-.5*Math.min(700,a*a+.45*b*b+.15*c*c));
  });
  const sum=raw.reduce((a,b)=>a+b,0),n=past.length;
  const weights=raw.map(x=>sum<=1e-10?1/n:k.weights[0]*x/sum+k.weights[1]/n);
  const scale=s.q_sigma_pts/s.spot_quote;
  const decode=arr=>Float64Array.from(arr,v=>v*scale/physical.quantization_per_sigma);
  const records=past.map(x=>{
    const l=decode(x.l),h=decode(x.h),c=decode(x.c);
    c[374]=x.outcome*scale;
    l[374]=Math.min(l[374],c[374]);h[374]=Math.max(h[374],c[374]);
    return {d:x.date,l,h,c};
  });
  return packP({records,weights,spot:s.spot_quote,asof,kind:'P09_OPTION',steps:375});
}
function matchingP(r,spot,allRows){
  const m=root.QuantistesDynamicCore?.state?.model;
  const {asof,expiry,expiryTime}=r.cfg,Q=engine();
  if(!m||m.kind==='BLOCKED'||m.date!==expiry||m.expiry!==expiry||expiry!==asof.slice(0,10)||
     Q.nyEpoch(expiry+'T'+m.cutoff)!==Q.nyEpoch(asof)||expiryTime.slice(0,5)!=='16:00'||
     Math.abs(m.spot-spot)>.01||m.H!==Math.round(r.T*365*24*60)||Math.abs(m.H-r.T*365*24*60)>1e-6)return null;
  // The legacy 09:45 feature importer can consume all selected rows. Do not
  // reuse its model if an unseen quote or spot may have entered that feature.
  if(m.kind==='P09_OPTION'){
    const t=Q.nyEpoch(asof);
    if(allRows.some(x=>x.symbol==='SPXW'&&x.expiry===expiry&&
       (!(Q.nyEpoch(x.time)<=t)||x.spotTime&&!(Q.nyEpoch(x.spotTime)<=t))))return null;
  }
  return packP({...m,steps:m.H,asof});
}

function certified(r){
  const w=r?.ws,c=w?.cvi,m=w?.model;
  return !r?.inputCheck?.blocked&&r?.quality?.level!=='red'&&!!w?.qAudit?.passed&&
    c?.markReleased&&c.book?.status==='FEASIBLE'&&c.marks?.certificate?.status==='CERTIFIED'&&
    c.marks.candidateFingerprint===c.marks.certificate.fingerprint&&
    positive(r.T)&&positive(m?.F)&&positive(m.D)&&positive(m.atmW)&&typeof m.varianceAt==='function';
}
function smileGrid(model,T){
  // Use native strikes only. Sample symmetrically in log-forward moneyness, within two implied deviations.
  const v=Math.sqrt(model.atmW);
  const strikes=[...new Set(model.fitted.map(x=>x.K))].filter(positive);
  const grid=new Set();
  for(let i=-8;i<=8;i++){
    const target=model.F*Math.exp(i*v/4);
    if(strikes.length)grid.add(strikes.reduce((a,b)=>Math.abs(a-target)<Math.abs(b-target)?a:b));
  }
  return [...grid].sort((a,b)=>a-b).map(strike=>({strike,iv:Math.sqrt(model.varianceAt(strike)/T)}))
    .filter(x=>positive(x.iv));
}
// Only include paired bid/ask quotes with the same cutoff as the native mark.
// No mids, hypothetical spreads or inferred fills are substituted.
function quoteSheet(r,rows){
  const Q=engine(),m=r.ws.model,now=Q.nyEpoch(r.cfg.asof);
  const seen=new Set(),dupes=new Set(),out=[];
  for(const x of rows){
    if(x.expiry!==r.cfg.expiry||x.symbol!=='SPXW'||!positive(x.strike)||!x.time||
       !['PUT','CALL'].includes(x.right))continue;
    const age=now-Q.nyEpoch(x.time);
    if(!(age>=0&&age<=r.cfg.maxAge*1000))continue;
    const id=x.right+'-'+x.strike;
    if(seen.has(id))dupes.add(id);
    seen.add(id);
    if(!positive(x.bid)||!positive(x.ask)||x.bid>x.ask)continue;
    const mark=m.price(x.strike,x.right);
    if(!positive(mark))continue;
    out.push({id,strike:x.strike,side:x.right,bid:x.bid,ask:x.ask,mark,time:x.time});
  }
  return out.filter(x=>!dupes.has(x.id)).sort((a,b)=>a.strike-b.strike);
}
function fromQ(r,spot,source){
  const w=r.ws,m=w.model,{asof,expiry,expiryTime}=r.cfg;
  const target=expiry+'T'+expiryTime;
  const warnings=[];
  if(r.isScenario)warnings.push('Orizzonte del laboratorio al fixing della chain. La trasformazione del target del desk è esclusa.');
  return {source,spot,forward:m.F,sigma:Math.sqrt(m.atmW/r.T),discount:m.D,T:r.T,
    asof,expiry,target,smile:smileGrid(m,r.T),warnings,
    q:{quantile:m.quantile,cdf:m.cdf,survival:m.survival},p:null};
}
// A ladder of signed greeks is not an option inventory. Reported net flow
// is not an intraday order. Keep the two solely as contemporaneous context.
function contextAt(r,spot){
  const cut=engine().nyEpoch(r.cfg.asof),date=r.cfg.asof.slice(0,10);
  const ladder=root.QuantistesConfluence?.evidence?.()?.ladder;
  const stamp=root.DeskMeasures?.stamp;
  const out={dealer:null,allocators:[]};
  if(stamp&&ladder?.signed===true&&ladder.dealer_position_identified===true&&
     ladder.option_class==='SPXW'&&ladder.pmSettled===true&&ladder.expiry===r.cfg.expiry&&
     ladder.units==='ES_DELTA_EQUIVALENT'&&Math.abs(ladder.spot_spx-spot)<=.01&&
     stamp(ladder.asof)===cut&&stamp(ladder.available_at)===cut&&ladder.rows?.length>=3&&
     ladder.rows.every(x=>positive(x.strike)&&[x.gamma,x.vanna,x.charm].every(Number.isFinite))){
    out.dealer={asof:ladder.asof,expiry:ladder.expiry,units:ladder.units,source:ladder.source,
      rows:ladder.rows.map(({strike,gamma,vanna,charm})=>({strike,gamma,vanna,charm}))};
  }
  const book=root.SystematicUI?.snapshot?.()?.publishedAllocators;
  if(book?.cut===cut&&Array.isArray(book.readings)){
    for(const f of book.readings){
      if(!['cta','vc'].includes(f.g)||f.k!=='flow'||!['US','SPX','ES'].includes(f.scope)||
         f.mode!=='published'||f.scenario||!f.enabled||f.review||f.verified!=='manual'||
         f.currency!=='USD'||!Number.isFinite(f.v)||!Number.isFinite(f.pub)||f.pub>cut||f.asof!==date)continue;
      out.allocators.push({group:f.g,scope:f.scope,asof:f.asof,pub:f.pub,provider:f.provider,
        term:f.term,horizon:f.h,value:f.v,currency:f.currency});
    }
  }
  return out;
}
function snapshot({allowSettlement=false}={}){
  const state=root.Desk?.state,r=state?.result,Q=engine();
  if(!state||state.stale||state.busy||!certified(r)||!state.parsed?.rows?.length)
    fail('Calcola i livelli con una chain SPXW e un mark CVI valido nel Data Hub.');
  const rows=Q.selectSnapshot(state.parsed.rows,r.cfg).rows;
  const t=Q.nyEpoch(r.cfg.asof);
  const fresh=time=>{const age=t-Q.nyEpoch(time);return age>=0&&age<=r.cfg.maxAge*1000;};
  const spot=Q.median(rows.filter(x=>positive(x.spot)&&!x.spotDate&&fresh(x.time)&&fresh(x.spotTime||x.time))
    .map(x=>x.spot));
  if(!positive(spot)){
    if(!allowSettlement||!positive(r.cfg.settlement))
      fail('Spot SPX mancante o fuori finestra. Importa una chain con spot contemporaneo oppure seleziona il riferimento del Data Hub per uno scenario.');
    const scenario=fromQ(r,r.cfg.settlement,'Data Hub · scenario SPXW');
    scenario.referenceOnly=true;
    scenario.warnings.push('Spot mancante o fuori finestra. Rendimenti calcolati dal riferimento scelto nel Data Hub. P e flussi esclusi.');
    return scenario;
  }
  const out=fromQ(r,spot,state.demo?'Data Hub · demo SPXW':'Data Hub · SPXW');
  out.p=matchingP(r,spot,state.parsed.rows);
  out.demo=!!state.demo;
  if(!out.demo){
    out.context=contextAt(r,spot);
    out.quotes=quoteSheet(r,rows);
  }
  if(!out.p)out.warnings.push('P non allineata. Occorrono SPX cash e chain 0DTE sullo stesso minuto, con fixing alle 16:00 ET.');
  return out;
}

// Replay archived bid/ask only. The input archive supplies a common cutoff, not per-leg timestamps.
async function compute(rows,cfg){
  const Q=engine();
  const sources=['core-data','core-fit','core-cert','core-lab-engine','core-marks','core-bounds','core-intraday','quant-core-script'].map(tag);
  if(!root.Worker||!sources.every(Boolean))return Q.compute(rows,cfg);
  const script=sources.join('\n')+'\nself.onmessage=e=>{try{self.postMessage({report:QuantCore.report(QuantCore.compute(e.data.rows,e.data.cfg))})}catch(err){self.postMessage({error:err.message})}};';
  const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
  let worker;
  try{
    worker=new Worker(url);
    const report=await new Promise((resolve,reject)=>{
      worker.onerror=e=>reject(Error(e.message||'Errore nel motore CVI isolato.'));
      worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.report);
      worker.postMessage({rows,cfg});
    });
    return Q.hydrate(report);
  }finally{worker?.terminate();URL.revokeObjectURL(url);}
}
async function historical(date='2026-11-19'){
  await ready();
  const s=physical.snapshots.find(x=>x.date===date);
  const fixing=root.DeskCalendar10?.fixing?.(date);
  if(fixing?.verified&&(!fixing.isSession||fixing.early))fail('Archivio SPXW utilizzabile solo nelle sedute regolari fino alle 16:00 ET.');
  if(!s?.quotes?.length||!positive(s.spot_quote))fail('Seduta SPXW assente nell’archivio 09:45.');
  const asof=date+'T09:45:00',spot=s.spot_quote,target=date+'T16:00';
  const cfg={settlement:spot,asof,expiry:date,target,symbol:'SPXW',sensitivity:false,anchor:'native'};
  const rows=s.quotes.flatMap(([strike,cb,ca,pb,pa])=>[['CALL',cb,ca],['PUT',pb,pa]]
    .filter(([,b,a])=>a>0||b>0)
    .map(([right,bid,ask])=>({symbol:'SPXW',expiry:date,strike,right,bid,ask,time:asof,spot})));
  const r=await compute(rows,cfg);
  let out;
  if(certified(r)){
    out=fromQ(r,spot,'Archivio SPXW · 09:45 ET');
    out.quotes=quoteSheet(r,rows);
  }
  else{
    // An uncertified slice has no Q. Preserve observed OTM mid-IV for exploratory simulations only.
    const Q=engine(),T=r.T,forward=Q.inferForward(rows,r.cfg,T).F;
    if(!positive(forward)||!positive(s.iv_atm))fail('Forward o IV dello storico non disponibile.');
    const smile=rows.filter(x=>x.bid>0&&x.ask>=x.bid&&x.right===(x.strike>=forward?'CALL':'PUT')&&
      Math.abs(Math.log(x.strike/forward))<=2*s.iv_atm*Math.sqrt(T))
      .map(x=>({strike:x.strike,iv:Q.impliedTotal(forward,x.strike,(x.bid+x.ask)/2,1,x.right)/Math.sqrt(T)}))
      .filter(x=>positive(x.iv));
    out={source:'Archivio SPXW · mid 09:45 ET',spot,forward,sigma:s.iv_atm,T,discount:1,asof,expiry:date,target,smile,
      q:null,p:null,warnings:['Q indisponibile. Simulazioni esplorative da mid OTM. '+(r.errors?.ws||'Audit CVI non superato.')]};
  }
  out.warnings.push('Replay 09:45 ET a tasso zero. L’archivio conserva il cutoff comune, senza orari delle singole quote.');
  out.p=replayP(s,asof);
  if(!out.p)out.warnings.push('P09 sospesa. Servono almeno 75 sedute SPXW complete precedenti.');
  return out;
}

root.QLBridge=Object.freeze({ready,dates,days,rv,snapshot,historical});
})(globalThis);
