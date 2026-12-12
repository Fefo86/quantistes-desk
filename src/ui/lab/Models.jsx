import { useState, useEffect, useMemo } from 'react';
import { Comparison, Stats, Panel, Table, Notes, Field, num, pct, save } from './Common';
import { matchedComparison, flowAlignment } from './marginals.mjs';
import { Payoff } from './Payoff';
import { Lines } from './Charts';
import report from './benchmark.json';

const defaults={source:'historical',date:'2026-11-19',distance:0.5,n:2048,steps:75,seed:42,
  rho:-.65,volvol:.45,kappa:2,hurst:.1,eta:1.4,fit:false,allowSettlement:false};

async function prepare(cfg,onDates){
  const bridge=window.QLBridge;
  await bridge.ready();
  onDates(bridge.dates());
  const s=cfg.source==='desk'?bridge.snapshot({allowSettlement:cfg.allowSettlement}):await bridge.historical(cfg.date);
  const {spot,forward,sigma,T,asof,source,target,discount,expiry,smile,warnings}=s;
  const barrier=Number(cfg.distance)/100;
  const params={spot,forward,sigma,T,theta:sigma*sigma};
  for(const key of ['n','steps','seed','rho','kappa','volvol','hurst','eta'])params[key]=Number(cfg[key]);
  const q=s.q?{terminal:Float64Array.from({length:2048},(_,i)=>s.q.quantile((i+.5)/2048)/spot-1),
    exact:s.q.survival(spot*(1+barrier))}:null;
  const width=Math.min(.95,Math.max(.0005,3.2*sigma*Math.sqrt(T)));
  const x=Array.from({length:161},(_,i)=>(i-80)*width/80);
  const curve=s.q?{x,q:x.map(v=>s.q.survival(spot*(1+v)))}:null;
  const p=s.p;
  const meta={asof,source,target,discount,expiry,spot,forward,sigma,T,warnings,referenceOnly:s.referenceOnly,context:s.context,curve,quotes:s.quotes,demo:s.demo,
    p:p&&{kind:p.kind,ess:p.ess,trainedThrough:p.trainedThrough},q:!!q};
  return {type:'models',params,barrier,market:{q,p,smile},meta,fit:cfg.fit,rv:bridge.rv(asof)};
}

export function Benchmark(){
  const [reference,setReference]=useState('P09');
  const metrics={closeUp:'Chiusura > 0',closePlus50bp:'Chiusura > +0,50%',touchPlus50bp:'Tocco +0,50%',touchMinus50bp:'Tocco −0,50%',crpsBp:'CRPS · pb'};
  return <Panel title="SPX · distribuzioni e tocchi dalle 09:45 ET" kicker="OOS">
    <p>{report.count} sedute comuni dal {report.first} al {report.last} · 09:45–16:00 ET · passo {report.stepMinutes} min · {num(report.n,0)} scenari per modello e seduta.</p>
    <Table caption="Risultati storici" cols={['Evento','P oraria','P09','Black','Heston','Rough']}
      rows={Object.entries(metrics).map(([m,name])=>[name,...['P_TIME','P09','black','heston','rough'].map(k=>num(report.metrics[m][k].score,m==='crpsBp'?3:5))])}/>
    <p>Brier per gli eventi e CRPS in punti base per la distribuzione. Valori più bassi indicano errori minori. I parametri sono fissi, con IV ATM e forward di ogni seduta. La tabella rimane invariata quando modifichi la simulazione.</p>
    <div className="ql-uncertainty">
      <label>Confronto con <select value={reference} onChange={e=>setReference(e.target.value)}>
        <option value="P09">P09 · archivio opzioni</option><option value="Black">Black · IV costante</option>
      </select></label>
      <Table caption="Differenze di errore" cols={['Evento','Heston · Δ [IC 95%]','Rough · Δ [IC 95%]']}
        rows={Object.entries(metrics).map(([m,name])=>[name,...['heston','rough'].map(k=>{
          const x=report.metrics[m]['vs'+reference][k];
          return num(x.delta,5)+' ['+num(x.lo,5)+' … '+num(x.hi,5)+']';
        })])}/>
      <p>In {report.diagnostics.feller} sedute la varianza di Heston può toccare zero. In {report.diagnostics.hestonForward3SE} casi la media simulata si è discostata dal forward oltre tre errori standard. In {report.diagnostics.hestonCall3SE} caso lo stesso vale per il confronto tra call ATM simulata e prezzo di Fourier.</p>
      <p>Δ = errore del modello meno errore del riferimento. Se l’intervallo comprende zero, il campione non distingue chiaramente le prestazioni. Intervalli HAC a 5 ritardi, senza correzione per confronti multipli.</p>
      <p>Parametri del test · ρ −0,65 · κ 2 · θ = IV ATM² · ξ 0,45 · H 0,10 · η 1,4. P oraria usa tutte le sedute passate disponibili. P09 pesa lo storico alle 09:45 con i dati delle opzioni.</p>
      <button onClick={()=>save('SPX-verifica-storica.json',report)}>Esporta verifica</button>
    </div>
  </Panel>;
}

function Diagnostics({result,useH}){
  const {fit,h,r,hurst,issue}=result;
  const s=h.stats, hp=h.params;
  return <Panel title="Calibrazione e controlli numerici" kicker="IV">
    <Stats items={[
      ['IV Heston iniziale',pct(hp.sigma,2),'ρ '+num(hp.rho,3)+' · ξ '+num(hp.volvol,3)],
      ['RMSE smile',pct(fit?.rmse,3),fit?'Prima del fit '+pct(fit.initialRmse,3):'Parametri manuali'],
      ['H storico',num(hurst?.hurst,3),hurst?hurst.n+' sedute · R² '+num(hurst.r2,3):'RV insufficiente'],
      ['H simulato',num(r.params.hurst,3),'η '+num(r.params.eta,2)]
    ]}/>
    {fit && <Lines label="Volatilità implicita per strike" x={fit.points.map(p=>p.strike)} yFormat={v=>pct(v,2)}
      series={[{label:'IV di riferimento',values:fit.points.map(p=>p.iv)},{label:'Heston',values:fit.points.map(p=>p.modelIv)}]}/>}
    <Table caption="Controlli di simulazione" cols={['Simulazione','Media − forward','Errore standard','Call ATM · MC','Errore standard call','Fourier · Lewis','FFT']}
      rows={[['Heston',s],['Rough',r.stats]].map(([label,v])=>[label,num(v.forwardError,4),num(v.forwardSE,4),num(v.atmCall,4),num(v.atmSE,4),num(v.referenceCall,4),num(v.fft,4)])}/>
    <p>Call in punti non scontati, con strike pari al forward. Il fit opzionale usa una sola scadenza e tiene fissi κ e θ. H deriva dalla varianza realizzata a 5 minuti nelle sedute precedenti.</p>
    {issue && <p>{issue}</p>}
    {hurst && hurst.hurst>=.01 && hurst.hurst<=.5 && <button onClick={()=>useH(hurst.hurst)}>Usa H storico e ricalcola</button>}
  </Panel>;
}

export function Models({analysis,setAnalysis,busy,submit,setError,tool,navigate,invalidateModels,flowResult,request,setRequest}){
  const calibration=tool==='skewfit';
  const [cfg,configure]=useState(defaults),[dates,setDates]=useState([]);
  const run=options=>{
    setAnalysis(null);
    submit('Calcolo Q, P e scenari di volatilità…',()=>prepare(options,setDates),
      (result,{meta})=>setAnalysis({...result,meta}),'models');
  };
  useEffect(()=>{
    const desk=window.Desk?.state;
    if(!request && desk?.parsed?.rows?.length){
      const next={...defaults,source:'desk'};configure(next);
      if(desk.result&&!desk.busy&&!desk.stale)run(next);
      else window.QLBridge.ready().then(()=>setDates(window.QLBridge.dates())).catch(e=>setError(e.message));
    }else if(!request)run(defaults);
    const invalidate=()=>{
      invalidateModels();setError('');
      setAnalysis(null);configure(c=>({...c,source:'desk',allowSettlement:false}));
    };
    document.getElementById('csvFile')?.addEventListener('change',invalidate);
    document.getElementById('calculate')?.addEventListener('click',invalidate);
    return ()=>{
      document.getElementById('csvFile')?.removeEventListener('change',invalidate);
      document.getElementById('calculate')?.removeEventListener('click',invalidate);
    };
  },[]);
  // The native desk disables its audit on edits, including programmatic
  // changes to the fixing, settlement and fit. Retire only derived snapshots.
  useEffect(()=>{
    if(cfg.source!=='desk'||!analysis)return;
    const state=window.Desk?.state;
    const audit=document.getElementById('downloadAudit');
    const sync=()=>{
      if(!state?.result || state.stale || state.busy){
        invalidateModels();setAnalysis(null);
      }
    };
    sync();
    if(!audit)return;
    const observer=new MutationObserver(sync);
    observer.observe(audit,{attributes:true,attributeFilter:['disabled']});
    return ()=>observer.disconnect();
  },[analysis,cfg.source]);
  useEffect(()=>{
    if(!request||tool!=='distributions')return;
    setRequest(null);
    const next={...cfg,date:request.current.date,source:'historical',allowSettlement:false,distance:+(request.barrier*100).toFixed(9)};
    configure(next);run(next);
  },[request,tool]);
  const data=useMemo(()=>matchedComparison(analysis,flowResult),[analysis,flowResult]);
  const mismatch=flowAlignment(analysis,flowResult);
  const value=key=>data?.rows.find(r=>r.key===key)?.close;
  const gap=(a,b)=>a==null||b==null?'—':(a>b?'+':'')+num((a-b)*100,2)+' pp';
  const change=(key,value)=>{configure({...cfg,[key]:value});setAnalysis(null);setError('')};
  const field=(k,label,min,max,step)=><Field {...{label,min,max,step}} value={cfg[k]} onChange={v=>change(k,v)}/>;
  const s=analysis?.meta;

  return <>
    <form onSubmit={e=>{e.preventDefault();run(cfg)}}>
      <fieldset disabled={!!busy}>
        <div className="ql-inputs">
          <label>Sorgente<select value={cfg.source} onChange={e=>change('source',e.target.value)}>
            <option value="historical">Archivio SPXW · 09:45</option><option value="desk">Data Hub · chain calcolata</option>
          </select></label>
          {cfg.source==='historical' && <label>Seduta ET<select value={cfg.date} onChange={e=>change('date',e.target.value)}>
            {(dates.length?[...dates].reverse():[cfg.date]).map(d=><option key={d}>{d}</option>)}
          </select></label>}
          {field('distance','Livello da spot (%)',-90,100)}
          <label>Percorsi<select value={cfg.n} onChange={e=>change('n',e.target.value)}>
            {[512,1024,2048,4096,8192].map(n=><option key={n}>{n}</option>)}
          </select></label>
          {field('steps','Passi',4,180,1)}
          <button className="ql-primary" type="submit">{calibration?'Calcola smile':'Simula'}</button>
          <button type="button" onClick={()=>calibration?navigate('path','distributions'):navigate('market','skewfit')}>{calibration?'Distribuzioni Q/P →':'Skew e parametri →'}</button>
        </div>
        {cfg.source==='desk' && <label className="ql-check"><input type="checkbox" checked={cfg.allowSettlement}
          onChange={e=>change('allowSettlement',e.target.checked)}/>Se lo spot manca o è fuori finestra, usa il riferimento del Data Hub per uno scenario senza P</label>}
        {calibration && <>
          <div className="ql-inputs">
            {field('rho','ρ · correlazione',-.98,.98)}
            {field('kappa','κ · ritorno alla media',.01,30)}
            {field('volvol','ξ · vol. della varianza',0,4)}
            {field('hurst','H · Rough',.01,.5)}
            {field('eta','η · Rough',0,3)}
            {field('seed','Seme',0,4294967295,1)}
          </div>
          <label className="ql-check"><input type="checkbox" checked={cfg.fit} onChange={e=>change('fit',e.target.checked)}/>Calibra Heston sullo smile della scadenza · ottimizza IV iniziale, ρ e ξ</label>
        </>}
      </fieldset>
    </form>
    {s && <>
      <div className="ql-row"><strong>{s.source} · {s.asof.replace('T',' ')} → {s.target.replace('T',' ')} ET</strong>
        <button onClick={()=>save('SPX-scenari-'+s.expiry+'.json',{...analysis,comparison:data})}>Esporta scenari</button>
      </div>
      {!calibration && <>
      <Stats items={[[s.referenceOnly?'Riferimento scenario':'SPX',num(s.spot),s.referenceOnly?'Data Hub · P sospesa':'Spot'],['Forward',num(s.forward),'A scadenza'],['IV ATM',pct(s.sigma,2),s.q?'Q · CVI verificato':'Q sospesa'],
        ['P · campione effettivo',num(s.p?.ess,1),s.p?'Fino al '+s.p.trainedThrough:'Non allineata']]}/>
      <div className="qt-condition">
        <strong>Chiusura &gt; {num(s.spot*(1+data.barrier))}</strong>
        <span>Q <b>{pct(value('q'),2)}</b></span>
        <span>P <b>{pct(value('p'),2)}</b></span>
        <span>P − Q <b>{gap(value('p'),value('q'))}</b></span>
        {data.conditioning && <>
          <span>P flussi <b>{pct(value('flow'),2)}</b></span>
          <span>Flussi − Q <b>{gap(value('flow'),value('q'))}</b></span>
          <span>Flussi − base CSV <b>{gap(value('flow'),data.baseline?.close)}</b></span>
        </>}
        <button onClick={()=>navigate('dealer','flow-paths')}>{data.conditioning?'PFLOW · verifica':flowResult?'PFLOW · '+mismatch:'＋ Importa flussi'} →</button>
      </div>
      {data.conditioning && <p>{data.conditioning.stale?'Flussi storici':'Flussi al cutoff'} · {num(data.conditioning.ess,1)} analoghi effettivi. Per isolare l’effetto dei flussi, confronta con la base sulle stesse sedute del CSV. {data.conditioning.format==='close'&&'Il CSV misura i tocchi sulle sole chiusure di barra.'}</p>}
      <Comparison data={data} spot={s.spot} start={s.asof} end={s.target}/>
      <p>{s.q && "Q usa 2.048 quantili per il grafico e la distribuzione CVI per la probabilità di chiusura. "}{s.p && "P usa le traiettorie storiche disponibili al cutoff. "} Heston e Rough sono scenari di pricing con ipotesi distinte sulla volatilità. La banda centrale vale per ogni istante separatamente.</p>
      </>}
      <Notes items={[...s.warnings,...analysis.warnings]}/>
      {!calibration && <Payoff data={data} meta={s}/>}
      {!calibration && s.context && (s.context.dealer||s.context.allocators.length>0) && <details>
        <summary>Posizionamento contemporaneo dal Data Hub</summary>
        <p>Le greche aggregate e i flussi pubblicati restano separati dalle quantità per contratto e dalle stime storiche giornaliere.</p>
        {s.context.dealer && <Table caption="Ladder" cols={['Strike','Gamma','Vanna','Charm']}
          rows={s.context.dealer.rows.map(r=>[num(r.strike),num(r.gamma,4),num(r.vanna,4),num(r.charm,4)])}/>}
        {s.context.allocators.length>0 && <Table caption="Flussi verificati" cols={['Fondo','Mercato','Fonte','Orizzonte','USD']}
          rows={s.context.allocators.map(r=>[r.group==='cta'?'CTA':'Vol control',r.scope,String(r.provider||'—'),String(r.horizon||r.term||'—'),num(r.value)])}/>}
      </details>}
      {calibration && <Diagnostics result={analysis} useH={h=>{const next={...cfg,hurst:+h.toFixed(5)};configure(next);run(next)}}/>}
    </>}
    {!s&&!busy && <div className="ql-row"><span>Seleziona una seduta in archivio o calcola i livelli della chain nel Data Hub. Ricalcola dopo ogni modifica.</span>
      {cfg.source==='desk'&&<button type="button" onClick={()=>window.Quantistes15?.settings()}>Apri Data Hub →</button>}</div>}

  </>;
}
