// Google Calendar events -> the .ics text src/ingest.js reads. Pure.
// Times are written as the wall clock shown in the event's own dateTime, so an event keeps its local date;
// the end is start + true duration, so hours stay right across time zones and clock changes.

import { MAX_TEXT_CHARS } from '../textParts.js';

const HEAD = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Yearline//Google Calendar//EN\r\n';
const FOOT = 'END:VCALENDAR\r\n';
const LINE_BYTES = 75;

const escapeText = (s) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/[;,]/g, '\\$&')
    .replace(/\r\n|[\r\n\u2028\u2029]/g, '\\n');

/** RFC 5545 folding: at most 75 bytes a line, never inside a character. */
function fold(line) {
  const encoder = new TextEncoder();
  let out = '';
  let used = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (used + size > LINE_BYTES) {
      out += '\r\n ';
      used = 1;
    }
    out += ch;
    used += size;
  }
  return out;
}

const wallClock = (ms) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '');

const startOf = (event) => event.lines[0].split(':')[1];

/** @returns {{date:string, lines:string[]}|null} */
function times({ start, end }) {
  if (start?.date) {
    const lines = [`DTSTART;VALUE=DATE:${start.date.replaceAll('-', '')}`];
    if (end?.date) lines.push(`DTEND;VALUE=DATE:${end.date.replaceAll('-', '')}`);
    return { date: start.date, lines };
  }
  const local = start?.dateTime?.slice(0, 19);
  const localMs = Date.parse(`${local}Z`);
  if (Number.isNaN(localMs)) return null;
  const length = Date.parse(end?.dateTime) - Date.parse(start.dateTime);
  const lines = [`DTSTART:${wallClock(localMs)}`];
  if (length > 0) lines.push(`DTEND:${wallClock(localMs + length)}`);
  return { date: local.slice(0, 10), lines };
}

/**
 * Cancelled events and events dated outside `year` are skipped. When the text would pass `limit`,
 * the earliest events are kept.
 * @param {Array<{summary?:string, status?:string, start?:Object, end?:Object}>} events
 * @param {{year:number, limit?:number}} options
 * @returns {{text:string, count:number, total:number, lastDate:string|null}} `count` of `total` events fitted
 */
export function eventsToIcs(events, { year, limit = MAX_TEXT_CHARS }) {
  const dated = events
    .filter((e) => e.status !== 'cancelled')
    .map((e) => ({ ...times(e), summary: e.summary?.trim() || 'Untitled event' }))
    .filter((e) => e.date?.startsWith(`${year}-`))
    .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  let body = '';
  let count = 0;
  for (const e of dated) {
    const block = `${['BEGIN:VEVENT', ...e.lines, `SUMMARY:${escapeText(e.summary)}`, 'END:VEVENT'].map(fold).join('\r\n')}\r\n`;
    if (HEAD.length + body.length + block.length + FOOT.length > limit) break;
    body += block;
    count += 1;
  }
  return { text: HEAD + body + FOOT, count, total: dated.length, lastDate: count ? dated[count - 1].date : null };
}
