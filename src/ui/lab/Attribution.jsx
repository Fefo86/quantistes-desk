import { Panel, Table, Notes, num, pct } from './Common';
import { Lines } from './Charts';

const labels={dealer:'Dealer',cta:'CTA',vol_control:'Vol control'};
const signed=(value,d=3)=>{
  if(!Number.isFinite(value))return '—';
  if(Math.abs(value)<1e-12)return num(0,d);
  if(Math.abs(value)<.5*10**(-d))return value.toExponential(1).replace('.',',');
  return (value>0?'+':'')+num(value,d);
};
const interval=m=>m.lo==null?'—':signed(m.lo*10000)+' … '+signed(m.hi*10000);
function cumulative(history,key){
  let sum=0;
  return history.map((row,i)=>{
    sum+=row[key];
    return 10000*sum/(i+1);
  });
}

export function Attribution({report}){
  const a=report?.attribution;
  if(!a)return null;
  const {readings,history,n,coverage}=a;
  const notes=[];
  if(a.skippedBase)notes.push(a.skippedBase+' sedute già escluse dal test di P con flussi.');
  if(a.skippedReduced)notes.push(a.skippedReduced+' ulteriori sedute escluse per meno di 20 analoghi effettivi in almeno una variante.');
  if(n<30)notes.push('Meno di 30 sedute comuni. Il confronto è solo descrittivo.');
  for(const r of readings)if(r.current?.error)notes.push(labels[r.signal]+' · '+r.current.error);
  return <Panel title="Contributo dei singoli flussi" kicker="05">
    {report.current && <>
      <strong>Effetto sulla stima del {report.current.date} alle {report.cutoff} ET</strong>
      <Table caption="Variazioni al cutoff attribuite a ciascun segnale"
        cols={['Segnale','Δ P chiusura (pp)','Δ P tocco (pp)','Δ media (pb)','Distanza (pb)','Analoghi senza segnale']}
        rows={readings.map(({signal,current:c})=>[labels[signal],signed(c?.close*100,2),signed(c?.touch*100,2),
          signed(c?.mean*10000),num(c?.wasserstein*10000,3),num(c?.localESS,1)])}/>
      <p>Ogni differenza misura la stima completa meno quella ottenuta escludendo il segnale. La distanza di Wasserstein misura quanto cambia l’intera distribuzione dei rendimenti, in punti base.</p>
    </>}
    <strong>Verifica storica · {coverage!=null?n+' sedute comuni su '+a.candidates+' · '+pct(coverage)+' di copertura':'Nessuna seduta successiva alla formazione'}</strong>
    <Notes items={notes}/>
    {n>0 && <>
      <Table caption="Differenze di errore fuori campione a parità di date"
        cols={['Segnale','Δ CRPS (pb)','IC simultaneo 95% (pb)','Δ Brier chiusura','Δ Brier tocco']}
        rows={readings.map(({signal,crps,close,touch})=>[labels[signal],signed(crps.delta*10000),interval(crps),
          signed(close.delta,5),signed(touch.delta,5)])}/>
      {a.candidates>n && <p>I risultati riguardano soltanto le sedute con dati sufficienti per tutte e quattro le stime. Le esclusioni possono concentrarsi nelle sedute estreme.</p>}
      <p>Un valore negativo indica un errore medio inferiore includendo il segnale. Un intervallo che comprende lo zero lascia incerto il vantaggio sul CRPS.</p>
      {n>1 && <details>
        <summary>Δ CRPS medio progressivo · punti base</summary>
        <Lines label="Differenza progressiva del CRPS medio per segnale in punti base" reference={0}
          x={history.map((_,i)=>i+1)} xFormat={v=>history[v-1]?.date||''}
          series={readings.map(({signal})=>({label:labels[signal],values:cumulative(history,signal)}))}/>
      </details>}
    </>}
    <p>Si ricalcolano gli analoghi con due segnali per volta, mantenendo lo stesso storico e i pesi 65/35. I contributi possono sovrapporsi e non vanno sommati. Il confronto misura l’effetto sul modello, senza stabilire cause di mercato. Gli intervalli HAC usano la correzione di Bonferroni sui nove confronti di questa verifica.</p>
  </Panel>;
}
