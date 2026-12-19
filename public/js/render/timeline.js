import { $, h, cap } from '../dom.js';
import { state } from '../state.js';
import { evidenceChips } from './chips.js';

const LEVEL = {
  drained: { icon: '\u25BC', label: 'Drained' },
  neutral: { icon: '\u25CF', label: 'Neutral' },
  energized: { icon: '\u25B2', label: 'Energized' },
};
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const levelOf = (m) => LEVEL[String(m.level).toLowerCase()] ?? { icon: '\u25CF', label: cap(m.level ?? 'Unknown') };

/** Merge monthlyEnergy with coverage into one row per month. */
export function timelineRows(energy = state.energy, coverage = state.coverage) {
  const cov = new Map((coverage ?? []).map((c) => [c.month, c]));
  return energy.map((m) => ({ ...m, items: cov.get(m.month)?.items, thin: Boolean(cov.get(m.month)?.thin) }));
}

const monthName = (m) => SHORT[Number(String(m).slice(5, 7)) - 1] ?? m;

function showMonth(row) {
  const lv = levelOf(row);
  $('month-detail').replaceChildren(
    h('h4', { text: `${row.month}: ${lv.icon} ${lv.label}` }),
    h('p', { text: row.reason }),
    row.thin ? h('p', { class: 'thin', text: 'Thin data: few items support this month.' }) : '',
    evidenceChips(row.evidenceIds),
  );
}

/** Render the 12-month strip plus an accessible data table. */
export function renderTimeline() {
  const rows = timelineRows();
  const strip = $('month-strip');
  if (!rows.length) {
    strip.replaceChildren();
    $('month-detail').replaceChildren(h('p', { class: 'hint', text: 'Month timeline appears after analysis.' }));
    $('month-table').replaceChildren();
    return;
  }
  const buttons = rows.map((row) => {
    const lv = levelOf(row);
    const btn = h(
      'button',
      {
        type: 'button',
        class: `month ${String(row.level).toLowerCase()}`,
        'aria-pressed': 'false',
        onclick: () => {
          buttons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
          showMonth(row);
        },
      },
      h('span', { class: 'm-name', text: monthName(row.month) }),
      h('span', { class: 'm-level', text: `${lv.icon} ${lv.label}` }),
      h('span', { class: 'm-items', text: `${row.items ?? '?'} items` }),
      row.thin ? h('span', { class: 'm-thin', text: 'Thin data' }) : '',
    );
    return btn;
  });
  strip.replaceChildren(...buttons.map((b) => h('li', {}, b)));
  $('month-detail').replaceChildren(h('p', { class: 'hint', text: 'Select a month to see why and the evidence.' }));
  $('month-table').replaceChildren(
    h('caption', { text: 'Monthly energy, item counts and data coverage' }),
    h('thead', {}, h('tr', {}, ...['Month', 'Energy', 'Items', 'Coverage', 'Why'].map((t) => h('th', { scope: 'col', text: t })))),
    h(
      'tbody',
      {},
      ...rows.map((r) =>
        h(
          'tr',
          {},
          h('th', { scope: 'row', text: r.month }),
          h('td', { text: `${levelOf(r).icon} ${levelOf(r).label}` }),
          h('td', { text: String(r.items ?? 'n/a') }),
          h('td', { text: r.thin ? 'Thin data' : 'OK' }),
          h('td', { text: r.reason }),
        ),
      ),
    ),
  );
}
