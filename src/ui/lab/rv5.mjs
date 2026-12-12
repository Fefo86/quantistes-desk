// Same one-minute indexing and return precision as scripts/audit-rv-signal.
// Stop at the forecast instant. No intraday interpolation or annualisation.
export function readRV5(state,study){
  const session=state?.session,prefix=state?.prefix,m=state?.model;
  if(!session||!m||m.kind==='BLOCKED'||session.date<=study.trainedThrough||m.date!==session.date||
    !Number.isFinite(session.spot)||!(session.spot>0)||session.expiry!==session.date||prefix?.date!==session.date)return null;
  const item=study.cutoffs.find(r=>session.cutoff===r.time||session.cutoff===r.time+':00'||session.cutoff===r.time+':00.000');
  if(!item||!Array.isArray(prefix.bars)||m.cutoff!==session.cutoff)return null;
  const [hour,minute]=item.time.split(':').map(Number);
  const t=hour*60+minute-585;
  const bars=prefix.bars.slice(0,t);
  if(m.H!==375-t||bars.length!==t||bars.some((b,i)=>!b||b.minute!==i||
      ![b.open,b.close,b.low,b.high].every(v=>Number.isFinite(v)&&v>0) ||
      Math.min(b.open,b.close)<b.low||Math.max(b.open,b.close)>b.high))return null;
  if(Math.abs(bars.at(-1).close-session.spot)>Math.max(.5,session.spot*.0002))return null;
  let variance=0,last=100000;
  for(let i=4;i<t;i+=5){
    const value=100000+Math.round(100000*(bars[i].close/bars[0].open-1));
    if(!(value>0))return null;
    variance+=Math.log(value/last)**2;
    last=value;
  }
  const [low,high]=item.varianceCutoffs;
  const group=variance<low?0:variance<high?1:2;
  return {date:session.date,time:item.time,rv:Math.sqrt(variance),group,...item.groups[group]};
}
