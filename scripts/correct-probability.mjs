/*
 * Narrow corrections applied to the generated program only. Archived HTML
 * fragments stay byte-identical. Fail the build on an unexpected source shape.
 */
export function correctProbability(path,source){
  if(!path.startsWith('probability/'))return source;
  function edit(find,replacement,count=1){
    const parts=source.split(find);
    if(parts.length!==count+1)throw Error('Revisione del motore probabilità richiesta in '+path+' · '+find.slice(0,55));
    source=parts.join(replacement);
  }
  function section(open,close,body){
    const start=source.indexOf(open),end=source.indexOf(close,start+open.length);
    if(start<0||end<=start||start!==source.lastIndexOf(open))throw Error('Blocco probabilità non riconosciuto in '+path+' · '+open);
    edit(source.slice(start,end),body);
  }
  if(path==='probability/qt-dynamic-p-core.js'){
    // Preserve subsecond precision, including ISO timestamps with UTC offsets.
    section('const timeParts=new Intl.DateTimeFormat','function dateVal(',`function etTime(x){
 const raw=String(x??'').trim();
 if(!/^[0-9]{10}(?:[.][0-9]+)?$|^[0-9]{13}$|[T ][0-9]{1,2}:[0-9]{2}/.test(raw))return null;
 const stamp=root.QuantCore.timestampText(raw);
 if(!stamp||!F(root.QuantCore.nyEpoch(stamp)))return null;
 return {date:stamp.slice(0,10),time:stamp.slice(11).replace(/[.]000$/,'')};
}
`);
    edit("const spot=num(get(r,'underlying_price','spot','underlying'));",`const spotStamp=get(r,'underlying_timestamp','underlying_time','spot_time');
  const reported=spotStamp?etTime(spotStamp):time;
  const age=time&&reported?root.QuantCore.nyEpoch(time.date+'T'+time.time)-root.QuantCore.nyEpoch(reported.date+'T'+reported.time):NaN;
  const spot=age>=0&&age<=300000?num(get(r,'underlying_price','spot','underlying')):NaN;`);
    section(' const allTime=contract.map(', ' if(near.length<25)',` const allTime=contract.map(q=>q.time.time).sort();
 const cutoff=allTime[Math.floor((allTime.length-1)*.98)];
 const stamp=t=>root.QuantCore.nyEpoch(dates[0]+'T'+t),ms=stamp(cutoff);
 const near=contract.filter(q=>{const lag=ms-stamp(q.time.time);return lag>=0&&lag<=300000});
`);
    edit("const spot=med(near.map(q=>q.spot));", "const spot=med(near.map(q=>q.spot).filter(x=>x>0));");
    edit('session.cutoff.slice(6,8)','session.cutoff.slice(6)',3);
    edit('s.cutoff.slice(6,8)','s.cutoff.slice(6)');
    // 0.0025 stored as Float32 is 0.002499999944..., below a touched barrier.
    edit('Float32Array','Float64Array',8);
    edit('K/m.spot-1','(K-m.spot)/m.spot',3);
    edit('target/m.spot-1,zS=stop/m.spot-1','(target-m.spot)/m.spot,zS=(stop-m.spot)/m.spot');
    edit("!String(cfg.target||'').startsWith(s.date+'T16:00')",`root.QuantCore.nyEpoch(cfg.target)!==root.QuantCore.nyEpoch(s.date+'T16:00')||root.QuantCore.nyEpoch(exp+'T'+cfg.expiryTime)!==root.QuantCore.nyEpoch(s.date+'T16:00')`);
    // Re-importing a corrected feature may not silently keep yesterday's upload
    // for the same date. Historical labelled input stays immutable.
    edit("if(!exist&&session.date>'2026-11-16')bridge.ingestSnapshot(session.feature);",`if(!exist?.hasOutcome&&session.date>'2026-11-16'&&(!exist||exist.uploaded&&(Math.abs(exist.sigma-session.feature.q_sigma_pts)>1e-6||
      Math.abs(exist.spot-session.spot)>.01||Math.abs(exist.rr25-session.feature.rr25)>1e-7||Math.abs(exist.rr10-session.feature.rr10)>1e-7)))
      bridge.ingestSnapshot(session.feature);`);
  }
  if(path==='probability/qt-dynamic-p-runtime.js'){
    section(' const date=asof.slice(0,10),cutoff=', ' const by=new Map();for(const row of rows)',` const Q=root.QuantCore,stamp=Q.timestampText(asof),date=stamp.slice(0,10),cutoff=stamp.slice(11).replace(/[.]000$/,'');
 const now=Q.nyEpoch(stamp),maxAge=cfg.maxAge*1000;
 if(!F(now)||!(maxAge>0))return null;
 const fresh=time=>{const age=now-Q.nyEpoch(time);return age>=0&&age<=maxAge};
 const rows=Q.selectSnapshot(parsed.rows,cfg).rows.filter(row=>row.symbol==='SPXW'&&row.expiry===exp&&
   F(row.strike)&&row.strike>0&&fresh(row.time)).map(row=>({...row,spot:!row.spotDate&&fresh(row.spotTime||row.time)?row.spot:NaN}));
 if(!rows.length)return null;
`);
    edit("time:row.time.slice(11,19)", "time:row.time.slice(11)");
    edit("const spot=Number(parsed.meta?.spot||cfg.settlement);", "const spot=Q.median(rows.map(row=>row.spot).filter(x=>F(x)&&x>0));");
    edit("feature=C.quotesFromRaw(asCsv).feature;", `const snapshot=C.quotesFromRaw(asCsv);
  if(snapshot.date===date&&snapshot.cutoff===cutoff&&Math.abs(snapshot.spot-spot)<=.01)feature=snapshot.feature;`);
    edit("const parsed=normalizeFromNative(r);if(!parsed)return false;",`const parsed=normalizeFromNative(r);if(!parsed){
   if(state.session?.source==='native-cvi'){
     state.session=null;state.model=null;state.rows=[];state.lastNativeKey='';state.selected=null;
     noteNoModel();refreshDock();summaryModules();
     C.status('P sospesa. Nessuna quotazione SPX valida e disponibile al cutoff della chain.','err');
   }
   return false;
 }`);
    edit("async function nativeImport(session){const fileName=",`async function nativeImport(session){
 const close=root.DeskCalendar10?.fixing(session.expiry);
 if(!close?.isSession||!close.etClose)throw Error('Nessun fixing SPXW disponibile per la data richiesta.');
 const fileName=`);
    edit("set('expiryTime','16:00');set('target',expiry+'T16:00');", "set('expiryTime',close.etClose);set('target',expiry+'T'+close.etClose);");
    edit("dt=session.date,cutoff=session.cutoff.slice(0,5);", "dt=session.date,cutoff=session.cutoff;");
    edit("d.state.result.ws.cvi?.marks?.candidateFingerprint].join('|');return true;", "d.state.result.ws.cvi?.marks?.candidateFingerprint,d.state.revision].join('|');return true;");
    edit("r.ws?.cvi?.marks?.candidateFingerprint].join('|');if(!force", "r.ws?.cvi?.marks?.candidateFingerprint,d.state.revision].join('|');if(!force");
    section(' state.lastNativeKey=key;const old=state.session;', " commitModel('CVI / API');",` state.lastNativeKey=key;
 state.session=parsed;
 if(!parsed.strikes.includes(state.selected))state.selected=C.nearest(parsed.strikes,parsed.spot);
 $('dxStrike').value=String(state.selected);
`);
    // A prior session with no valid cash quote must not borrow a settlement
    // or a future price from another expiry. Raw close data are also validated.
    edit('if(![minute,low,high,close,open].every(F)||minute<0||minute>=375||low>high||close<low-.5||close>high+.5)continue;',
      "if(!Number.isInteger(minute)||minute<0||minute>=375||![low,high,close,open].every(F)||!(low>0&&low<=open&&open<=high&&low<=close&&close<=high))throw Error('Barra OHLC SPX non valida.');");
    edit('for(const b of out)map.set(b.minute,b);', "for(const b of out){if(map.has(b.minute))throw Error('Barra SPX duplicata.');map.set(b.minute,b);}");
    section('  for(const d of payload.sessions||[]){','  state.archive=[...map.values()]',`  for(const d of payload.sessions||[]){
   if(!d||typeof d.d!=='string'||!/^\\d{4}-\\d\\d-\\d\\d$/.test(d.d)||d.d<=max||!F(root.QuantCore.nyEpoch(d.d+'T09:45'))||
      map.has(d.d)||!F(d.a)||d.a<=0||![d.l,d.h,d.c].every(a=>Array.isArray(a)&&a.length===375&&a.every(Number.isSafeInteger))||
      d.l.some((lo,j)=>lo<=-100000||lo>d.c[j]||d.c[j]>d.h[j]))throw Error('Esito SPX incompleto, duplicato o con prezzi non validi.');
   map.set(d.d,d);
  }
`);
  }
  if(path==='probability/quantistes-physical-runtime.js'){
    edit("strikes:s.strikes.length,hasOutcome:s.hasOutcome,source:s.source||'SPXW historical 09:45'",
      "strikes:s.strikes.length,hasOutcome:s.hasOutcome,uploaded:s.__daily===true,source:s.source||'SPXW historical 09:45'");
    // A barrier equal to S0 is hit before the first bar, even when the
    // opposite barrier is touched during that same first minute.
    edit("const ev=t>=0&&(s<0||t<s)?'target'", "const ev=target===m.spot?'target':stop===m.spot?'stop':t>=0&&(s<0||t<s)?'target'");
    for(const half of ['0.5','.5'])edit('Math.min(1,2*(1-normalCDF(Math.abs(z)/Math.sqrt(Math.max(t,'+half+')/375))))',
      '(t===0?Number(Math.abs(z)<1e-8):Math.min(1,2*(1-normalCDF(Math.abs(z)/Math.sqrt(t/375)))))');
    section(' const time=asof.match(', " const meta=$('qpNativeJoin');", ` const epoch=root.QuantCore.nyEpoch,date=ST.snapshot.date,fix=epoch(date+'T16:00');
 const nativeOK=!!r?.ws?.model&&r.ws.qAudit?.passed&&!root.Desk?.state?.stale&&expiry===date&&
   epoch(asof)===epoch(date+'T09:45')&&epoch(co.target)===fix&&epoch(expiry+'T'+co.expiryTime)===fix;
`);
  }
  return source;
}
