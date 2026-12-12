import { useState } from 'react';
import { Panel, Stats, Comparison, Table, Notes, num, pct, FileField, Field, save } from './Common';
import { flowAlignment } from './marginals.mjs';
import { Attribution } from './Attribution';
import { Lines } from './Charts';

function Validation({report}){
  const t=report.test, history=t.history;
  const labels=[['close','Chiusura · Brier'],['touch','Tocco · Brier'],['crps','Distribuzione · CRPS (pb)']];
  function cumulative(key){
    let total=0;
    return history.map((r,i)=>{
      total+=(r[key]-r.outcome)**2;
      return total/(i+1);
    });
  }
  return <Panel title="Confronto storico · stesse sedute" kicker="04">
    <Table caption="Errori fuori campione" cols={['Evento','P storico','P con flussi','Δ errore','IC 95% della differenza','Esito']}
      rows={labels.map(([key,label])=>{
        const m=t[key], show=v=>v==null?'—':key==='crps'?num(v*10000,3):num(v,5);
        return [label,show(m.base),show(m.flow),show(m.delta),m.lo==null?'—':'['+show(m.lo)+' … '+show(m.hi)+']',
          m.lo==null?'Test insufficienti':m.hi<0?'Errore inferiore':m.lo>0?'Errore superiore':'Inconclusivo'];
      })}/>
    {t.n>0 && <Table caption="Calibrazione delle probabilità di chiusura"
      cols={['Fascia P','N storico','P storica','Osservata','N flussi','P flussi','Osservata con flussi']}
      rows={t.calibration.base.bins.map((b,i)=>{
        const f=t.calibration.flow.bins[i];
        return [pct(b.lower,0)+' – '+pct(b.upper,0),b.n,pct(b.expected),pct(b.realized),f.n,pct(f.expected),pct(f.realized)];
      })}/>}
    {history.length>1 && <Lines label="Errore Brier cumulato · chiusura" x={history.map((_,i)=>i+1)}
      xFormat={v=>history[v-1]?.date||''} series={[{label:'Brier · P storico',values:cumulative('base')},
        {label:'Brier · P flussi',values:cumulative('flow'),color:'#63db98'}]}/>}
    <p>Δ = errore con i flussi meno errore storico. Per ogni seduta si usano solo esiti pubblicati prima del cutoff. Gli intervalli HAC richiedono almeno 30 test. Il grafico mostra il Brier medio progressivo sulla chiusura.</p>
    {!!t.skipped && <details><summary>Esclusioni</summary>{Object.entries(t.excluded).map(([k,v])=><p key={k}>{k} · {v}</p>)}</details>}
  </Panel>;
}

export function FlowLab({busy,submit,setError,analysis,flowResult:result,setFlowResult:display,openDistribution,navigate}){
  const [file,setFile]=useState(null), [cutoff,setCutoff]=useState('09:45'), [dist,setDist]=useState(.50);
  async function download(){
    try{
      await window.QLBridge.ready();
      save('SPX-flussi-'+cutoff.replace(':','')+'.csv',window.QLFlow.archiveTemplate(window.QLBridge.days(),cutoff));
    }catch(error){setError(error.message)}
  }
  function run(){
    display(null);
    submit('Verifica delle osservazioni e stima fuori campione…',async()=>{
      await window.QLBridge.ready();
      return {type:'flow',csv:file.csv,days:file.csv.includes('archive')?window.QLBridge.days():[],barrier:+dist/100};
    },r=>display(r));
  }
  const p=result?.current;
  const mismatch=flowAlignment(analysis,result);
  const replay=p&&result.cutoff==='09:45'&&window.QLBridge?.dates().includes(p.date);
  const barrier=analysis?.comparison.barrier;
  return <>
    <Panel title="Flussi osservati · dealer, CTA e vol control">
      <p>Importa le stime nette di acquisto o vendita disponibili per ogni seduta all’orario scelto. Le date e gli spot sono già disponibili per le sedute in archivio. I tre segnali e gli orari di disponibilità vanno documentati.</p>
      <form onSubmit={e=>{e.preventDefault();run()}}>
        <fieldset disabled={!!busy}>
          <div className="ql-inputs">
            <FileField title="Carica CSV flussi" name={file?.name} onFile={(csv,name)=>{display(null);setError('');setFile(csv?{csv,name}:null)}}/>
            <Field label="Livello da spot (%)" value={dist} min={-90} max={100} onChange={v=>{display(null);setDist(v)}}/>
            <button type="submit" className="ql-primary" disabled={!file}>Stima e verifica P</button>
          </div>
          <div className="ql-row">
            {Number.isFinite(barrier) && Math.abs(+dist-barrier*100)>1e-8 && <button type="button" onClick={()=>{display(null);setDist(+((barrier*100).toFixed(8)))}}>Usa soglia DIST · {pct(barrier,3)}</button>}
            <label>Orario del modello CSV · ET <input type="time" min="09:45" max="15:59" value={cutoff}
              onChange={e=>setCutoff(e.target.value)}/></label>
            <button type="button" onClick={download}>Scarica CSV con spot SPX</button>
            <button type="button" onClick={()=>save('SPX-flussi.csv',window.QLFlow.template())}>Solo intestazioni</button>
          </div>
        </fieldset>
      </form>
      <details><summary>Come compilare il CSV</summary>
        <p>Una riga per seduta regolare, in ordine crescente e alla stessa ora ET. Elimina dal modello le sedute senza dati. Servono almeno 60 sedute complete e 20 analoghi effettivi. Per la previsione aggiungi una riga finale con esito e ora di rilascio vuoti.</p>
        <Table caption="Campi del file dei flussi" cols={['Campo','Contenuto']} rows={[
          ['cutoff','Minuto della previsione, ad es. 2026-07-01T09:45:00-04:00'],
          ['observed_at','Snapshot congiunto, al massimo 5 minuti prima del cutoff'],
          ['available_at','Quando tutti i segnali erano disponibili, entro il cutoff'],
          ['spot','Livello SPX al cutoff'],
          ['dealer, cta, vol_control','Domanda netta attesa fino alla chiusura, acquisti positivi. Unità stabili per colonna'],
          ['released_at','Disponibilità degli esiti dalle 16:00 ET in poi'],
          ['path','archive oppure barre minimo:massimo:chiusura separate da | o soli prezzi di chiusura']
        ]}/>
        <p>Usa timestamp ISO con fuso, valori osservabili al momento della previsione e barre equidistanti. Evita dati rivisti successivamente. I file restano in memoria nel browser.</p>
      </details>
    </Panel>
    {result && <>
      <div className="ql-row"><strong>Cutoff {result.cutoff} ET · soglia {pct(result.barrier,3)} · {result.steps} passi</strong>
        <button onClick={()=>save('SPX-P-flussi.json',result)}>Esporta verifica</button></div>
      <Stats items={[['Sedute',result.n],['Fuori campione',result.test.n],['Escluse dal test',result.test.skipped],['Analoghi effettivi',num(p?.localESS,1)]]}/>
      <Notes items={result.warnings}/>
      {p && <>
        <div className="ql-row">
          <strong>{p.stale?'Stima storica':'Stima al cutoff'} · {p.date} · SPX {num(p.spot)}</strong>
          {mismatch && <span>{mismatch}</span>}
          {!mismatch ? <button onClick={()=>navigate('path','distributions')}>Confronta in DIST →</button> :
            replay?<button onClick={openDistribution}>Apri archivio in DIST · {p.date} →</button> :
            <button onClick={()=>navigate('path','distributions')}>Apri distribuzioni →</button>}
        </div>
        <Comparison data={result.comparison} spot={p.spot} start={p.date+'T'+result.cutoff} end={p.date+'T16:00'}/>
        {!mismatch && <Table caption="Confronto con il desk" cols={['Fonte allineata','Chiusura sopra','Tocco']}
          rows={[...analysis.comparison.rows.filter(r=>['q','p'].includes(r.key)),...result.comparison.rows]
            .map(r=>[({q:'Q opzioni',p:'P desk',base:'P storico',flow:'P flussi'})[r.key],pct(r.close),pct(r.touch)])}/>}
      </>}
      <Validation report={result}/>
      <Attribution report={result}/>
    </>}
    <p>P storico equipondera le sedute disponibili nel CSV. P con flussi combina il 65% di quel campione con il 35% di analoghi per i tre segnali. Il confronto con Q e P del desk compare quando data, minuto, fixing, spot e soglia coincidono.</p>
  </>;
}
