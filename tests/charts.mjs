import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chartColors, densityColors, chartRendererIds } from '../scripts/theme-chart-source.mjs';
import { assertChartDelivery } from '../scripts/check-chart-paints.mjs';
import { auditedSource, deliveredSource } from '../scripts/runtime-source.mjs';
import { localMarketSource } from '../scripts/local-market.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

function luminance(hex) {
  const components = hex.slice(1).match(/../g).map(s => Number.parseInt(s, 16) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  return .2126 * components[0] + .7152 * components[1] + .0722 * components[2];
}

test('Terminal heatmap legend, contrast and signed overlays match the rendered palette', () => {
  const css = read('src/styles/terminal-charts.css');
  let previous = luminance(chartColors.paper), last = 0;
  for (const color of densityColors) {
    assert.ok(luminance(color) > previous, color);
    previous = luminance(color);
    const position = css.indexOf(color, last);
    assert.ok(position > last, color);
    last = position;
  }
  for (const key of ['paper', 'grid', 'panel', 'ink', 'tick', 'amber', 'cyan', 'green', 'red', 'magenta']) {
    assert.ok(css.includes('--chart-' + key + ': ' + chartColors[key] + ';'), key);
  }
  for (const key of ['muted', 'tick', 'ink', 'cyan', 'amber', 'green', 'red', 'magenta']) {
    const contrast = (luminance(chartColors[key]) + .05) / (luminance(chartColors.panel) + .05);
    assert.ok(contrast >= 4.5, key);
  }
});

test('After the audited engine corrections, chart re-theming still only affects paint', () => {
  const nodes = JSON.parse(read('desk/document.json')).nodes;
  let changed = 0;
  for (const node of nodes.filter(n => n.kind === 'js' || n.kind === 'data')) {
    const raw = read('desk/' + node.path);
    const base = localMarketSource(node.path, auditedSource(node.path, raw));
    if (assertChartDelivery(node.id || node.path, base, deliveredSource(node, raw))) changed++;
  }
  assert.equal(changed, chartRendererIds.length);
});
