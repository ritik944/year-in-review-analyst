// Pure: the reviewed segments become the source text that replaces the original.
import { DATED_MARK } from './dates.js';
import { splitText, PART_CHARS, MAX_PARTS } from './textParts.js';

const fits = (title, lines) => splitText([title, ...lines].join(' ').replace(/\s+/g, ' ').trim(), PART_CHARS).length <= MAX_PARTS;

/** A section too long to be read as one entry is cut between lines, so nothing in it is dropped later. */
function chunks(title, lines) {
  const out = [[]];
  for (const line of lines) {
    const last = out[out.length - 1];
    if (last.length && !fits(title, [...last, line])) out.push([line]);
    else last.push(line);
  }
  return out;
}

/**
 * @param {{title:string, date:string|null, month:string|null, lines:string[], out?:boolean}[]} rows rows the user
 *   left out are not written; every other row needs a month
 * @returns {string} "## 2026-03-12 Title" sections holding the original lines
 */
export function organizedMarkdown(rows) {
  const out = [DATED_MARK];
  for (const r of rows) {
    if (r.out) continue;
    const heading = `## ${r.date || r.month} ${r.title.replace(/\s+/g, ' ')}`.trimEnd();
    // The app's own marker (when organizing again) is not the user's text.
    // An original line that looks like a heading must not start an entry of its own.
    const lines = r.lines.filter((l) => l !== DATED_MARK).map((l) => (l.startsWith('## ') ? ` ${l}` : l));
    for (const chunk of chunks(r.title, lines)) out.push(heading, ...chunk, '');
  }
  return out.join('\n');
}
