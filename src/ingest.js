// @ts-check
/**
 * Pure, deterministic ingestion: raw source text -> evidence items + monthly stats.
 * @typedef {{id:string, sourceId:string, date:string|null, month:string|null, text:string, amount?:number, category?:string, hours?:number}} EvidenceItem
 */
import { LruCache, sha256 } from './cache.js';

const MAX_TEXT = 300;
const DATE_RE = /(\d{4})-(\d{2})-(\d{2})/;

/** @param {string|null} date */
const monthOf = (date) => (date ? date.slice(0, 7) : null);
const clip = (s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

/** Minimal CSV line splitter supporting quoted fields. */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** @returns {EvidenceItem[]} */
function ingestCsv(sourceId, lines) {
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = (re) => header.findIndex((h) => re.test(h));
  const [iDate, iAmt, iCat] = [col(/date|day|when/), col(/amount|cost|price|total|spend/), col(/categ|type|tag/)];
  const items = [];
  lines.slice(1).forEach((line, idx) => {
    if (!line.trim()) return;
    const cells = splitCsvLine(line);
    const date = (cells[iDate] ?? '').match(DATE_RE)?.[0] ?? null;
    const amount = Number.parseFloat(cells[iAmt]);
    const item = {
      id: `${sourceId}-L${idx + 2}`,
      sourceId,
      date,
      month: monthOf(date),
      text: clip(header.map((h, i) => `${h}: ${cells[i] ?? ''}`).join(', ')),
    };
    if (Number.isFinite(amount)) item.amount = amount;
    if (iCat >= 0 && cells[iCat]) item.category = cells[iCat];
    items.push(item);
  });
  return items;
}

/** Text/markdown: a dated heading or dated line starts an entry; following lines belong to it. */
function ingestText(sourceId, lines) {
  const items = [];
  let current = null;
  const flush = () => {
    if (current && current.text.trim()) items.push({ ...current, text: clip(current.text) });
    current = null;
  };
  lines.forEach((line, idx) => {
    const date = line.match(DATE_RE)?.[0];
    if (date) {
      flush();
      const rest = line
        .replace(/^#+\s*/, '')
        .replace(DATE_RE, '')
        .replace(/^[\s:\-–]+/, '');
      current = { id: `${sourceId}-L${idx + 1}`, sourceId, date, month: monthOf(date), text: rest };
    } else if (line.trim()) {
      if (!current) current = { id: `${sourceId}-L${idx + 1}`, sourceId, date: null, month: null, text: '' };
      current.text += ` ${line}`;
    }
  });
  flush();
  return items;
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

const unescapeIcs = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');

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
      const summary = clip(unescapeIcs(event.props.SUMMARY ?? 'Untitled event'));
      const item = {
        id: `${sourceId}-L${event.n}`,
        sourceId,
        date: start?.date ?? null,
        month: monthOf(start?.date ?? null),
        text: hours > 0 ? `${summary} (${hours}h)` : summary,
      };
      if (hours > 0) item.hours = hours;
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
  const isCsv = /\.csv$/i.test(source.name) && lines.length > 1;
  return isCsv ? ingestCsv(source.id, lines) : ingestText(source.id, lines);
}

/** @param {EvidenceItem[]} items */
export function monthlyStats(items) {
  /** @type {Record<string,{entries:number, spend:number, meetingHours:number}>} */
  const stats = {};
  for (const it of items) {
    if (!it.month) continue;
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
  for (const it of items) if (it.month) years[it.month.slice(0, 4)] = (years[it.month.slice(0, 4)] ?? 0) + 1;
  const year = Object.entries(years).sort((a, b) => b[1] - a[1])[0]?.[0] ?? String(new Date().getFullYear());
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const count = items.filter((it) => it.month === month).length;
    return { month, items: count, thin: count < THIN_BELOW };
  });
}
