// @ts-check
/**
 * Amounts in a CSV column. What a comma or point means is decided from the whole column; a cell that could still mean
 * two things is reported as unreadable, never guessed.
 */

const CODES = new Set(Intl.supportedValuesOf('currency'));
const ALIAS = { $: 'USD', US$: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', RS: 'INR' };
/** Written without an official code. */
const LOCAL = /^(rs|kr|zł|kč|ft)$/i;
const MARK = String.raw`(?:[A-Za-z]{0,2}\p{Sc}|\p{L}{2,3}\.?)`;
const CELL = new RegExp(String.raw`^(${MARK})?([+-]?)(${MARK})?(\d[\d.,' ]*|[.,]\d+)(${MARK})?(-?)$`, 'u');

/** The currency a mark or a cell names, as written, or null when it is something else ("kg", "CR"). */
export function currencyOf(mark) {
  if (!mark) return '';
  const name = mark.replace(/\.$/, '');
  return /^[A-Za-z]{0,2}\p{Sc}$/u.test(name) || LOCAL.test(name) || CODES.has(name.toUpperCase()) ? name : null;
}

/** One name for the ways of writing a currency, so that "₹" and "INR" are not taken for two. */
export const currencyKey = (currency) => ALIAS[currency.toUpperCase()] ?? currency.toUpperCase();

/** Take a cell apart: sign, currency and the digits with their separators. @param {string} raw */
function parts(raw) {
  let text = raw
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/\u2019/g, "'")
    .replace(/\s*\/-$/, '') // "500/-", as written in India
    .trim();
  const bracketed = /^(.*?)\((.+)\)(.*)$/.exec(text); // accounting: (12.50) is minus 12.50
  if (bracketed) text = bracketed.slice(1).join('');
  // Spaces only matter between digits.
  const m = CELL.exec(text.replace(/(?<!\d) +| +(?!\d)/g, ''));
  if (!m) return null;
  const marks = [m[1], m[3], m[5]].filter(Boolean);
  const currency = currencyOf(marks[0]);
  const signs = [bracketed, m[2] === '-', m[6]].filter(Boolean).length;
  if (marks.length > 1 || currency === null || signs > 1) return null;
  const grouped = m[4].replace(/(\d)[ '](?=\d{3}(?!\d))/g, '$1');
  return /[ ']/.test(grouped) ? null : { digits: grouped, currency, negative: signs === 1 };
}

const POINT_GROUPS = /^\d{1,3}(?:\.\d{3})+$/; // 1.200, 1.200.000
const COMMA_GROUPS = /^\d{1,3}(?:,\d{2,3})*,\d{3}$/; // 1,200, 1,20,000
/** Shapes that show what the separators mean. */
const shows = {
  point: (d) =>
    /^\d{1,3}(?:,\d{2,3})*,\d{3}\.\d+$/.test(d) ||
    (/^\d*\.\d+$/.test(d) && !POINT_GROUPS.test(d)) ||
    /^\d{1,3}(?:,\d{2,3})+,\d{3}$/.test(d),
  comma: (d) => /^\d{1,3}(?:\.\d{3})+,\d+$/.test(d) || /^\d{1,3}(?:\.\d{3}){2,}$/.test(d),
  /** 12,50: a decimal comma, unless it is a slip. One alone is not enough. */
  maybeComma: (d) => /^\d+,\d{1,2}$/.test(d),
};

/** @param {string[]} all @returns {'point'|'comma'|null} the decimal mark, or null when nothing in the column shows it */
function decimalMark(all) {
  const point = all.some(shows.point);
  const comma = all.some(shows.comma) || all.filter(shows.maybeComma).length > 1;
  if (point === comma) return null;
  return point ? 'point' : 'comma';
}

/** @param {string} digits @param {'point'|'comma'|null} mark @returns {number} NaN when it is not clear */
function valueOf(digits, mark) {
  if (/^\d+$/.test(digits)) return Number(digits);
  if (mark === 'comma')
    return /^(?:\d+|\d{1,3}(?:\.\d{3})+)?(?:,\d{1,2})?$/.test(digits) ? Number(digits.replaceAll('.', '').replace(',', '.')) : NaN;
  if (COMMA_GROUPS.test(digits.replace(/\.\d+$/, ''))) return Number(digits.replaceAll(',', ''));
  // Without another sign in the column, 1.200 may be twelve hundred.
  return /^\d*\.\d+$/.test(digits) && (mark === 'point' || !POINT_GROUPS.test(digits)) ? Number(digits) : NaN;
}

/**
 * @param {string[]} cells the amount column
 * @returns {({amount?:number, currency?:string, unread?:true}|null)[]} one per cell; null for an empty cell or a dash
 */
export function readAmounts(cells) {
  const read = cells.map((cell) => (/[^\s\u2013-]/.test(cell) ? (parts(cell) ?? 'unread') : null));
  const mark = decimalMark(read.flatMap((r) => (r && r !== 'unread' ? [r.digits] : [])));
  return read.map((r) => {
    const value = r && r !== 'unread' ? valueOf(r.digits, mark) : NaN;
    if (r === null) return null;
    if (r === 'unread' || !Number.isFinite(value)) return { unread: true };
    return { amount: r.negative && value ? -value : value, currency: r.currency };
  });
}

/** A currency named in a column header, such as "amount (₹)" or "Amount EUR"; codes only in capitals. */
export function headerCurrency(header) {
  const words = header.match(/[A-Z]{0,2}\p{Sc}|\b(?:[A-Z]{3}|Rs)\b/gu) ?? [];
  return words.map(currencyOf).find(Boolean) ?? '';
}
