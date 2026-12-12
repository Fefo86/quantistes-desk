import { useState } from 'react';
import { Density, Lines } from './Charts';

export const num=(x,d=2)=>Number.isFinite(x)?x.toLocaleString('it-IT',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
export const pct=(x,d=1)=>Number.isFinite(x)?num(x*100,d)+'%':'—';
export function save(name,value){
  const a=document.createElement('a');
  const data=typeof value==='string'?value:JSON.stringify(value,null,2);
  a.href=URL.createObjectURL(new Blob([data],{type:name.endsWith('csv')?'text/csv':'application/json'}));
  a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export function FileField({title,name,onFile,limit=20000000}){
  const [issue,setIssue]=useState('');
  return <div className="ql-file">
    <label>{title}<input type="file" accept=".csv,text/csv" onChange={async event=>{
      const file=event.target.files?.[0]; event.target.value='';
      if(!file)return;
      setIssue('');onFile('', '');
      try{
        if(file.size>limit)throw Error('Dimensione massima '+num(limit/1e6,1)+' MB');
        const text=await file.text();
        if(!text.trim())throw Error('Il file è vuoto.');
        onFile(text,file.name);
      }catch(e){setIssue(e.message)}
    }}/></label>
    {name && <small role="status">{name}</small>}
    {issue && <small role="alert">{issue}</small>}
  </div>;
}
export function Field({label,value,onChange,min,max,step='any',placeholder,optional=false}){
  return <label>{label}<input type="number" step={step} min={min} max={max} required={!optional} placeholder={placeholder}
    value={value} onChange={event=>onChange(event.target.value)}/></label>
}
export function Stats({items}){
  return <dl className="ql-stats">{items.map(([label,value,detail])=><div key={label}><dt>{label}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>)}</dl>;
}
export function Panel({title,kicker,action,children}){
  return <section className="ql-panel">
    <header>{kicker && <span>{kicker}</span>}<h3>{title}</h3>{action}</header>
    <div className="ql-body">{children}</div>
  </section>;
}
export function Notes({items}){
  return items?.length?<ul className="ql-notes">{items.filter(Boolean).map((text,i)=><li key={i}>{text}</li>)}</ul>:null;
}
export function Table({cols,rows,caption}){
  return <div className="ql-scroll" tabIndex={0}><table aria-label={caption}>
    <thead><tr>{cols.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
    <tbody>{rows.map((row,i)=><tr key={i}><th scope="row">{row[0]}</th>{row.slice(1).map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody>
  </table></div>;
}
export const labels={
  q:['Q · opzioni','#f8b451'],p:['P · desk','#65c7ff'],heston:['Heston','#63db98'],rough:['Rough Bergomi','#f493c8'],
  base:['P · storico','#65c7ff'],flow:['P · flussi','#63db98'],stress:['Con impatto','#f8b451']
};
const style=key=>({label:labels[key][0],color:labels[key][1]});
export function Comparison({data,spot,start,end}){
  const {rows,bins,barrier}=data;
  const [pick,setPick]=useState('');
  const choices=rows.filter(r=>r.corridor);
  const selected=choices.find(r=>r.key===pick) || choices[choices.length-2] || choices[0];
  const corridor=selected?.corridor;
  const [hits,setHits]=useState(false);
  const [levels,setLevels]=useState(true);
  const price=v=>spot*(1+v);
  const at=v=>{
    if(!start||!end||start.slice(0,10)!==end.slice(0,10))return pct(v,0);
    const minute=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
    const time=Math.round(minute(start)+(minute(end)-minute(start))*v);
    return String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0');
  };
  const timeAxis=start&&end&&start.slice(0,10)===end.slice(0,10)?'ora ET':'frazione dell’orizzonte';
  const band=corridor&&!hits&&levels?{values:corridor.values.map(price),low:corridor.low.map(price),high:corridor.high.map(price)}:corridor;
  return <>
    <div className="ql-grid">
      <Panel kicker="01" title="Distribuzione dei rendimenti">
        <Density x={bins} series={rows.map(r=>({...style(r.key),values:r.hist}))} reference={barrier}/>
        <p>Probabilità per intervallo di {pct(bins[1]-bins[0],3)}. Le due estremità includono le code.</p>
      </Panel>
      {corridor && <Panel kicker="02" title={hits?'Primo tocco · cumulata':'Corridoio centrale · 90%'}
        action={<select aria-label="Modello del corridoio" value={selected.key} onChange={e=>setPick(e.target.value)}>
          {choices.map(r=><option key={r.key} value={r.key}>{style(r.key).label}</option>)}
        </select>}>
        <Lines x={corridor.x} label={hits?'Distribuzione del primo tocco':levels?'Livelli SPX':'Rendimenti SPX'}
          xFormat={at} yFormat={v=>!hits&&levels?num(v,2):pct(v,hits?1:2)} reference={hits?undefined:levels?price(barrier):barrier}
          series={[{...style(selected.key),...(hits?{values:corridor.hits}:band)}]}/>
        <div className="ql-row"><p>{hits?'Tocco cumulato':'Mediana e percentili 5–95'} · {timeAxis}</p>
          {!hits && <button type="button" onClick={()=>setLevels(v=>!v)}>{levels?'Rendimenti':'Livelli SPX'}</button>}
          <button type="button" onClick={()=>setHits(v=>!v)}>{hits?'Corridoio':'Primo tocco'}</button>
        </div>
      </Panel>}
    </div>
    <Panel title={'SPX '+num(spot*(1+barrier))+' · '+(barrier>=0?'+':'')+pct(barrier,3)} kicker="03">
      <Table caption="Probabilità e rendimenti dei modelli" cols={['Modello','Chiusura > livello','Tocco '+(barrier>=0?'↑':'↓'),'Media','P05','Mediana','P95','Campione','Passi']}
        rows={rows.map(r=>[<b key={r.key} style={{color:style(r.key).color}}>{style(r.key).label}</b>,pct(r.close),pct(r.touch),pct(r.mean,3),pct(r.low,2),pct(r.median,2),pct(r.high,2),num(r.count,0),r.steps||'—'])}/>
      <p>Il tocco dipende dalla frequenza delle osservazioni. I percorsi simulati rilevano il superamento ai soli passi calcolati. La chiusura misura sempre la probabilità di finire sopra il livello.</p>
    </Panel>
  </>;
}
