// Physical distributions are discrete measures. Keep atoms at quoted levels,
// including mass exactly at the strike. Never infer touches from terminal Q.
const eps=1e-12;
export const clamp01=v=>Math.min(1,Math.max(0,v));
const sameMinute=(stamp,date,clock)=>{
  const prefix=date+'T'+clock;
  return typeof stamp==='string' && stamp.startsWith(prefix) && /^(?::00(?:\.0+)?)?$/.test(stamp.slice(prefix.length));
};
export function flowAlignment(analysis,report){
  const p=report?.current, m=analysis?.meta;
  if(!report)return 'Importa i flussi';
  if(!p||!report.comparison)return 'Manca la previsione finale nel CSV';
  if(!m)return 'Calcola le distribuzioni';
  if(m.referenceOnly||m.demo)return 'Serve uno spot osservato';
  if(!sameMinute(m.asof,p.date,report.cutoff))return 'Allinea lo snapshot alle '+report.cutoff+' ET del '+p.date;
  if(m.expiry!==p.date||!sameMinute(m.target,p.date,'16:00'))return 'Serve lo stesso fixing SPXW delle 16:00 ET';
  if(!(Math.abs(m.spot-p.spot)<=.01+eps))return 'Spot diverso da quello dei flussi';
  if(!(Math.abs(analysis.comparison.barrier-report.barrier)<1e-10))return 'Allinea la soglia';
  return '';
}
export function survival(sample,x){
  let sum=0;
  for(let i=0;i<sample.returns.length;i++)if(sample.returns[i]>x+eps)sum+=sample.weights[i];
  return clamp01(sum);
}
export function rebinned({returns,weights},bins){
  const dx=bins[1]-bins[0],last=bins.length-1,counts=bins.map(()=>0);
  for(let i=0;i<returns.length;i++){
    const j=Math.round((returns[i]-bins[0])/dx);
    counts[Math.min(last,Math.max(0,j))]+=weights[i];
  }
  return counts;
}
export function matchedComparison(analysis,report){
  if(!analysis)return null;
  const {comparison,meta}=analysis;
  const aligned=!flowAlignment(analysis,report);
  const {bins}=comparison;
  const rows=comparison.rows.slice();
  let base=null;
  if(aligned){
    const find=key=>report.comparison.rows.find(r=>r.key===key);
    const flow=find('flow');
    base=find('base');
    const before=rows.findIndex(r=>r.key==='heston');
    rows.splice(before===-1?rows.length:before,0,{...flow,hist:rebinned(flow.sample,bins)});
  }
  const profile=meta.curve;
  let tails=null;
  if(profile){
    tails={x:profile.x,q:profile.q};
    for(const r of rows.filter(r=>r.sample))tails[r.key]=profile.x.map(x=>survival(r.sample,x));
    if(base)tails.base=profile.x.map(x=>survival(base.sample,x));
  }
  return {...comparison,rows,tails,baseline:base,
    conditioning:aligned?{date:report.current.date,cutoff:report.cutoff,spot:report.current.spot,
      format:report.format,stale:report.current.stale,ess:report.current.localESS,n:report.test.n}:null};
}

// Algebraic payoff bounds do not depend on the empirical tail. The option
// premium and charges are in present USD. The break-even is a terminal level.
export function payoffBounds(q,discount,side,fees){
  const buy=side==='buy',call=q.side==='CALL';
  const premium=buy?q.ask+fees/100:q.bid-fees/100;
  const intrinsic=premium/discount;
  const at=q.strike+(call?1:-1)*intrinsic;
  const unbounded=!buy&&call;
  return {breakEven:premium>0&&at>=0?at:null,unbounded,
    maxLoss:unbounded?null:100*Math.max(0,buy?premium:discount*q.strike-premium)};
}

// Gross payoff is discounted to the snapshot. Execution uses the adverse
// side of the quoted spread. Fees are a present cost per contract, in USD.
export function optionValue(sample,quote,spot,discount,side,fees){
  const {strike,side:kind,bid,ask}=quote;
  if(!(Number.isFinite(fees)&&fees>=0&&Number.isFinite(discount)&&discount>0&&
       Number.isFinite(spot)&&spot>0&&Number.isFinite(strike)&&strike>0&&
       Number.isFinite(bid)&&bid>0&&Number.isFinite(ask)&&ask>=bid&&
       ['CALL','PUT'].includes(kind)&&['buy','sell'].includes(side)))return null;
  const dir=kind==='CALL'?1:-1,sign=side==='buy'?1:-1;
  const fill=side==='buy'?ask:bid;
  let fair=0,win=0,payoffWeight=0,beyond=0,mass=0,square=0;
  for(let i=0;i<sample.returns.length;i++){
    const r=sample.returns[i],w=sample.weights[i];
    if(!Number.isFinite(r)||r<=-1||!Number.isFinite(w)||w<0)return null;
    const pv=discount*Math.max(0,dir*(spot*(1+r)-strike));
    fair+=pv*w;mass+=w;
    if(pv>eps&&w>0){beyond++;payoffWeight+=w;square+=w*w}
    if(100*sign*(pv-fill)-fees>1e-8)win+=w;
  }
  if(Math.abs(mass-1)>1e-6)return null;
  return {fair,win:clamp01(win),fill,net:100*sign*(fair-fill)-fees,beyond,
    effective:square>0?payoffWeight**2/square:0};
}
