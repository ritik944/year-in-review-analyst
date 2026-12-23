// Pure text splitting, shared by the browser and the server.

/** Longest part of one entry, and how many parts of an entry are read. */
export const PART_CHARS = 300;
export const MAX_PARTS = 5;

/** The last index in `head` that ends a sentence, else the last space, else `max`. */
function cutAt(head, max) {
  let sentence = 0;
  for (const m of head.matchAll(/[.!?]["')\]]?(?=\s)/g)) sentence = m.index + m[0].length;
  if (sentence > max / 2) return sentence;
  const space = head.lastIndexOf(' ');
  return space > 0 ? space : max;
}

/**
 * Cut text into pieces of at most `max` characters, at sentence or word ends. No word is lost.
 * @param {string} text
 * @param {number} max
 * @returns {string[]}
 */
export function splitText(text, max) {
  const out = [];
  let rest = text;
  while (rest.length > max) {
    const at = cutAt(rest.slice(0, max + 1), max);
    out.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

/** Longest text kept for one source (the server has the same limit). */
export const MAX_TEXT_CHARS = 200_000;

/** The start of a text that is too long, cut at the end of a line: half a row could hold half an amount. */
export function keepStart(text, max = MAX_TEXT_CHARS) {
  if (text.length <= max) return text;
  const end = text.lastIndexOf('\n', max);
  return text.slice(0, end > max / 2 ? end : max);
}
