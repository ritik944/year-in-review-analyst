/** Small DOM helpers. All text goes through textContent; never innerHTML. */

export const $ = (id) => document.getElementById(id);

let uid = 0;
/** @returns {string} A page-unique id with the given prefix. */
export const uniqueId = (prefix) => `${prefix}-${++uid}`;

/**
 * Create an element.
 * @param {string} tag
 * @param {Object} [props] `text` sets textContent, `on*` adds listeners, `true` sets a boolean attribute, null/false skip.
 * @param {...(Node|string)} kids
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  const { text, ...attrs } = props;
  if (text != null) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  node.append(...kids.filter((kid) => kid !== '' && kid != null));
  return node;
}

/** Announce progress/results in the single polite live region. */
export function say(message) {
  $('status').textContent = message;
}

/** Show an error in the alert region (empty string clears it). */
export function showError(message) {
  $('error').textContent = message;
}

/** Move keyboard/screen-reader focus to a heading (made focusable on demand). */
export function focusHeading(el) {
  if (!el) return;
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: false });
}

/** Capitalise the first letter. */
export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an SVG element. Attributes are set with setAttribute (CSP-safe: never the style attribute).
 * @param {string} tag
 * @param {Object} [attrs] `text` sets textContent; null/false skip
 * @param {...Node} kids
 * @returns {SVGElement}
 */
export function svgEl(tag, attrs = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  const { text, ...rest } = attrs;
  if (text != null) node.textContent = text;
  for (const [k, v] of Object.entries(rest)) if (v != null && v !== false) node.setAttribute(k, String(v));
  node.append(...kids);
  return node;
}

/** "1 line", "2 lines"; pass `many` for irregular words. */
export const plural = (n, word, many = `${word}s`) => `${n.toLocaleString('en')} ${n === 1 ? word : many}`;
