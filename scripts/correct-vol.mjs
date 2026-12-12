/*
 * Patches applied once while assembling the classic scripts. Original source
 * fragments remain byte-identical to the imported document. Require one exact
 * match to force a new review if any affected formula changes upstream.
 */
export function correctVol(path, source) {
  function swap(before, after) {
    const start = source.indexOf(before);
    if (start < 0 || source.indexOf(before, start + 1) !== -1)
      throw Error('Rivedere la correzione quantitativa in ' + path + ' · ' + before.slice(0, 60));
    source = source.slice(0, start) + after + source.slice(start + before.length);
  }
  switch (path) {
    case 'research/research-ui.js':
      // Read the same accepted slices and calendar proofs as the native TERM
      // report. Publish copies, keeping closures, quotes and mutable fits private.
      swap("function guardGeneration(g){if(g!==generation)",
        `root.QuantistesTermSnapshot=()=>{
 const saved=reports.get('surface')?.data;
 if(!surface||!saved||saved.asof!==surface.stamp||$('rsSurface').disabled)return null;
 const current=state();
 if(!current.valid||!current.result||current.result!==lastResult||current.bundle?.settings?.coordinate!=='native'||
    current.bundle?.diagnostics?.synthetic||current.result.cfg.asof!==surface.stamp)return null;
 const slices=surface.slices.map((r,i)=>{
  const model=r.ws.model,spec=model.cvi,ctx=spec?.context,stamp=Q.nyEpoch(r.cfg.asof);
  const quotes=model.fitted??[],ages=quotes.map(row=>(stamp-Q.nyEpoch(row.time))/1000);
  const verified=!!ctx&&ctx.F===model.F&&ctx.F===r.forward.F&&ctx.T===r.T&&ctx.D===model.D&&
    ctx.asofMs===stamp&&ctx.expiry===r.cfg.expiry&&ctx.symbol===r.cfg.symbol&&r.ws.qAudit?.passed===true&&
    spec.certificate?.status==='CERTIFIED'&&root.CVICert.fingerprint(spec.canonical,ctx)===spec.certificate.fingerprint;
  return {...saved.slices[i],symbol:r.cfg.symbol,stamp,verified,fixMs:ctx?.fixMs,
    fixing:r.cfg.expiryTime,ageLimit:r.cfg.maxAge,quotes:ages.length,
    oldest:ages.length?Math.max(...ages):null,newest:ages.length?Math.min(...ages):null,
    fingerprint:spec?.certificate?.fingerprint};
 });
 return structuredClone({...saved,stamp:Q.nyEpoch(surface.stamp),slices});
};
function guardGeneration(g){if(g!==generation)`);
      break;
    case 'volatility/quant-core-script.js':
      // New York has two different 01:xx hours in the fall. Keep ISO offsets
      // on those two occurrences while retaining the legacy ET format elsewhere.
      swap("const zoned=ms=>finite(ms)?nyFormat(ms)+'.'+String((ms%1000+1000)%1000).padStart(3,'0'):'';",
        `const zoned=ms=>{
    if(!finite(ms))return '';
    const clock=nyFormat(ms),wall=clock+'.'+String((ms%1000+1000)%1000).padStart(3,'0');
    if(clock.slice(11,13)==='01'){
      if(nyFormat(ms-3600000)===clock)return wall+'-05:00';
      if(nyFormat(ms+3600000)===clock)return wall+'-04:00';
    }
    return wall;
  };`);
      swap(String.raw`if(/[zZ]$|[+-]\d\d:\d\d$/.test(t))return zoned(Date.parse(t));`,
        String.raw`if(/[zZ]$|[+-]\d\d:?\d\d$/.test(t))return zoned(Date.parse(t));`);
      swap("if(+m[1]>23||+m[2]>59||+(m[3]||0)>59)return '';",
        `if(+m[1]>23||+m[2]>59||+(m[3]||0)>59)return '';
  if(+m[1]===1||+m[1]===2){
    const wall=d+'T'+m[1].padStart(2,'0')+':'+m[2]+':'+(m[3]||'00'),u=Date.parse(wall+'Z');
    if((nyFormat(u+14400000)===wall)===(nyFormat(u+18000000)===wall))return '';
  }`);
      swap("const target=Date.parse(s+'Z');if(!finite(target))return NaN;",
        `if(s.endsWith('-04:00')||s.endsWith('-05:00'))return Date.parse(s);
  const target=Date.parse(s+'Z');if(!finite(target))return NaN;`);
      swap("latest:out.map(r=>r.time).filter(Boolean).sort().pop()", "latest:out.map(r=>r.time).filter(Boolean).sort((a,b)=>nyEpoch(a)-nyEpoch(b)).pop()");
      swap("times=used.map(r=>r.time).sort()", "times=used.map(r=>r.time).sort((a,b)=>nyEpoch(a)-nyEpoch(b))");
      swap("times=rows.map(r=>r.time).filter(t=>t&&finite(nyEpoch(t))).sort()", "times=rows.map(r=>r.time).filter(t=>t&&finite(nyEpoch(t))).sort((a,b)=>nyEpoch(a)-nyEpoch(b))");
      swap("const date=cfg.asof.slice(0,10),now=nyEpoch(cfg.asof);",
        `const date=timestampText(cfg.asof).slice(0,10),now=nyEpoch(cfg.asof);
  if(!finite(now))throw Error('Cutoff ET non valido o ambiguo. Specifica anche lo scarto da UTC.');`);
      break;
    case 'volatility/core-data.js':
      swap('if(!(F>0&&K>0&&D>0&&price>=0&&[F,K,D,price].every(finite)))return null;',
        "if(!['CALL','PUT'].includes(side)||!(F>0&&K>0&&D>0&&price>=0&&[F,K,D,price].every(finite)))return null;");
      break;
    case 'volatility/cvi-surface-canonical.js':
      swap('const fp=Cert.fingerprint(c.canonical,c.context||{});',
        `if(['F','D','T','symbol','asof','expiry'].some(key=>c.context?.[key]!==c[key]))
    return fail('CONTEXT_MISMATCH','Parametri della curva diversi dal contesto certificato per '+c.expiry+'.');
  const fp=Cert.fingerprint(c.canonical,c.context);`);
      // At fixed normalized strike, differentiation commutes with the
      // time-only affine weights. Reuse the certified slice's analytic slope.
      swap(`const x=Math.exp(k),dx=Math.max(.0001*x,1e-5),left=at(T,Math.log(x-dx),opts),right=at(T,Math.log(x+dx),opts);
  if(!left||!right)return null;
  const prob=-(right.normalizedCall-left.normalizedCall)/(2*dx);
  return {probabilityAbove:clamp(prob,0,1),probabilityBelow:clamp(1-prob,0,1),
   strike:center.strike,method:'FINITE_DIFFERENCE_NORMALIZED_CALL',
   status:center.status,stepInNormalizedStrike:dx};`,
        `const near=curves.find(c=>c.expiry===center.near),far=curves.find(c=>c.expiry===center.far);
  const a=root.CVILab.point(near,k),b=near===far?a:root.CVILab.point(far,k),u=center.calendarWeight;
  const mix=name=>clamp((1-u)*a[name]+u*b[name],0,1);
  return {probabilityAbove:mix('probAbove'),probabilityBelow:mix('probBelow'),
   strike:center.strike,method:'ANALYTIC_CVI_DIGITAL_MIX',status:center.status};`);
      swap('const v=(wb-wa)/(c.T-prev.T);',
        `if(blockedIntervals.some(p=>p.near===prev.expiry&&p.far===c.expiry))
    return {from:prev.expiry,to:c.expiry,forwardVariance:null,forwardVolatility:null,nonnegative:false};
   const v=(wb-wa)/(c.T-prev.T);`);
      break;
    case 'terminal/quant-ssvi-global.js':
      swap("normPut=normCall-(1-x)", "normPut=D.black(1,x,1,w,'PUT')");
      swap("status:observed?'CERTIFIED_MARK':'MODEL_EXTRAPOLATION'",
        "status:!promotable?'BENCHMARK_ONLY':observed?'CERTIFIED_MARK':'MODEL_EXTRAPOLATION'");
      swap(`const x=Math.exp(k),h=Math.max(x*.00008,1e-6),left=at(T,Math.log(x-h),opts),right=at(T,Math.log(x+h),opts);
  if(!left||!right)return null;
  const prob=clamp(-(right.normalizedCall-left.normalizedCall)/(2*h),0,1);
  return {probabilityAbove:prob,probabilityBelow:1-prob,strike:base.K,method:'SSVI_CALL_FINITE_DIFFERENCE',status:base.status};`,
        `const th=interp(Ts,theta,sTheta,T),phi=eta*th**(-gamma),z=phi*k+rho;
  const wp=th*phi*.5*(rho+z/Math.sqrt(z*z+1-rho*rho));
  const sd=Math.sqrt(base.w),d2=-k/sd-sd/2,skew=D.normalPDF(d2)*wp/(2*sd);
  return {probabilityAbove:clamp(D.normalCDF(d2)-skew,0,1),probabilityBelow:clamp(D.normalCDF(-d2)+skew,0,1),
   strike:base.K,method:'ANALYTIC_SSVI_DIGITAL',status:base.status};`);
      swap('return cs.slice(1).map((c,i)=>({from:cs[i].expiry,to:c.expiry,forwardVariance:(theta[i+1]-theta[i])/(Ts[i+1]-Ts[i]),nonnegative:true}));',
        `return cs.slice(1).map((c,i)=>{
   const blocked=meta.blockedIntervals.some(p=>p.near===cs[i].expiry&&p.far===c.expiry);
   return {from:cs[i].expiry,to:c.expiry,forwardVariance:blocked?null:(theta[i+1]-theta[i])/(Ts[i+1]-Ts[i]),nonnegative:!blocked};
  });`);
      break;
    case 'volatility/qt-global-smooth.js':
      // The triangular kernel only acts on time, so use the identical
      // integration rule for prices and analytic digitals. Integrate the OTM
      // premium directly to avoid subtracting two nearly equal wing prices.
      swap('function nodal(k){', 'function nodal(k,leg){');
      swap('const key=k.toPrecision(16);','const key=leg+String(k);');
      swap(`const v=Fit.evaluate(c.canonical,k).w;if(!(v>0&&finite(v)))return NaN;
   if(k<0)return D.black(1,x,1,v,'PUT')+1-x;
   return D.black(1,x,1,v,'CALL');`,
        `if(leg==='probAbove'||leg==='probBelow')return root.CVILab.point(c,k)[leg];
   const v=Fit.evaluate(c.canonical,k).w;if(!(v>0&&finite(v)))return NaN;
   return D.black(1,x,1,v,leg);`);
      swap('function integratedCall(T,k,alpha){', 'function integrateLeg(T,k,alpha,leg){');
      swap('const y=nodal(k);', 'const y=nodal(k,leg);');
      swap(`const x=p.K/c.F,k=Math.log(x),cp=integratedCall(c.T,k,alpha);`,
        `const x=p.K/c.F,k=Math.log(x),cp=integrateLeg(c.T,k,alpha,p.side);`);
      swap("const price=(p.side==='PUT'?cp-(1-x):cp)*c.D*c.F;", 'const price=cp*c.D*c.F;');
      swap(`const x=Math.exp(k),call=integratedCall(T,k,alpha);if(call==null)return null;
  const put=call-(1-x),side=k<0?'PUT':'CALL',w=D.implied(1,x,1,k<0?put:call,side);`,
        `const x=Math.exp(k),side=k<0?'PUT':'CALL',leg=integrateLeg(T,k,alpha,side);if(leg==null)return null;
  const put=k<0?leg:leg+(x-1),call=k<0?leg+(1-x):leg,w=D.implied(1,x,1,leg,side);`);
      swap(`const dx=Math.max(.00001*Math.exp(k),1e-6),x=Math.exp(k),a=integratedCall(T,Math.log(x-dx),alpha),b=integratedCall(T,Math.log(x+dx),alpha);
  const p=a==null||b==null?null:clamp((a-b)/(2*dx),0,1);
  return p==null?null:{strike:z.K,probabilityAbove:p,probabilityBelow:1-p,method:'SMOOTHED_CALL_SLOPE',status:z.status};`,
        `const a=integrateLeg(T,k,alpha,'probAbove'),b=integrateLeg(T,k,alpha,'probBelow');
  if(!finite(a)||!finite(b)||!(a+b>0))return null;
  return {strike:z.K,probabilityAbove:clamp(a/(a+b),0,1),probabilityBelow:clamp(b/(a+b),0,1),
   method:'ANALYTIC_SMOOTHED_DIGITAL',status:z.status};`);
      swap('const a=at(cs[i].T,0,{allowWings:true}),b=at(c.T,0,{allowWings:true}),v=a&&b?(b.w-a.w)/(c.T-cs[i].T):null;',
        `if(meta.blockedIntervals.some(p=>p.near===cs[i].expiry&&p.far===c.expiry))
   return {from:cs[i].expiry,to:c.expiry,forwardVariance:null,nonnegative:false};
  const a=at(cs[i].T,0,{allowWings:true}),b=at(c.T,0,{allowWings:true}),v=a&&b?(b.w-a.w)/(c.T-cs[i].T):null;`);
      break;
  }
  return source;
}
