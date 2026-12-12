import { useState, useEffect } from 'react';
import { Panel, Table, Stats, num, pct, save } from './Common';
import { readRV5 } from './rv5.mjs';
import study from '../../../docs/audit-rv-signal.json';

const events=['Chiusura entro ±0,10%','Tocco +0,25%','Tocco −0,25%'];
const buckets=['Bassa','Intermedia','Elevata'];
const interval=m=>num(m.delta,5)+' ['+num(m.lo,5)+' … '+num(m.hi,5)+']';
export function RealizedNow({navigate}){
  const [live,set]=useState(null);
  useEffect(()=>{
    const sync=()=>set(readRV5(window.QuantistesDynamicCore?.state,study));
    sync();
    window.addEventListener('quantistes:dynamicP',sync);
    return ()=>window.removeEventListener('quantistes:dynamicP',sync);
  },[]);
  return <div className="ql-row qt-rv">
    <strong>RV5 · {live?live.date+' '+live.time+' ET · '+pct(live.rv,3)+' · '+buckets[live.group]:'Volatilità realizzata'}</strong>
    {!live?<span>Per il confronto servono chain 0DTE e barre SPX dalle 09:45 alle 14:30 o 15:30 ET.</span>:<span>Frequenze su {live.n} sedute storiche</span>}
    <button onClick={()=>navigate('path','history','[data-study="history"] [data-section="RV5"] h3')}>Verifica RV5 in HIST →</button>
    {live&&<Stats items={events.map((label,j)=>[label,pct(live.p[j],2),'Gruppo RV5 · 2023–25'])}/>}
  </div>;
}

export function RealizedStudy(){
  const [idx,choose]=useState(0);
  const r=study.cutoffs[idx],[a,b]=r.varianceCutoffs.map(v=>Math.sqrt(v));
  const limits=['< '+pct(a,4),pct(a,4)+' – '+pct(b,4),'≥ '+pct(b,4)];
  return <Panel title="Volatilità realizzata a 5 minuti · studio esplorativo" kicker="RV5" action={
    <select aria-label="Orario del test RV5" value={idx} onChange={e=>choose(+e.target.value)}>
      {study.cutoffs.map((v,i)=><option value={i} key={v.time}>{v.time} → 16:00 ET</option>)}
    </select>}>
    <p>La somma dei quadrati dei rendimenti logaritmici a 5 minuti dalle 09:45 misura la varianza accumulata. La radice di questa somma determina il gruppo. Soglie e frequenze sono fissate sulle {study.trainN} sedute fino al 31 dicembre 2025.</p>
    <Table caption="Frequenze nei tre gruppi di volatilità" cols={['Gruppo','RV5','Stima · n','Test · n',...events]}
      rows={r.groups.map((g,i)=>[buckets[i],limits[i],g.n,r.counts[i],...g.p.map(v=>pct(v,2))])}/>
    <Table caption="Brier RV5 fuori campione" cols={['Evento','Brier RV5','Orario','Percorso','Δ da orario · IC 95%','Δ da percorso · IC 95%']}
      rows={r.metrics.map((v,i)=>[events[i],num(v.brierRV,5),num(v.brierTime,5),num(v.brierPrefix,5),interval(v.vsTime),interval(v.vsPrefix)])}/>
    <p>Su {study.n} sedute del 2026 la differenza negativa favorisce RV5. Solo il tocco di −0,25% dalle 14:30 migliora in modo significativo rispetto al modello orario. Il confronto con la P per percorso resta inconclusivo. Intervalli HAC corretti per 12 confronti.</p>
    <div className="ql-row"><span>Stesse sedute già analizzate. RV5 resta separata dai pesi operativi.</span><button onClick={()=>save('SPX-RV5.json',study)}>Esporta verifica RV5</button></div>
  </Panel>;
}
