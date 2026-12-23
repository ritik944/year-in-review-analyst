// @ts-check
/**
 * Pure, deterministic ingestion: raw source text -> evidence items + monthly stats.
 * @typedef {{id:string, sourceId:string, date:string|null, month:string|null, text:string, amount?:number, category?:string, hours?:number,
 *   currency?: string, unread?: 'amount'|'column', cont?: boolean, truncated?: boolean}} EvidenceItem
 *   `date` null with a `month` is month-only; `cont` marks the 2nd and later parts of a long entry; `truncated` the last
 *   kept part of an entry that had more text; `unread` a CSV row whose amount is not clear, or that has no amount column
 */
import { LruCache, sha256 } from './cache.js';
import { splitEntries, cellDate } from '../public/js/dates.js';
import { splitText, PART_CHARS as MAX_TEXT, MAX_PARTS } from '../public/js/textParts.js';
import { partId } from '../public/js/evidenceId.js';
import { readCsv, column, isCsv } from '../public/js/csv.js';
import { readAmounts, headerCurrency, currencyOf } from './amounts.js';

/** @param {string|null} date */
const monthOf = (date) => (date ? date.slice(0, 7) : null);

/** One line of text, cut at MAX_TEXT; `truncated` says that it was. */
function clip(raw) {
  const text = raw.replace(/\s+/g, ' ').trim();
  return { text: text.slice(0, MAX_TEXT), ...(text.length > MAX_TEXT && { truncated: true }) };
}

/** @returns {EvidenceItem[]} one item per row. Dates and amounts are read with the whole column in view. */
function ingestCsv(sourceId, text) {
  const { names, header, rows, iDate, order } = readCsv(text);
  const iAmt = column(header, /amount|cost|price|total|spend/);
  const iCat = column(header, /categ|type|tag/);
  const iCur = column(header, /currency/);
  const cell = (row, i) => row.cells[i]?.text ?? '';
  const amounts = readAmounts(rows.map((row) => cell(row, iAmt)));
  const named = headerCurrency(names[iAmt] ?? '');
  return rows.map((row, i) => {
    const when = cellDate(cell(row, iDate), order);
    /** @type {EvidenceItem} */
    const item = {
      id: `${sourceId}-L${row.n}`,
      sourceId,
      date: when?.date ?? null,
      month: when?.month ?? null,
      ...clip(header.map((h, c) => `${h}: ${cell(row, c)}`).join(', ')),
    };
    const found = amounts[i];
    if (iAmt < 0) item.unread = 'column';
    else if (found?.unread) item.unread = 'amount';
    else if (found) {
      item.amount = found.amount;
      const currency = found.currency || currencyOf(cell(row, iCur)) || named;
      if (currency) item.currency = currency;
    }
    if (cell(row, iCat)) item.category = cell(row, iCat);
    return item;
  });
}

/** Text/markdown: one item per entry (see dates.js), a long entry as up to MAX_PARTS items. */
function ingestText(sourceId, text) {
  return splitEntries(text).flatMap(({ line, date, month, text: body }) => {
    const parts = splitText(body.replace(/\s+/g, ' ').trim(), MAX_TEXT);
    return parts.slice(0, MAX_PARTS).map((part, n) => {
      const item = { id: partId(sourceId, line, n), sourceId, date, month, text: part };
      if (n > 0) item.cont = true;
      if (n === MAX_PARTS - 1 && parts.length > MAX_PARTS) item.truncated = true;
      return item;
    });
  });
}

/** Unfold RFC 5545 continuation lines, remembering each logical line's 1-based start line. */
function unfoldIcs(lines) {
  /** @type {{n:number, text:string}[]} */
  const out = [];
  lines.forEach((line, idx) => {
    if (/^[ \t]/.test(line) && out.length) out[out.length - 1].text += line.slice(1);
    else out.push({ n: idx + 1, text: line });
  });
  return out;
}

/** Parse DTSTART/DTEND values (YYYYMMDD[THHMMSS[Z]]) to epoch ms (UTC) and an ISO date. */
function parseIcsDate(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?/.exec(value ?? '');
  if (!m) return null;
  const [, y, mo, d, h, mi, sec] = m;
  return { date: `${y}-${mo}-${d}`, ms: Date.UTC(+y, +mo - 1, +d, +(h ?? 0), +(mi ?? 0), +(sec ?? 0)), allDay: h === undefined };
}

const unescapeIcs = (v) => v.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c));

/** @returns {EvidenceItem[]} one item per VEVENT: SUMMARY plus duration in hours. */
function ingestIcs(sourceId, lines) {
  const items = [];
  let event = null;
  for (const { n, text } of unfoldIcs(lines)) {
    if (/^BEGIN:VEVENT/i.test(text)) event = { n, props: {} };
    else if (/^END:VEVENT/i.test(text) && event) {
      const start = parseIcsDate(event.props.DTSTART);
      const end = parseIcsDate(event.props.DTEND);
      const hours = start && end && !start.allDay ? Math.round(((end.ms - start.ms) / 3_600_000) * 100) / 100 : undefined;
      const { text: summary, truncated } = clip(unescapeIcs(event.props.SUMMARY ?? 'Untitled event'));
      const item = {
        id: `${sourceId}-L${event.n}`,
        sourceId,
        date: start?.date ?? null,
        month: monthOf(start?.date ?? null),
        text: hours > 0 ? `${summary} (${hours}h)` : summary,
      };
      if (hours > 0) item.hours = hours;
      if (truncated) item.truncated = true;
      items.push(item);
      event = null;
    } else if (event) {
      const m = /^([A-Z-]+)(?:;[^:]*)?:(.*)$/i.exec(text);
      if (m) event.props[m[1].toUpperCase()] ??= m[2];
    }
  }
  return items;
}

/** @type {LruCache<EvidenceItem[]>} */
const parsed = new LruCache({ max: 50, ttlMs: 30 * 60_000 });

/**
 * Parse one source into evidence items. Results are memoized by content hash, so repeated calls
 * (every ask/challenge/plan/story request) do not re-parse; treat the returned array as read-only.
 * @param {{id:string, name:string, text:string}} source
 * @returns {EvidenceItem[]}
 */
export function ingestSource(source) {
  const key = sha256(source.id, source.name, source.text);
  const hit = parsed.get(key);
  if (hit) return hit;
  const items = parseSource(source);
  parsed.set(key, items);
  return items;
}

/** @param {{id:string, name:string, text:string}} source @returns {EvidenceItem[]} */
function parseSource(source) {
  const lines = source.text.split(/\r?\n/);
  if (/\.ics$/i.test(source.name) || /BEGIN:VCALENDAR/i.test(source.text)) return ingestIcs(source.id, lines);
  return isCsv(source.name) && lines.length > 1 ? ingestCsv(source.id, source.text) : ingestText(source.id, source.text);
}

/** @param {EvidenceItem[]} items */
export function monthlyStats(items) {
  /** @type {Record<string,{entries:number, spend:number, meetingHours:number}>} */
  const stats = {};
  for (const it of items) {
    if (!it.month || it.cont) continue;
    const m = (stats[it.month] ??= { entries: 0, spend: 0, meetingHours: 0 });
    m.entries += 1;
    if (typeof it.amount === 'number') m.spend += it.amount;
    if (typeof it.hours === 'number') m.meetingHours += it.hours;
  }
  for (const m of Object.values(stats)) {
    m.spend = Math.round(m.spend * 100) / 100;
    m.meetingHours = Math.round(m.meetingHours * 100) / 100;
  }
  return stats;
}

const THIN_BELOW = 3;

/**
 * Per-month evidence coverage for all 12 months of the (most common) year in the data.
 * @param {EvidenceItem[]} items
 * @returns {{month:string, items:number, thin:boolean}[]}
 */
export function coverage(items) {
  /** @type {Record<string,number>} */
  const years = {};
  for (const it of items) if (it.month && !it.cont) years[it.month.slice(0, 4)] = (years[it.month.slice(0, 4)] ?? 0) + 1;
  const year = Object.entries(years).sort((a, b) => b[1] - a[1])[0]?.[0] ?? String(new Date().getFullYear());
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const count = items.filter((it) => it.month === month && !it.cont).length;
    return { month, items: count, thin: count < THIN_BELOW };
  });
}
