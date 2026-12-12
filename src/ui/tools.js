// Single tool dictionary for native toolbars, command search and location.
export const functions = {
  decision:['ES','Scoreboard ES','segnali target stop VIX'],
  atlas:['GP','Grafico SPX','candlestick prezzi chart'],
  skewfit:['SKEW','Skew e fit','CVI Heston rough Bergomi Hurst parametri calibrazione FFT Fourier'],
  levels:['IPPO','Livelli','supporti resistenze'],
  implied:['GREEKS','Greche','sensibilità opzioni implied'],
  volcube:['CUBE','Superficie 3D','C-Flex'],
  surface:['TERM','Term structure','scadenze concentrazione varianza forward multi expiry'],
  regime:['VIX','Regimi VIX','VVIX'],
  tailrisk:['TAIL','Code e stress','bounds tail risk'],
  export:['TV','TradingView','esporta'],
  'flow-ops':['OPT','Options flow','optionsdepth'],
  'flow-overview':['RESP','Greek response','risposta'],
  'flow-position':['POS','Dealer state','posizioni'],
  'flow-hedge':['HEDGE','Hedge engine','deep hedging portafoglio copertura rete gamma vanna charm'],
  'flow-paths':['PFLOW','Flow paths','P con flussi P flow flow adjusted dealer CTA vol control contributo efficacia attribuzione'],
  signed:['LAD','Signed ladder','dealer per strike stress gamma vanna charm concentrazione neutralizzazione'],
  gammaatlas:['GAM','Greek atlas','gamma'],
  'dynamic-p':['DYN','P dinamica','SPX dynamic P volatilità realizzata RV5'],
  'physical-p':['P09','P 09:45','SPX physical P'],
  espath:['ESPATH','Percorsi ES','atlas'],
  realized:['RV','P multi-TF','realized'],
  distributions:['DIST','Distribuzioni Q/P','probabilità rendimenti opzioni payoff scarti premio probabilità di coda P flow Heston Monte Carlo returns corridors corridoi primo tocco'],
  history:['HIST','Replay storico','efficacia benchmark Q P09 errori 125 verifica storica Brier CRPS fuori campione'],
  research:['RISK','Rischio eventi','payoff'],
  audit:['MARK','Qualità mark','audit'],
  systematic:['CTA','Vol control','systematic regimi'],
  method:['HELP','Guida','metodo'],
  registry:['CAT','Indicatori','catalogo'],
  matrix:['DATA','Copertura dati','matrice'],
  'report-charts':['TS','Grafici e serie','report'],
  'report-archive':['PDF','Documenti e letture','archivio'],
  'scalp-indicator':['OA','Strike flow','scalp analysis']
};
export function installRoutes(){
  const router=window.QuantistesFlatDesk;
  const items=router.catalog();
  for(const item of items){
    const button=document.querySelector('[data-q25-tool="'+item.id+'"]');
    const info=functions[item.id];
    if(!button||!info)continue;
    button.textContent=info[1];
    button.title=info[0]+' · '+info[2];
    button.dataset.functionCode=info[0];
  }
  let pending;
  function follow(){
    const match=items.find(r=>location.hash==='#/'+r.stage+'/'+r.id);
    if(match){router.go(match.stage,match.id);window.scrollTo(0,0)}
  }
  function update(){
    clearTimeout(pending);
    pending=setTimeout(()=>{
      const {stage,tool}=router.state();
      const url='#/'+stage+'/'+tool;
      if(location.hash!==url)window.history.pushState(null,'',url);
      const current=document.querySelector('[data-q25-tool="'+tool+'"]');
      const parent=current?.parentNode;
      if(current && parent.scrollWidth>parent.clientWidth)parent.scrollLeft=current.offsetLeft-parent.clientWidth/2+current.clientWidth/2;
    },90);
  }
  window.addEventListener('hashchange',follow);
  window.addEventListener('desk:route',update);
  if(!location.hash){
    const {stage,tool}=router.state();
    history.replaceState(null,'','#/'+stage+'/'+tool);
  }else follow();
  return ()=>{clearTimeout(pending);window.removeEventListener('hashchange',follow);window.removeEventListener('desk:route',update)};
}
