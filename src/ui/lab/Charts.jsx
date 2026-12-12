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
  return { line, fill };
}

function layout({ width, height, series, x, xFormat, yFormat, reference, density }) {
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
  const font = clamp(width * .012, width < 400 ? 11 : 12, 16);
  const top = 13, bottom = height - font - 17, right = width - 10;
  const yTicks = ticks(min, max).map(v => ({ v, label: String(yFormat(v)) }));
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
    if (xTicks.every(t => Math.abs(at - t.at) > t.half + half + 12)) xTicks.push({ at, half, label, px: X(v) });
  }
  if (density && last > 0) {
    ticks(xs[0], xs[last], count).forEach(addTick);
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
  return { xs, positions, font, left, right, top, bottom, Y, xTicks, yTicks, marker, rows, last, peak, format: yFormat };
}

function Chart({ series = [], x, xFormat, yFormat, reference, label, density = false }) {
  const surface = useRef(null);
  const [size, setSize] = useState({ width: 640, height: 245 });
  const [cursor, setCursor] = useState(null);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width), h = Math.round(entry.contentRect.height);
      if (w && h) setSize(s => s.width === w && s.height === h ? s : { width: w, height: h });
    });
    watcher.observe(surface.current);
    return () => watcher.disconnect();
  }, []);
  const data = useMemo(() => layout({ ...size, series, x, xFormat, yFormat, reference, density }),
    [size, series, x, xFormat, yFormat, reference, density]);
  const { width, height } = size;
  const { xs, positions, font, left, right, top, bottom, Y, xTicks, yTicks, marker, rows, last, peak } = data || {};
  const index = data ? clamp(cursor ?? (density ? peak : last), 0, last) : 0;
  const reading = data ? xFormat(xs[index], index) : '';
  const value = row => finite(row.values[index]) ? data.format(row.values[index]) : '—';
  const position = data && positions[index];
  const active = cursor !== null && data;
  function point(event) {
    if (!data) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor(nearest(positions, (event.clientX - rect.left) * width / rect.width));
  }
  function keyboard(event) {
    if (!data) return;
    const jump = Math.max(1, Math.round(last / 10));
    const moves = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -jump, PageUp: jump, Home: -last, End: last };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    setCursor(clamp(index + moves[event.key], 0, last));
  }
  return <figure className="qlc-figure" aria-label={label}>
    {data && <figcaption className="qlc-legend">
      <span className="qlc-stamp" data-active={!!active}>{reading}</span>
      {rows.map((row, i) => <span className="qlc-key" key={i} style={{ '--qlc-color': row.color }}>
        {row.label}<strong>{value(row)}</strong>
      </span>)}
    </figcaption>}
    <div className="qlc-surface" ref={surface}
      role={data ? 'slider' : 'status'} tabIndex={data ? 0 : -1}
      aria-label={label} aria-valuemin={data ? 0 : undefined} aria-valuemax={last} aria-valuenow={data ? index : undefined}
      aria-valuetext={data ? [reading, ...rows.map(row => row.label + ' ' + value(row))].join(', ') : undefined}
      onFocus={() => setCursor(c => c ?? index)} onBlur={() => setCursor(null)}
      onPointerDown={point} onPointerMove={point} onPointerCancel={() => setCursor(null)}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setCursor(null); }} onKeyDown={keyboard}>
      {!data ? <div className="qlc-empty">Dati insufficienti per il grafico</div> :
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" tabIndex={-1} style={{ fontSize: font }}>
          <g className="qlc-grid">
            {yTicks.map(t => <line key={t.v} x1={left} x2={right} y1={Y(t.v)} y2={Y(t.v)} stroke={t.v === 0 ? '#44494c' : undefined}/>)}
            {xTicks.map(t => <line key={t.px} x1={t.px} x2={t.px} y1={top} y2={bottom}/>)}
          </g>
          <g className="qlc-axis">
            {yTicks.map(t => <text key={t.v} x={left - 8} y={Y(t.v)} dy=".34em" textAnchor="end">{t.label}</text>)}
            {xTicks.map(t => <text key={t.px} x={t.at} y={bottom + font + 9} textAnchor="middle">{t.label}</text>)}
          </g>
          {rows.map((r, i) => r.fill && <path key={i} d={r.fill} stroke="none" fill={r.color} fillOpacity={density ? .09 : .13}/>)}
          {marker !== null && <path d={density ? `M${marker} ${top}V${bottom}` : `M${left} ${marker}H${right}`}
            stroke="var(--muted)" strokeDasharray="5 4" strokeWidth="1.25"/>}
          {rows.map((r, i) => <path key={i} d={r.line} stroke={r.color} strokeWidth={density ? 1.65 : 1.95}
            strokeLinejoin="round" strokeLinecap="round" fill="none"/>)}
          {active && <path d={`M${position} ${top}V${bottom}`} stroke="var(--ink)" strokeOpacity=".8" strokeDasharray="3 3"/>}
          {(active || !density) && rows.map((r, i) => finite(r.values[index]) &&
            <circle key={i} cx={position} cy={Y(r.values[index])} r={active ? 4 : 3.2} stroke="#080a0c" strokeWidth="1.5" fill={r.color}/>)}
        </svg>}
      {active && <div className="qlc-tooltip" aria-hidden="true" style={position < (left + right) / 2 ? { left: position + 11 } : { right: width - position + 11 }}>
        <strong>{reading}</strong>
        {rows.map((row, i) => <div key={i}><span>{row.label}</span><b style={{ color: row.color }}>{value(row)}</b>
          {finite(row.low?.[index]) && finite(row.high?.[index]) && <small>{data.format(row.low[index])} – {data.format(row.high[index])}</small>}
        </div>)}
      </div>}
    </div>
  </figure>;
}

export function Lines({ label = 'Percorsi', xFormat = number, yFormat = number, ...props }) {
  return <Chart {...props} xFormat={xFormat} yFormat={yFormat} label={label}/>;
}

export function Density({ label = 'Probabilità per intervallo di rendimento', ...props }) {
  return <Chart {...props} density xFormat={pct} yFormat={pct} label={label}/>;
}
