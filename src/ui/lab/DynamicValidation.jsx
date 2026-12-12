import { useState } from 'react';
import { Panel, Table, num, pct, save } from './Common';
import rows from '../../../docs/audit-dynamic.json';

const events={
  close_up:'Chiusura in rialzo',close_up_0p25:'Chiusura > +0,25%',close_down_0p25:'Chiusura < −0,25%',
  touch_up_0p25:'Tocco +0,25%',touch_down_0p25:'Tocco −0,25%',pin_0p1:'Chiusura entro ±0,10%'
};
const paired=rows.filter(r=>r.cutoff_et!=='09:45');
const improved=paired.filter(r=>r.high<0);
const worse=paired.filter(r=>r.low>0);

export function DynamicValidation(){
  const [event,select]=useState('robust');
  const data=event==='robust'?[...improved,...worse]:rows.filter(r=>r.event===event);
  return <Panel title="P dinamica · quanto conta il percorso già osservato" kicker="SPX" action={
    <select aria-label="Evento P dinamica" value={event} onChange={e=>select(e.target.value)}>
      <option value="robust">Differenze significative</option>
      {Object.entries(events).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select>}>
    <div className="ql-row"><strong>{paired[0].n_test} sedute · {paired.length} confronti · {improved.length} miglioramenti e {worse.length} peggioramenti significativi</strong>
      <button onClick={()=>save('SPX-P-dinamica.json',rows)}>Esporta confronti</button></div>
    <Table caption="Errori appaiati P dinamica" cols={['Ora ET','Evento da spot','Osservato','Brier orario','Brier percorso','Δ errore','IC simultaneo 95%','Esito']}
      rows={data.map(r=>[r.cutoff_et,events[r.event],pct(r.base_rate,2),num(r.brier_pooled,6),num(r.brier_prefix,6),
        num(r.delta,6),'['+num(r.low,6)+' … '+num(r.high,6)+']',
        r.cutoff_et==='09:45'?'Stessa stima':r.high<0?'Migliora':r.low>0?'Peggiora':'Inconclusivo'])}/>
    <p>Δ = Brier con percorso meno Brier orario. Valori negativi favoriscono il percorso. Alle 09:45 le stime coincidono. Le altre quattro ore coprono sei eventi ciascuna. Intervalli approssimati HAC a 5 ritardi con correzione di Bonferroni. Campione 2026 fino al 16 novembre.</p>
  </Panel>;
}
