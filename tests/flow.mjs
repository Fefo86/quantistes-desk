import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import '../desk/lab/flow.js';

const F=globalThis.QLFlow;
const days=JSON.parse(gunzipSync(Buffer.from(readFileSync(new URL('../desk/data/qt-dynamic-p-history.txt',import.meta.url),'utf8'),'base64'))).days;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10, x+' vs '+y);
function fixture(n=160,cutoff='09:45'){
  const rows=F.parse(F.archiveTemplate(days.slice(0,n+1),cutoff));
  for(const [i,r] of rows.entries()){
    r.observed_at=r.available_at=r.cutoff;
    r.released_at=r.cutoff.replace(cutoff,'16:15');
    r.dealer=Math.sin(i/2);
    r.cta=Math.cos(i/2);
    r.vol_control=Math.sin(i*1.1);
  }
  rows.at(-1).released_at=rows.at(-1).path='';
  rows.at(-1).dealer=0;
  rows.at(-1).cta=0;
  rows.at(-1).vol_control=0;
  return rows;
}
function simulated(n=180){
  return fixture(n,'15:57').map((r,i)=>{
    r.spot=100;
    r.path=i===n ? '' : r.dealer>0 ? '100|101|102' : '100|99|98';
    return r;
  });
}
test('CSV, ordine colonne, BOM, separatori e controlli di formato',()=>{
  const header=F.template();
  const csv='\uFEFF'+header.replaceAll(',',';')+'"2024-01-03T11:00:00-05:00";;;5000,5;12,0;45,5;-3,5;;';
  assert.equal(F.parse(csv)[0].dealer,'12,0');
  assert.equal(F.parse(csv.replaceAll(';','\t')+'\r\n')[0].path,'');
  assert.throws(()=>F.parse(header),/intestazioni/);
  assert.throws(()=>F.parse(header+'1,1,1'),/numero di campi/);
  assert.throws(()=>F.parse(header.replace('spot','cta')),/Intestazione/);
  assert.throws(()=>F.parse(header+'1,1,1,"1,1,1,1,1,'),/Virgolette/);
});
test('Riutilizzo dell’archivio SPX, orario stagionale, massimo/minimo e verifica probabilità',()=>{
  const rows=fixture(240,'10:30');
  assert.ok(rows.some(x=>x.cutoff.endsWith('-04:00')));
  assert.ok(rows.some(x=>x.cutoff.endsWith('-05:00')));
  const b=F.run(rows,{days,barrier:-.0025});
  const c=b.current;
  assert.equal(b.steps,330);
  assert.equal(c.paths[0].length,331);
  assert.equal(c.paths[0][0],0);
  assert.equal(c.highs[0][0],0);
  assert.equal(c.lows[0][0],0);
  near(c.paths[3].at(-1),(days[3].c[374]-days[3].c[44])/(100000+days[3].c[44]));
  near(c.touch.base,c.lows.filter(path=>Math.min(...path)<=-.0025+1e-12).length/240);
  near(c.close.base,c.paths.filter(path=>path.at(-1)>-.0025+1e-12).length/240);
  near(c.base.reduce((a,b)=>a+b),1);
  near(c.flow.reduce((a,b)=>a+b),1);
  near(c.ess,1/c.flow.reduce((s,x)=>s+x*x,0));
  assert.ok(c.ess<=240.0001 && c.localESS>=20);
  assert.equal(b.test.n+b.test.skipped,180);
  assert.ok(b.test.n>=30 && b.test.crps.lo<=b.test.crps.hi);
  assert.equal(b.test.n,b.test.history.length);
  near(b.test.close.base,b.test.history.reduce((s,row)=>s+(row.base-row.outcome)**2,0)/b.test.n);
  near(b.test.close.flow,b.test.history.reduce((s,row)=>s+(row.flow-row.outcome)**2,0)/b.test.n);
  assert.ok(c.stale);
  assert.equal(F.run(rows.slice(0,-1),{days}).current,null);
});
test('Ordine temporale, supporto statistico, orari e controlli di disponibilità',()=>{
  const rows=fixture();
  const reject=(index,patch,err,opts={})=>{
    const input=rows.map((r,i)=>i===index?{...r,...patch}:r);
    assert.throws(()=>F.run(input,{days,...opts}),err);
  };
  reject(1,{...rows[0]},/duplicate/);
  reject(0,{cutoff:'2023-02-29T09:45:00-04:00'},/impossibile/);
  reject(0,{cutoff:'2023-06-01T09:45:00'},/scarto UTC/);
  reject(0,{cutoff:'2023-06-01T16:00:00-04:00'},/15:59/);
  reject(0,{observed_at:rows[0].cutoff.replace('09:45','09:39')},/vecchio/);
  reject(0,{available_at:rows[0].cutoff.replace('09:45','09:46')},/disponibile/);
  reject(0,{released_at:rows[0].cutoff.replace('09:45','15:58')},/16:00/);
  reject(0,{released_at:'2140-12-03T20:01:00Z'},/16:00/);
  reject(0,{spot:100},/archivio/);
  reject(0,{cta:''},/cta/);
  reject(0,{path:'',released_at:''},/ultima/);
  reject(0,{path:'100:101:102'},/incoerente/);
  reject(0,{path:'100|101'},/Numero di barre/);
  reject(0,{},/assente/,{days:[]});
  reject(0,{},/futuro/,{now:0});
  assert.throws(()=>F.run(rows.slice(0,59),{days}),/60 sedute/);
  const c=F.run(rows.map(r=>({...r,cta:0})),{days});
  assert.equal(c.current,null);
  assert.equal(c.test.n,0);
  assert.equal(c.test.close.lo,null);
  assert.ok(c.warnings.some(x=>x.includes('costante')));
  const extreme=structuredClone(rows);
  extreme.at(-1).dealer=200;
  assert.equal(F.run(extreme,{days}).current,null);
});
test('Nessuna influenza di celle future, etichette ritardate e outcome contemporanei',()=>{
  const rows=simulated(), b=F.run(rows,{barrier:.01});
  const altered=structuredClone(rows);
  altered[150].cta=-800;
  altered[150].path='102|90|102';
  assert.deepEqual(F.run(altered,{barrier:.01}).test.history.filter(r=>r.date<rows[150].cutoff.slice(0,10)),
    b.test.history.filter(r=>r.date<rows[150].cutoff.slice(0,10)));
  const late=structuredClone(rows);
  late[0].released_at=late.at(-1).cutoff;
  const lateResult=F.run(late,{barrier:.01});
  assert.equal(lateResult.current.paths.length,179);
  assert.ok(!lateResult.current.dates.includes(late[0].cutoff.slice(0,10)));
  late[0].path='100|101|150';
  assert.deepEqual(F.run(late,{barrier:.01}).test.history,lateResult.test.history);
});
test('CRPS esatto e barriera in uguaglianza, verifica a doppia somma',()=>{
  const rows=simulated(61);
  rows[60].cta=rows[60].vol_control=rows[60].dealer=0;
  const b=F.run(rows,{barrier:.02});
  assert.equal(b.test.n,1);
  assert.equal(b.test.crps.hi,null);
  const train=rows.slice(0,61);
  const y=Number(train.at(-1).path.split('|').at(-1))/100-1;
  train.at(-1).path=train.at(-1).released_at='';
  const c=F.run(train,{barrier:.02}).current;
  assert.strictEqual(c.highs,c.paths);
  assert.equal(c.close.base,0);
  assert.ok(c.touch.base>.4);
  for(const key of ['flow','base']){
    const x=c.paths.map(p=>p.at(-1)),w=c[key];
    let expected=0;
    for(let i=0;i<w.length;i++){
      expected+=w[i]*Math.abs(x[i]-y);
      for(let j=0;j<w.length;j++)expected-=.5*w[i]*w[j]*Math.abs(x[i]-x[j]);
    }
    near(b.test.crps[key],expected);
  }
});
test('Segnale costruito, prezzi OHLC e stima fuori campione',()=>{
  const rows=simulated(), r=F.run(rows,{barrier:.01});
  assert.ok(r.test.crps.delta<0 && r.test.close.delta<0);
  rows.forEach(row=>{if(row.path)row.path='99:102:100|99:103:100|98:100:100'});
  const o=F.run(rows,{barrier:.025});
  near(o.current.touch.base,1);
  near(o.current.touch.flow,1);
  near(o.current.close.flow,0);
  near(o.current.highs[1][2],.03);
  near(o.current.lows[2][3],-.02);
});
