import { useState } from 'react';
import { Panel, Table, num, pct, save } from './Common';
import audit from '../../../docs/audit-es.json';

export function EsValidation(){
  const [disjoint,setDisjoint]=useState(true);
  const study=disjoint?audit.disjoint:audit.calibration;
  const eventLabels={up:'↑',down:'↓'};
  return <Panel title="ES · intervalli previsivi a 5 minuti" kicker="OOS" action={
    <select aria-label="Campione ES" value={disjoint?'disjoint':'full'} onChange={e=>setDisjoint(e.target.value==='disjoint')}>
      <option value="disjoint">Finestre disgiunte</option>
      <option value="full">Tutte le finestre</option>
    </select>}>
    <div className="ql-row"><strong>{num(study.oos_samples,0)} finestre · {study.oos_days} sedute · {audit.calibration.folds.length} blocchi cronologici</strong>
      <button onClick={()=>save('ES-test-5min.json',audit)}>Esporta test ES</button></div>
    <Table caption="Copertura intervalli ES" cols={['Nominale','Copertura base','Con VIX','Ampiezza base · tick','Ampiezza VIX · tick','Score base','Score VIX','Riduzione · IC 95%']}
      rows={[90,80,50].map(n=>{
        const r=study.score[n+'pct_interval'], interval=r.improvement_day_bootstrap_95CI;
        return [n+'%',pct(r.base.coverage,2),pct(r.regime.coverage,2),num(r.base.mean_interval_width_ticks),num(r.regime.mean_interval_width_ticks),
          num(r.base.mean_interval_score_ticks),num(r.regime.mean_interval_score_ticks),
          num(r.interval_score_improvement_regime_vs_base)+' ['+interval.map(x=>num(x)).join(' … ')+']'];
      })}/>
    <p>Le soglie VIX sono stimate sul solo storico di ciascun blocco. Lo score penalizza sia l’ampiezza in tick sia il superamento degli estremi. Valori inferiori sono migliori. L’intervallo di confidenza usa ricampionamenti per seduta.</p>
    <Table caption="Tocchi ES a cinque minuti" cols={['Barriera','Frequenza','Brier base','Brier VIX','Riduzione errore']}
      rows={Object.entries(study.touch).map(([k,r])=>{
        const [dir,ticks]=k.split('_');
        return [eventLabels[dir]+' '+ticks+' tick',pct(r.event_rate,2),num(r.base_brier,5),num(r.vix_regime_brier,5),num(r.brier_improvement,5)];
      })}/>
    <p>Tocchi da massimi e minimi. Il setup dello Scoreboard usa chiusure al minuto. Questo test misura la precisione delle previsioni, senza simulare ordini o profitti.</p>
  </Panel>;
}
