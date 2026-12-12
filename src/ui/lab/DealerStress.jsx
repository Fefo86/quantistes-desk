import {useEffect, useMemo, useState} from 'react';
import {Panel, Stats, Table, Field, num, pct, save} from './Common';
import {Lines} from './Charts';
import {dealerStress, eligibleLadder, ladderTemplate} from './dealer-stress.mjs';

const base={ds:'1',dv:'0',minutes:'5'};
const number=v=>v===''?NaN:Number(v);
const signed=x=>Number.isFinite(x)?(x>0?'+':'')+num(x===0?0:x,Math.abs(x)>0&&Math.abs(x)<.01?5:2):'—';
const localTime=iso=>new Date(iso).toLocaleString('it-IT',{timeZone:'America/New_York',hour12:false});
const trace=(rows,key,label,color)=>({label,values:rows.map(r=>r[key]),color});

function Contributions({r}){
  const [sort,setSort]=useState('net');
  const top=r.rows.slice().sort((a,b)=>Math.abs(b[sort])-Math.abs(a[sort])||a.strike-b.strike).slice(0,8);
  const componentSum=r.sums;
  return <>
    <div role="status" aria-live="polite">
      <Stats items={[
        ['Ribilanciamento ES',signed(r.net),r.net>0?'Acquisto teorico':r.net<0?'Vendita teorica':'Saldo nullo'],
        ['Lordo per strike',num(r.gross),signed(r.positive)+' / '+signed(r.negative)+' ES'],
        ['Compensazione',pct(r.between),'Fra strike, dopo le greche'],
        ['Primi 3 strike',pct(r.top3),'Su '+num(r.effective,1)+' strike effettivi']
      ]}/>
    </div>
    <div className="ql-row">
      <strong>Γ {signed(componentSum.gamma)} · Vanna {signed(componentSum.vanna)} · Charm {signed(componentSum.charm)} ES</strong>
      <span>{pct(r.within)} di compensazione interna agli strike</span>
      <button type="button" onClick={()=>save('SPX-dealer-stress.json',r)}>Esporta scenario</button>
    </div>
    <details>
      <summary>Concentrazione e contributi per strike · {r.signChanges.length?
        'il saldo cambia segno escludendo un singolo strike':r.net===0?'saldo nullo':'nessuna inversione per singola esclusione'}</summary>
      <p>Shock totale che annulla il saldo, variando un solo fattore alla volta · Δ SPX {signed(r.neutral.ds)} pt · Δ IV {signed(r.neutral.dv)} pt vol. Il trattino indica una sensibilità nulla o una soluzione oltre i limiti locali.</p>
      <div className="ql-grid">
        <Panel title="Coperture cumulate per strike">
          <Lines x={r.rows.map(row=>row.strike)} reference={0} label="Esposizioni cumulate per strike SPX, in equivalenti ES"
            series={[trace(r.rows,'cumNet','Saldo','#ffad2e'),trace(r.rows,'cumBuy','Positivi','#27e58a'),trace(r.rows,'cumSell','Negativi','#fc8795')]}/>
          <p>Somma delle coperture teoriche fino allo strike SPX indicato, in equivalenti ES. La linea segue l’ordine degli strike.</p>
        </Panel>
        <Panel title="Maggiori contributi" action={<select aria-label="Ordina i contributi per valore assoluto" value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="net">|Netto|</option><option value="gamma">|Gamma|</option>
          <option value="vanna">|Vanna|</option><option value="charm">|Charm|</option>
        </select>}>
          <Table caption="Domanda teorica per strike e saldo escludendo il singolo strike" cols={['Strike','Gamma','Vanna','Charm','Netto','Quota','Senza strike']}
            rows={top.map(row=>[num(row.strike),signed(row.gamma),signed(row.vanna),signed(row.charm),signed(row.net),pct(row.share),signed(row.excluded)])}/>
          <p>La quota misura il peso assoluto sul lordo. L’ultima colonna ricalcola il saldo del portafoglio senza la singola riga.</p>
        </Panel>
      </div>
      {r.signChanges.length>0&&<p>Strike che invertono il segno del totale se esclusi singolarmente · {r.signChanges.slice(0,8).map(x=>num(x)).join(' · ')}{r.signChanges.length>8?' …':''}</p>}
      <p>Il numero effettivo di strike è l’inverso della somma delle quote al quadrato. Una copertura nulla lascia la quota indefinita.</p>
    </details>
  </>;
}

export function DealerStress({tool='signed'}){
  const [read,setRead]=useState({}), [shock,setShock]=useState(base);
  useEffect(()=>{
    if(tool!=='signed')return;
    const field=document.getElementById('q13DealerFile');
    const notice=document.getElementById('q13DealerNotice');
    function refresh(){
      const evidence=window.QuantistesConfluence?.evidence?.();
      if(!evidence?.ladder){setRead({});return;}
      try{
        const input=eligibleLadder(evidence,{fixing:d=>window.DeskCalendar10?.fixing?.(d)});
        setRead({input});
      }catch(e){setRead({error:e.message});}
    }
    function pending(){if(field?.files?.length)setRead({pending:true});}
    const observer=new MutationObserver(()=>{
      if(notice?.textContent?.startsWith('IMPORT ERROR'))setRead({error:notice.textContent});
    });
    if(notice)observer.observe(notice,{childList:true,subtree:true,characterData:true});
    field?.addEventListener('change',pending,true);
    window.addEventListener('desk:dealer-ladder',refresh);
    window.addEventListener('quantistes:v12-feed',refresh);
    refresh();
    return ()=>{
      observer.disconnect();
      field?.removeEventListener('change',pending,true);
      window.removeEventListener('desk:dealer-ladder',refresh);
      window.removeEventListener('quantistes:v12-feed',refresh);
    };
  },[tool]);
  const {input,error,pending}=read;
  const output=useMemo(()=>{
    if(!input)return {};
    try{return {result:dealerStress(input,{ds:number(shock.ds),dv:number(shock.dv),minutes:number(shock.minutes)})};}
    catch(e){return {error:e.message};}
  },[input,shock]);
  function load(){
    const field=document.getElementById('q13DealerFile');
    if(!field){setRead({error:'Importazione non disponibile. Riapri la sezione Signed ladder.'});return;}
    field.value='';
    field.click();
  }
  const field=(k,label,min,max)=><Field label={label} min={min} max={max} value={shock[k]} onChange={v=>setShock(s=>({...s,[k]:v}))}/>;
  return <Panel title="Copertura per strike · stress locale" action={<>
    <button type="button" className="ql-primary" disabled={pending} onClick={load}>{pending?'Lettura…':'Carica ladder JSON'}</button>
    <button type="button" onClick={()=>save('SPX-signed-ladder.json',ladderTemplate())}>Modello JSON</button>
  </>}>
    {error && <p role="alert">{error}</p>}
    {!input && !pending && <p>Carica le esposizioni dealer con segno per stimare il saldo e la compensazione fra strike dopo uno shock di prezzo, IV e tempo. Lo snapshot ES, se presente, determina il cutoff.</p>}
    {input && <>
      <div className="ql-row">
        <strong>{input.observed?'Dealer identificato dalla fonte':'Input manuale · identità dealer non verificata'}</strong>
        <span>{input.source} · {input.rows.length} strike · SPX {num(input.spot)} · scadenza {input.expiry}</span>
      </div>
      <p>Ladder {localTime(input.asof)} ET · cutoff {input.reference==='ES'?'snapshot ES':'pubblicazione ladder'} {localTime(input.cutoff)} ET</p>
      <div className="ql-inputs">
        {field('ds','Δ SPX (punti)',-input.spot*.05,input.spot*.05)}
        {field('dv','Δ IV (punti vol)',-5,5)}
        {field('minutes','Tempo (minuti)',0,60)}
        <button type="button" onClick={()=>setShock({ds:'-5',dv:'0.5',minutes:'5'})}>−5 pt / +0,5 IV</button>
        <button type="button" onClick={()=>setShock({ds:'5',dv:'-0.5',minutes:'5'})}>+5 pt / −0,5 IV</button>
        <button type="button" onClick={()=>setShock({ds:'0',dv:'0',minutes:'5'})}>Solo tempo</button>
      </div>
      {output.error?<p role="alert">{output.error}</p>:<Contributions r={output.result}/>}
      <p>Stima locale con greche e base ES–SPX costanti. Un punto IV equivale al passaggio dal 18% al 19%. Il segno indica la variazione teorica della copertura. Gli ordini effettivi restano ignoti.</p>
    </>}
    <details><summary>Unità, segni e validità del file</summary>
      <p>Usa il modello JSON per una sola scadenza, con almeno tre strike diversi. Specifica la fonte, le date ISO con fuso, l’ultima negoziazione, lo spot SPX e la base ES meno SPX. Il dato deve essere disponibile al cutoff e avere al massimo cinque minuti. Per la sola ladder vale l’ora di pubblicazione.</p>
      <p>Per ciascuno strike indica la variazione del delta dealer in equivalenti ES per punto SPX (gamma), punto IV (vanna) e minuto trascorso (charm). Copertura incrementale = −Γ × ΔSPX − Vanna × ΔIV − Charm × minuti. Un equivalente ES vale 50 USD per punto indice.</p>
    </details>
  </Panel>;
}
