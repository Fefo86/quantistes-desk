import { useEffect, useMemo, useRef, useState } from 'react';

const palette = ['var(--cyan)', 'var(--amber)', 'var(--green)', 'var(--magenta)', 'var(--red)'];
const finite = Number.isFinite;
const round = value => Math.round(value * 100) / 100;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const numeric = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 4 }).format;
const percent = new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 2 }).format;
const number = n => n && Math.abs(n) < 1e-4 ? n.toExponential(2) : numeric(n);
const pct = n => n && Math.abs(n) < 1e-4 ? (n * 100).toPrecision(2).replace('.', ',') + '%' : percent(n);

function ticks(min, max, count = 5) {
  const raw = (max - min) / count;
  const scale = 10 ** Math.floor(Math.log10(raw));
  const stride = scale * ([1, 2, 2.5, 5, 10].find(v => v >= raw / scale - 1e-10) || 10);
  const a = Math.ceil(min / stride), b = Math.floor(max / stride);
  return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * stride).toPrecision(12));
}

function nearest(list, value) {
  let a = 0, b = list.length - 1;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m] < value) a = m + 1;
    else b = m;
  }
  return a > 0 && value - list[a - 1] < list[a] - value ? a - 1 : a;
}

// Split discontinuities so an unavailable estimate never creates a spurious line.
function paths(row, positions, Y, density) {
  let line = '', fill = '', band = '', lower = [];
  let connected = false, first;
  for (let i = 0; i < positions.length; i++) {
    const x = positions[i], value = row.values[i];
    if (finite(value)) {
      if (density) {
        const halfBin = (positions[1] - positions[0]) / 2 || 12;
        const a = round(i === 0 ? x - halfBin : (positions[i - 1] + x) / 2);
        const right = round(i + 1 === positions.length ? 2 * x - a : (x + positions[i + 1]) / 2);
        line += (connected ? 'V' : 'M' + a + ' ') + Y(value) + 'H' + right;
        if (!connected) first = a;
        if (i + 1 === positions.length || !finite(row.values[i + 1])) {
          fill += line.slice(line.lastIndexOf('M')) + 'V' + Y(0) + 'H' + first + 'Z';
        }
      } else {
        line += (connected ? 'L' : 'M') + x + ' ' + Y(value);
        if (!connected && (i + 1 === positions.length || !finite(row.values[i + 1]))) line += 'h.1';
      }
    }
    connected = finite(value);
    if (finite(row.high?.[i]) && finite(row.low?.[i])) {
      band += (lower.length ? 'L' : 'M') + x + ' ' + Y(row.high[i]);
      lower.push('L' + x + ' ' + Y(row.low[i]));
    }
    if (lower.length && (!finite(row.high?.[i + 1]) || !finite(row.low?.[i + 1]) || i + 1 === positions.length)) {
      fill += band + lower.reverse().join('') + 'Z';
      band = ''; lower = [];
    }
  }
  return { line, fill,
    loPath: row.low && paths({ values: row.low }, positions, Y, false).line,
    hiPath: row.high && paths({ values: row.high }, positions, Y, false).line
  };
}

function layout({ width, height, series, x, xFormat, yFormat, reference, density,clock }) {
  const xs = x ? Array.from(x) : Array.from({ length: Math.max(0, ...series.map(s => s.values.length)) }, (_, i) => i);
  const last = xs.length - 1;
  if (last < 0 || xs.some((v, i) => !finite(v) || (i && v <= xs[i - 1]))) return null;
  let min = Infinity, max = -Infinity, peak = 0;
  for (const row of series) {
    for (const values of [row.values, row.high, row.low]) {
      if (!values) continue;
      for (let i = 0; i <= last; i++) {
        const v = values[i];
        if (!finite(v)) continue;
        min = Math.min(min, v);
        if (v > max) { max = v; peak = i; }
      }
    }
  }
  if (!finite(min)) return null;
  if (density) min = Math.min(0, min);
  if (!density && finite(reference)) {
    min = Math.min(min, reference); max = Math.max(max, reference);
  }
  if (min === max) {
    const pad = Math.abs(max) * .01 || (density ? .01 : 1);
    min -= density ? 0 : pad; max += pad;
  }
  const pad = (max - min) * .065;
  max += pad; if (!density) min -= pad;
  const font = clamp(width * .016, width < 400 ? 11 : 12, 22);
  const top = font + 5, bottom = height - font - 17, right = width - 12;
  const yTicks = ticks(min, max, clamp(Math.floor(height / (font * 3.8)), 5, 10)).map(v => ({ v, label: String(yFormat(v)) }));
  // A rounded percentage formatter can hide the entire range of a quiet session.
  if (new Set(yTicks.map(t => t.label)).size < yTicks.length && yTicks.every(t => t.label.endsWith('%'))) {
    const digits = clamp(1 - Math.floor(Math.log10((max - min) * 100 / 5)), 2, 8);
    yFormat = new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: digits }).format;
    yTicks.forEach(t => { t.label = yFormat(t.v); });
  }
  const left = Math.min(Math.floor(width * .4), Math.max(40, ...yTicks.map(t => Math.ceil(t.label.length * font * .62) + 15)));
  const Y = v => round(bottom - (v - min) / (max - min) * (bottom - top));
  const start = xs[0] - (!last ? .5 : density ? (xs[1] - xs[0]) / 2 : 0);
  const end = xs[last] + (!last ? .5 : density ? (xs[last] - xs[last - 1]) / 2 : 0);
  const X = v => round(left + (v - start) / (end - start) * (right - left));
  const positions = xs.map(X);
  // Lines use actual sample times. The histogram uses a continuous return scale.
  const xTicks = [], count = clamp(Math.floor((right - left) / (font * 6)), 2, 12);
  function addTick(v, i) {
    const label = String(xFormat(v, i)), half = label.length * font * .31;
    const at = clamp(X(v), left + half - 5, right - half + 4);
    if (xTicks.every(t => t.label !== label && Math.abs(at - t.at) > t.half + half + 12)) xTicks.push({ at, half, label, px: X(v) });
  }
  if (density && last > 0) {
    ticks(xs[0], xs[last], count).forEach(addTick);
  } else if(clock && last>0 && clock.duration>0) {
    // Use regular ET clock marks for grid lines even on irregular path samples.
    addTick(xs[0],0);addTick(xs[last],last);
    const begin=clock.origin+xs[0]*clock.duration,finish=clock.origin+xs[last]*clock.duration;
    const every=[1,2,5,10,15,30,60,120,240].find(m=>m>=(finish-begin)/count)||240;
    for(let t=Math.ceil(begin/every)*every;t<finish;t+=every)addTick((t-clock.origin)/clock.duration);
  } else {
    addTick(xs[0], 0);
    addTick(xs[last], last);
    for (let j = 1; j < count; j++) {
      const i = nearest(positions, left + j / count * (right - left));
      addTick(xs[i], i);
    }
  }
  const rows = series.map((s, i) => ({ ...s, color: s.color || palette[i % palette.length], ...paths(s, positions, Y, density) }));
  const marker = finite(reference) && (!density || (reference >= start && reference <= end))
    ? (density ? X(reference) : Y(reference)) : null;
  return { xs, positions, font, left, right, top, bottom, X, Y, xTicks, yTicks, marker, rows, last, peak, format: yFormat };
}

const precise = new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 4 }).format;
const details = n => n && Math.abs(n) < 1e-6 ? pct(n) : precise(n);

// Outer bins absorb the tails. A zoomed first/last bin is not necessarily a tail.
function bounds(xs, i) {
  if (xs.length < 2) return details(xs[i]);
  const low = i > 0 ? details((xs[i - 1] + xs[i]) / 2) : null;
  const high = i + 1 < xs.length ? details((xs[i] + xs[i + 1]) / 2) : null;
  if (!i) return '< ' + high;
  if (i === xs.length - 1) return '≥ ' + low;
  return low + ' … ' + high;
}

function Workbench({ series, x, xFormat, yFormat, reference, label, density = false, clock }) {
  const surface = useRef(null), dialog = useRef(null), focusToggle = useRef(null);
  const [size, setSize] = useState({ width: 640, height: 245 });
  const [expanded, setExpanded] = useState(false);
  const [cursor, setCursor] = useState(null);
  const [fixed, setFixed] = useState(false);
  const [hidden, setHidden] = useState([]);
  const [{ zoom, start }, setWindow] = useState({ zoom: 1, start: 0 });
  const xs = useMemo(() => x || Array.from({ length: Math.max(0, ...series.map(s => s.values.length)) }, (_, i) => i), [x, series]);
  const n = xs.length;
  const count = factor => Math.min(n, Math.max(3, Math.ceil(n / factor)));
  const span = count(zoom);
  const maxStart = n - span;
  const canZoom = zoom < 16 && count(zoom * 2) < span;
  const models = useMemo(() => series.map((row, id) => ({
    ...row, id, color: row.color || palette[id % palette.length]
  })), [series]);
  const data = useMemo(() => {
    const crop = values => values && (zoom === 1 ? values : values.slice(start, start + span));
    const visible = models.filter(s => !hidden.includes(s.id)).map(row => ({
      ...row, values: crop(row.values), high: crop(row.high), low: crop(row.low)
    }));
    return layout({ ...size, series: visible, x: crop(xs), xFormat: (v, i) => xFormat(v, start + i),
      yFormat, reference, density,clock });
  }, [size, hidden, zoom, start, span, models, xs, xFormat, yFormat, reference, density,clock]);
  const { width, height } = size;
  const { positions, font, left, right, top, bottom, X, Y, xTicks, yTicks, marker, rows, last, peak } = data || {};
  const index = data ? clamp(cursor == null ? (density ? peak : last) : cursor - start, 0, last) : 0;
  const sample = start + index;
  const reading = data ? (density ? details(xs[sample]) : xFormat(xs[sample], sample)) : '';
  const position = data && positions[index], active = cursor !== null && data;
  const format = v => !finite(v) ? '—' : density ? details(v) : data.format(v);
  const detailed = v => {
    const formatted = format(v);
    return finite(v) && String(formatted).endsWith('%') ? details(v) : formatted;
  };
  const ref = finite(reference) ? (density ? details(reference) : yFormat(reference)) : null;
  const interval = density && data ? bounds(xs, sample) : null;

  useEffect(() => {
    const modal = dialog.current;
    if (expanded) {
      modal.showModal();
      surface.current.focus({ preventScroll: true });
    }
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width), h = Math.round(entry.contentRect.height);
      if (w && h) setSize(s => s.width === w && s.height === h ? s : { width: w, height: h });
    });
    observer.observe(surface.current);
    const leave = () => { if (modal.open) modal.close(); };
    window.addEventListener('desk:route', leave);
    return () => { observer.disconnect(); window.removeEventListener('desk:route', leave); };
  }, [expanded]);

  function changeZoom(next) {
    if (next < 1 || next > 16 || (next > zoom && !canZoom)) return;
    const length = count(next);
    const first = clamp(sample - Math.floor(length / 2), 0, n - length);
    setWindow({ zoom: next, start: first });
  }
  function pan(offset) {
    const first = clamp(offset, 0, maxStart);
    setWindow({ zoom, start: first });
    if (cursor != null) setCursor(clamp(cursor, first, first + span - 1));
  }
  function toggle(id) {
    setHidden(list => list.includes(id) ? list.filter(i => i !== id)
      : list.length === models.length - 1 ? [] : [...list, id]);
  }
  function pointer(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    return start + nearest(positions, (event.clientX - rect.left) * width / rect.width);
  }
  function release() { setCursor(null); setFixed(false); }
  function keyboard(event) {
    if (!data || event.metaKey || event.ctrlKey || event.altKey) return;
    const jump = Math.max(1, Math.round(span / 10));
    const moves = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -jump, PageUp: jump, Home: -index, End: last - index };
    const key = event.key;
    if (Object.hasOwn(moves, key)) {
      const i = clamp(sample + moves[key], 0, n - 1);
      if (i < start || i >= start + span) pan(i - Math.floor(span / 2));
      setCursor(i);
    } else if (key === 'Enter' || key === ' ') {
      setCursor(sample); setFixed(!fixed);
    } else if (key === 'Escape' && fixed) release();
    else if (key === '+' || key === '=') changeZoom(zoom * 2);
    else if (key === '-') changeZoom(zoom / 2);
    else if (key === '0') changeZoom(1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const shadeL = active && (index ? (positions[index - 1] + position) / 2 : left);
  const shadeR = active && (index < last ? (positions[index + 1] + position) / 2 : right);
  const gain = Math.max(1, font / 14);
  const figure = <figure className="qlc-figure" aria-label={label}>
    {data && <figcaption className="qlc-legend">
      <span className="qlc-stamp" data-active={!!active}>{fixed ? '◆ ' : ''}{reading}</span>
      {models.map(row => {
        const show = !hidden.includes(row.id);
        const info = <>{row.label}<strong>{show ? (fixed ? detailed : format)(row.values[sample]) : '—'}</strong></>;
        const style = { '--qlc-color': row.color };
        return models.length > 1
          ? <button type="button" className="qlc-key" key={row.id} style={style} aria-pressed={show}
              aria-label={row.label} title={show ? rows.length === 1 ? 'Ripristina tutte le serie' : 'Nascondi serie' : 'Mostra serie'}
              onClick={() => toggle(row.id)}>{info}</button>
          : <span className="qlc-key" key={row.id} style={style}>{info}</span>;
      })}
    </figcaption>}
    <div className="qlc-surface" ref={surface}
      role={data ? 'slider' : 'status'} tabIndex={data ? 0 : -1}
      aria-label={label} aria-valuemin={data ? 0 : undefined} aria-valuemax={data ? n - 1 : undefined} aria-valuenow={data ? sample : undefined}
      aria-valuetext={data ? [interval || reading, ...rows.map(row => row.label + ' ' + detailed(row.values[index]))].join(', ') : undefined}
      aria-description="Frecce per esplorare, Invio per fissare il punto, più e meno per lo zoom, zero per ripristinare."
      onFocus={() => setCursor(c => c ?? sample)} onBlur={() => { if (!fixed) setCursor(null); }}
      onPointerDown={e => { if (data && !fixed) setCursor(pointer(e)); }}
      onPointerMove={e => { if (data && !fixed) setCursor(pointer(e)); }}
      onClick={e => { if (data) { setCursor(pointer(e)); setFixed(!fixed); } }}
      onPointerCancel={() => { if (!fixed) setCursor(null); }}
      onPointerLeave={e => { if (!fixed && e.pointerType === 'mouse') setCursor(null); }} onKeyDown={keyboard}>
      {!data ? <div className="qlc-empty">Dati insufficienti per il grafico</div> :
        <svg viewBox={'0 0 ' + width + ' ' + height} aria-hidden="true" tabIndex={-1} style={{ fontSize: font }}>
          <g className="qlc-grid">
            {yTicks.map(t => <line key={t.v} x1={left} x2={right} y1={Y(t.v)} y2={Y(t.v)} stroke={t.v === 0 ? '#484c54' : undefined}/>)}
            {xTicks.map(t => <line key={t.px} x1={t.px} x2={t.px} y1={top} y2={bottom}/>)}
            {density && data.xs[0] <= 0 && data.xs[last] >= 0 && <line x1={X(0)} x2={X(0)} y1={top} y2={bottom} stroke="#616975"/>}
          </g>
          <g className="qlc-axis">
            {yTicks.map(t => <text key={t.v} x={left - 8} y={Y(t.v)} dy=".34em" textAnchor="end">{t.label}</text>)}
            {xTicks.map(t => <text key={t.px} x={t.at} y={bottom + font + 9} textAnchor="middle">{t.label}</text>)}
          </g>
          {rows.map(r => r.fill && <path key={r.id} d={r.fill} stroke="none" fill={r.color} fillOpacity={density ? .09 : .13}/>)}
          {rows.map(r => r.low && r.high && <g key={r.id} stroke={r.color} fill="none" opacity=".65" strokeDasharray="4 3">
            <path d={r.loPath}/><path d={r.hiPath}/>
          </g>)}
          {active && density && <rect x={shadeL} y={top} width={shadeR-shadeL} height={bottom-top} fill="var(--cyan)" opacity=".15"/>}
          {rows.map(r => <path key={r.id} d={r.line} stroke={r.color} strokeWidth={(density ? 1.65 : 1.95) * gain}
            strokeLinejoin="round" strokeLinecap="round" fill="none"/>)}
          {marker !== null && <g className="qlc-reference">
            <path d={density ? 'M'+marker+' '+top+'V'+bottom : 'M'+left+' '+marker+'H'+right}
              stroke="currentColor" strokeDasharray="5 4" strokeWidth={1.4*gain}/>
            <path d={density ? 'M'+marker+' '+top+'l-5 -8h10z' : 'M'+right+' '+marker+'l8 -5v10z'} fill="currentColor"/>
          </g>}
          {active && <path d={'M'+position+' '+top+'V'+bottom} stroke="var(--ink)" strokeOpacity=".8" strokeDasharray={fixed?'none':'3 3'}/>}
          {(active || !density) && rows.map(r => finite(r.values[index]) &&
            <circle key={r.id} cx={position} cy={Y(r.values[index])} r={(active ? 4 : 3.2)*gain} stroke="#080a0c" strokeWidth="1.5" fill={r.color}/>)}
        </svg>}
      {active && <div className="qlc-tooltip" aria-hidden="true" style={position < (left + right) / 2 ? { left: position + 11 } : { right: width - position + 11 }}>
        <strong>{interval || reading}</strong>
        {rows.map(row => <div key={row.id}><span>{row.label}</span><b style={{ color: row.color }}>{detailed(row.values[index])}</b>
          {finite(row.low?.[index]) && finite(row.high?.[index]) && <small>{detailed(row.low[index])} – {detailed(row.high[index])}</small>}
        </div>)}
      </div>}
    </div>
    {!data && <div className="qlc-tools">
      {(hidden.length > 0 || zoom > 1) && <button type="button" onClick={() => {
        setHidden([]); setWindow({ zoom: 1, start: 0 }); release();
      }}>Ripristina tutte le serie</button>}
      {expanded && <button type="button" onClick={() => dialog.current.close()}>Chiudi</button>}
    </div>}
    {data && <div className="qlc-compact">
      {interval && <span>Intervallo {interval}</span>}
      {rows.map(r => finite(r.low?.[index]) && finite(r.high?.[index]) &&
        <span key={r.id} style={{color:r.color}}>{rows.length > 1 && r.label+' · '}{detailed(r.low[index])} – {detailed(r.high[index])}</span>)}
    </div>}
    {data && <div className="qlc-tools">
      {ref != null && <span className="qlc-refval">Livello {ref}{marker == null && (reference < xs[start] ? ' ←' : ' →')}</span>}
      {fixed && <button type="button" onClick={release}>Sblocca</button>}
      <div className="qlc-switches" role="group" aria-label={'Controlli · '+label}>
        <button type="button" disabled={zoom === 1} aria-label="Riduci zoom" onClick={() => changeZoom(zoom / 2)}>−</button>
        <button type="button" disabled={zoom === 1} aria-label="Ripristina scala" onClick={() => changeZoom(1)}>{zoom}×</button>
        <button type="button" disabled={!canZoom} aria-label="Aumenta zoom" onClick={() => changeZoom(zoom * 2)}>+</button>
        <button type="button" ref={focusToggle} aria-label={expanded?'Esci dal focus':'Focus · '+label}
          onClick={() => expanded ? dialog.current.close() : setExpanded(true)}>{expanded ? 'Chiudi' : '↗ Focus'}</button>
      </div>
    </div>}
    {data && zoom > 1 && <div className="qlc-pan">
      <span>{density ? details(xs[start]) : xFormat(xs[start], start)}</span>
      <input type="range" min="0" max={maxStart} step="1" value={start}
        aria-label="Sposta l’intervallo" onChange={e => pan(Number(e.target.value))}/>
      <span>{density ? details(xs[start + span - 1]) : xFormat(xs[start + span - 1], start + span - 1)}</span>
    </div>}
  </figure>;
  return <div className="qlc-region">
    {!expanded && figure}
    <dialog className="qlc-focus" ref={dialog} aria-label={label} onClose={() => {
      setExpanded(false);
      requestAnimationFrame(() => focusToggle.current?.focus({ preventScroll: true }));
    }}>
      {expanded && <><div className="qlc-focus-title">{label}</div>{figure}</>}
    </dialog>
  </div>;
}

function Chart({ series = [], ...props }) {
  const key = JSON.stringify([props.label, props.x?.length, props.x?.[0], props.x?.at(-1), series.map(s => [s.label, s.values.length])]);
  return <Workbench key={key} series={series} {...props}/>;
}

export function Lines({ label = 'Percorsi', xFormat = number, yFormat = number, ...props }) {
  return <Chart {...props} xFormat={xFormat} yFormat={yFormat} label={label}/>;
}

export function Density({ label = 'Probabilità per intervallo di rendimento', barrier, reference, ...props }) {
  return <Chart {...props} density xFormat={pct} yFormat={pct} reference={finite(barrier) ? barrier : reference} label={label}/>;
}
