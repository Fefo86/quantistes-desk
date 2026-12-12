/* Analoghi intraday SPX. Il campione e la scala disponibili al cutoff sono
   ricostruiti separatamente per ogni previsione. Nessun input da R_flow. */
(function(root){
'use strict';
const fields = ['cutoff','observed_at','available_at','spot','dealer','cta','vol_control','released_at','path'];
const signals = ['dealer','cta','vol_control'];
const minute = 60000, trainMin = 60, minLocal = 20, testMin = 30, maxRows = 2500;
const clock = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/New_York', year:'numeric',
  month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'});
function local(ts){
  const p={};
  for(const item of clock.formatToParts(ts))p[item.type]=item.value;
  return p.year+'-'+p.month+'-'+p.day+' '+p.hour+':'+p.minute;
}
const fail = msg => {throw Error(msg)};
const minutes = hhmm => Number(hhmm.slice(0,2))*60 + Number(hhmm.slice(3,5));
const template = () => fields.join(',') + '\r\n';

function parse(csv){
  if(typeof csv !== 'string' || csv.length > 20000000) fail('CSV flussi mancante o oltre 20 milioni di caratteri.');
  const lines = csv.replace(/^\uFEFF/,'').replace(/^[\r\n]+|[\r\n]+$/g,'').split(/\r\n|\n|\r/,maxRows+2);
  if(lines.length>maxRows+1)fail('Il limite è di '+maxRows+' sedute per analisi.');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const cells = line => {
    if(line.length>64000)fail('Riga CSV troppo lunga.');
    return line.split(sep).map(x=>{
      const v=x.trim();
      if(v.includes('"') && !/^"[^"]*"$/.test(v)) fail('Virgolette CSV non valide.');
      return v.replace(/^"|"$/g,'').trim();
    });
  };
  const header = cells(lines[0]).map(x=>x.toLowerCase());
  if(header.length !== fields.length || !fields.every(f=>header.includes(f)))
    fail('Intestazione CSV dei flussi non valida. Usa il modello scaricabile.');
  const rows=[];
  for(let i=1;i<lines.length;i++){
    if(!lines[i].trim())continue;
    const values=cells(lines[i]);
    if(values.length !== fields.length)fail('Riga '+(i+1)+' · numero di campi errato.');
    rows.push(Object.fromEntries(header.map((h,j)=>[h,values[j]])));
  }
  if(!rows.length)fail('Il CSV dei flussi contiene solo le intestazioni.');
  return rows;
}

function timestamp(value, name){
  const s=String(value || '');
  if(!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(s))
    fail(name+' richiede un orario ISO con Z o scarto UTC.');
  const date = Date.parse(s.slice(0,10)+'T00:00:00Z'), t=Date.parse(s);
  if(!Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==s.slice(0,10) || !Number.isFinite(t))
    fail(name+' contiene una data impossibile.');
  return t;
}
function scalar(x, name, positive=false){
  const s=String(x).trim().replace(',','.'), n=Number(s);
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(n) ||
     Math.abs(n)>1e18 || (positive && n<=0))fail(name+' mancante o fuori scala.');
  return n;
}
function checkTime(s){
  if(!/^\d\d:[0-5]\d$/.test(s) || minutes(s)<585 || minutes(s)>=960)
    fail('Scegli un cutoff tra le 09:45 e le 15:59 ET.');
}
function archiveSpot(day,t){return day.a*(1+(t ? day.c[t-1]/100000 : 0))}
function archiveTemplate(days,cutoff='09:45'){
  checkTime(cutoff);
  if(!days?.length)fail('Archivio SPX non disponibile.');
  const t=minutes(cutoff)-585;
  return template()+days.map(day=>{
    const estimate=Date.parse(day.d+'T'+cutoff+':00Z')+4*60*minute;
    const off=local(estimate).slice(11,16)===cutoff ? '-04:00' : '-05:00';
    return day.d+'T'+cutoff+':00'+off+',,,'+archiveSpot(day,t).toFixed(4)+',,,,,archive';
  }).join('\r\n')+'\r\n';
}
function readPath(raw,day,spot,offset){
  const remaining=375-offset, path=[0];
  const highs=raw.includes(':') || raw==='archive' ? [0] : path, lows=highs===path ? path : [0];
  let low=0, high=0, format;
  function bar(l,h,c){
    if(!(l>0 && l<=c && c<=h && h<spot*5 && l>spot/5))fail('Barra SPX incoerente con spot o estremi.');
    low=Math.min(low,l/spot-1);
    high=Math.max(high,h/spot-1);
    path.push(c/spot-1);
    if(highs!==path){highs.push(h/spot-1);lows.push(l/spot-1)}
  }
  if(raw==='archive'){
    if(!day)fail('Seduta assente nell’archivio SPX. Fornisci le barre nella colonna path.');
    if(!(Math.abs(archiveSpot(day,offset)-spot)<=.05))
      fail('Spot diverso dal riferimento dell’archivio. Scarica il modello con gli spot.');
    format='ohlc';
    const base=offset ? day.c[offset-1] : 0;
    for(let i=offset;i<375;i++){
      const factor=spot/(100000+base);
      bar((100000+day.l[i])*factor,(100000+day.h[i])*factor,(100000+day.c[i])*factor);
    }
  }else{
    const bars=raw.split('|');
    if(!bars.length || bars.length>remaining || remaining%bars.length!==0)
      fail('Numero di barre incompatibile con i minuti fino alle 16:00 ET.');
    for(const b of bars){
      const parts=b.split(':');
      const kind=parts.length===3 ? 'ohlc' : 'close';
      if((parts.length!==1 && parts.length!==3) || (format && format!==kind))
        fail('Usa chiusure oppure minimo:massimo:chiusura, con barre separate da |.');
      format=kind;
      const v=parts.map(p=>scalar(p,'Prezzo SPX',true));
      if(kind==='close')bar(v[0],v[0],v[0]);
      else bar(v[0],v[1],v[2]);
    }
  }
  return {path,highs,lows,low,high,format,terminal:path[path.length-1]};
}

function records(rows,days,now){
  if(!Array.isArray(rows) || !rows.length || rows.length>maxRows)fail('Numero di sedute non valido.');
  const archive=new Map((days||[]).map(day=>[day.d,day]));
  const past=[];
  let cutoff, current=null, previous='', format, steps;
  rows.forEach((r,i)=>{
    try{
      const asof=timestamp(r.cutoff,'cutoff'), observed=timestamp(r.observed_at,'observed_at');
      const available=timestamp(r.available_at,'available_at'), et=local(asof);
      const date=et.slice(0,10), time=et.slice(11,16), weekday=new Date(date+'T12:00Z').getUTCDay();
      checkTime(time);
      if(weekday===0 || weekday===6)fail('Data nel fine settimana.');
      if(asof>now)fail('Cutoff futuro rispetto all’orologio corrente.');
      if(asof%minute!==0 || (cutoff && cutoff!==time))fail('Ogni seduta richiede lo stesso minuto esatto ET.');
      if(date<=previous)fail('Sedute duplicate o fuori ordine. Ordina per data crescente.');
      if(observed>available || available>asof)fail('Il segnale deve essere osservato e disponibile entro il cutoff.');
      if(asof-observed>5*minute)fail('Snapshot dei flussi più vecchio di 5 minuti.');
      previous=date;
      cutoff=time;
      const spot=scalar(r.spot,'Spot SPX',true);
      const row={date,asof:r.cutoff,time:asof,spot,x:signals.map(f=>scalar(r[f],f))};
      const raw=String(r.path??'').trim();
      if(!raw){
        if(i!==rows.length-1 || r.released_at)fail('Solo l’ultima riga può omettere entrambi gli esiti path e released_at.');
        current=row;
        return;
      }
      const released=timestamp(r.released_at,'released_at');
      if(released<asof+(960-minutes(time))*minute || released>now)
        fail('La disponibilità dell’esito deve cadere tra le 16:00 ET della seduta e ora.');
      const outcome=readPath(raw,archive.get(date),spot,minutes(time)-585);
      if(format && (format!==outcome.format || steps!==outcome.path.length-1))
        fail('Mantieni frequenza e formato delle barre costanti tra sedute.');
      steps=outcome.path.length-1;
      format=outcome.format;
      past.push({...row,...outcome,released});
    }catch(error){fail('Riga '+(i+2)+' · '+error.message)}
  });
  return {past,current,cutoff,format,steps};
}

/* Flussi espressi in tre unità anche diverse ma stabili per colonna.
   Il campione di riferimento non comprende mai l'osservazione da prevedere. */
function fit(history,target,omit=-1){
  const n=history.length, mean=[0,0,0], m2=[0,0,0];
  let count=0;
  for(const a of history){
    ++count;
    for(let k=0;k<3;k++){
      const d=a.x[k]-mean[k];
      mean[k]+=d/count;
      m2[k]+=d*(a.x[k]-mean[k]);
    }
  }
  const sd=m2.map(v=>Math.sqrt(v/(n-1)));
  for(let k=0;k<3;k++){
    if(!(sd[k]>0))return {error:'Segnale costante nello storico · '+signals[k]};
    if(Math.abs(target.x[k]-mean[k])>4*sd[k])return {error:'Segnale oltre 4 deviazioni standard · '+signals[k]};
  }
  const weights=new Array(n);
  let sum=0,squares=0;
  for(let i=0;i<n;i++){
    const x=history[i].x;
    let d2=0;
    for(let k=0;k<3;k++)if(k!==omit)d2+=((x[k]-target.x[k])/sd[k])**2;
    const w=Math.exp(-.5*d2);
    weights[i]=w;
    sum+=w;
    squares+=w*w;
  }
  const localESS=sum*sum/squares;
  if(!(localESS>=minLocal))return {error:'Meno di '+minLocal+' analoghi effettivi nei flussi.'};
  const base=new Array(n).fill(1/n);
  let norm=0;
  for(let i=0;i<n;i++){
    weights[i]=.65/n+.35*weights[i]/sum;
    norm+=weights[i]**2;
  }
  return {base,flow:weights,ess:1/norm,localESS};
}
// Uguaglianza esclusa per la chiusura sopra soglia, inclusa per il tocco.
const above=(row,b)=>row.terminal>b+1e-12;
const touched=(row,b)=>b>=0 ? row.high>=b-1e-12 : row.low<=b+1e-12;
function probabilities(history,model,b){
  const close={base:0,flow:0}, touch={base:0,flow:0};
  for(let i=0;i<history.length;i++){
    const row=history[i];
    if(above(row,b)){close.base+=model.base[i];close.flow+=model.flow[i]}
    if(touched(row,b)){touch.base+=model.base[i];touch.flow+=model.flow[i]}
  }
  for(const obj of [close,touch])for(const k of ['base','flow'])obj[k]=Math.min(1,obj[k]);
  return {close,touch};
}
// E|X−y| − E|X−X'|/2, mediante somme cumulative sulla distribuzione ordinata.
function crps(history,order,w,y){
  let score=0,mass=0,moment=0;
  for(const i of order){
    const x=history[i].terminal;
    score+=w[i]*(Math.abs(x-y)-x*mass+moment);
    mass+=w[i];moment+=w[i]*x;
  }
  return Math.max(0,score);
}
function scores(samples,critical=1.96){
  const n=samples.length;
  if(!n)return {base:null,flow:null,delta:null,lo:null,hi:null};
  const base=samples.reduce((s,t)=>s+t[0],0)/n, flow=samples.reduce((s,t)=>s+t[1],0)/n;
  const delta=flow-base;
  if(n<testMin)return {base,flow,delta,lo:null,hi:null};
  const errors=samples.map(v=>v[1]-v[0]-delta);
  const lag=Math.floor(4*(n/100)**(2/9));
  let variance=errors.reduce((s,x)=>s+x*x,0);
  for(let k=1;k<=lag;k++){
    let cov=0;
    for(let j=k;j<n;j++)cov+=errors[j]*errors[j-k];
    variance+=2*(1-k/(lag+1))*cov;
  }
  const width=critical*Math.sqrt(Math.max(0,variance))/n;
  return {base,flow,delta,lo:delta-width,hi:delta+width};
}
// Affidabilità della probabilità di chiusura in cinque fasce prefissate.
function calibration(predictions,key){
  const n=predictions.length;
  const bins=Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,n:0,expected:0,realized:0}));
  for(const p of predictions){
    const b=bins[Math.min(4,Math.floor(p[key]*5))];
    b.n++;b.expected+=p[key];b.realized+=p.outcome;
  }
  let error=0;
  for(const b of bins){
    if(!b.n){b.expected=b.realized=null;continue}
    error+=Math.abs(b.realized-b.expected);
    b.expected/=b.n;b.realized/=b.n;
  }
  return {bins,meanAbsoluteGap:n?error/n:null};
}
// Confronto appaiato. L'unico elemento che cambia è una coordinata della
// distanza fra analoghi. I vincoli comuni ai tre segnali restano identici.
function attribution(barrier){
  const sample=[],excluded={},readings=signals.map(signal=>({signal,current:null}));
  const critical=2.772921294608662; // Φ⁻¹(1−0,05/(2·9)), tre segnali per tre errori.
  function evaluate(history,row,full,p,outcome){
    const reduced=signals.map((_,k)=>fit(history,row,k));
    if(!outcome){
      const order=history.map((_,j)=>j).sort((a,b)=>history[a].terminal-history[b].terminal);
      for(const [k,model] of reduced.entries()){
        if(model.error){readings[k].current={error:model.error};continue}
        const q=probabilities(history,model,barrier);
        let mean=0,dist=0,cdf=0,prev=history[order[0]].terminal;
        for(const i of order){
          const x=history[i].terminal,d=full.flow[i]-model.flow[i];
          // Integrale della distanza assoluta fra le due CDF empiriche.
          dist+=Math.abs(cdf)*(x-prev);
          cdf+=d;mean+=x*d;prev=x;
        }
        readings[k].current={localESS:model.localESS,close:p.close.flow-q.close.flow,
          touch:p.touch.flow-q.touch.flow,mean,wasserstein:dist};
      }
      return;
    }
    const blocked=reduced.filter(a=>a.error);
    if(blocked.length){
      const reason=signals.filter((_,k)=>reduced[k].error).join(' + ');
      excluded[reason]=(excluded[reason]||0)+1;
      return;
    }
    const {order,high,hit,close,touch,crpsFull}=outcome;
    const without=reduced.map(model=>{
      const q=probabilities(history,model,barrier);
      return {close:(q.close.flow-high)**2,touch:(q.touch.flow-hit)**2,
        crps:crps(history,order,model.flow,row.terminal)};
    });
    sample.push({date:row.date,full:{close,touch,crps:crpsFull},without});
  }
  function finish(test){
    for(const [k,reading] of readings.entries()){
      for(const name of ['close','touch','crps']){
        const m=scores(sample.map(r=>[r.without[k][name],r.full[name]]),critical);
        reading[name]={without:m.base,full:m.flow,delta:m.delta,lo:m.lo,hi:m.hi};
      }
    }
    const n=sample.length,candidates=test.n+test.skipped,coverage=candidates?n/candidates:null;
    const history=sample.map(({date,full,without})=>({date,...Object.fromEntries(
      signals.map((signal,k)=>[signal,full.crps-without[k].crps]))}));
    return {n,candidates,coverage,skippedBase:test.skipped,skippedReduced:test.n-n,
      excluded,readings,history};
  }
  return {evaluate,finish};
}
function run(rows,{barrier=.0025,days=[],now=Date.now()}={}){
  if(!Number.isFinite(barrier) || barrier<=-1)fail('Distanza della barriera non valida.');
  if(!Number.isFinite(now))fail('Orologio di verifica non valido.');
  const {past,current:target,cutoff,format,steps}=records(rows,days,now);
  if(past.length<trainMin)fail('Servono almeno '+trainMin+' sedute complete. Disponibili '+past.length+'.');
  const warnings=[], close=[], touch=[], loss=[], predictions=[], excluded={};
  if(format==='close')warnings.push('Touch su sole chiusure delle barre. Eventuali passaggi tra barre restano invisibili.');
  const paired=attribution(barrier);
  let current=null, skipped=0;
  for(let i=trainMin;i<past.length+(target?1:0);i++){
    const row=i===past.length ? target : past[i];
    if(target&&row!==target&&row.released>=target.time){
      const reason='Esito non ancora disponibile al cutoff di replay.';
      skipped++;excluded[reason]=(excluded[reason]||0)+1;
      continue;
    }
    const history=past.slice(0,i).filter(r=>r.released<row.time);
    const model=history.length<trainMin ? {error:'Esiti già pubblicati insufficienti.'} : fit(history,row);
    if(model.error){
      if(row===target)warnings.push('Stima corrente sospesa. '+model.error);
      else {skipped++;excluded[model.error]=(excluded[model.error]||0)+1}
      continue;
    }
    const p=probabilities(history,model,barrier);
    if(row===target){
      paired.evaluate(history,row,model,p);
      const paths=history.map(d=>d.path);
      current={date:row.date,asof:row.asof,spot:row.spot,...model,...p,
        paths,dates:history.map(d=>d.date),
        highs:format==='close'?paths:history.map(d=>d.highs),
        lows:format==='close'?paths:history.map(d=>d.lows),
        stale:now-row.time>5*minute};
      if(current.stale)warnings.push('Cutoff di oltre 5 minuti fa. Stima storica al cutoff indicato.');
      continue;
    }
    const high=Number(above(row,barrier));
    const hit=Number(touched(row,barrier));
    predictions.push({date:row.date,base:p.close.base,flow:p.close.flow,outcome:high});
    const order=history.map((_,j)=>j).sort((a,b)=>history[a].terminal-history[b].terminal);
    close.push([(p.close.base-high)**2,(p.close.flow-high)**2]);
    touch.push([(p.touch.base-hit)**2,(p.touch.flow-hit)**2]);
    loss.push([crps(history,order,model.base,row.terminal),crps(history,order,model.flow,row.terminal)]);
    paired.evaluate(history,row,model,p,{order,high,hit,close:close.at(-1)[1],touch:touch.at(-1)[1],crpsFull:loss.at(-1)[1]});
  }
  const test={n:loss.length,skipped,excluded,history:predictions,close:scores(close),touch:scores(touch),crps:scores(loss)};
  test.coverage=test.n+skipped?test.n/(test.n+skipped):null;
  test.calibration={base:calibration(predictions,'base'),flow:calibration(predictions,'flow')};
  if(test.n>=testMin){
    const gap=k=>(100*test.calibration[k].meanAbsoluteGap).toLocaleString('it-IT',{maximumFractionDigits:2});
    warnings.push('Chiusura · scarto medio assoluto in 5 fasce di probabilità, storico '+gap('base')+' pp, flussi '+gap('flow')+' pp. Copertura del test '+(100*test.coverage).toFixed(0)+'%.');
    if(test.crps.hi>=0)warnings.push('Il test sulla distribuzione dei rendimenti non conferma un vantaggio dei flussi al 95%.');
  }
  if(skipped)warnings.push(skipped+' sedute escluse per supporto statistico o disponibilità degli esiti. Stesse sedute per entrambi i modelli.');
  if(test.n<testMin)warnings.push('Meno di 30 sedute fuori campione. Risultati descrittivi senza intervallo di confidenza.');
  if(!target)warnings.push('Solo storico. Per una stima aggiungi una riga finale con path e released_at vuoti.');
  return {n:past.length,cutoff,steps,current,test,warnings,barrier,format,attribution:paired.finish(test)};
}
root.QLFlow=Object.freeze({parse,template,archiveTemplate,run});
})(globalThis);
