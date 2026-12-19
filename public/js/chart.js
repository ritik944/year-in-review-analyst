// "Year at a glance": inline-SVG energy line, event markers, coverage bars, and sparkline stat cards.
// No chart library. Every interactive element is a keyboard-operable role=button group.
import { $, h, svgEl } from './dom.js';
import { state } from './state.js';
import { icon } from './icons.js';
import { smoothPath } from './chartPath.js';
import { evidenceChips } from './render/chips.js';
import { KIND_LABEL, MONTHS, levelOf, monthName, monthDetail, timelineRows } from './render/timeline.js';

const W = 760;
const H = 340;
const LEFT = 96;
const TOP = 36;
const PLOT_W = W - LEFT - 20;
const PLOT_H = 190;
const COL_W = PLOT_W / 12;
const BAR_BASE = H - 10;
const BAR_MAX = 44;
const Y_LEVEL = { 1: TOP + 25, 0: TOP + 95, '-1': TOP + 165 };

const monthX = (i) => LEFT + (i + 0.5) * COL_W;
/** x position for an ISO date, interpolated within its month. */
export function dateX(date) {
  const [, m, d] = String(date).split('-').map(Number);
  const days = new Date(2026, m, 0).getDate();
  return LEFT + (m - 1 + (d - 1) / days) * COL_W;
}
const monthIndex = (month) => Number(String(month).slice(5, 7)) - 1;

/** Make an SVG group a keyboard-operable button. */
function asButton(g, label, onActivate) {
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('aria-label', label);
  g.setAttribute('aria-pressed', 'false');
  g.addEventListener('click', onActivate);
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onActivate();
    }
  });
  return g;
}

const MARKER_PATH = {
  turning_point: 'M0 -9 9 0 0 9 -9 0z',
  high: 'M0 -9 9 7H-9z',
  low: 'M0 9 -9 -7H9z',
};

function markerShape(kind) {
  return MARKER_PATH[kind] ? svgEl('path', { d: MARKER_PATH[kind], class: 'mark' }) : svgEl('circle', { r: 8, class: 'mark' });
}

/** Text alternative: what the chart shows, in a sentence. */
export function chartSummary(rows, events) {
  const count = (lv) => rows.filter((r) => levelOf(r).label === lv).length;
  const list = events.map((e) => `${KIND_LABEL[e.kind]} on ${e.date}: ${e.title}`).join('; ');
  return `Year at a glance. Energy by month: ${count('Energized')} energized, ${count('Neutral')} neutral, ${count('Drained')} drained. ${
    events.length ? `${events.length} key events. ${list}.` : 'No key events.'
  }`;
}

/** Render the main chart into #chart and wire the detail panel #chart-detail. */
export function renderChart() {
  const rows = timelineRows();
  const host = $('chart');
  if (!rows.length) {
    host.replaceChildren(h('p', { class: 'hint', text: 'Analyze your year to see the graph.' }));
    return;
  }
  const detail = $('chart-detail');
  const selectables = [];
  const select = (btn, content) => {
    selectables.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    detail.replaceChildren(...content);
  };
  const cov = new Map(state.coverage.map((c) => [c.month, c]));
  const maxItems = Math.max(1, ...state.coverage.map((c) => c.items));

  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'chart-svg',
    role: 'group',
    'aria-label': chartSummary(rows, state.events),
  });
  svg.append(
    svgEl(
      'defs',
      {},
      svgEl(
        'pattern',
        { id: 'thin-hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 6, class: 'hatch-line' }),
      ),
    ),
  );

  // y axis: three labeled levels
  for (const [value, label] of [
    [1, 'Energized'],
    [0, 'Neutral'],
    [-1, 'Drained'],
  ]) {
    const y = Y_LEVEL[value];
    svg.append(
      svgEl('line', { x1: LEFT, x2: W - 20, y1: y, y2: y, class: 'grid' }),
      svgEl('text', { x: LEFT - 10, y: y + 4, class: 'axis-text', 'text-anchor': 'end', text: label }),
    );
  }

  // month columns: label, coverage bar, selectable
  MONTHS.forEach((name, i) => {
    const month = `${rows[0].month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
    const row = rows.find((r) => r.month === month);
    const c = cov.get(month);
    const barH = c ? Math.max(3, (c.items / maxItems) * BAR_MAX) : 0;
    const g = svgEl(
      'g',
      { class: 'col' },
      svgEl('rect', { x: LEFT + i * COL_W, y: TOP - 4, width: COL_W, height: H - TOP - 2, class: 'hit', rx: 6 }),
      svgEl('rect', {
        x: monthX(i) - 11,
        y: BAR_BASE - barH,
        width: 22,
        height: barH,
        class: c?.thin ? 'cov cov-thin' : 'cov',
        fill: c?.thin ? 'url(#thin-hatch)' : null,
      }),
      svgEl('text', { x: monthX(i), y: TOP + PLOT_H + 18, class: 'axis-text', 'text-anchor': 'middle', text: name }),
    );
    const label = row
      ? `${name}: ${levelOf(row).label}, ${c?.items ?? 0} items${c?.thin ? ', thin data' : ''}`
      : `${name}: no data, ${c?.items ?? 0} items`;
    asButton(g, label, () =>
      select(g, row ? monthDetail(row) : [h('h4', { text: `${name}: no data` }), h('p', { text: 'Nothing was recorded for this month.' })]),
    );
    selectables.push(g);
    svg.append(g);
  });

  // energy line + points
  const pts = rows.map((r) => ({ x: monthX(monthIndex(r.month)), y: Y_LEVEL[levelOf(r).value] }));
  svg.append(svgEl('path', { d: smoothPath(pts), class: 'energy-line', fill: 'none' }));
  pts.forEach((p) => svg.append(svgEl('circle', { cx: p.x, cy: p.y, r: 3.5, class: 'energy-dot' })));
  const yAt = (x) => {
    if (!pts.length) return Y_LEVEL[0];
    if (x <= pts[0].x) return pts[0].y;
    const j = pts.findIndex((p) => p.x >= x);
    if (j < 0) return pts[pts.length - 1].y;
    const [a, b] = [pts[j - 1], pts[j]];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  };

  // event markers (shape AND text convey the kind)
  state.events.forEach((e, n) => {
    const x = dateX(e.date);
    const y = yAt(x) + (e.kind === 'high' ? -16 : e.kind === 'low' ? 16 : 0);
    const g = svgEl('g', { class: `marker k-${e.kind}` });
    if (e.kind === 'turning_point') {
      const short = e.title.length > 18 ? `${e.title.slice(0, 17)}\u2026` : e.title;
      g.append(
        svgEl('line', { x1: x, x2: x, y1: TOP + 4, y2: TOP + PLOT_H, class: 'tp-line' }),
        svgEl('text', {
          x,
          y: 12 + (n % 2) * 12,
          class: 'marker-label',
          'text-anchor': x > W - 110 ? 'end' : x < LEFT + 40 ? 'start' : 'middle',
          text: short,
        }),
      );
    }
    const shape = svgEl('g', { transform: `translate(${x} ${y})` }, svgEl('circle', { r: 15, class: 'hit' }), markerShape(e.kind));
    g.append(shape);
    asButton(g, `${KIND_LABEL[e.kind]}, ${e.date}: ${e.title}`, () =>
      select(g, [
        h('p', { class: `pill pill-kind k-${e.kind}` }, icon(MARKER_ICON[e.kind], { size: 14 }), h('span', { text: KIND_LABEL[e.kind] })),
        h('h4', { text: e.title }),
        h('p', { class: 'hint', text: e.date }),
        evidenceChips(e.evidenceIds),
      ]),
    );
    selectables.push(g);
    svg.append(g);
  });

  const legend = h(
    'ul',
    { class: 'legend plain', 'aria-label': 'Chart legend' },
    ...['turning_point', 'high', 'low', 'milestone'].map((k) =>
      h('li', { class: `k-${k}` }, icon(MARKER_ICON[k], { size: 14 }), h('span', { text: KIND_LABEL[k] })),
    ),
    h('li', {}, h('span', { class: 'swatch-thin' }), h('span', { text: 'Thin data' })),
  );
  host.replaceChildren(svg, legend);
  detail.replaceChildren(h('p', { class: 'hint', text: 'Select a month or a marker to see what happened and why.' }));
}

const MARKER_ICON = { turning_point: 'diamond', high: 'up', low: 'down', milestone: 'dot' };

/** One sparkline card: label, total, min/max text, tiny line. */
function sparkCard(title, values, fmt, unit) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / 11) * 116 + 2},${34 - ((v - min) / span) * 28}`);
  const peak = monthName(state.stats[values.indexOf(max)]?.month);
  const total = values.reduce((a, b) => a + b, 0);
  return h(
    'li',
    { class: 'stat-card' },
    h('h4', { text: title }),
    h('p', { class: 'stat-total' }, h('strong', { text: fmt(total) }), h('span', { class: 'hint', text: ` ${unit}` })),
    svgEl(
      'svg',
      {
        viewBox: '0 0 120 40',
        class: 'spark',
        role: 'img',
        'aria-label': `${title} per month, lowest ${fmt(min)}, highest ${fmt(max)} in ${peak}`,
      },
      svgEl('polyline', { points: pts.join(' '), fill: 'none', class: 'spark-line' }),
      svgEl('circle', { cx: pts[values.indexOf(max)].split(',')[0], cy: pts[values.indexOf(max)].split(',')[1], r: 3, class: 'spark-dot' }),
    ),
    h('p', { class: 'hint small', text: `Min ${fmt(min)} \u00B7 Max ${fmt(max)} (${peak})` }),
  );
}

/** Render the three sparkline stat cards from code-computed `state.stats`. */
export function renderStats() {
  const fmt = (n) => n.toLocaleString('en', { maximumFractionDigits: 1 });
  const s = state.stats;
  $('stats').replaceChildren(
    ...(s.length === 12
      ? [
          sparkCard(
            'Journal entries',
            s.map((x) => x.journalEntries),
            fmt,
            'in the year',
          ),
          sparkCard(
            'Meeting hours',
            s.map((x) => x.meetingHours),
            fmt,
            'hours',
          ),
          sparkCard(
            'Spend per month',
            s.map((x) => x.spend),
            fmt,
            'in total',
          ),
        ]
      : []),
  );
}
