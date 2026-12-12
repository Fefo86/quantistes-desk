import { useEffect, useMemo, useState } from 'react';
import { Panel, Table, num, pct, save } from './Common';
import { Lines } from './Charts';
import { strikes, termStudy } from './term-monitor.mjs';

const shortDate=iso=>iso.slice(8,10)+'/'+iso.slice(5,7);
const range=(rows,i)=>(i?shortDate(rows[i-1].to):'Inizio')+' → '+shortDate(rows[i].to);
const distance=k=>k===0?'ATM forward':'k '+(k>0?'+':'')+pct(k,1);
function useNativeTerm(){
  const [snapshot,update]=useState(null);
  useEffect(()=>{
    // Native TERM owns the computation. Observe only its progress/result slots,
    // never scrape rounded table values or copy the raw option chain.
    const action=document.getElementById('rsSurface'),output=document.getElementById('rsSurfaceOut');
    const sync=()=>{
      try{update(window.QuantistesTermSnapshot?.()||null)}
      catch{update(null)}
    };
    const observer=new MutationObserver(sync);
    if(action)observer.observe(action,{attributes:true,attributeFilter:['disabled']});
    if(output)observer.observe(output,{childList:true});
    const events=['quantistes:research-stale','quantistes:distribution'];
    events.forEach(name=>window.addEventListener(name,sync));
    sync();
    return ()=>{
      events.forEach(name=>window.removeEventListener(name,sync));
      observer.disconnect();
    };
  },[]);
  return snapshot;
}

export function TermMonitor(){
  const snapshot=useNativeTerm();
  const [k,choose]=useState(0);
  const study=useMemo(()=>termStudy(snapshot,k),[snapshot,k]);
  const {rows,peak}=study;
  const selector=snapshot?.slices.length>=2 &&
    <select value={k} aria-label="Distanza logaritmica dal forward" onChange={e=>choose(Number(e.target.value))}>
      {strikes.map(value=><option key={value} value={value}>{distance(value)}</option>)}
    </select>;
  return <Panel kicker="SPXW" title="Concentrazione della varianza implicita" action={selector}>
    {!snapshot?<p>Importa almeno due scadenze SPXW dello stesso snapshot nel Data Hub. Calcola i livelli con bid/ask, forward da parità e Q cash nativa, poi seleziona «Analizza le scadenze caricate» per confrontare varianza e tempo.</p>
    :study.reason?<p role="status">{study.reason}</p>
    :<>
      <div className="ql-row">
        <strong>{study.asof.replace('T',' ')} ET · {rows.length} scadenze</strong>
        <span>{num(study.quotes,0)} prezzi bilaterali · età max {num(study.maxAge,1)} s</span>
        <button type="button" onClick={()=>save('SPXW-varianza-'+study.asof.slice(0,10)+'.json',study)}>Esporta JSON</button>
      </div>
      <div className="ql-grid">
        <div style={{minWidth:0}}>
          <Lines label="Quote cumulate della varianza e del tempo per scadenza"
            x={[0,...rows.map(row=>row.endDays)]}
            xFormat={(_,i)=>i?shortDate(rows[i-1].to):'Inizio'} yFormat={v=>pct(v,1)}
            series={[
              {label:'Varianza cumulata',color:'#ffad2e',values:[0,...rows.map(row=>row.cumulative)]},
              {label:'Tempo cumulato',color:'#56d6ff',values:[0,...rows.map(row=>row.endDays/study.totalDays)]}
            ]}/>
        </div>
        <div style={{minWidth:0}}>
          {rows.every(r=>Math.abs(r.ratio-1)<.005)?<p>Ripartizione pressoché uniforme rispetto al tempo.</p>:<p>Intensità massima · <b style={{color:'var(--amber)'}}>{range(rows,peak)} · {num(rows[peak].ratio,2)}×</b> la media del periodo</p>}
          <div style={{maxHeight:'16rem',overflowY:'auto',marginBlock:'.4rem'}}>
          <Table caption="Scomposizione per intervallo di fixing" cols={['Intervallo ET','Quota Δw','Tempo','Intensità','√Δw']}
            rows={rows.map((row,i)=>[range(rows,i),pct(row.share,2),pct(row.elapsed,2),num(row.ratio,2)+'×',pct(row.amplitude,3)])}/>
          </div>
          <p>Ogni riga confronta la quota di varianza aggiunta con la quota di tempo. 2× equivale al doppio della quota che si avrebbe a ritmo uniforme.</p>
        </div>
      </div>
      {(study.amber>0||study.omissions.length>0)&&<p role="status">
        {study.amber>0 && study.amber+' scadenze con avvertenze del fit. '}
        {study.omissions.length>0 && study.omissions.length+' scadenze escluse oltre gli estremi osservati. '}
        Verifica i dettagli nella tabella delle scadenze.
      </p>}
      <details>
        <summary>Metodo e limiti · {distance(k)} · {num(study.totalDays,2)} giorni</summary>
        <p>Per ogni fixing si usa w = IV² × T, con anni ACT/365 e k = ln(K/F) costante. La prima finestra parte dallo snapshot. Le altre iniziano al fixing precedente. Il grafico unisce le osservazioni alle scadenze. La radice di Δw misura l’ampiezza implicita dell’intervallo senza annualizzarla.</p>
        <p>Le ore di chiusura e i festivi contano nel tempo. Lo skew, i premi per il rischio e le diverse ore di contrattazione possono influenzare il rapporto. Una concentrazione elevata da sola non identifica eventi, direzione o probabilità fisiche.</p>
      </details>
    </>}
  </Panel>;
}
