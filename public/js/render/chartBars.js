// Monthly column charts: meeting load with energy under it, and spend stacked by category.
import { h } from '../dom.js';
import { niceTicks, spendDomain, stackSegments } from '../chartModel.js';
import { addTip, roving } from './chartTip.js';
import { levelClass, levelLabel, longMonth, monthLabel } from './yearParts.js';
import { chartCard, dataTable, emptyChart, monthTick, num, plural } from './chartParts.js';

const compact = (n) => n.toLocaleString('en', { notation: 'compact', maximumFractionDigits: 1 });
const MARK = { energized: '\u25B2', neutral: '\u25CF', drained: '\u25BC' };

/**
 * Twelve month columns on one value axis. Each column is a button whose name carries its numbers.
 * @param {{month:string, values:number[], label:string, tip:string[]}[]} columns
 * @param {{min:number, max:number}} domain
 * @param {string[]} classes colour class per series
 * @param {(n:number)=>string} format axis labels
 */
function plot(columns, domain, classes, format) {
  const ticks = niceTicks(domain.min, domain.max);
  const range = { min: ticks[0], max: ticks.at(-1) };
  const at = (value) => `${((value - range.min) / (range.max - range.min)) * 100}%`;
  const lines = ticks.map((value) => {
    const line = h('div', { class: `grid-line${value === 0 ? ' is-zero' : ''}` }, h('span', { text: format(value) }));
    line.style.setProperty('bottom', at(value));
    return line;
  });
  const buttons = columns.map((col) => {
    const segments = stackSegments(col.values, range);
    const topUp = segments.findLast((s) => s.value > 0);
    const button = h(
      'button',
      { type: 'button', class: 'column', 'aria-label': col.label },
      ...segments.map((s) => {
        const end = s === topUp ? ' is-top' : s.value < 0 ? ' is-below' : '';
        const bar = h('span', { class: `seg ${classes[s.series]}${end}` });
        // A refund hangs from its top edge, so the minimum height grows it away from the zero line, not above it.
        if (s.value < 0) bar.style.setProperty('top', `${100 - s.bottom - s.height}%`);
        else bar.style.setProperty('bottom', `${s.bottom}%`);
        bar.style.setProperty('height', `${s.height}%`);
        return bar;
      }),
    );
    addTip(button, col.tip);
    return button;
  });
  roving(buttons);
  return h(
    'div',
    { class: 'plot' },
    h('div', { class: 'grid-lines', 'aria-hidden': 'true' }, ...lines),
    h('div', { class: 'columns' }, ...buttons),
  );
}

const axisRow = () => h('div', { class: 'x-axis' }, ...Array.from({ length: 12 }, (_, i) => monthTick(i)));

/**
 * @param {{months:{month:string, hours:number}[], total:number, peak:{month:string, hours:number}|null}} load
 * @param {{level:string|null, items:number|null}[]} rows the 12 month rows of the yearline (yearModel.js)
 */
export function loadChart({ months, total, peak }, rows) {
  if (!peak) return emptyChart('Meeting load and energy', 'Add a calendar .ics export with timed events to see meeting hours by month.');
  const columns = months.map((m, i) => {
    const text = `${longMonth(m.month)}: ${plural(m.hours, 'meeting hour')}, ${monthLabel(rows[i])}`;
    return { month: m.month, values: [m.hours], label: text, tip: [text] };
  });
  const energy = h(
    'ol',
    { class: 'energy-strip plain', 'aria-label': 'Energy by month' },
    ...rows.map((m) =>
      h(
        'li',
        { class: levelClass(m.level) },
        h('span', { class: 'mark', 'aria-hidden': 'true', text: MARK[m.level] ?? '\u2013' }),
        h('span', { class: 'sr-only', text: `${longMonth(m.month)}: ` }),
        h('span', { class: 'word', text: monthLabel(m) }),
      ),
    ),
  );
  const unrated = rows.filter((m) => !m.level).length;
  const year = months[0].month.slice(0, 4);
  return chartCard({
    title: 'Meeting load and energy',
    summary: `${plural(total, 'meeting hour')} in ${year}, most in ${longMonth(peak.month)} (${num(peak.hours)}).${
      unrated ? ` ${plural(unrated, 'month has', 'months have')} no energy rating.` : ''
    }`,
    drawing: [
      h('h4', { text: 'Meeting hours' }),
      plot(columns, { min: 0, max: peak.hours }, ['c-load'], compact),
      axisRow(),
      h('h4', { text: 'Energy' }),
      energy,
      h('p', {
        class: 'energy-key small',
        text: `${MARK.energized} ${levelLabel('energized')}  ${MARK.neutral} ${levelLabel('neutral')}  ${MARK.drained} ${levelLabel('drained')}  \u2013 ${levelLabel(null)} or no data`,
      }),
    ],
    table: dataTable(
      `Meeting hours and energy by month, ${year}`,
      ['Month', 'Meeting hours', 'Energy'],
      months.map((m, i) => [longMonth(m.month), num(m.hours), monthLabel(rows[i])]),
    ),
  });
}

/**
 * @param {{series:{kind:string, name:string, total:number}[], months:{month:string, values:number[], total:number}[],
 *   total:number, refunds:number, undated:number, otherYears:number, unread:number, noColumn:boolean,
 *   currencies:{name:string, total:number}[]}} spend
 */
export function spendChart({ series, months, total, refunds, undated, otherYears, unread, noColumn, currencies }) {
  const year = months[0].month.slice(0, 4);
  const left = (n, one, many) => (n ? ` ${plural(n, `amount ${one}`, `amounts ${many}`)} not included.` : '');
  const missing = [
    left(undated, 'has no date and is', 'have no date and are'),
    left(otherYears, `is dated outside ${year} and is`, `are dated outside ${year} and are`),
    left(unread, 'could not be read and is', 'could not be read and are'),
  ].join('');
  if (!series.length) {
    let hint = 'Add a .csv with date, amount and category columns.';
    if (missing) hint = `Your .csv was read, but no amount could be used.${missing}`;
    else if (noColumn) hint = 'Your .csv has no column named amount, cost, price, total or spend.';
    return emptyChart('Spend by category', `${hint}${unread ? ' Write amounts like 1200.50 or $1,200.50.' : ''}`);
  }
  const symbol = currencies.length === 1 ? currencies[0].name : '';
  const money = (n, format = num, mark = symbol) =>
    `${n < 0 ? '-' : ''}${mark}${/[a-z]$/i.test(mark) ? '\u00a0' : ''}${format(Math.abs(n))}`;
  const each = currencies.map((c) => (c.name ? money(c.total, num, c.name) : `${money(c.total)} with no currency named`));
  const mixed = each.length > 1 ? ` This mixes currencies: ${each.join(' and ')} are added up as plain numbers, not converted.` : '';
  let slot = 0;
  const classes = series.map((s) => (s.kind === 'category' ? `c-${++slot}` : `c-${s.kind}`));
  const columns = months.map((m) => ({
    month: m.month,
    values: m.values,
    label: `${longMonth(m.month)}: ${money(m.total)} net. ${series.flatMap((s, i) => (m.values[i] ? [`${s.name} ${money(m.values[i])}`] : [])).join(', ')}`,
    tip: [
      `${longMonth(m.month)}: ${money(m.total)}`,
      ...series.flatMap((s, i) => (m.values[i] ? [`${s.name}: ${money(m.values[i])}`] : [])),
    ],
  }));
  const [min, max] = spendDomain(months);
  const largest = series.filter((s) => s.kind === 'category').sort((a, b) => b.total - a.total)[0];
  const refundNote = refunds
    ? ` Includes ${plural(refunds, 'refund')} (negative amounts), taken off their category in their month; a category below zero is drawn under the line.`
    : '';
  return chartCard({
    title: 'Spend by category',
    summary: `${money(total)} net in ${year}.${largest ? ` Largest category: ${largest.name} (${money(largest.total)}).` : ''}${mixed}${refundNote}${missing}`,
    drawing: [
      h(
        'ul',
        { class: 'chart-legend plain', 'aria-label': 'Categories' },
        ...series.map((s, i) => h('li', {}, h('i', { class: classes[i], 'aria-hidden': 'true' }), h('span', { text: s.name }))),
      ),
      plot(columns, { min, max }, classes, (n) => money(n, compact)),
      axisRow(),
    ],
    table: dataTable(
      `Spend by category and month, ${year}`,
      ['Month', ...series.map((s) => s.name), 'Total'],
      [
        ...months.map((m) => [longMonth(m.month), ...m.values.map((v) => money(v)), money(m.total)]),
        ['Year', ...series.map((s) => money(s.total)), money(total)],
      ],
    ),
  });
}
