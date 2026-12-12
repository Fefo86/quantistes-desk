import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import { correctProbability } from '../scripts/correct-probability.mjs';
import { correctVol } from '../scripts/correct-vol.mjs';

const read=path=>readFileSync(new URL('../desk/'+path,import.meta.url),'utf8');
const archive=name=>JSON.parse(gunzipSync(Buffer.from(read('data/'+name+'.txt'),'base64')));
const nodes={};
const env={
  document:{readyState:'loading',addEventListener(){},getElementById:id=>nodes[id]??={value:'',dataset:{},dispatchEvent(){}}},
  DataTransfer:class{constructor(){this.files=[];this.items={add:f=>this.files.push(f)};}},
  Event,File,setTimeout:fn=>fn()
};
env.window=env;env.self=env;
vm.createContext(env);
for(const path of ['terminal/desk-calendar.js','volatility/core-data.js','volatility/quant-core-script.js',
  'probability/qt-dynamic-p-core.js','probability/qt-dynamic-p-runtime.js']){
  const code=correctProbability(path,correctVol(path,read(path)));
  vm.runInContext(code.replace('root.QuantistesDynamic=','root.testImport=nativeImport;root.QuantistesDynamic='),env,{filename:path});
}
const {DeskCalendar10:cal,CVIData:cvi,QuantCore:core}=env;

// Fixed 2026 expectations, independent of the runtime's schedule and Intl
// conversion. US daylight time Mar 8–Nov 1, Europe Mar 29–Oct 25.
const closed=new Set(['01-01','01-19','02-16','04-03','05-25','06-19','07-03','09-07','11-26','12-25']);
const early=new Set(['11-27','12-24']);
const tradable=[];
let gapDays=0;
for(let i=0;i<365;i++){
  const d=new Date(Date.UTC(2026,0,i+1)),date=d.toISOString().slice(0,10),mmdd=date.slice(5);
  const open=d.getUTCDay()>0&&d.getUTCDay()!==6&&!closed.has(mmdd);
  const f=cal.fixing(date);
  assert.equal(f.verified,true,date);
  assert.equal(f.isSession,open,date);
  assert.equal(f.early,early.has(mmdd),date);
  if(!open){
    for(const k of ['epochMs','etClose','romeFix'])assert.equal(f[k],null,date);
    continue;
  }
  tradable.push(date);
  const et=early.has(mmdd)?13:16;
  const usOffset=mmdd>='03-08'&&mmdd<'11-01'?4:5;
  const euOffset=mmdd>='03-29'&&mmdd<'10-25'?2:1;
  if(usOffset+euOffset===5)gapDays++;
  const fixing=Date.parse(date+'T'+(et+usOffset)+':00:00Z');
  assert.equal(f.epochMs,fixing,date);
  assert.equal(f.etClose,et+':00',date);
  assert.equal(f.romeFix,(et+usOffset+euOffset)+':00',date);
  assert.equal(core.nyEpoch(date+'T'+f.etClose),fixing,date);
  assert.equal(cvi.epochET(date+'T'+f.etClose),fixing,date);
  const cutoff=date+'T09:45:00.501',value=Date.parse(date+'T'+(9+usOffset)+':45:00.501Z');
  assert.equal(core.nyEpoch(cutoff),value);
  assert.equal(cvi.epochET(cutoff),value);
  assert.equal(cvi.timeET(value),cutoff);
  assert.equal(core.timestampText(new Date(value).toISOString()),cutoff);
  assert.equal(cal.snapshot(fixing-1).sessionDate,date);
  const next=cal.snapshot(fixing);
  assert.ok(next.sessionDate>date);
  assert.equal(next.rows[0].date,next.sessionDate);
  const result=core.horizonCheck([],{expiry:date,expiryTime:f.etClose,target:date+'T'+f.etClose,asof:cutoff});
  assert.equal(result.secondsToExpiry,(fixing-value)/1000);
}
assert.equal(tradable.length,251);
assert.equal(gapDays,20);
assert.equal(cal.snapshot(Date.parse('2026-04-02T20:00:00Z')).sessionDate,'2026-04-06');
assert.equal(cal.snapshot(Date.parse('2026-07-02T20:00:00Z')).sessionDate,'2026-07-06');
assert.equal(cal.snapshot(Date.parse('2026-11-27T18:00:00Z')).sessionDate,'2026-11-30');
assert.equal(cal.snapshot(Date.parse('2026-12-24T18:00:00Z')).sessionDate,'2026-12-28');
assert.equal(cal.snapshot(Date.parse('2026-03-27T14:00:00Z')).rows.find(row=>row.id==='1w').date,'2026-04-02');
assert.equal(cal.fixing('2026-02-29').verified,false);
assert.equal(cal.fixing('2028-04-07').verified,false);
assert.ok(Number.isNaN(cvi.epochET('2026-03-08T02:30:00')));
assert.ok(Number.isNaN(cvi.epochET('2026-11-01T01:30:00')));
for(const offset of ['-04:00','-05:00']){
  const stamp='2026-11-01T01:30:00'+offset;
  assert.equal(cvi.epochET(stamp),Date.parse(stamp));
}

// Verify the two independently embedded archives against session dates.
const cash=archive('qt-dynamic-p-history').days.map(d=>d.d).filter(s=>s.startsWith('2026-'));
const option=archive('qt-physical-data').snapshots.map(d=>d.date);
assert.deepEqual(cash,tradable.filter(d=>d<='2026-11-16'));
assert.deepEqual(option,tradable.filter(d=>d<='2026-11-20'));

// Exercise the actual P-to-CVI adapter, with local-only browser field stubs.
for(const date of ['2026-11-19','2026-11-27','2026-12-24']){
  const session={date,expiry:date,cutoff:'09:45:00.501',spot:7200,normalized:'CSV'};
  const filename='Quantistes_Dynamic_SPXW_'+date+'_094500.501.csv';
  env.Desk={state:{parsed:{rows:[{}]},files:[{name:filename}]},async calculate(){
    this.state.result={cfg:{asof:nodes.asof.value,expiry:date},ws:{model:{}}};
  }};
  await env.testImport(session);
  const clock=early.has(date.slice(5))?'13:00':'16:00';
  assert.equal(nodes.expiryTime.value,clock);
  assert.equal(nodes.target.value,date+'T'+clock);
  assert.equal(nodes.asof.value,date+'T09:45:00.501');
  if(clock==='13:00')assert.equal(env.QuantistesDynamicCore.makeModel(session).kind,'BLOCKED');
}
await assert.rejects(env.testImport({expiry:'2026-11-26'}),/Nessun fixing/);
console.log('SPXW 2026 ·',tradable.length,'sedute ·',early.size,'ridotte ·',gapDays,'a 5 ore di scarto NY/Roma ·',cash.length,'SPX e',option.length,'SPXW coerenti');
