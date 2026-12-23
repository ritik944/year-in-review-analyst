// @ts-check
import { isoDate } from '../public/js/dates.js';
import { currencyKey } from './amounts.js';
/** Chart data computed in code from the parsed items (never by the model). The browser only draws it. */

const ENTRIES_PER_DAY = 5;
const ENTRY_CHARS = 120;
const TOP_CATEGORIES = 5;
const MAX_IDS = 501; // one more than can be marked private line by line

const round = (n) => Math.round(n * 100) / 100;
const sum = (values) => round(values.reduce((a, b) => a + b, 0));
const monthsOf = (year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

/** Entries per day of `year`. Entries dated only to a month, or not at all, are counted in `noDay`; the rest are counted too. */
function activity(items, year) {
  const byDay = new Map();
  let noDay = 0;
  let otherYears = 0;
  for (const it of items) {
    if (it.cont) continue; // a later part of a long entry, already counted
    if (it.date && isoDate(...it.date.split('-'))) {
      if (!it.date.startsWith(year)) {
        otherYears += 1;
        continue;
      }
      const day = byDay.get(it.date) ?? { date: it.date, count: 0, entries: [] };
      byDay.set(it.date, day);
      day.count += 1;
      if (day.entries.length < ENTRIES_PER_DAY) day.entries.push({ id: it.id, text: it.text.slice(0, ENTRY_CHARS) });
    } else if (!it.month || it.month.startsWith(year)) noDay += 1;
    else otherYears += 1;
  }
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  const top = days.reduce((best, d) => (!best || d.count > best.count ? d : best), null);
  return {
    days,
    activity: { total: days.reduce((n, d) => n + d.count, 0), noDay, otherYears, busiest: top && { date: top.date, count: top.count } },
  };
}

/** Meeting hours per month. */
function load(items, year) {
  const months = monthsOf(year).map((month) => ({
    month,
    hours: sum(items.filter((it) => it.month === month && !it.cont).map((it) => it.hours ?? 0)),
  }));
  const total = sum(months.map((m) => m.hours));
  const peak = total > 0 ? months.reduce((a, b) => (b.hours > a.hours ? b : a)) : null;
  return { months, total, peak };
}

/**
 * The currencies of the amounts, each with its own total. Amounts are never converted, so with more than one group
 * the chart has to say that it adds them up as plain numbers. `name` is '' for amounts that name no currency.
 */
function currencies(rows) {
  const groups = new Map();
  for (const it of rows) {
    const key = currencyKey(it.currency ?? '');
    const group = groups.get(key) ?? { name: it.currency ?? '', total: 0 };
    group.total = round(group.total + it.amount);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Net spend per month and category. A refund (negative amount) lowers its category in its month, which may
 * end below zero. The five biggest categories of the year are kept; the rest fold into "Other".
 */
function spend(items, year) {
  const amounts = items.filter((it) => !it.cont && Number.isFinite(it.amount));
  const rows = amounts.filter((it) => it.month?.startsWith(year));
  const names = new Map(); // lower-case key -> first spelling seen
  const keyOf = (it) => {
    const name = it.category?.trim() ?? '';
    const key = name.toLowerCase();
    if (!key || key === 'uncategorized') return '';
    if (!names.has(key)) names.set(key, name);
    return key;
  };
  const totals = new Map();
  for (const it of rows) totals.set(keyOf(it), round((totals.get(keyOf(it)) ?? 0) + it.amount));
  const top = [...totals.keys()]
    .filter((key) => key && key !== 'other')
    .sort((a, b) => totals.get(b) - totals.get(a) || a.localeCompare(b))
    .slice(0, TOP_CATEGORIES);
  const groups = [
    ...top.map((key) => ({ kind: 'category', name: names.get(key), has: (k) => k === key })),
    { kind: 'other', name: 'Other', has: (k) => k !== '' && !top.includes(k) },
    { kind: 'none', name: 'Uncategorized', has: (k) => k === '' },
  ].filter((g) => [...totals.keys()].some(g.has));
  const totalOf = (list) => sum(list.map((it) => it.amount));
  return {
    series: groups.map((g) => {
      const own = rows.filter((it) => g.has(keyOf(it)));
      const series = { kind: g.kind, name: g.name, total: totalOf(own) };
      // A category name is source text: its rows' ids let the browser keep a private one out of storage.
      return g.kind === 'category' ? { ...series, ids: own.slice(0, MAX_IDS).map((it) => it.id) } : series;
    }),
    months: monthsOf(year).map((month) => {
      const inMonth = rows.filter((it) => it.month === month);
      return { month, values: groups.map((g) => totalOf(inMonth.filter((it) => g.has(keyOf(it))))), total: totalOf(inMonth) };
    }),
    total: totalOf(rows),
    refunds: rows.filter((it) => it.amount < 0).length,
    undated: amounts.filter((it) => !it.month).length,
    otherYears: amounts.filter((it) => it.month && !it.month.startsWith(year)).length,
    unread: items.filter((it) => it.unread === 'amount').length,
    noColumn: items.some((it) => it.unread === 'column'),
    currencies: currencies(rows),
  };
}

/**
 * @param {(import('./ingest.js').EvidenceItem & {cont?: boolean})[]} items
 * @param {string} year the reviewed year, 'YYYY'
 */
export const buildCharts = (items, year) => ({ ...activity(items, year), load: load(items, year), spend: spend(items, year) });
