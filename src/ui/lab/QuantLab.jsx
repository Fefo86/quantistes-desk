import { useState, useRef, useEffect } from 'react';
import { Models } from './Models';
import { HedgeLab } from './HedgeLab';
import { FlowLab } from './FlowLab';

const screens=['Distribuzioni','Deep Hedging','P con flussi'];

export function QuantLab({active,onClose}){
  const dialog=useRef(null), ticket=useRef(0), worker=useRef(null);
  const [tab,setTab]=useState(0),[analysis,setAnalysis]=useState(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  function cancel(){
    ticket.current++;
    worker.current?.terminate();
    worker.current=null;
    setBusy('');
  }
  async function submit(message,prepare,apply){
    cancel();
    const id=ticket.current;
    setError('');setBusy(message);
    try{
      const data=await prepare();
      if(id!==ticket.current)return;
      const task=new Worker(document.getElementById('ql-bridge').dataset.worker);
      worker.current=task;
      const result=await new Promise((resolve,reject)=>{
        task.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);
        task.onerror=()=>reject(Error('Il modulo di calcolo non è disponibile. Aggiorna la pagina.'));
        task.postMessage(data);
      });
      if(id===ticket.current)apply(result,data);
    }catch(e){if(id===ticket.current)setError(e.message)}
    finally{if(id===ticket.current)cancel()}
  }
  useEffect(()=>{
    const dialogEl=dialog.current;
    if(active && !dialogEl.open)dialogEl.showModal();
    if(!active)dialogEl.close();
  },[active]);
  useEffect(()=>{
    const handler=e=>{
      if(!dialog.current?.open)return;
      if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();dialog.current.close();}
      if(e.altKey || ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'))e.stopImmediatePropagation();
    };
    window.addEventListener('keydown',handler,true);
    return ()=>{window.removeEventListener('keydown',handler,true);worker.current?.terminate();ticket.current++;};
  },[]);
  const props={submit,busy,analysis,setAnalysis,setError};
  return <dialog id="quant-lab" ref={dialog} onClose={()=>{cancel();onClose();}} aria-labelledby="ql-title">
    <header className="ql-nav">
      <div className="ql-title"><strong id="ql-title">QUANT LAB</strong><small>SPX / SPXW</small></div>
      <nav aria-label="Analisi Quant Lab">{screens.map((name,i)=><button type="button" aria-pressed={tab===i}
        disabled={!!busy && i!==tab} key={name}
        onClick={()=>{setTab(i);setError('');dialog.current.scrollTop=0;}}>
        <span>0{i+1}</span> {name}</button>)}</nav>
      <button type="button" aria-label="Chiudi Quant Lab" className="ql-close" onClick={()=>dialog.current.close()}>×</button>
    </header>
    <div className="ql-content">
      {busy && <div className="ql-progress" role="status">{busy}<button onClick={cancel}>Annulla</button></div>}
      {error && <div className="ql-error" role="alert">{error}</div>}
      <div hidden={tab!==0}><Models {...props}/></div>
      <div hidden={tab!==1}><HedgeLab {...props} showModels={()=>setTab(0)}/></div>
      <div hidden={tab!==2}><FlowLab {...props}/></div>
    </div>
  </dialog>;
}
