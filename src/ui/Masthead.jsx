import { useState, useRef, useEffect } from 'react';
import { savedTools, remember } from './shortcuts';
import {functions} from './tools';
import { Icon, Mark } from './Icon';
import { CommandLine } from './CommandLine';
import { Navigation } from './Navigation';

export function Masthead({ view, section, navigate, csrf }) {
  const tool=functions[view.tool];
  const [stars,setStars]=useState([]),[recents,setRecents]=useState([]);
  const openIndex=useRef(null);
  const favorite=stars.includes(view.tool);
  useEffect(()=>{
    setStars(savedTools('stars'));
    setRecents(savedTools('recent'));
  },[]);
  useEffect(()=>{
    if(!view.ready||!tool)return;
    const t=setTimeout(()=>{
      const latest=[view.tool,...savedTools('recent').filter(t=>t!==view.tool)].slice(0,5);
      setRecents(latest);remember('recent',latest);
    },350);
    return ()=>clearTimeout(t);
  },[view.ready,view.tool]);
  function pin(){
    const next=favorite?stars.filter(t=>t!==view.tool):[view.tool,...stars];
    remember('stars',next);setStars(next);
  }
  function importThetaCsv() {
    const input = document.getElementById('csvFile');
    if (!input) return;
    window.Quantistes15?.settings();
    input.scrollIntoView({ block: 'center' });
    input.click();
  }
  return <>
    <header className="qx-console">
      <div className="qx-titlebar">
        <div className="qx-brand"><span className="qx-mark"><Mark/></span><b>Quantistes</b></div>
        <CommandLine ready={view.ready} navigate={navigate} currentTool={view.tool} stars={stars} recents={recents} openIndex={openIndex}/>
        <div className="qx-actions">
          <span className="qx-clock" title="Ora di New York"><span>NY</span> <time>{view.clock.replace(/^NEW YORK\s*·\s*/i,'') || '––:––'}</time></span>
          <button type="button" disabled={!view.ready || view.replayBusy} onClick={() => document.getElementById('q13Demo')?.click()} aria-label="Replay storico"><Icon name="replay" size={15}/><span>{view.replayBusy ? 'Caricamento…' : 'Replay'}</span></button>
          <button className="qx-session" type="button" disabled={!view.ready} onClick={() => window.Quantistes15?.settings()} aria-label="Dati e parametri"><Icon name="sliders" size={15}/><span>Parametri</span></button>
          {csrf && <form action="/auth/logout" method="post"><input type="hidden" name="csrf" value={csrf}/><button type="submit" aria-label="Esci dal desk"><Icon name="exit" size={15}/><span>Esci</span></button></form>}
        </div>
      </div>
      <div className="qx-command-row">
        <Navigation ready={view.ready} active={view.stage} navigate={navigate}/>
        <button className="qx-import-csv" type="button" disabled={!view.ready} onClick={importThetaCsv}
          title="Importa CSV ThetaData" aria-label="Importa CSV ThetaData">
          <Icon name="upload" size={15}/><span><span className="qx-import-verb">Importa </span>CSV ThetaData</span>
        </button>
        <details className="qx-feeds"><summary><i aria-hidden="true"/>Dati locali</summary>
          <div className="qx-feeds-pop"><strong>Sorgenti dati</strong>
            <dl><div><dt>Importazione CSV ThetaData</dt><dd className="qx-import-active">Attiva</dd></div>
              {['API SineMath / ThetaData','API bridge ES / VIX','API OptionsDepth'].map(name => <div key={name}><dt>{name}</dt><dd>Disattivata</dd></div>)}
            </dl>
          </div>
        </details>
      </div>
    </header>
    <div className="qx-viewhead" id="desk-intestazione" tabIndex="-1">
      <div className="qx-heading"><span className="qx-function-code">{tool?.[0]||section.code}</span><h1 id="desk-page-title">{tool?.[1]||section.title}</h1>
        {view.ready&&tool&&<div className="qx-shortcuts">
          <button type="button" aria-label="Preferito" aria-pressed={favorite} onClick={pin} title={favorite?'Rimuovi dai preferiti':'Aggiungi ai preferiti di Ctrl K'}>{favorite?'★':'☆'}</button>
          <button type="button" title="Vai a una sezione di questa schermata" onClick={()=>openIndex.current?.()}>Indice ↓</button>
        </div>}
        {view.stage!=='score' && <span className="qx-context">{section.context}</span>}</div>
      {view.tape.length > 0 && <dl className="qx-tape" aria-label="Riferimenti di mercato">{view.tape.map(row =>
        <div key={row.label}><dt>{row.label}</dt><dd>{row.value} <time>{row.time}</time></dd></div>)}</dl>}
    </div>
    {!view.ready && <div className="qx-load" role="status">Caricamento del desk…</div>}
  </>;
}
