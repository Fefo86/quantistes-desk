/**
 * Project the native ES crosshair readout onto the chart. The source controls snapping,
 * locking and every value. No extra traces, recomputation or pointer capture.
 */
export function installChartReadouts() {
  const events = new AbortController();
  const tip = document.createElement('div');
  tip.className = 'qt-chart-probe';
  tip.setAttribute('aria-hidden', 'true');
  let frame = 0, current, watched;
  const clear = () => {
    watched?.disconnect();
    cancelAnimationFrame(frame);
    current?.parentElement?.removeAttribute('data-reading');
    tip.remove();
    current = null;
  };
  const display = svg => {
    const marker = svg.querySelector('#deskDot');
    const readout = document.getElementById('deskReadLine');
    const host = svg.parentElement;
    if (!host || !marker || !readout || !svg._desk) return clear();
    const [clock, measurements] = readout.textContent.split(/\s+\/\s+/);
    if (!measurements) return clear();
    const box = host.getBoundingClientRect();
    const point = marker.getBoundingClientRect();
    if (!box.width || !point.width) return clear();
    const x = point.left + point.width / 2 - box.left;
    const y = point.top + point.height / 2 - box.top;
    host.dataset.reading = svg._pinned ? 'lock' : 'track';
    if (box.width < 525 || box.height < 210) return tip.remove();
    const key = document.createElement('strong');
    key.textContent = clock + (svg._pinned ? '  ·  FISSO' : '');
    const lines = measurements.split(/\s+·\s+/).map(item => {
      const row = document.createElement('span');
      row.textContent = item;
      return row;
    });
    tip.replaceChildren(key, ...lines);
    tip.dataset.kind = svg._desk.ev ? 'events' : 'fan';
    tip.style.left = x < box.width / 2 ? Math.round(x + 18) + 'px' : 'auto';
    tip.style.right = x >= box.width / 2 ? Math.round(box.width - x + 18) + 'px' : 'auto';
    tip.style.top = Math.round(Math.max(38, Math.min(box.height - 138, y - 45))) + 'px';
    if (!tip.isConnected) host.append(tip);
  };
  function update(event) {
    const chart = event.target.closest?.('#deskOutcomeChart');
    if (!chart) return;
    if (event.type === 'keydown') {
      if (event.key === 'Escape') return clear();
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    }
    if (chart !== current) {
      clear(); current = chart;
      // Switching Fan/Event, changing parameters or replacing a frame resets the probe.
      watched = new MutationObserver(clear);
      watched.observe(chart, { childList: true });
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => display(chart));
  }
  function leave(e) {
    if (!current || current._pinned) return;
    if (current.contains(e.target) && !current.contains(e.relatedTarget)) clear();
  }
  // The legacy floating buttons sit over the marginal scale and its time label.
  // Reserve the empty space between axis captions, keeping the native buttons.
  function alignActions(e) {
    const target = e.target;
    if (target.closest?.('#deskChartActions')) return;
    const actions = document.getElementById('deskChartActions');
    if (!actions) return;
    const svg = target.closest?.('#deskOutcomeChart');
    if (!svg) {
      if (actions.hasAttribute('data-axis-row')) actions.removeAttribute('data-axis-row');
      return;
    }
    const a = svg.querySelector('text[x="58"][y="14"]');
    const b = svg.querySelector('text[x="812"][y="14"]');
    if (!a || !b) return;
    const left = a.getBoundingClientRect().right, right = b.getBoundingClientRect().left;
    if (right - left < 118) {
      actions.dataset.axisRow = 'narrow';
    } else {
      actions.dataset.axisRow = 'wide';
      const offset = Math.round(svg.getBoundingClientRect().right - 7 - (left + right) / 2);
      actions.style.setProperty('--probe-offset', offset + 'px');
    }
  }
  const opts = { signal: events.signal, passive: true };
  for (const type of ['pointerover', 'focusin']) document.addEventListener(type, alignActions, opts);
  for (const type of ['pointermove', 'click', 'keydown']) document.addEventListener(type, update, opts);
  for (const type of ['pointerout', 'focusout']) document.addEventListener(type, leave, opts);
  window.addEventListener('desk:route', clear, opts);
  window.addEventListener('resize', clear, opts);
  return () => {
    events.abort();
    const actions = document.getElementById('deskChartActions');
    actions?.removeAttribute('data-axis-row');
    actions?.style.removeProperty('--probe-offset');
    clear();
  };
}
