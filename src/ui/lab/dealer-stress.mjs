// Inputs are the normalized objects returned by QuantistesConfluence.evidence().
// No option chain, open interest, demo matrix or inferred position is substituted.
const finite = Number.isFinite;
const requireValue = (ok, message) => { if (!ok) throw Error(message); };
const iso = t => new Date(t).toISOString();
function stamp(raw) {
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(raw))return NaN;
  const midnight=Date.parse(raw.slice(0,10)+'T00:00:00Z');
  return finite(midnight)&&iso(midnight).slice(0,10)===raw.slice(0,10)?Date.parse(raw):NaN;
}
const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'});
function day(t){
  const parts=Object.fromEntries(calendar.formatToParts(t).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}

export function ladderTemplate(){
  return {
    schema:'quantistes.dealer_strikes.v1', signed:true, units:'ES_DELTA_EQUIVALENT',
    source:'', provenance:'USER_SUPPLIED', dealer_position_identified:false,
    option_class:'SPXW', pm_settled:true, asof:'', available_at:'', expiry:'', last_trade_at:'',
    spot_spx:null, es_basis:null, es_contract:'', iv_slope_volpoints_per_spx:null,
    rows:Array.from({length:3},()=>({strike:null,gamma:null,vanna:null,charm:null}))
  };
}

export function eligibleLadder({ladder:l, snapshot:s}={}, {now=Date.now(), fixing}={}) {
  requireValue(l?.schema==='quantistes.dealer_strikes.v1' && l.signed===true && l.units==='ES_DELTA_EQUIVALENT',
    'Carica una ladder con segno e sensibilità in equivalenti ES.');
  const observed = l.provenance==='PROVIDER_OBSERVED';
  const manual = ['','USER_SUPPLIED','USER-SUPPLIED','USER_INPUT','MANUAL'].includes(l.provenance??'');
  requireValue(observed ? l.dealer_position_identified===true : manual,
    'Servono esposizioni dealer identificate o un file manuale con segno. Le superfici demo sono escluse.');
  const t=stamp(l.asof), released=stamp(l.available_at??l.asof), cutoff=s ? stamp(s.asof) : released;
  requireValue(finite(t)&&finite(cutoff)&&finite(released)&&t<=released&&released<=cutoff&&cutoff<=now,
    'Verifica orari, fusi e pubblicazione. Al cutoff la ladder deve essere già disponibile.');
  requireValue(cutoff-t<=300000,'Ladder più vecchia di 5 minuti al cutoff. Allinea i dati e riprova.');
  if(s){
    const es=stamp(s.es?.asof);
    requireValue(finite(es)&&es<=cutoff&&cutoff-es<=90000&&finite(s.es?.last)&&s.es.last>0,
      'La quotazione ES deve precedere il cutoff di al massimo 90 secondi.');
    if (l.es_contract && s.es.contract) requireValue(l.es_contract===s.es.contract,'Contratti ES diversi nei due file.');
  }
  requireValue(finite(l.spot_spx)&&l.spot_spx>100&&finite(l.es_basis)&&l.spot_spx+l.es_basis>0,
    'Sono richiesti spot SPX e base ES meno SPX nella ladder.');
  const expiry=stamp(l.expiry+'T00:00:00Z');
  requireValue(finite(expiry)&&iso(expiry).slice(0,10)===l.expiry&&day(cutoff)<=l.expiry,
    'Data di scadenza assente, non valida o trascorsa.');
  const session=l.pmSettled===true ? fixing?.(l.expiry) : null;
  let last=l.lastTradeAt??null;
  if(session?.verified&&session.isSession&&finite(session.epochMs)) last=Math.min(last??Infinity,session.epochMs);
  requireValue(last===null || (finite(last)&&cutoff<last&&day(last)<=l.expiry),
    'Ultima negoziazione trascorsa o incompatibile con la scadenza.');
  requireValue(Array.isArray(l.rows)&&l.rows.length>=3&&new Set(l.rows.map(r=>r?.strike)).size===l.rows.length&&
    l.rows.every(r=>finite(r?.strike)&&r.strike>0&&[r.gamma,r.vanna,r.charm].every(finite)),
    'Servono almeno tre strike distinti e greche complete con segno.');
  return { observed, source:l.source, asof:l.asof, availableAt:iso(released), cutoff:iso(cutoff), reference:s?'ES':'LADDER',
    expiry:l.expiry,last,spot:l.spot_spx,esBasis:l.es_basis,esContract:l.es_contract||null, rows:l.rows };
}

export function dealerStress(input, {ds,dv,minutes}) {
  const cutoff=stamp(input.cutoff), end=cutoff+60000*minutes;
  requireValue(finite(ds)&&Math.abs(ds)<=input.spot*.05&&finite(dv)&&Math.abs(dv)<=5&&
    finite(minutes)&&minutes>=0&&minutes<=60, 'Limiti locali di ±5% su SPX, ±5 punti IV e 0–60 minuti.');
  requireValue(input.last!==null ? end<=input.last : day(end)<input.expiry,
    'Scenario oltre la fine negoziazione o orario finale mancante. Riduci la durata o specifica last_trade_at.');
  const sums={gamma:0,vanna:0,charm:0};
  let positive=0,negative=0,unoffset=0;
  const rows=input.rows.map(r=>{
    const gamma=-r.gamma*ds,vanna=-r.vanna*dv,charm=-r.charm*minutes;
    const net=gamma+vanna+charm;
    sums.gamma+=gamma; sums.vanna+=vanna; sums.charm+=charm;
    unoffset+=Math.abs(gamma)+Math.abs(vanna)+Math.abs(charm);
    positive+=Math.max(0,net);
    negative+=Math.min(0,net);
    return {strike:r.strike,gamma,vanna,charm,net};
  }).sort((a,b)=>a.strike-b.strike);
  requireValue(finite(unoffset),'Esposizioni fuori scala. Controlla quantità e unità.');
  const gross=positive-negative;
  const eps=Number.EPSILON*16*Math.max(1,unoffset);
  const net=Math.abs(positive+negative)<=eps ? 0 : positive+negative;
  let buys=0,sells=0,concentration=0;
  for(const r of rows){
    buys+=Math.max(0,r.net);
    sells+=Math.min(0,r.net);
    r.cumBuy=buys; r.cumSell=sells;
    r.cumNet=buys+sells;
    r.share=gross>eps ? Math.abs(r.net)/gross : null;
    r.excluded=net-r.net;
    if(r.share!=null)concentration+=r.share*r.share;
  }
  const ranked=rows.slice().sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)||a.strike-b.strike);
  const flips=ranked.filter(r=>net!==0&&Math.abs(r.excluded)>eps&&Math.sign(net)!==Math.sign(r.excluded));
  // The slope of required hedges is the negative signed sensitivity.
  // Hide roots outside the local shock domain or on a flat response.
  function zero(key, value, limit) {
    const total=input.rows.reduce((s,r)=>s+r[key],0);
    const abs=input.rows.reduce((s,r)=>s+Math.abs(r[key]),0);
    if(Math.abs(total)<=Number.EPSILON*16*abs)return null;
    const root=value+net/total;
    return finite(root)&&Math.abs(root)<=limit?root:null;
  }
  const neutral={ds:zero('gamma',ds,.05*input.spot),dv:zero('vanna',dv,5)};
  return {
    schema:'quantistes.signed_ladder_stress.v1',scenario:true,unit:'ES_DELTA_EQUIVALENT',
    input,shock:{ds,dv,minutes},neutral,sums,net,positive,negative,gross,unoffset,rows,
    between:gross>eps ? Math.max(0,1-Math.abs(net)/gross) : null,
    within:unoffset>eps ? Math.max(0,1-gross/unoffset) : null,
    top3:gross>eps ? Math.min(1,ranked.slice(0,3).reduce((s,r)=>s+r.share,0)) : null,
    effective:concentration>0 ? 1/concentration : null,
    signChanges:flips.map(r=>r.strike)
  };
}
