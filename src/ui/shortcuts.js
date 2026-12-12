import {functions} from './tools';

const defaults=['distributions','flow-paths','signed','skewfit','surface','history'];
export function savedTools(key){
  try{
    const list=JSON.parse(localStorage.getItem('quantistes:tools:'+key)||'[]');
    return Array.isArray(list)?[...new Set(list)].filter(id=>typeof id==='string' && Object.hasOwn(functions,id)):[];
  }catch{return []}
}
export function remember(key,list){
  // Persist tool names only. Uploaded data, holdings and prices stay out of preferences.
  try{localStorage.setItem('quantistes:tools:'+key,JSON.stringify(list))}catch{}
}

export function shortcuts(current,stars,recents){
  const catalog=window.QuantistesFlatDesk?.catalog()||[];
  const byID=new Map(catalog.map(t=>[t.id,t.stage]));
  const rows=[];
  const seen=new Set();
  for(const [ids,group] of [[stars,'★ Preferiti'],[recents,'Recenti'],[defaults,'Accesso rapido']]){
    for(const id of ids){
      if(seen.has(id)||id===current||!byID.has(id)||!Object.hasOwn(functions,id))continue;
      const [code,label]=functions[id];
      rows.push({code,label,group,stage:byID.get(id),tool:id});
      seen.add(id);
    }
  }
  return rows;
}

// Build this on demand. Several panels and chart titles are generated only
// once a CSV is available, and some underlying widgets are moved between tabs.
export function screenIndex(){
  const panel=document.querySelector('#q13App .q13-view.on');
  if(!panel)return [];
  const rows=[],seen=new Set();
  const selectors='h2,h3,h4,.qp-card-title>b,.dx-card-title>b,.flow-card-head>b,.oa-section-head>b,.qt360-card>header>b,.da-head>b,.desk-kicker,.cardhead>.title,.q13-ph>b,.ir-head>b,.qt-guide-chapter>header strong';
  for(const el of panel.querySelectorAll(selectors)){
    if(!el.getClientRects().length||el.closest('dialog,aside,[hidden],.modebar')||getComputedStyle(el).visibility!=='visible')continue;
    const label=el.innerText.trim().replace(/\s+/g,' ');
    if(label.length<3||label.length>160||seen.has(label))continue;
    seen.add(label);
    rows.push({el,label,code:'#'+String(rows.length+1).padStart(2,'0'),group:'Nella vista'});
  }
  return rows;
}
export function jumpHeading(el){
  if(!el?.isConnected)return;
  if(!el.hasAttribute('tabindex')){
    el.setAttribute('tabindex','-1');
    el.addEventListener('blur',()=>el.removeAttribute('tabindex'),{once:true});
  }
  el.focus({preventScroll:true});
  const header=document.querySelector('.qx-console');
  const offset=header&&getComputedStyle(header).position==='fixed'?header.offsetHeight:0;
  window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-offset-18,behavior:'instant'});
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    el.animate?.([{color:'#ffad2e',backgroundColor:'#533817'},{backgroundColor:'transparent'}],{duration:900});
}
