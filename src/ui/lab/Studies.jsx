import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Models, Benchmark } from './Models';
import { HedgeLab } from './HedgeLab';
import { DynamicValidation } from './DynamicValidation';
import { EsValidation } from './EsValidation';
import { PricingReplay } from './PricingReplay';
import { TermMonitor } from './TermMonitor';
import { DealerStress } from './DealerStress';
import { RealizedNow,RealizedStudy } from './Realized';
import { FlowLab } from './FlowLab';

const targets = {
  'dynamic-p':'path','regime':'market','skewfit':'market', 'distributions':'path', 'history':'path',
  'flow-hedge':'dealer', 'flow-paths':'dealer', 'signed':'dealer', 'surface':'market'
};

// One shared state, mounted directly below the existing toolbar. Moving the
// portal retains user-supplied books, flow data and parameters without a modal.
export function Studies({view,navigate}){
  const [host,setHost]=useState(null);
  const [flowResult,setFlowResult]=useState(null);
  const [request,setRequest]=useState(null);
  const [analysis,setAnalysis]=useState(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const [started,start]=useState(false);
  const ticket=useRef(0), worker=useRef(null);
  const owner=useRef(''), kind=useRef('');
  const tool=targets[view.tool]===view.stage ? view.tool : '';
  function cancel(){
    ticket.current++;
    kind.current='';
    worker.current?.terminate();
    worker.current=null;
    setBusy('');
  }
  async function submit(message,prepare,apply,job=''){
    cancel();
    kind.current=job;
    const id=ticket.current;
    setError('');setBusy(message);
    try{
      const data=await prepare();
      if(id!==ticket.current)return;
      const task=new Worker(document.getElementById('ql-bridge').dataset.worker);
      worker.current=task;
      const result=await new Promise((resolve,reject)=>{
        task.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);
        task.onerror=()=>reject(Error('Modulo di calcolo indisponibile. Aggiorna la pagina.'));
        task.postMessage(data);
      });
      if(id===ticket.current)apply(result,data);
    }catch(e){if(id===ticket.current)setError(e.message)}
    finally{if(id===ticket.current)cancel()}
  }
  useEffect(()=>{
    const node=document.createElement('div');
    node.className='qt-study';
    setHost(node);
    return ()=>{node.remove();worker.current?.terminate();ticket.current++};
  },[]);
  useEffect(()=>{
    if(!host)return;
    if(owner.current!==tool){
      const shared=kind.current==='models' && ['skewfit','distributions','flow-hedge'].includes(tool);
      if(!shared)cancel();
      setError('');owner.current=tool;
    }
    if(!tool){host.remove();return}
    const toolbar=document.getElementById('q25-toolbar-'+view.stage);
    if(!toolbar)return;
    host.dataset.study=tool;
    if(tool==='regime'){
      // Reuse the native panel position even when Quant360 moves between views.
      const card=document.getElementById('deskRegimeTable')?.closest('.qt360-card');
      if(!card){host.remove();return}
      card.after(host);
    }else toolbar.after(host);
    if(['distributions','flow-hedge','skewfit'].includes(tool))start(true);
  },[tool,host,view.stage]);
  if(!host)return null;
  const openDistribution=()=>{
    setRequest(flowResult);
    navigate('path','distributions');
  };
  const props={submit,busy,flowResult,setFlowResult,request,setRequest,openDistribution,invalidateModels:()=>{if(kind.current==='models'||kind.current==='hedge')cancel()},analysis,setAnalysis,setError,navigate,tool};
  return createPortal(<>
    {busy && <div className="ql-progress" role="status">{busy}<button onClick={cancel}>Annulla</button></div>}
    {error && <div className="ql-error" role="alert">{error}</div>}
    {started && <div hidden={!['distributions','skewfit'].includes(tool)}><Models {...props}/></div>}
    <div hidden={tool!=='flow-hedge'}><HedgeLab {...props} showModels={()=>navigate('path','distributions')}/></div>
    <div hidden={tool!=='flow-paths'}><FlowLab {...props}/></div>
    {tool==='history' && <><PricingReplay/><DynamicValidation/><RealizedStudy/><Benchmark/></>}
    {tool==='dynamic-p' && <RealizedNow navigate={navigate}/>}
    {tool==='signed' && <DealerStress/>}
    {tool==='surface' && <TermMonitor/>}
    {tool==='regime' && <EsValidation/>}
  </>,host);
}
