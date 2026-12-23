// Compact summary row: three sparkline stat cards computed in code (never by the model).
import { $, h, svgEl } from './dom.js';
import { state } from './state.js';
import { monthName } from './render/timeline.js';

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
            'Entries',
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
            state.charts?.spend?.currencies?.length > 1 ? 'in mixed currencies' : 'in total',
          ),
        ]
      : []),
  );
}
