import { useState } from 'react';
import { Table, Panel, num, pct, labels, save } from './Common';
import { optionValue, payoffBounds } from './marginals.mjs';

export function Payoff({data,meta}){
  const [kind,pick]=useState('CALL'), [strike,select]=useState(null);
  const [fees,cost]=useState(''), [side,change]=useState('buy');
  const list=meta.quotes?.filter(q=>q.side===kind) || [];
  const samples=data.rows.filter(r=>r.sample && ['p','flow'].includes(r.key));
  if(!meta.quotes?.length||!samples.length)return null;
  const target=meta.spot*(1+data.barrier);
  const q=list.find(v=>v.strike===strike)||list.reduce((a,b)=>!a||Math.abs(b.strike-target)<Math.abs(a.strike-target)?b:a,null);
  const value=fees===''?0:Number(fees);
  const valid=Number.isFinite(value)&&value>=0&&value<=100000;
  const rows=q&&valid?samples.flatMap(r=>{
    const v=optionValue(r.sample,q,meta.spot,meta.discount,side,value);
    return v?[{key:r.key,...v,thinTail:v.effective<10}]:[];
  }):[];
  const buying=side==='buy';
  const bounds=q&&valid?payoffBounds(q,meta.discount,side,value):null;
  return <Panel title="Premio e payoff a scadenza" kicker="04" action={q&&valid?
    <button onClick={()=>save('SPXW-'+meta.expiry+'-'+q.id+'.json',{asof:meta.asof,expiry:meta.expiry,spot:meta.spot,
      source:meta.source,discount:meta.discount,quote:q,side,feesUSD:value,multiplier:100,bounds,rows,conditioning:data.conditioning})}>Esporta contratto</button>:null}>
    <div className="ql-inputs">
      <label>Opzione<select value={kind} onChange={e=>pick(e.target.value)}>
        <option value="CALL">Call</option><option value="PUT">Put</option>
      </select></label>
      <label>Strike SPXW<select aria-label="Strike SPXW quotato" disabled={!list.length} value={q?.strike??''} onChange={e=>select(+e.target.value)}>
        {list.map(v=><option key={v.id} value={v.strike}>{num(v.strike)}</option>)}
      </select></label>
      <label>Ingresso<select value={side} onChange={e=>change(e.target.value)}>
        <option value="buy">Acquisto all’ask</option><option value="sell">Vendita al bid</option>
      </select></label>
      <label>Costi totali · USD<input type="number" step="any" min="0" max="100000" placeholder="0 · esclusi" value={fees} onChange={e=>cost(e.target.value)}/></label>
    </div>
    {!q?<p>Nessun contratto con bid e ask validi per questo lato.</p>:!valid?<p role="alert">Inserisci costi fra 0 e 100.000 USD.</p>:<>
      <div className="ql-row"><strong>{q.side} {num(q.strike)} · {meta.expiry}　 Bid {num(q.bid)} / Ask {num(q.ask)}　 Valore Q {num(q.mark)} pt</strong>
        <span>Quota {q.time.replace('T',' ')} ET</span></div>
      <div className="ql-row">
        <span>Pareggio SPX a scadenza　<strong>{num(bounds.breakEven)}</strong></span>
        <span>Perdita massima attualizzata　<strong>{bounds.unbounded?'Illimitata':num(bounds.maxLoss)+' USD'}</strong></span>
      </div>
      {(q.mark<q.bid||q.mark>q.ask)&&<p className="qt-warn">Valore Q fuori dallo spread denaro-lettera. Verifica la curva e la quotazione.</p>}
      {!rows.length&&<p role="alert">Campione o fattore di sconto non valido.</p>}
      <Table caption="Payoff attualizzato per contratto" cols={['Stima','Payoff lordo · pt','Scarto da Q · pt','Risultato medio · USD','P di utile','Scenari ITM','Campione eff. ITM']}
        rows={rows.map(v=>[labels[v.key][0],num(v.fair,3),num(v.fair-q.mark,3),v.thinTail?'—':num(v.net),v.thinTail?'—':pct(v.win),num(v.beyond,0),num(v.effective,1)])}/>
      {rows.some(v=>v.thinTail)&&<p className="qt-warn">Con meno di 10 osservazioni effettive in the money la coda è poco rappresentata. Risultato medio e probabilità di utile sono sospesi nelle righe interessate.</p>}
      <p>Un contratto da 100 USD per punto, payoff attualizzato e ingresso al {buying?'prezzo ask':'prezzo bid'}. Costi inclusi di {num(value)} USD. Il risultato dipende dal campione e dal prezzo ipotizzato. Sono esclusi slippage aggiuntivo, margini e copertura. {buying?'':'La perdita in vendita può superare il premio. '}{meta.source.startsWith('Archivio')?'Quotazioni di archivio, tasso zero.':''}</p>
    </>}
  </Panel>;
}
