import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const audit=JSON.parse(readFileSync(new URL('../docs/audit-es.json',import.meta.url)));
const digest=createHash('sha256').update(readFileSync(new URL('../desk/data/qt360-paths-data.txt',import.meta.url))).digest('hex');
if(audit.inputSha256!==digest)throw Error('Archivio ES modificato. Rigenerare e verificare il replay ES.');

// Replay today's setup (hour, horizon, stops and costs) using the VIX
// actually observed on each test date. Exclude uploaded data: its final
// vintage may not yet have been available for an earlier test date.
function replayAtOrigin(c) {
  const full=root.QuantistesRealizedMulti.analyze({before:c.before,start:c.start,h:c.h,
    spot:0,vix:20,band:100,target:c.target*M.tick});
  const dates=new Set(root.Quantistes360.data().rows.map(r=>r[9]));
  const pool=full.sel.filter(s=>dates.has(s.date)&&s.date<c.before);
  const a=M.barriers(pool,1,c.target,c.stop,c.cost),b=M.barriers(pool,-1,c.target,c.stop,c.cost);
  let test=0,active=0,total=0;
  for(let i=M.minSessions;i<pool.length;i++) {
    const indices=[];
    for(let j=0;j<i;j++){
      if(pool[j].date<pool[i].date && Math.abs(pool[j].vix-pool[i].vix)<=c.band+1e-10)indices.push(j);
    }
    if(indices.length<M.minSessions)continue;
    const past=s=>({n:indices.length,risk:M.riskSummary(indices.map(j=>s.outcomes[j].net))});
    const side=M.choice(past(a),past(b));
    test++;
    if(side==='LONG'||side==='SHORT'){
      active++;
      total+=(side==='LONG'?a:b).outcomes[i].net;
    }
  }
  return {test,active,total,perOrigin:test?total/test:null,source:'embedded',vix:'per-origin'};
}

export function correctScore(path,source) {
  function once(prev,next) {
    if(source.split(prev).length!==2)throw Error('Revisione del calcolo richiesta in '+path+' · '+prev.slice(0,40));
    source=source.replace(prev,()=>next);
  }
  if(path==='data/qt360-validation-data.json') {
    const v=JSON.parse(source);
    if(v.schema!=='quantistes.es.regimes.v2'||v.calibration.oos_samples!==38882)
      throw Error('Rivedere la versione dell’archivio di valutazione ES.');
    return JSON.stringify({...v,calibration:audit.calibration});
  }
  if(path==='probability/qt360-runtime.js') {
    once(' finestre su ', ' finestre sovrapposte su ');
  }
  if(path==='scoreboard/institutional-desk.js') {
    once('function calculate(override){', replayAtOrigin.toString()+'\nfunction calculate(override){');
    once('walk:M.foldTest(long,short)','walk:replayAtOrigin(c),fixedBand:M.foldTest(long,short)');
    once('rolling:frame?.walk||null,','rolling:frame?.walk||null,fixed_vix_descriptive:frame?.fixedBand||null,');
    once("f.test+' origini di test · '","f.test+' origini archivio · VIX di ogni seduta · '");
  }
  if(path==='research/time-research-core.js') {
    // The UI already filters these records. Make the exposed har() API
    // equally causal when called with a complete series and historical cutoff.
    once('function har(days,until=Infinity){',`function har(days,until=Infinity){
 if(!(Number.isFinite(until)||until===Infinity))throw Error('Cutoff HAR non valido.');
 if(days.some((d,i)=>!Number.isFinite(d.windowOrigin??i)||i>0&&(d.windowOrigin??i)<=(days[i-1].windowOrigin??i-1)))
   throw Error('Origini HAR in ordine crescente, senza duplicati.');
 days=days.filter((d,i)=>(d.windowOrigin??i)<until);`);
    once('const actual=rv[i],b=x[3]/1e4;', 'if(known[i]>=until)continue;\n  const actual=rv[i],b=x[3]/1e4;');
  }
  return source;
}
