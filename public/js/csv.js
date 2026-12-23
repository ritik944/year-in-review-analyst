// CSV pieces shared by the browser and src/ingest.js. Pure: no DOM, no Node.
import { cellDate, cellOrder } from './dates.js';

export const isCsv = (name) => /\.csv$/i.test(name);

/** The separator the header line uses; spreadsheets set to a decimal comma write semicolons. */
function separatorOf(header) {
  const count = (mark) => header.split(mark).length - 1;
  return [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

/**
 * The cells of one line, with where each stands in the line. Quoted cells may hold the separator.
 * @param {string} line
 * @param {string} separator
 * @returns {{text:string, start:number, end:number}[]}
 */
function cellsOf(line, separator) {
  const out = [];
  let quoted = false;
  let start = 0;
  let text = '';
  for (let i = 0; i <= line.length; i++) {
    const ch = line[i];
    if (ch === undefined || (ch === separator && !quoted)) {
      out.push({ text: text.trim(), start, end: i });
      start = i + 1;
      text = '';
    } else if (ch === '"') quoted = !quoted;
    else text += ch;
  }
  return out;
}

/** Index of the first column whose name matches, or -1. */
export const column = (header, pattern) => header.findIndex((name) => pattern.test(name));

/**
 * Read a CSV: its column names (as written, and in lower case), its rows, and which column holds the date. Rows keep their 1-based line number.
 * @param {string} text
 */
export function readCsv(text) {
  const [first, ...rest] = text.split(/\r?\n/);
  const separator = separatorOf(first);
  const names = cellsOf(first.replace(/^\ufeff/, ''), separator).map((c) => c.text);
  const header = names.map((name) => name.toLowerCase());
  const rows = rest.map((line, i) => ({ n: i + 2, line, cells: cellsOf(line, separator) })).filter((r) => r.line.trim());
  const iDate = column(header, /date|day|when/);
  const order = cellOrder(rows.map((r) => r.cells[iDate]?.text ?? ''));
  return { names, header, rows, iDate, order };
}

/** The rows whose date can be read two ways, because nothing in the column settles which number is the day. */
const ambiguousRows = ({ rows, iDate, order }) => rows.filter((r) => cellDate(r.cells[iDate]?.text ?? '', order)?.ambiguous);

/** @returns {{sample:string, dmy:string|null, mdy:string|null}|null} the question to ask, as orderQuestion in dates.js */
export function csvOrderQuestion(text) {
  const csv = readCsv(text);
  const [first] = ambiguousRows(csv);
  if (!first) return null;
  const sample = first.cells[csv.iDate].text;
  return { sample, dmy: cellDate(sample, 'dmy').date, mdy: cellDate(sample, 'mdy').date };
}

/** Write the user's answer into the date column as ISO dates; every other character stays as it was. */
export function applyCsvOrder(text, order) {
  const csv = readCsv(text);
  const lines = text.split(/(\r?\n)/); // line ends are kept at the odd places
  for (const { n, line, cells } of ambiguousRows(csv)) {
    const { text: cell, start, end } = cells[csv.iDate];
    const written = line.slice(start, end).replace(/\d{1,2}([/.-])\d{1,2}\1\d{2,4}/, cellDate(cell, order).date ?? '$&');
    lines[(n - 1) * 2] = line.slice(0, start) + written + line.slice(end);
  }
  return lines.join('');
}
