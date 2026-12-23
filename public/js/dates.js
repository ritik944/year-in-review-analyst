// Pure date reading, shared by the browser and src/ingest.js. No DOM, no Node. It never guesses.

/** First line of text the app itself wrote (organized notes, chats): only "## date" headings start entries in it. */
export const DATED_MARK = '<!-- yearline:dated -->';

const ISO = /(\d{4})-(\d{2})-(\d{2})/;
const NAME =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const END = '(?![\\w/])';
const DMY_NAME = new RegExp(`^${DAY}\\s+${NAME},?\\s+(\\d{4})${END}`, 'i');
const MDY_NAME = new RegExp(`^${NAME}\\s+${DAY},?\\s+(\\d{4})${END}`, 'i');
const NUMERIC = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\w/])/;
/** Chat export prefix: "[d/m/yy, 10:15:32 PM] " (iPhone) or "d/m/yyyy, 22:15 - " (Android). */
export const CHAT_PREFIX =
  /^\[?(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4}),?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[ap]\.?\s?m\.?)?(?:\]\s*|\s+-\s+)/i;
const MONTH_HEADING = new RegExp(`^${NAME},?\\s+(\\d{4})${END}`, 'i');
const ISO_MONTH_HEADING = /^(\d{4})-(0[1-9]|1[0-2])(?![\w/-])/;
const DATED_HEADING = /^## (\d{4})-(\d{2})(?:-(\d{2}))?(?=\s|$)/;

const pad = (n) => String(n).padStart(2, '0');
const monthNumber = (name) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(name.slice(0, 3).toLowerCase()) / 3 + 1;

/** Drop invisible direction marks and normalise the odd spaces phones put around times. */
export const cleanLine = (line) => line.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[\u00a0\u202f]/g, ' ');

/** @returns {string|null} 'YYYY-MM-DD' for a date that exists, else null. */
export function isoDate(year, month, day) {
  const d = new Date(Date.UTC(+year, +month - 1, +day));
  const real = d.getUTCFullYear() === +year && d.getUTCMonth() === +month - 1 && d.getUTCDate() === +day;
  return real ? `${year}-${pad(month)}-${pad(day)}` : null;
}

/** Split a line into its heading marks and the rest. */
const unhead = (line) => {
  const clean = cleanLine(line);
  const marks = /^(?:#{1,6}\s*)?/.exec(clean)[0];
  return { marks, body: clean.slice(marks.length) };
};

/** The two day/month numbers of a line-start numeric date, or null. */
function dayMonthPair(line) {
  const { body } = unhead(line);
  const chat = CHAT_PREFIX.exec(body);
  const m = chat && chat[1].length < 3 ? chat : NUMERIC.exec(body);
  return m ? { a: +m[1], b: +m[3] } : null;
}

/**
 * Day-first or month-first, decided only by a value above 12 somewhere in the same file.
 * @param {string[]} lines
 * @returns {'dmy'|'mdy'|null} null when nothing settles it, or the file contradicts itself
 */
export const detectOrder = (lines) => settle(lines.map(dayMonthPair));

function settle(pairs) {
  let dmy = false;
  let mdy = false;
  for (const p of pairs) {
    if (!p) continue;
    dmy ||= p.a > 12 && p.b <= 12;
    mdy ||= p.b > 12 && p.a <= 12;
  }
  if (dmy === mdy) return null;
  return dmy ? 'dmy' : 'mdy';
}

/** The date in a CHAT_PREFIX match. Year-first stamps are unambiguous. */
export function chatDate(m, order = null) {
  if (m[1].length === 4) return { date: isoDate(m[1], m[3], m[4]) };
  return numericDate(m[4].length === 2 ? `20${m[4]}` : m[4], +m[1], +m[3], order);
}

/** Date of a numeric pair; `ambiguous` when only the user can say which number is the day. */
function numericDate(year, a, b, order) {
  const known = a > 12 ? 'dmy' : b > 12 ? 'mdy' : a === b ? 'dmy' : order;
  if (!known) return { date: null, ambiguous: true };
  return { date: known === 'dmy' ? isoDate(year, b, a) : isoDate(year, a, b) };
}

/**
 * A date written at the start of a line or heading, in one of the non-ISO forms (ISO dates are read anywhere,
 * see splitEntries). `date` and `month` are both null when the line opens with a date that is impossible or ambiguous.
 * @param {string} line
 * @param {'dmy'|'mdy'|null} [order]
 * @returns {{date:string|null, month:string|null, rest:string, ambiguous?:boolean}|null} null when there is none
 */
export function lineDate(line, order = null) {
  const { marks, body } = unhead(line);
  let m;
  let found;
  if ((m = CHAT_PREFIX.exec(body)) && m[1].length < 3) found = chatDate(m, order);
  else if ((m = DMY_NAME.exec(body))) found = { date: isoDate(m[3], monthNumber(m[2]), m[1]) };
  else if ((m = MDY_NAME.exec(body))) found = { date: isoDate(m[3], monthNumber(m[1]), m[2]) };
  else if ((m = NUMERIC.exec(body))) found = numericDate(m[4], +m[1], +m[3], order);
  else if ((m = MONTH_HEADING.exec(body)) && (marks || /^\s*:?\s*$/.test(body.slice(m[0].length))))
    found = { date: null, month: `${m[2]}-${pad(monthNumber(m[1]))}` };
  else if (marks && (m = ISO_MONTH_HEADING.exec(body))) found = { date: null, month: `${m[1]}-${m[2]}` };
  else return null;
  const month = found.month ?? found.date?.slice(0, 7) ?? null;
  const rest = month ? body.slice(m[0].length).replace(/^[\s:,\-–—]+/, '') : body;
  return { ...found, month, rest };
}

const OPENS_ISO = /^[\s#>*•-]*(\d{4})-(\d{2})-(\d{2})(?!\d)/;
const OPENS_MONTH = new RegExp(`^\\s*(?:#{1,6}\\s*|[-*•]\\s*)?${NAME}(?:\\s+${DAY})?(?=\\s*:|\\s+[-–—]\\s|\\s*$)`, 'i');

/**
 * The date or month a line of loose notes opens with, also without a year ("aug - ...", "Aug 3: ...").
 * @param {string} line
 * @param {'dmy'|'mdy'|null} order
 * @param {string|null} year used when the line names no year; without it such lines do not count
 * @returns {{date:string|null, month:string, quote:string, noYear?:boolean}|null}
 */
export function opensWith(line, order, year) {
  const iso = OPENS_ISO.exec(line);
  const full = iso ? { date: isoDate(iso[1], iso[2], iso[3]), month: null } : lineDate(line, order);
  if (full) {
    const month = full.date?.slice(0, 7) ?? full.month;
    return month ? { date: full.date, month, quote: line.trim().slice(0, 40) } : null;
  }
  const m = year ? OPENS_MONTH.exec(cleanLine(line)) : null;
  if (!m) return null;
  const month = `${year}-${pad(monthNumber(m[1]))}`;
  return { date: m[2] ? isoDate(year, month.slice(5), m[2]) : null, month, quote: m[0].trim(), noYear: true };
}

// ---- one CSV cell: all of it is about a date, so two-digit years and compact forms count too ----
const CELL_YMD = /(?<!\d)(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/;
const CELL_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
const CELL_PAIR = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/;
const CELL_NAME = new RegExp(`^${DAY}[\\s-]+${NAME}[\\s,-]+(\\d{4}|\\d{2})(?!\\d)`, 'i');
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i;
const fullYear = (year) => (year.length === 2 ? `20${year}` : year);
const cellText = (cell) => cleanLine(cell).trim().replace(WEEKDAY, '');

/** Day-first or month-first for a whole date column. @param {string[]} cells @returns {'dmy'|'mdy'|null} */
export const cellOrder = (cells) =>
  settle(
    cells.map((cell) => {
      const m = CELL_PAIR.exec(cellText(cell));
      return m && { a: +m[1], b: +m[3] };
    }),
  );

/**
 * The date in one CSV cell, read as `lineDate` does. Both `date` and `month` are null when it is impossible or ambiguous.
 * @param {string} cell
 * @param {'dmy'|'mdy'|null} [order]
 * @returns {{date:string|null, month:string|null, ambiguous?:boolean}|null} null when there is none
 */
export function cellDate(cell, order = null) {
  const text = cellText(cell);
  let m;
  let found;
  if ((m = CELL_YMD.exec(text))) found = { date: isoDate(m[1], m[3], m[4]) };
  else if ((m = CELL_COMPACT.exec(text))) found = { date: isoDate(m[1], m[2], m[3]) };
  else if ((m = CELL_PAIR.exec(text))) found = numericDate(fullYear(m[4]), +m[1], +m[3], order);
  else if ((m = CELL_NAME.exec(text))) found = { date: isoDate(fullYear(m[3]), monthNumber(m[2]), m[1]) };
  else return lineDate(text, order);
  return { ...found, month: found.date?.slice(0, 7) ?? null };
}

const NAMED_MONTH = new RegExp(`\\b${NAME}(?![a-z])`, 'gi');

/**
 * Whether quoted words really name this month (and day). Another month or year, or an unsettled day/month order, does not count.
 * @param {string} quote
 * @param {string} month YYYY-MM
 * @param {number|null} day
 * @param {'dmy'|'mdy'|null} [order] the file's day/month order
 */
export function quoteNames(quote, month, day, order = null) {
  const [year, m] = month.split('-').map(Number);
  const years = quote.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g);
  if (years && !years.includes(String(year))) return false;
  const iso = /(?<!\d)\d{4}([-/.])(\d{1,2})(?:\1(\d{1,2}))?(?!\d)/.exec(quote);
  if (iso) return +iso[2] === m && (!day || +iso[3] === day);
  const short = /(?<!\d)(\d{1,2})([/.-])(\d{1,2})\2(?:\d{4}|\d{2})(?!\d)/.exec(quote);
  if (short) {
    const found = numericDate(String(year), +short[1], +short[3], order).date;
    return Boolean(found) && found.startsWith(month) && (!day || +found.slice(8) === day);
  }
  const monthYear = /(?<!\d)(\d{1,2})[/.-](?:19|20)\d{2}(?!\d)/.exec(quote);
  if (monthYear) return !day && +monthYear[1] === m;
  if (![...quote.matchAll(NAMED_MONTH)].some((x) => monthNumber(x[1]) === m)) return false;
  return !day || new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(quote);
}

/** The entry a line starts, or null when it continues the one before. */
function entryStart(line, order) {
  const written = lineDate(line, order);
  if (written) return written;
  const iso = ISO.exec(line);
  if (!iso) return null;
  const rest = line
    .replace(/^#+\s*/, '')
    .replace(ISO, '')
    .replace(/^[\s:\-–]+/, '');
  return { date: iso[0], month: iso[0].slice(0, 7), rest };
}

/** The same, for text the app wrote itself. */
function datedStart(line) {
  const m = DATED_HEADING.exec(line);
  if (!m) return null;
  const date = m[3] ? isoDate(m[1], m[2], m[3]) : null;
  const month = m[3] ? (date?.slice(0, 7) ?? null) : +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2]}` : null;
  return { date, month, rest: line.slice(m[0].length).trim() };
}

/**
 * Cut text into entries: a dated heading or dated line starts one; following lines belong to it.
 * @param {string} text
 * @returns {{line:number, date:string|null, month:string|null, text:string}[]} `line` is 1-based, `text` is unclipped
 */
export function splitEntries(text) {
  const lines = text.split(/\r?\n/);
  const marked = lines[0].startsWith(DATED_MARK);
  const order = marked ? null : detectOrder(lines);
  const out = [];
  let current = null;
  lines.forEach((line, idx) => {
    if (marked && idx === 0) return;
    const start = marked ? datedStart(line) : entryStart(line, order);
    if (start) {
      current = { line: idx + 1, date: start.date, month: start.month, text: start.rest };
      out.push(current);
    } else if (line.trim()) {
      if (!current) out.push((current = { line: idx + 1, date: null, month: null, text: '' }));
      current.text += ` ${line}`;
    }
  });
  return out;
}

const ambiguousLines = (text) => {
  const lines = text.split(/\r?\n/);
  if (lines[0].startsWith(DATED_MARK)) return { lines, found: [] };
  const order = detectOrder(lines);
  return { lines, found: lines.filter((l) => lineDate(l, order)?.ambiguous) };
};

/**
 * Whether the user has to say which way round the file's numeric dates are.
 * @param {string} text
 * @returns {{sample:string, dmy:string|null, mdy:string|null}|null} one example and both readings of it
 */
export function orderQuestion(text) {
  const [first] = ambiguousLines(text).found;
  if (!first) return null;
  const sample = /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.exec(first)[0];
  return { sample, dmy: lineDate(first, 'dmy').date, mdy: lineDate(first, 'mdy').date };
}

/**
 * Apply the user's answer: ambiguous line-start dates become ISO dates; everything else is untouched.
 * @param {string} text
 * @param {'dmy'|'mdy'} order
 */
export function applyOrder(text, order) {
  const { lines, found } = ambiguousLines(text);
  const todo = new Set(found);
  return lines
    .map((line) => (todo.has(line) ? cleanLine(line).replace(/\d{1,2}([/.-])\d{1,2}\1\d{2,4}/, lineDate(line, order).date ?? '$&') : line))
    .join('\n');
}
