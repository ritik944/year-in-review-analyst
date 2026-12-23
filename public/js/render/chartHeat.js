// Daily activity: one button per day of the year in week columns. Selecting a day lists its entries.
import { h } from '../dom.js';
import { calendar, heatLevel } from '../chartModel.js';
import { MONTHS } from './timeline.js';
import { addTip, roving } from './chartTip.js';
import { chartCard, dataTable, emptyChart, longDate, plural } from './chartParts.js';

const TITLE = 'Daily activity';

/** Entries shown for a selected day, saying how many are not listed. */
function dayPanel(date, day) {
  const rest = day ? day.count - day.entries.length : 0;
  return [
    h('h4', { text: longDate(date) }),
    day ? '' : h('p', { class: 'hint', text: 'No entries on this day.' }),
    day?.entries.length ? h('ul', {}, ...day.entries.map((e) => h('li', { text: e.text }))) : '',
    rest
      ? h('p', {
          class: 'hint small',
          text: `${plural(rest, 'more entry', 'more entries')} not shown (at most 5 a day are listed, and private text is not kept after a reload).`,
        })
      : '',
  ];
}

/**
 * @param {{date:string, count:number, entries:{text:string}[]}[]} days
 * @param {{total:number, noDay:number, otherYears:number, busiest:{date:string, count:number}|null}} activity
 */
export function heatChart(days, { total, noDay, otherYears, busiest }) {
  const without = [
    noDay ? ` ${plural(noDay, 'entry has', 'entries have')} no exact day and ${noDay === 1 ? 'is' : 'are'} not shown.` : '',
    otherYears ? ` ${plural(otherYears, 'entry is', 'entries are')} from another year and not shown.` : '',
  ].join('');
  if (!days.length) {
    return emptyChart(TITLE, `Add entries with a full date, such as 2026-03-12: a journal, a calendar .ics or a .csv.${without}`);
  }
  const year = days[0].date.slice(0, 4);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const { days: cells, weeks, months } = calendar(year);
  const panel = h(
    'div',
    { class: 'day-entries', 'aria-live': 'polite' },
    h('p', { class: 'hint', text: 'Select a day to read its entries.' }),
  );
  let selected = null;

  const buttons = cells.map(({ date, week, weekday }) => {
    const count = byDate.get(date)?.count ?? 0;
    const label = `${longDate(date)}: ${count ? plural(count, 'entry', 'entries') : 'no entries'}`;
    const button = h('button', {
      type: 'button',
      class: `day heat-${heatLevel(count)}`,
      'aria-label': label,
      'aria-pressed': 'false',
      'data-date': date,
      onclick: () => {
        selected?.setAttribute('aria-pressed', 'false');
        selected = button;
        button.setAttribute('aria-pressed', 'true');
        panel.replaceChildren(...dayPanel(date, byDate.get(date)).filter(Boolean));
      },
    });
    button.style.setProperty('grid-column', String(week + 1));
    button.style.setProperty('grid-row', String(weekday + 2));
    addTip(button, [label]);
    return button;
  });
  roving(buttons, { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 });

  const grid = h(
    'div',
    { class: 'heat', role: 'group', 'aria-label': `Days of ${year}. Arrow keys move between days.` },
    ...months.map(({ week }, i) => {
      const name = h('span', { class: 'heat-month', 'aria-hidden': 'true', text: MONTHS[i] });
      name.style.setProperty('grid-column', `${week + 1} / span 3`);
      return name;
    }),
    ...buttons,
  );
  grid.style.setProperty('--weeks', String(weeks));
  const scale = h(
    'p',
    { class: 'heat-scale small' },
    h('span', { text: 'Entries a day:' }),
    ...['0', '1', '2', '3', '4 or more'].map((text, i) =>
      h('span', { class: 'key' }, h('i', { class: `heat-${i}`, 'aria-hidden': 'true' }), h('span', { text })),
    ),
  );
  const top = busiest ? ` The busiest day was ${longDate(busiest.date)}, with ${busiest.count} of them.` : '';
  return chartCard({
    title: `${TITLE}, ${year}`,
    summary: `${plural(total, 'entry, event or expense row', 'entries, events and expense rows')} on ${plural(days.length, 'day')}.${top}${without}`,
    drawing: [h('div', { class: 'heat-scroll' }, grid), scale, panel],
    table: dataTable(
      `Days with entries in ${year}`,
      ['Day', 'Entries', 'What was recorded'],
      days.map((d) => [
        longDate(d.date),
        d.count,
        `${d.entries.map((e) => e.text).join(' | ')}${d.count > d.entries.length ? ` (+${d.count - d.entries.length} more)` : ''}`,
      ]),
    ),
  });
}
