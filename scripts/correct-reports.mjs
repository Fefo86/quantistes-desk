// Adapt only recognized source fragments. A new upstream release must be reviewed.
export function correctReports(path, source) {
  function one(from,to) {
    const start=source.indexOf(from);
    if(start<0 || start!==source.lastIndexOf(from))
      throw Error('Verificare il frammento di '+path+' · '+from.slice(0,55));
    source=source.slice(0,start)+to+source.slice(start+from.length);
  }
  switch(path){
    case 'reports/report-core.js': {
      one('function scopeOf(s){',String.raw`function scopeOf(s){
 if(/\b(?:E-mini S&P(?:\s*500)?|ES futures?|ES contract)\b/i.test(s))return 'ES';`);
      one('function direction(s){const neg=',String.raw`function direction(s){
 s=s.replace(/\b(?:short|long)[ -](?:term|horizon|speed|dated)\b/gi,' ');
 const neg=`);
      one('function dateIn(s){',String.raw`function dateIn(s){
 const stamp=s.match(/\b(20\d\d-\d\d-\d\d)T(\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:\d\d)\b/i);
 if(stamp){
   const ms=Date.parse(stamp[0]);
   if(!Number.isFinite(ms)||+stamp[2].slice(0,2)>23||new Date(stamp[1]).toISOString().slice(0,10)!==stamp[1])return null;
   const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms);
   const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
   return {day:p.year+'-'+p.month+'-'+p.day,ms,precision:'time'};
 }`);
      one(String.raw`(\d{1,2})\b/),y,mo,d;`,String.raw`(\d{1,2})(?=\b|T\d)/),y,mo,d;`);
      one("let clock='',zone='';if(c&&c[5]){let hr=+c[1];",
        "let clock='',zone='';if(c&&c[5]){let hr=+c[1];if(c[4]&&(hr<1||hr>12))return null;");
      one("const wall=day+'T'+(clock||'23:59:59');let ms;",String.raw`if(clock&&!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(clock))return null;
 const wall=day+'T'+(clock||'23:59:59');let ms;`);
      // A one-step conversion at UTC gives the wrong offset on NY transition nights.
      one("const p=Object.fromEntries(ny.formatToParts(t).map(x=>[x.type,x.value]));ms=2*t-Date.parse(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z');",
        `const matches=[t+4*3600000,t+5*3600000].filter(candidate=>{
 const p=Object.fromEntries(ny.formatToParts(candidate).map(x=>[x.type,x.value]));
 return t===Date.parse(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z');
 });if(matches.length!==1)return null;ms=matches[0];`);
      one(String.raw`(\d+)([dwm])\b/i);`,String.raw`(\d+)(td|[dwm])\b/i);`);
      one('/^(business|trading)/.test(k)', '/^(business|trading|td)/.test(k)');
      break;
    }
    case 'reports/report-bofa.js': {
      one("const num=x=>Number(x.replaceAll(',',''));",`const num=x=>Number(x.replaceAll(',',''));
 const coverDate=(partial,year='')=>{
   if(year)return dateNY(partial+'-'+year);
   const y=Number(day.slice(0,4)),v=dateNY(partial+'-'+y);
   return v&&v.day>day&&day.slice(5,7)==='01'&&v.day.slice(5,7)==='12'?dateNY(partial+'-'+(y-1)):v;
 };`);
      one("const as=dateNY(m[1]+'-'+day.slice(0,4));",String.raw`const as=coverDate(m[1],m[0].match(/-[a-z]{3}-(\d{2,4})\b/i)?.[1]);`);
      one("const dateOf=(d,m)=>dateNY(d+'-'+m+'-'+day.slice(0,4))?.day;","const dateOf=(d,m)=>coverDate(d+'-'+m)?.day;");
      break;
    }
    case 'reports/report-engine.js': {
      one("function eligible(f,cut,day){return ",String.raw`function eligible(f,cut,day){
 if(!/^\d{4}-\d\d-\d\d$/.test(f.asof)||!Number.isFinite(Date.parse(f.asof))||new Date(f.asof).toISOString().slice(0,10)!==f.asof)return false;
 return `);
      one("if(m){const n=+m[1],u=m[2];let last=", "if(!m||+m[1]<1||+m[1]>365)return true;if(m){const n=+m[1],u=m[2];let last=");
      one("if(u==='M')last.setUTCMonth(last.getUTCMonth()+n);",`if(u==='M'){
   const d=last.getUTCDate();last.setUTCMonth(last.getUTCMonth()+n,1);
   const end=new Date(last);end.setUTCMonth(end.getUTCMonth()+1,0);last.setUTCDate(Math.min(d,end.getUTCDate()));
 }`);
      one("r.h===rows[0].h&&r.mode===rows[0].mode", "r.h===rows[0].h&&r.mode===rows[0].mode&&(r.term||'')===(rows[0].term||'')");
      one('if(A&&t&&(!cur||cur.term===t.term)',`const consistent=(pct,mult)=>!pct||!mult||Math.abs(ratio(pct.v)-mult.v)<1e-10;
 const identified=['aum','target','targetLev','weight','leverage','position'].every(k=>!base.some(f=>f.k===k)||get(k));
 if(A&&A.currency&&t&&identified&&consistent(get('target'),get('targetLev'))&&consistent(get('weight'),get('leverage'))&&(!cur||(cur.term||'')===(t.term||''))`);
      one('(!pos||pos.term===t.term)',"(!pos||(pos.term||'')===(t.term||''))");
      one("if(up&&down&&up.currency===down.currency&&p.g==='cta')", "if(up&&down&&up.currency&&up.currency===down.currency&&(up.term||'')===(down.term||'')&&p.g==='cta')");
      one("if(su&&sd&&su.v>0", "if(su&&sd&&(!su.term||su.term===up.term)&&(!sd.term||sd.term===down.term)&&su.v>0");
      one("flow.h==='1D'&&r.v>-100", "flow.h==='1D'&&r.v>-100&&1+l.v*ratio(r.v)+flow.v/A.v>0");
      one("add('H227','Reset giornaliero stimato'", "if(markers.some(Boolean)&&!product)return;add('H227','Reset giornaliero stimato'");
      break;
    }
    case 'reports/report-signals.js':
      one('for(const f of view.active.filter(observed)){',`for(const f of view.active.filter(f=>observed(f)||f.mode==='threshold'&&!f.scenario&&f.g==='cta'&&['trigger','triggerBuy','triggerSell'].includes(f.k))){`);
      one("const equal=Math.sign(f.v)===Math.sign(g.value)", "const equal=g.value===0?null:Math.sign(f.v)===Math.sign(g.value)");
      break;
    case 'reports/daily-markets.js':
      // All consumers of state and historical price paths use observed vintages.
      // Keep explicitly requested samples inspectable in an isolated view.
      one("function values(idx,symbol,minute,cut,kind='1m',eligible=null)", `const observed=r=>!['sample','synthetic','example'].includes(String(r.dataOrigin||'').toLowerCase())&&!legacyExamples.has(r);
function values(idx,symbol,minute,cut,kind='1m',eligible=observed)`);
      one('function state(cut){','function state(cut,eligible=observed){');
      one('values(idx,s,clock.minute-i,cut)',"values(idx,s,clock.minute-i,cut,'1m',eligible)");
      one('function closes(day,cut){','function closes(day,cut,eligible=observed){');
      one('.flat().filter(x=>x.a<=cut&&x.t<=cut)', '.flat().filter(x=>eligible(x)&&x.a<=cut&&x.t<=cut)');
      one("w.DeskMarkets={scalpMark,priorCash,",`w.DeskMarkets={demo:{state:cut=>state(cut,r=>!observed(r)),closes:(day,cut)=>closes(day,cut,r=>!observed(r))},scalpMark,priorCash,`);
      break;
    case 'reports/report-tape.js':
      one('const lastTradeAt=r.last_trade_at?stamp(r.last_trade_at):null;',`if(!Number.isFinite(Date.parse(r.expiry))||new Date(r.expiry).toISOString().slice(0,10)!==r.expiry||w.DeskMeasures.clock(r.executed_at).date>r.expiry)fail();
 const lastTradeAt=r.last_trade_at?stamp(r.last_trade_at):null;if(lastTradeAt!==null&&e>lastTradeAt)fail();`);
      break;
    case 'research/systematic-core.js':
      one("if(!Number.isFinite(available)||available<Q.nyEpoch(day+(early?'T13:00:00':'T16:00:00')))",`const fixing=Q.nyEpoch(day+(early?'T13:00:00':'T16:00:00'));
   if(theta&&Q.nyEpoch(r.lasttrade)<fixing-60000)throw Error('Ultima osservazione precedente al minuto di chiusura alla riga '+(i+2));
   if(!Number.isFinite(available)||available<fixing)`);
      break;
    default: break;
  }
  return source;
}
