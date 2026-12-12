import { useState } from 'react';
import { Panel, Table, num, save } from './Common';
import { Lines } from './Charts';
import replay from '../../../docs/replay-qp.json';

const names=['CRPS · pb','Brier · rialzo','Brier · sopra +0,50%','Brier · a −0,50% o sotto'];
const common=replay.rows.filter(r=>r.qq);
const excluded=replay.rows.filter(r=>!r.qq);
const dates=common.map(r=>Date.parse(r.date+'T00:00:00Z'));
const dateLabel=t=>new Date(t).toISOString().slice(5,10).split('-').reverse().join('/');
const fullDate=s=>s.split('-').reverse().join('/');

// Complementing both the event and the probability leaves the Brier score
// unchanged. The downside event includes equality, matching the workbook.
function loss(r,k,model){
  if(k===0)return model==='P'?r.crpsP:r.crpsQ;
  return ((model==='P'?r.pp:r.qq)[k-1]-Number(r.y>replay.thresholds[k-1]))**2;
}
function download(){
  const header=['data_ET','spot_SPX','rendimento','ultima_seduta_training','n_training','ESS',
    'CRPS_Q_pb','CRPS_P09_pb','Q_rialzo','P09_rialzo','Q_sopra_50pb','P09_sopra_50pb',
    'Q_sotto_o_uguale_meno_50pb','P09_sotto_o_uguale_meno_50pb','esclusione'];
  const rows=replay.rows.map(r=>[r.date,r.spot,r.y,r.trainedThrough,r.train,r.ess,r.crpsQ,r.crpsP,
    r.qq?.[0],r.pp[0],r.qq?.[1],r.pp[1],r.qq?1-r.qq[2]:null,1-r.pp[2],r.warning]);
  const csv=[header,...rows].map(row=>row.map(v=>typeof v==='string'?'"'+v.replaceAll('"','""')+'"':v).join(',')).join('\r\n');
  save('SPX-Q-CVI-P09.csv','\uFEFF'+csv);
}

export function PricingReplay(){
  const [metric,setMetric]=useState(0),[rolling,setRolling]=useState(false);
  const values=common.map(r=>loss(r,metric,'P')-loss(r,metric,'Q'));
  let sum=0;
  const line=values.map((v,i)=>{
    sum+=v;
    if(rolling&&i>=20)sum-=values[i-20];
    return rolling?sum/20:sum;
  });
  const start=rolling?19:0;
  const status=replay.metrics[metric];
  const outcome=status.lo>0?'Errore inferiore per Q':status.hi<0?'Errore inferiore per P09':'Vantaggio incerto';
  return <Panel kicker="SPX" title="Q CVI e P09 · errore sulla chiusura SPX" action={
    <select aria-label="Metrica del confronto Q e P09" value={metric} onChange={e=>setMetric(Number(e.target.value))}>
      {names.map((label,i)=><option value={i} key={label}>{label}</option>)}
    </select>}>
    <div className="ql-row">
      <strong>{replay.matched} sedute comuni su {replay.total} · {fullDate(replay.first)} – {fullDate(replay.last)} · 09:45–16:00 ET</strong>
      <button type="button" onClick={download}>Esporta {replay.total} sedute</button>
    </div>
    <Table caption="Confronto degli errori giornalieri di Q CVI e P09" cols={['Misura','Q CVI','P09','Δ P09 − Q','IC 95% della differenza','Sedute migliori P09']}
      rows={replay.metrics.map((m,i)=>{
        const d=i===0?3:6;
        return [i===metric?<strong key={i} style={{color:'var(--amber)'}}>{names[i]}</strong>:names[i],
          num(m.q,d),num(m.p,d),num(m.delta,d),'['+num(m.lo,d)+' … '+num(m.hi,d)+']',m.winsP+' / '+replay.matched];
      })}/>
    <div className="ql-row">
      <strong>{outcome} · {names[metric]}</strong>
      <select aria-label="Andamento delle differenze di errore" value={rolling?'rolling':'total'}
        onChange={e=>setRolling(e.target.value==='rolling')}>
        <option value="total">Somma cumulata</option>
        <option value="rolling">Media mobile · 20 sedute</option>
      </select>
    </div>
    <Lines key={metric+'-'+start} x={dates.slice(start)} xFormat={dateLabel} reference={0}
      label={'Differenza P09 meno Q · '+names[metric]} yFormat={v=>num(v,metric===0?2:5)}
      series={[{label:rolling?'Δ medio · 20 sedute':'Δ cumulato',color:'#56d6ff',values:line.slice(start)}]}/>
    <p>Valori negativi favoriscono P09, positivi Q. Il CRPS misura lo scarto della distribuzione in punti base di rendimento. Il Brier misura l’errore quadratico sulla probabilità di chiusura. Gli intervalli al 95% riguardano la differenza media giornaliera e usano Newey–West a cinque ritardi.</p>
    <details>
      <summary>Metodo e {excluded.length} sedute escluse</summary>
      <p>Q usa le quotazioni SPXW delle 09:45 ET a tasso zero. L’archivio conserva un orario comune per la chain. P09 pesa solo le sedute precedenti in base a volatilità e skew. La chiusura è approssimata con l’ultima barra SPX delle 15:59 ET. Tocchi e flussi restano fuori dal confronto.</p>
      <p>Le sedute senza una Q certificata sono escluse da entrambe le medie. Il risultato vale per il sottoinsieme ammesso. La media mobile usa le ultime 20 sedute comuni.</p>
      <Table caption="Sedute prive di Q certificata" cols={['Data ET','Motivo']}
        rows={excluded.map(r=>[fullDate(r.date),r.warning.replace('Mark CVI sospeso · ','')])}/>
    </details>
  </Panel>;
}
