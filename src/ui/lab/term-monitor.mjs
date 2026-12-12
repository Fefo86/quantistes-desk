// Fixed log-forward moneyness, calendar time ACT/365F, observed quotes only.
const day = 86400000;
export const strikes = [0,-.01,.01,-.025,.025,-.05,.05];
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;

export function termStudy(snapshot,k=0){
  const block=reason=>({reason});
  const data=snapshot?.slices;
  if(!Array.isArray(data)||data.length<2)return block('Servono almeno due scadenze SPXW utilizzabili.');
  if(!Number.isFinite(snapshot.stamp)||!strikes.includes(k))return block('Verifica lo snapshot e la distanza dal forward.');
  const rows=[];
  let lastTime=snapshot.stamp,lastVariance=0,amber=0,quotes=0,maxAge=0;
  const omissions=snapshot.excluded??[];
  for(let i=0;i<data.length;i++){
    const s=data[i],prev=data[i-1];
    if(!s?.verified||s.symbol!=='SPXW'||!validDate(s.expiry)||s.stamp!==snapshot.stamp||
      !Number.isFinite(s.fixMs)||s.fixMs<=lastTime||!Number.isFinite(s.T)||
      Math.abs((s.fixMs-s.stamp)-s.T*365*day)>.5||
      !['green','amber'].includes(s.quality)||!(s.forward>0&&Number.isFinite(s.forward)))
      return block('Curva non verificata o tempi non allineati. Ricalcola le scadenze sullo stesso snapshot.');
    if(!(Number.isInteger(s.quotes)&&s.quotes>0&&Number.isFinite(s.oldest)&&Number.isFinite(s.newest)&&
       Number.isFinite(s.ageLimit)&&s.newest>=0&&s.oldest>=s.newest&&s.oldest<=s.ageLimit&&s.ageLimit>0))
      return block('Orari delle quotazioni incoerenti o oltre il limite di età per il '+s.expiry+'.');
    if(prev){
      const p=snapshot.pairs?.[i-1];
      if(!(p?.from===prev.expiry&&p.to===s.expiry&&p.cal?.passes===true&&p.cal.status==='CERTIFIED'))
        return block('Ordine della varianza totale non certificato fra '+prev.expiry+' e '+s.expiry+'.');
      const gap=omissions.find(([expiry])=>expiry>prev.expiry&&expiry<s.expiry);
      if(gap)return block('Calcolo sospeso. La scadenza esclusa del '+gap[0]+' interrompe la curva.');
    }
    const point=s.implied?.find(p=>p.k===k);
    if(!(point?.within===true&&Number.isFinite(point.w)&&point.w>0))
      return block('Lo strike richiesto è fuori dalla copertura comune del '+s.expiry+'. Avvicina k al forward.');
    const variance=point.w-lastVariance;
    if(variance<0)return block('Varianza incrementale negativa al '+s.expiry+'. Verifica il calendario.');
    const days=(s.fixMs-lastTime)/day;
    rows.push({from:prev?.expiry??snapshot.asof,to:s.expiry,fixing:s.fixing,variance,days,
      endDays:(s.fixMs-snapshot.stamp)/day,totalVariance:point.w,amplitude:Math.sqrt(variance),
      quality:s.quality,quotes:s.quotes,oldest:s.oldest,fingerprint:s.fingerprint});
    lastTime=s.fixMs;
    lastVariance=point.w;
    amber+=Number(s.quality==='amber');
    quotes+=s.quotes;
    maxAge=Math.max(maxAge,s.oldest);
  }
  const totalDays=rows.at(-1).endDays;
  let peak=0;
  for(const [i,row] of rows.entries()){
    row.share=row.variance/lastVariance;
    row.elapsed=row.days/totalDays;
    row.ratio=row.share/row.elapsed;
    row.cumulative=row.totalVariance/lastVariance;
    if(row.ratio>rows[peak].ratio)peak=i;
  }
  return {schema:'quantistes.term.allocation.v1',asof:snapshot.asof,symbol:'SPXW',
    k,rows,peak,amber,quotes,maxAge,totalDays,omissions,totalVariance:lastVariance};
}
