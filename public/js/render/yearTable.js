// Table view: every month and event, with the month's energy, reason and coverage.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { KIND_LABEL, MONTHS } from './timeline.js';
import { KIND_ICON, entriesText, levelClass, longMonth, monthIndex, monthLabel, rolePill, eventDate, thinPill } from './yearParts.js';

const COLUMNS = ['Month', 'Energy and why', 'Event', 'Kind', 'Date', 'Entries'];

/**
 * @param {Object} model from buildYear
 * @param {(sel:Object) => void} select
 */
export function createTable(model, select) {
  const monthButtons = new Map(); // month -> button
  const eventButtons = new Map(); // event id -> button
  const rows = [];
  const inYear = (month) => month.startsWith(model.year);

  /** One row for an event of a month, or for a month without events. */
  function row(m, e, first) {
    const name = inYear(m.month) ? longMonth(m.month) : `${MONTHS[monthIndex(m.month)]} ${m.month.slice(0, 4)}`;
    let month = h('span', { class: 'tb-again', text: name });
    if (first) {
      month = h(
        'button',
        { type: 'button', class: 'tb-month', 'aria-pressed': 'false', onclick: () => select({ type: 'month', month: m.month }) },
        name,
      );
      monthButtons.set(m.month, month);
    }
    let cell = h('span', { class: 'hint', text: 'No key event' });
    if (e) {
      const button = h('button', {
        type: 'button',
        class: 'link-btn tb-ev',
        'aria-pressed': 'false',
        'data-id': e.id,
        onclick: () => select({ type: 'event', id: e.id }),
        text: e.title,
      });
      eventButtons.set(e.id, button);
      cell = h('div', {}, button, rolePill());
    }
    const tr = h(
      'tr',
      { class: levelClass(m.level), 'data-month': m.month },
      h('th', { scope: 'row' }, month),
      h(
        'td',
        { class: 'tb-energy' },
        h('span', { class: 'en' }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), monthLabel(m)),
        first && m.reason ? h('p', { class: 'tb-why', text: m.reason }) : '',
      ),
      h('td', { class: 'tb-event' }, cell),
      h(
        'td',
        { class: 'tb-kind' },
        e ? h('span', { class: `kd kind-${e.kind}` }, icon(KIND_ICON[e.kind], { size: 14 }), KIND_LABEL[e.kind]) : '',
      ),
      h('td', { class: 'tb-date', text: e ? eventDate(e, model.year) : '' }),
      h(
        'td',
        { class: 'tb-entries' },
        first && inYear(m.month) ? h('span', { text: entriesText(m.items) || 'n/a' }) : '',
        first && m.thin ? thinPill() : '',
      ),
    );
    rows.push(tr);
    return tr;
  }

  const monthRows = (m) => (m.events.length ? m.events : [null]).map((e, i) => row(m, e, i === 0));
  // Months and events from other years follow the year itself, so nothing is left out.
  const extra = [...new Set([...model.otherMonths.map((m) => m.month), ...model.outside.map((e) => e.date.slice(0, 7))])].sort();
  const extraRows = extra.flatMap((month) =>
    monthRows(
      model.otherMonths.find((m) => m.month === month) ?? {
        month,
        level: null,
        reason: `Outside ${model.year}.`,
        items: null,
        thin: false,
        events: model.outside.filter((e) => e.date.startsWith(month)),
      },
    ),
  );
  const body = h('tbody', {}, ...model.months.flatMap(monthRows), ...extraRows);
  const el = h(
    'table',
    { class: 'ytab' },
    h('caption', { text: `Every month of ${model.year}, its energy and key events` }),
    h('thead', {}, h('tr', {}, ...COLUMNS.map((t) => h('th', { scope: 'col', text: t })))),
    body,
  );
  const holder = h('tr', { class: 'tb-detail' }, h('td', { colspan: COLUMNS.length }));

  const eventOf = (sel) => (sel.type === 'path' ? sel.ids[0] : sel.id);
  const target = (sel) => (sel.type === 'month' ? monthButtons.get(sel.month) : eventButtons.get(eventOf(sel))) ?? null;

  function mark(marks) {
    for (const [id, b] of eventButtons) {
      b.setAttribute('aria-pressed', String(id === marks.event));
      b.nextElementSibling.textContent = marks.role(id);
      b.closest('tr').classList.toggle('is-sel', id === marks.event);
      b.closest('tr').classList.toggle('in-lin', Boolean(marks.lit?.has(id)));
    }
    for (const [month, b] of monthButtons) {
      b.setAttribute('aria-pressed', String(month === marks.month));
      b.closest('tr').classList.toggle('is-month', month === marks.month);
    }
  }

  return {
    el,
    draw: () => {},
    mark,
    target,
    /** Narrow screens: show the panel in a row of its own under the selection. */
    insert: (detail, sel) => {
      const tr = target(sel)?.closest('tr') ?? rows[rows.length - 1];
      holder.firstChild.append(detail);
      tr.after(holder);
    },
    /** Remove the detail row when the panel moves elsewhere. */
    release: () => holder.remove(),
  };
}
