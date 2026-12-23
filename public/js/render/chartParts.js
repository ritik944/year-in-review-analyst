// Pieces shared by the three charts: the card with its "Show as table" switch, tables and number formats.
import { h, uniqueId, plural } from '../dom.js';
import { MONTHS } from './timeline.js';
import { longMonth } from './yearParts.js';
import { hideTip } from './chartTip.js';

export const num = (n) => n.toLocaleString('en', { maximumFractionDigits: 2 });
/** "12 March 2026" */
export const longDate = (date) => `${Number(date.slice(8, 10))} ${longMonth(date)} ${date.slice(0, 4)}`;
export { plural };

/** Month name under a column: short where it fits, one letter on narrow screens. */
export const monthTick = (i) =>
  h(
    'span',
    { class: 'x-tick', 'aria-hidden': 'true' },
    h('span', { class: 'x-long', text: MONTHS[i] }),
    h('span', { class: 'x-short', text: MONTHS[i][0] }),
  );

/**
 * @param {string} caption
 * @param {string[]} head
 * @param {(string|number)[][]} rows the first cell of each row is its header
 */
export function dataTable(caption, head, rows) {
  return h(
    'div',
    // A scrollable region needs to be reachable by keyboard.
    { class: 'chart-table', tabindex: '0', role: 'region', 'aria-label': caption },
    h(
      'table',
      {},
      h('caption', { text: caption }),
      h('thead', {}, h('tr', {}, ...head.map((text) => h('th', { scope: 'col', text })))),
      h(
        'tbody',
        {},
        ...rows.map(([first, ...rest]) =>
          h('tr', {}, h('th', { scope: 'row', text: String(first) }), ...rest.map((cell) => h('td', { text: String(cell) }))),
        ),
      ),
    ),
  );
}

/**
 * A chart card: heading, text summary, the drawing and its table alternative.
 * @param {{title:string, summary:string, drawing:(Node|string)[], table:HTMLElement}} parts
 */
export function chartCard({ title, summary, drawing, table }) {
  const id = uniqueId('chart');
  const plot = h('div', {}, ...drawing);
  table.hidden = true;
  const toggle = h('button', {
    type: 'button',
    class: 'secondary small',
    'aria-pressed': 'false',
    'aria-describedby': id,
    text: 'Show as table',
    onclick: () => {
      table.hidden = !table.hidden;
      plot.hidden = !table.hidden;
      toggle.setAttribute('aria-pressed', String(!table.hidden));
      hideTip();
    },
  });
  return h(
    'section',
    { class: 'chart', 'aria-labelledby': id },
    h('div', { class: 'chart-head' }, h('h3', { id, text: title }), toggle),
    h('p', { class: 'chart-summary', text: summary }),
    plot,
    table,
  );
}

/** Stand-in for a chart with no data: says what to add. */
export const emptyChart = (title, hint) =>
  h('p', { class: 'hint chart-empty' }, h('strong', { text: `${title}: no data. ` }), h('span', { text: hint }));
