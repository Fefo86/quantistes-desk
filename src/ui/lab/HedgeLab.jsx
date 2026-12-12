import { useState } from 'react';
import { Panel, Table, Stats, FileField, Field, Comparison, labels, num, pct, save } from './Common';
import { Lines } from './Charts';

function Exposure({result}){
  const [detail,toggle]=useState(false),[step,move]=useState(0),[greek,pick]=useState('gamma');
  const data=detail?result.example:result.timeline;
  const row=result.example[step] || result.example[0];
  const x=data.map(s=>s.step);
  const series=(key,label,color)=>({label,values:data.map(d=>d[key]),color});
  return <>
    <div className="ql-row"><strong>Copertura dinamica · unità SPX</strong>
      <select aria-label="Percorso di copertura" value={detail?'sample':'mean'} onChange={e=>toggle(e.target.value==='sample')}>
        <option value="mean">Media dei test</option><option value="sample">Primo percorso di test</option>
      </select>
    </div>
    <div className="ql-grid">
      <Panel title="Posizione di copertura" kicker="02">
        <Lines x={x} series={[series('hedge','Delta','#60cefa'),series('neural','Rete','#f8b451')]} label="Posizione ai vari passi"/>
        <p>Ribilanciamento a ogni passo. Le posizioni vengono liquidate alla scadenza.</p>
      </Panel>
      <Panel title="Sensibilità del portafoglio" kicker="03" action={<select aria-label="Sensibilità" value={greek} onChange={e=>pick(e.target.value)}>
        {Object.entries({demand:'Ordine delta',gamma:'Gamma',vanna:'Vanna',charm:'Charm',delta:'Delta',spot:'SPX'}).map(([v,name])=><option key={v} value={v}>{name}</option>)}
      </select>}>
        <Lines x={x} series={[series(greek,greek.toUpperCase(),'#63db98')]} label={'Profilo dinamico '+greek}/>
        <p>Gamma per punto SPX · Vanna per punto di IV · Charm per giorno. Segno dell’ordine positivo per acquisto.</p>
      </Panel>
    </div>
    <Panel title="Greche per strike · primo percorso di test" kicker="04">
      <label className="ql-step">Passo {row.step} / {x.length-1} · SPX {num(row.spot)}
        <input aria-label="Passo delle greche" type="range" min="0" max={x.length-1} value={row.step} onChange={e=>move(+e.target.value)}/>
      </label>
      <Table caption="Greche per gamba" cols={['Opzione','Quantità','IV','Delta','Gamma','Vanna','Charm']}
        rows={row.byStrike.map(l=>[l.side+' '+num(l.strike),l.qty,pct(l.iv,2),num(l.delta,4),num(l.gamma,5),num(l.vanna,5),num(l.charm,4)])}/>
      <p>Ogni gamba parte dalla sua IV e segue le variazioni relative della volatilità simulata. Lo skew futuro è approssimato. Tutte le gambe hanno la stessa scadenza.</p>
    </Panel>
  </>;
}

function HedgeResults({result,analysis}){
  const {trainN,valN,testN,selectedEpoch,delta,neural}=result;
  return <>
    <div className="ql-row"><strong>Test su simulazioni separate · {labels[result.model][0]}</strong>
      <button onClick={()=>save('SPX-deep-hedging.json',result)}>Esporta test e pesi</button></div>
    <Stats items={[['Training',num(trainN,0)],['Validazione',num(valN,0)],['Test',num(testN,0)],['Epoca scelta',selectedEpoch+' / '+result.epochs]]}/>
    <Panel title="P&L di copertura · USD" kicker="01">
      <Table caption="Confronto sui percorsi di test" cols={['Strategia','P&L medio','Dev. standard','RMSE','Costi medi','Turnover SPX','VaR 95%','ES 95%']}
        rows={[['Delta',delta],['Rete',neural]].map(([label,v])=>[label,...['mean','sd','rmse','cost','turnover','var95','es95'].map(k=>num(v[k]))])}/>
      <details><summary>Differenze tra rete e delta · IC 95%</summary>
        <Table caption="Differenze appaiate" cols={['Metrica','Rete − delta','Limite inferiore','Limite superiore']}
          rows={[['RMSE','rmse'],['P&L medio','mean'],['Costi','cost']].map(([label,key])=>{
            const d=result.difference[key];return [label,num(d.estimate),num(d.low),num(d.high)];
          })}/>
        <p>Valori in USD. Intervalli approssimati su {result.difference.pairs} coppie antitetiche indipendenti di test, a rete fissata.</p>
      </details>
      <p>ES = perdita media nel 5% dei casi peggiori. I risultati riguardano il portafoglio inserito in questo simulatore. Il desk non invia ordini. Moltiplicatore 100 USD. Limite {num(result.limit)} unità e {num(result.turnLimit)} per ordine.</p>
    </Panel>
    <Exposure result={result}/>
    {result.impact && <>
      <div className="ql-row"><strong>Stress · impatto ipotetico di {num(result.moveBps)} pb per 1.000 unità SPX</strong></div>
      <p>Lo scambio di copertura delta modifica il prezzo dal passo successivo. Lo stress è separato dai costi di esecuzione e dalla stima P.</p>
      <Comparison data={result.impact} spot={analysis.meta.spot} start={analysis.meta.asof} end={analysis.meta.target}/>
    </>}
  </>;
}
export function HedgeLab({analysis,busy,showModels,submit,setError}){
  const [model,choose]=useState('heston'),[file,setFile]=useState(null),[result,setResult]=useState(null);
  const [cfg,configure]=useState({costBps:.25,impactBps:0,moveBps:0,epochs:15,limit:'',turnLimit:''});
  if(!analysis)return <Panel title="Portafoglio SPXW"><p>Seleziona la seduta e simula i percorsi prima di addestrare la rete.</p>
    <button className="ql-primary" onClick={showModels}>Apri distribuzioni</button></Panel>;
  const s=analysis.meta;
  const params=model==='heston'?analysis.h.params:analysis.r.params;
  const template=()=>window.QLHedge.template(s.spot,+s.sigma.toFixed(7));
  const field=(k,label,max,optional=false)=><Field label={label} value={cfg[k]}
    min={k==='epochs'?1:0} max={max} step={k==='epochs'?1:'any'} optional={optional} placeholder={optional?'Automatico':''}
    onChange={v=>{configure({...cfg,[k]:v});setResult(null)}}/>;
  const run=()=>{
    setResult(null);
    const costs=Object.fromEntries(Object.entries(cfg).filter(([,v])=>v!=='').map(([k,v])=>[k,+v]));
    const csv=file?.csv||template();
    submit('Addestramento e verifica su percorsi separati…',
      ()=>({type:'hedge',params,csv,costs,barrier:analysis.comparison.barrier}),
      r=>setResult({source:analysis,data:{...r,model,params,book:window.QLHedge.parse(csv),asof:s.asof,expiry:s.expiry,moveBps:costs.moveBps}}));
  };
  return <>
    <div className="ql-row"><strong>{s.source} · {s.asof.replace('T',' ')} ET · scadenza {s.expiry}</strong><button onClick={showModels}>Cambia simulazione</button></div>
    <form onSubmit={e=>{e.preventDefault();run()}}>
      <fieldset disabled={!!busy}>
        <div className="ql-inputs">
          <label>Dinamica<select value={model} onChange={e=>{choose(e.target.value);setResult(null)}}>
            <option value="heston">Heston</option><option value="rough">Rough Bergomi</option></select></label>
          {field('costBps','Costo (pb)',100)}
          {field('epochs','Epoche',60)}
          {field('moveBps','Impatto (pb / 1.000)',100)}
          <button type="submit" className="ql-primary">Addestra e confronta</button>
        </div>
        <div className="ql-row">
          <FileField title="Carica portafoglio CSV" name={file?.name} limit={65535}
            onFile={(csv,name)=>{setFile(csv?{csv,name}:null);setResult(null);setError('')}}/>
          <button type="button" onClick={()=>save('SPXW-portafoglio.csv',template())}>Modello CSV</button>
          {file && <button type="button" onClick={()=>{setFile(null);setResult(null)}}>Ripristina esempio</button>}
          <small>{file?'Controlla strike, scadenza e IV del file.':'Esempio simulato · vendita di uno straddle ATM allo strike '+num(Math.round(s.spot/5)*5,0)}</small>
        </div>
        <details><summary>Limiti, costi e formato posizioni</summary>
          <div className="ql-inputs">
            {field('limit','Limite posizione SPX',1e7,true)}{field('turnLimit','Limite ordine SPX',1e7,true)}
            {field('impactBps','Slippage (pb / 1.000)',100)}
          </div>
          <p>Colonne strike, side (C/P), qty (contratti firmati), iv (decimale). Usa una riga per posizione. Il segno positivo indica una posizione lunga. I limiti automatici sono il numero lordo di contratti per la posizione e il doppio per ordine. La liquidazione finale è obbligatoria.</p>
          <p>Impatto e slippage sono ipotesi per 1.000 equivalenti SPX. Il primo agisce sul prezzo in uno stress separato, il secondo è un costo di esecuzione.</p>
        </details>
      </fieldset>
    </form>
    {result?.source===analysis ? <HedgeResults analysis={analysis} result={result.data}/> :
      <p>La rete impara una copertura per le posizioni indicate. Viene valutata su simulazioni tenute da parte con lo stesso modello. Le posizioni effettive dei dealer richiedono dati esterni.</p>}
  </>;
}
