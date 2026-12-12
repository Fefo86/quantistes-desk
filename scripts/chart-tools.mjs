/**
 * Extend the one native chart inspector. The inspector still owns PNG export,
 * enlargement and zoom. This layer never samples pixels to invent values.
 */
export function installChartTools() {
  const d=document, bar=d.getElementById('deskChartActions'), modal=d.getElementById('deskChartModal');
  if(!bar || !modal || bar.querySelector('[data-qt-read]')) return () => {};
  const controller=new AbortController(), {signal}=controller;
  const listen=(el,name,fn,opts={})=>el.addEventListener(name,fn,{...opts,signal});
  const read=d.createElement('button');
  read.dataset.qtRead='';
  read.type='button';
  read.textContent='MIRA';
  read.setAttribute('aria-keyshortcuts','M');
  read.title='Attiva o disattiva la mira di lettura (M)';
  bar.append(read);
  const lens=d.createElement('div'), label=d.createElement('span');
  lens.className='qt-chart-lens';
  lens.setAttribute('aria-hidden','true');
  lens.append(label);
  const active=new WeakSet();
  const number=new Intl.NumberFormat('it-IT',{maximumFractionDigits:5});
  const level=new Intl.NumberFormat('it-IT',{maximumFractionDigits:2});
  const overlay='.qp-overlay,.dx-overlay,.op-overlay';
  const skip='.qt-study,.modebar,.q13-mark,button,a,svg svg,input,[contenteditable=true]';
  let current=null,frame=0,point=null;
  function clear(){
    cancelAnimationFrame(frame);
    current?.removeAttribute('data-qt-mira');
    lens.remove();point=null;
  }
  function chartFor(el){
    if (!el?.closest||el.closest(skip))return null;
    let chart=el.closest('.js-plotly-plot')||el.closest('canvas,svg[viewBox],svg[role=img]');
    if(chart?.matches(overlay))chart=chart.parentElement.querySelector('canvas:not('+overlay+')');
    if(!chart?.closest('.q13-view.on,#q15Settings.open,.view.active'))return null;
    const rect=chart.getBoundingClientRect();
    if(rect.width<180||rect.height<92)return null;
    // Uninitialized canvases still have an intrinsic default width of 300.
    if(chart.matches('canvas')&&chart.width===300&&!chart.style.width&&rect.width>420)return null;
    return chart;
  }
  function select(e){
    const target=e.target;
    if(target.closest?.('#deskChartActions,#deskChartModal'))return;
    const chart=chartFor(target);
    if(chart!==current)clear();
    current=chart;
    if(!chart){
      if(target.closest?.('.qt-study,svg,canvas,.modebar'))bar.hidden=true;
      return;
    }
    const plot=chart.matches('.js-plotly-plot');
    // Keep the existing ES hover card, axis controls and arrow navigation.
    read.hidden=chart.matches('#deskOutcomeChart,#q13FanSvg,#vc9Chart,.rf-plot,.uf-scope')||
      (plot&&!chart._fullLayout?.xaxis);
    read.setAttribute('aria-pressed',String(active.has(chart)));
    if(chart.matches('#deskOutcomeChart'))return;
    bar.removeAttribute('data-axis-row');
    const r=chart.getBoundingClientRect(),width=bar.offsetWidth,height=bar.offsetHeight;
    const controls=plot&&chart.querySelector('.modebar')?.getBoundingClientRect();
    // Stay beside the native Plotly tools, moving to another row on narrow charts.
    const inset=controls?.width?controls.width+20:6;
    const wrap=r.width<width+inset+6;
    const ceiling=(d.querySelector('.qx-console')?.getBoundingClientRect().bottom||0)+4;
    const y=Math.max(ceiling,r.top+6+(wrap&&controls?.height?controls.height+6:0));
    if(y+height>r.bottom || y>innerHeight-height){bar.hidden=true;return;}
    bar.style.top=Math.round(y)+'px';
    bar.style.left=Math.max(2,Math.min(innerWidth-width-4,r.right-width-(wrap?6:inset)))+'px';
  }
  function describe(axis,pixel){
    const v=axis.p2d(pixel);
    if(axis.type==='date')return String(v).slice(0,19);
    if(typeof v!=='number')return String(v??'').slice(0,40);
    if(!Number.isFinite(v))return '';
    const percent=axis.tickformat?.endsWith('%');
    const value=percent?v*100:v;
    return (axis.tickprefix||'')+(Math.abs(value)>=10?level:number).format(value)+(percent?'%':'')+(axis.ticksuffix||'');
  }
  function render(){
    frame=0;
    if(!point||!current?.isConnected||!active.has(current)||modal.open)return clear();
    const r=current.getBoundingClientRect(), layout=current._fullLayout;
    let x=point.x-r.left,y=point.y-r.top,left=r.left,top=r.top,w=r.width,h=r.height,text='';
    if(layout?.xaxis&&layout?.yaxis){
      const X=layout.xaxis,Y=layout.yaxis;
      left+=X._offset;top+=Y._offset;w=X._length;h=Y._length;
      x-=X._offset;y-=Y._offset;
      if(x>=0&&x<=w&&y>=0&&y<=h){
        text='MIRA   X '+describe(X,x)+'   ·   Y '+describe(Y,y);
        const y2=layout.yaxis2;
        if(y2?.overlaying==='y')text+='   ·   Y2 '+describe(y2,y);
      }
    }
    const own=current.parentElement.querySelector(overlay);
    if(own){
      const row=current.parentElement.nextElementSibling;
      if(row?.id?.endsWith('Read')){
        const values=row.textContent.trim().replace(/\s+/g,' ').split(' · ');
        text=values.slice(0,8).join(w>=480&&h>=300?'\n':' · ');
      }
    }
    if(x<0||x>w||y<0||y>h)return clear();
    if(layout&&!current.hasAttribute('data-qt-mira'))current.setAttribute('data-qt-mira','');
    // Existing overlay renderers own the hairlines. Only bring their
    // measurements closer to the pointer, never overlay another pair.
    lens.dataset.guides=own?'off':'on';
    Object.assign(lens.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
    lens.style.setProperty('--probe-x',Math.round(x)+'px');
    lens.style.setProperty('--probe-y',Math.round(y)+'px');
    label.textContent=text;
    label.style.left=x>w/2?'6px':'auto';label.style.right=x>w/2?'auto':'6px';
    label.style.top=y>h/2?'9px':'auto';label.style.bottom=y>h/2?'auto':'9px';
    if(!lens.isConnected)d.body.append(lens);
  }
  function toggle(){
    if(!current||read.hidden)return;
    if(active.has(current)){active.delete(current);clear();}
    else active.add(current);
    read.setAttribute('aria-pressed',String(active.has(current)));
  }
  // Focus/export the painted base, rather than a transparent cursor layer.
  // The legacy inspector listens for focusin and resolves its own chart target.
  function pointInspector(){
    if(current?.isConnected&&current.matches('canvas')&&current.parentElement.querySelector(overlay)){
      current.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
    }
  }
  listen(read,'click',toggle);
  listen(bar,'click',e=>{if(e.target.closest('[data-inspect]')){pointInspector();clear();}},{capture:true});
  listen(d,'pointerover',select);
  listen(d,'focusin',select);
  listen(d,'pointermove',e=>{
    if(!current||modal.open||e.target.closest?.('#deskChartActions'))return;
    // Native scrolling dismisses the toolbar even if the pointer stays
    // within the same chart. Reposition it on the next deliberate move.
    if(bar.hidden&&chartFor(e.target)===current){
      current.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
    }
    if(!active.has(current))return;
    point={x:e.clientX,y:e.clientY};
    if(!frame)frame=requestAnimationFrame(render);
  },{passive:true});
  listen(d,'pointerout',e=>{if(current?.contains(e.target)&&!current.contains(e.relatedTarget))clear();});
  listen(d,'keydown',e=>{
    if(modal.open||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
    const chart=chartFor(e.target);
    if(e.key.toLowerCase()==='f'&&!chart&&e.target.matches?.('canvas,svg[viewBox],.js-plotly-plot')){
      e.stopImmediatePropagation();return;
    }
    if(!chart)return;
    if(e.key.toLowerCase()==='m'){
      if(current!==chart||bar.hidden)chart.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
      if(!read.hidden){e.preventDefault();toggle();}
    }
    if(e.key==='Escape'){clear();active.delete(chart);bar.hidden=true;current=null;}
    if(e.key.toLowerCase()==='f'&&e.target.matches(overlay)){
      e.preventDefault();e.stopImmediatePropagation();bar.querySelector('[data-inspect=open]').click();
    }
  },{capture:true});
  listen(window,'scroll',clear,{capture:true,passive:true});
  listen(window,'resize',clear);
  listen(window,'desk:route',()=>{clear();current=null;bar.hidden=true;});
  // Enrich future plots without changing domains, supplied ticks, hover
  // templates, or the user's pan/zoom state. Never replot on pointer input.
  const undo=[],plotly=window.Plotly;
  for(const name of ['react','newPlot']){
    const base=plotly?.[name];
    if(!base)continue;
    const enhanced=function(host,traces,input,config){
      const el=typeof host==='string'?d.getElementById(host):host;
      if(!input||!Array.isArray(traces)||el?.closest?.('.qt-study'))return base.apply(this,arguments);
      const layout={hoverdistance:20,spikedistance:36,...input};
      for(const key of Object.keys(layout).filter(k=>/^[xy]axis\d*$/.test(k))){
        const ax=layout[key]||{};
        layout[key]={ticks:'outside',ticklen:4,tickwidth:1,tickcolor:'#777e85',...ax};
        if(!ax.tickvals&&!ax.dtick&&!ax.nticks&&(!ax.tickmode||ax.tickmode==='auto')&&el?.clientWidth>0){
          layout[key].nticks=key[0]==='x'?Math.max(3,Math.min(14,Math.floor(el.clientWidth/110))):7;
        }
      }
      return base.call(this,host,traces,layout,config);
    };
    plotly[name]=enhanced;
    undo.push(()=>{if(plotly[name]===enhanced)plotly[name]=base;});
  }
  return ()=>{controller.abort();clear();read.remove();undo.forEach(fn=>fn());};
}
