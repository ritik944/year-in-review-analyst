// Small pieces shared by the three yearline views and the detail panel.
import { h } from '../dom.js';
import { LEVEL, MONTHS } from './timeline.js';

export const KIND_ICON = { turning_point: 'diamond', high: 'up', low: 'down', milestone: 'dot' };
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Index 0..11 of 'YYYY-MM' or 'YYYY-MM-DD'. */
export const monthIndex = (date) => Number(date.slice(5, 7)) - 1;
export const longMonth = (date) => MONTH_LONG[monthIndex(date)] ?? date;

/** "23 Feb", with the year added when it is not the year on screen. A month-only date is "Feb 2026". */
export function shortDate(date, year) {
  const y = date.slice(0, 4);
  if (date.length === 7) return `${MONTHS[monthIndex(date)]} ${y}`;
  return `${Number(date.slice(8, 10))} ${MONTHS[monthIndex(date)]}${y === year ? '' : ` ${y}`}`;
}

/** "23 Feb 2026", or "Feb 2026" when only the month is known. */
export const fullDate = (date) => (date.length === 7 ? shortDate(date) : `${shortDate(date, date.slice(0, 4))} ${date.slice(0, 4)}`);

/** An event's date on the yearline: "23 Feb", or "about 23 Feb" when the lines it cites have no date. */
export const eventDate = (e, year) => `${e.guessed ? 'about ' : ''}${shortDate(e.date, year)}`;

export const levelLabel = (level) => LEVEL[level]?.label ?? 'Not rated';
/** Energy of a month row. "No data" only when there really are no entries. */
export const monthLabel = (m) => (m.level || m.items ? levelLabel(m.level) : 'No data');
/** Class that carries the month's energy colour. */
export const levelClass = (level) => `m-${level ?? 'none'}`;
export const thinPill = () => h('span', { class: 'pill pill-thin', text: 'Thin data' });
export const entriesText = (items) => (items == null ? '' : `${items} ${items === 1 ? 'entry' : 'entries'}`);
export const rolePill = () => h('span', { class: 'ev-role' });

/** Short line under a wave view about events it cannot draw. */
export function outsideNote(model) {
  const n = model.outside.length;
  if (!n) return '';
  return h('p', {
    class: 'hint year-note',
    text: `${n} ${n === 1 ? 'event falls' : 'events fall'} outside ${model.year} and ${n === 1 ? 'is' : 'are'} only in the table.`,
  });
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
