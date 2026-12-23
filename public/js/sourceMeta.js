// Pure helpers describing an added source (no DOM, no state: unit-testable).
import { splitEntries } from './dates.js';

/** The five kinds of input the user can bring. `paste` is the default file name for pasted text. */
export const SOURCE_KINDS = [
  { id: 'journal', title: 'Journal', hint: 'Dated notes or diary', icon: 'journal', paste: 'journal-notes.md' },
  { id: 'calendar', title: 'Calendar', hint: '.ics export', icon: 'calendar', paste: 'calendar.ics' },
  { id: 'expenses', title: 'Expenses / Activity', hint: '.csv with dates', icon: 'table', paste: 'expenses.csv' },
  { id: 'project', title: 'Project log', hint: 'Updates, tickets, releases', icon: 'project', paste: 'project-log.md' },
  { id: 'retro', title: 'Retro', hint: 'Team retrospectives', icon: 'users', paste: 'retro-notes.md' },
];

/**
 * Rough count of items in a source, for the chip label.
 * @param {string} name file name
 * @param {string} text file contents
 * @returns {number}
 */
export function countItems(name, text) {
  if (/\.ics$/i.test(name) || /BEGIN:VCALENDAR/i.test(text)) return (text.match(/BEGIN:VEVENT/gi) ?? []).length;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (/\.csv$/i.test(name)) return Math.max(0, lines.length - 1);
  const dated = splitEntries(text).filter((e) => e.month).length;
  return dated || lines.length;
}

/** Whether a source is a calendar or CSV: one event or row is one entry, and it carries its own dates. */
export const isTable = (name, text) => /\.(ics|csv)$/i.test(name) || /BEGIN:VCALENDAR/i.test(text);

/**
 * Whether a text source is poorly dated: more than a third of it belongs to no month.
 * @param {string} name file name
 * @param {string} text file contents
 */
export function needsOrganizing(name, text) {
  if (isTable(name, text)) return false;
  let all = 0;
  let undated = 0;
  for (const e of splitEntries(text)) {
    all += e.text.trim().length;
    if (!e.month) undated += e.text.trim().length;
  }
  return undated > all / 3;
}

/** @returns {string} Icon name for a source, chosen by its file name. */
export function iconForSource(name) {
  if (/\.ics$/i.test(name)) return 'calendar';
  if (/\.csv$/i.test(name)) return 'table';
  if (/retro/i.test(name)) return 'users';
  if (/project|log/i.test(name)) return 'project';
  return 'journal';
}

/**
 * Detected type label for a source chip, from extension then content.
 * @param {string} name file name
 * @param {string} text file contents
 * @returns {string}
 */
export function detectKind(name, text = '') {
  if (/\.ics$/i.test(name) || /BEGIN:VCALENDAR/i.test(text)) return 'Calendar';
  if (/\.csv$/i.test(name)) return /spend|amount|expense|cost/i.test(text.split(/\r?\n/)[0] ?? '') ? 'Expenses' : 'CSV data';
  if (/retro/i.test(name) || /^#+\s*retro/im.test(text)) return 'Retro';
  if (/project|log|release|ticket/i.test(name)) return 'Project log';
  return 'Journal';
}
