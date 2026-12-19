import { $, h, cap } from '../dom.js';
import { state } from '../state.js';
import { evidenceChips } from './chips.js';

/** Energy levels: value drives the chart's y position; the label is always shown as text too. */
export const LEVEL = {
  drained: { label: 'Drained', value: -1 },
  neutral: { label: 'Neutral', value: 0 },
  energized: { label: 'Energized', value: 1 },
};
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const KIND_LABEL = { turning_point: 'Turning point', high: 'High', low: 'Low', milestone: 'Milestone' };

/** @returns {{label:string, value:number}} */
export const levelOf = (m) => LEVEL[String(m.level).toLowerCase()] ?? { label: cap(m.level ?? 'Unknown'), value: 0 };
/** @returns {string} Short month name for 'YYYY-MM' (or the input if unparsable). */
export const monthName = (m) => MONTHS[Number(String(m).slice(5, 7)) - 1] ?? m;

/** Merge monthlyEnergy with coverage into one row per month. */
export function timelineRows(energy = state.energy, coverage = state.coverage) {
  const cov = new Map((coverage ?? []).map((c) => [c.month, c]));
  return energy.map((m) => ({ ...m, items: cov.get(m.month)?.items, thin: Boolean(cov.get(m.month)?.thin) }));
}

/** Detail panel content for one month. */
export function monthDetail(row) {
  return [
    h('h4', { text: `${monthName(row.month)}: ${levelOf(row).label}` }),
    h('p', { text: row.reason }),
    row.thin ? h('p', { class: 'pill pill-thin', text: 'Thin data' }) : '',
    evidenceChips(row.evidenceIds),
  ];
}

/** Fill the accessible data tables (months and events) behind "View as table". */
export function renderTables() {
  const rows = timelineRows();
  const head = (cols) => h('thead', {}, h('tr', {}, ...cols.map((t) => h('th', { scope: 'col', text: t }))));
  $('month-table').replaceChildren(
    h('caption', { text: 'Monthly energy, item counts and data coverage' }),
    head(['Month', 'Energy', 'Items', 'Coverage', 'Why']),
    h(
      'tbody',
      {},
      ...rows.map((r) =>
        h(
          'tr',
          {},
          h('th', { scope: 'row', text: r.month }),
          h('td', { text: levelOf(r).label }),
          h('td', { text: String(r.items ?? 'n/a') }),
          h('td', { text: r.thin ? 'Thin data' : 'OK' }),
          h('td', { text: r.reason }),
        ),
      ),
    ),
  );
  $('event-table').replaceChildren(
    h('caption', { text: 'Key events from your journals and calendar' }),
    head(['Date', 'Kind', 'Event']),
    h(
      'tbody',
      {},
      ...state.events.map((e) =>
        h('tr', {}, h('th', { scope: 'row', text: e.date }), h('td', { text: KIND_LABEL[e.kind] ?? e.kind }), h('td', { text: e.title })),
      ),
    ),
  );
}
