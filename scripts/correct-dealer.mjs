/* Build-time corrections. The source desk stays byte-identical to the import. */
function replaceOnce(source, oldBlock, next, path) {
  const pos = source.indexOf(oldBlock);
  if (pos < 0 || pos !== source.lastIndexOf(oldBlock)) throw Error('Verificare il sorgente ' + path + ' prima della correzione dealer.');
  return source.slice(0, pos) + next + source.slice(pos + oldBlock.length);
}

// A standard Brownian bridge from 0 to y has upper tail exp(-2 h(h-y)).
// Conditional on the sampled maximum h, the CDF of the minimum at l follows
// from differentiating the two absorbing barriers image sum in h. Divide by
// the marginal density of the maximum. Sum positive and negative image pairs.
function bridgeMinCDF(l, h, y, upperTail) {
  if (l >= Math.min(0, y)) return 1;
  const width = h - l;
  if (width < 0.25) return 1; // survival term O(exp(-pi^2 / (2 width^2)))
  const density = (2 * h - y) * upperTail;
  let hit = 0;
  for (let k = 1; k * width <= Math.abs(y) + 6; k++) {
    const a = k * width, b = a - l, c = a + l;
    // The k=1 term involving h alone cancels the 1 in 1 - survival.
    hit += k * ((2 * a + y) * Math.exp(-2 * a * (a + y))
      + (2 * a - y) * Math.exp(-2 * a * (a - y))
      - (2 * b + y) * Math.exp(-2 * b * (b + y))
      - (k === 1 ? 0 : (2 * c - y) * Math.exp(-2 * c * (c - y))));
  }
  return Math.min(1, Math.max(0, hit / density));
}

// The same two uniforms serve every barrier and the target/stop in this
// interval. Count the initial spot at step zero. Always consume two draws
// per step even after every level was hit, independently of queried prices.
function bridgeHits(path, levels, ref, target, stop, variance, gen) {
  const m = levels.length;
  const firstAt = new Int16Array(m).fill(-1), touched = new Uint8Array(m);
  let firstTarget = -1, firstStop = -1;
  let up = 0;
  while (up < m && levels[up].price < ref) up++;
  let down = up - 1;
  while (up < m && levels[up].price === ref) {
    firstAt[up] = 0;
    touched[up++] = 1;
  }
  const vol = Math.sqrt(variance);
  for (let j = 1; j < path.length; j++) {
    const u = gen(), v = gen();
    if (up >= m && down < 0 && firstTarget >= 0 && firstStop >= 0) continue;
    const start = path[j - 1], end = path[j];
    const y = vol > 0 ? Math.log(end / start) / vol : 0;
    const h = (y + Math.sqrt(y * y - 2 * Math.log(u))) / 2;
    const high = Math.max(start, end, start * Math.exp(vol * h));
    const lower = price => price >= Math.min(start, end) || (vol > 0 && v < bridgeMinCDF(Math.log(price / start) / vol, h, y, u));
    if (firstTarget < 0 && target <= high) firstTarget = j;
    if (firstStop < 0 && lower(stop)) firstStop = j;
    while (up < m && levels[up].price <= high) {
      firstAt[up] = j;
      touched[up++] = 1;
    }
    while (down >= 0 && lower(levels[down].price)) {
      firstAt[down] = j;
      touched[down--] = 1;
    }
  }
  return { touched, firstAt, firstTarget, firstStop };
}

const oldCrossing = `function crossing(x0,x1,H,stepVariance,rngValue){
 if(!finite(x0)||!finite(x1)||!(H>0))return false;
 const a=Math.log(x0/H),b=Math.log(x1/H);
 if(a*b<=0||a===0||b===0)return true;
 if(!(stepVariance>0))return false;
 return rngValue<Math.exp(-2*a*b/stepVariance);
}`;
const oldTouches = `  const touched=new Uint8Array(lcount),firstAt=new Int16Array(lcount).fill(-1);
  for(let j=1;j<=steps;j++){
    const a=path[j-1],b=path[j];
    for(let z=0;z<lcount;z++)if(!touched[z]){
      const threshold=targets[z].price;
      if(crossing(a,b,threshold,stepVar,gen())){touched[z]=1;firstAt[z]=j;}
    }
  }
  const firstTarget=firstBarrier(path,p.target,stepVar,gen),firstStop=firstBarrier(path,p.stop,stepVar,gen);`;
const oldBarrier = 'function firstBarrier(path,threshold,varStep,gen){for(let j=1;j<path.length;j++){if(crossing(path[j-1],path[j],threshold,varStep,gen()))return j;}return -1;}';

// A ladder can appear on the scenario screen without a dated ES snapshot.
// Once a cutoff is selected, future releases cannot condition prior prices.
function ladderWindow(l, s, horizon = 0) {
  const cutoff = DeskMeasures.stamp(s?.asof);
  const mark = DeskMeasures.stamp(l?.asof), released = DeskMeasures.stamp(l?.available_at ?? l?.asof);
  if (cutoff === null || mark === null || released === null || released < mark || released > cutoff) return false;
  const last = Number.isFinite(l.lastTradeAt) ? l.lastTradeAt : null;
  if (last !== null) return cutoff < last && cutoff + horizon <= last;
  const day = isoDayNY(cutoff + horizon);
  if (!day || day > l.expiry) return false;
  if (l.pmSettled && day === l.expiry) {
    const fixing = globalThis.DeskCalendar10?.fixing?.(day);
    if (fixing?.verified && fixing.isSession && Number.isFinite(fixing.epochMs))
      return cutoff < fixing.epochMs && cutoff + horizon <= fixing.epochMs;
  }
  return true;
}

// Opposite nonzero signs bracket a flip. Count a run at zero once,
// using the centre of its zero interval, and never bridge missing data.
function crossings(xs, values) {
  const out = [];
  let previous = -1;
  for (let i = 0; i < values.length; i++) {
    const y = values[i];
    if (!Number.isFinite(y)) { previous = -1; continue; }
    if (!y) continue;
    if (previous >= 0 && Math.sign(values[previous]) !== Math.sign(y)) {
      if (i - previous === 1) {
        const u = -values[previous] / (y - values[previous]);
        out.push(xs[previous] + u * (xs[i] - xs[previous]));
      } else out.push((xs[previous + 1] + xs[i - 1]) / 2);
    }
    previous = i;
  }
  return out;
}

function peakIndices(values, limit) {
  const peaks = [];
  for (let i = 1; i < values.length - 1; i++) {
    const first = i, amount = Math.abs(values[i]);
    while (i + 1 < values.length && Math.abs(values[i + 1]) === amount) i++;
    if (amount > 0 && amount > Math.abs(values[first - 1]) && amount > Math.abs(values[i + 1]))
      peaks.push(Math.floor((i + first) / 2));
  }
  return peaks.sort((a,b) => Math.abs(values[b]) - Math.abs(values[a])).slice(0, limit);
}

export function correctDealer(path, source) {
  const patch = (a, b) => { source = replaceOnce(source, a, b, path); };
  if (path === 'dealer/quantistes-flow-engine.js') {
    patch('function crossings(xs,ys){const out=[];for(let i=1;i<xs.length;i++){const a=ys[i-1],b=ys[i];if(!F(a)||!F(b))continue;if(a===0)out.push(xs[i-1]);else if(a*b<0)out.push(xs[i-1]+(xs[i]-xs[i-1])*(-a)/(b-a));}return out;}',
      crossings.toString() + '\n' + peakIndices.toString());
    patch('function localPeaks(xs,ys,n=5){const peaks=[];for(let i=1;i<ys.length-1;i++){const a=Math.abs(ys[i-1]),b=Math.abs(ys[i]),c=Math.abs(ys[i+1]);if(b>=a&&b>=c)peaks.push({x:xs[i],v:ys[i]});}return peaks.sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).slice(0,n);}',
      'function localPeaks(xs,ys,n=5){return peakIndices(ys,n).map(i=>({x:xs[i],v:ys[i]}));}');
    patch('if(F(derivative))a.push(', 'if(F(derivative)&&derivative!==0)a.push(');
  }
  if (path === 'dealer/flow-probability-engine.js') {
    patch(`   const maxima=(a,k)=>{const indices=[];for(let i=1;i<a.length-1;i++){const v=Math.abs(a[i]);if(v>=Math.abs(a[i-1])&&v>=Math.abs(a[i+1]))indices.push(i);}
     return indices.sort((x,y)=>Math.abs(a[y])-Math.abs(a[x])).slice(0,k);};`,
      peakIndices.toString() + '\n   const maxima=peakIndices;');
    patch('   const flip=[];for(let i=1;i<gamma.length;i++){if(gamma[i-1]*gamma[i]<0){const u=-gamma[i-1]/(gamma[i]-gamma[i-1]),price=interpSpots[i-1]+u*(interpSpots[i]-interpSpots[i-1]);flip.push(price);}}',
      crossings.toString() + '\n   const flip=crossings(interpSpots,gamma);');
    patch('if(!(strike>0&&finite(mm)))continue;', 'if(!(strike>0&&finite(mm)&&mm!==0))continue;');
    patch(oldCrossing, bridgeMinCDF.toString() + '\n' + bridgeHits.toString());
    patch(oldTouches, '  const {touched,firstAt,firstTarget,firstStop}=bridgeHits(path,targets,ref,p.target,p.stop,stepVar,gen);');
    patch(oldBarrier, '');
    patch('side=level.price>ref;', 'side=level.price>=ref;');
    patch('Discrete steps + within-cell Brownian-bridge crossing approximation; same-step target/stop ambiguous',
      'Joint Brownian bridge extrema per interval, shared by levels and target/stop. Same-step target/stop ambiguous.');
  }
  if (path === 'dealer/flow-advanced-v3.js') {
    patch('tail:l.price>r.ref?1-q:q,', 'tail:l.price>=r.ref?1-q:q,');
  }
  if (path === 'terminal/quantistes-v13-runtime.js') {
    patch('function ladderAligned(l,s){return DeskMeasures.recent(',
      ladderWindow.toString() + '\nfunction ladderAligned(l,s){return ladderWindow(l,s) && DeskMeasures.recent(');
    patch('if(!(Number(o.spot_spx)>100)||DeskMeasures.number(o.es_basis)===null)',
      "if(!(DeskMeasures.number(o.spot_spx)>100)||DeskMeasures.number(o.es_basis)===null)");
    patch('const rows=parseDealerRows(o.rows);',
      `if(!F(Date.parse(o.expiry+'T00:00:00Z'))||new Date(o.expiry+'T00:00:00Z').toISOString().slice(0,10)!==o.expiry)throw Error('Data di scadenza inesistente.');
 if(o.iv_slope_volpoints_per_spx!=null&&DeskMeasures.number(o.iv_slope_volpoints_per_spx)===null)throw Error('Pendenza IV non valida.');
 const rows=parseDealerRows(o.rows);`);
    // New snapshots go through applyReference. Later renders must preserve
    // user-defined anchors already used to select and score the ES windows.
    patch('if(F(+e.last)&&+e.last>0)R.spot=+e.last;if(F(+snap.vix?.value)&&+snap.vix.value>0)R.vix=+snap.vix.value;',
      'if(!F(R.spot)&&F(+e.last)&&+e.last>0)R.spot=+e.last;if(!F(R.vix)&&F(+snap.vix?.value)&&+snap.vix.value>0)R.vix=+snap.vix.value;');
    patch('function mapPathMass(){const raw=',
      `function ladderBlocked(){const snap=currentSnapshot();return !!R.ladder&&!!snap&&!ladderWindow(R.ladder,snap,300000);}
function mapPathMass(){if(ladderBlocked())return R.prototype.map(p=>({...p,adj:p.mass,hedge:null}));const raw=`);
    patch('const selectedBefore=R.selected,proto=mapPathMass();',
      "if(ladderBlocked()){R.scenarioTilt=0;$('q13HedgeBeta').value=0;}const selectedBefore=R.selected,proto=mapPathMass();");
    patch("$('q13PathGate').textContent=R.ladder?",
      "$('q13PathGate').textContent=ladderBlocked()?'Ladder non disponibile al cutoff o fuori orizzonte di 5 minuti. P storica invariata.':R.ladder?");
  }
  return source;
}
