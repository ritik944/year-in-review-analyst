// Pure helpers for cause-and-effect links between events. No DOM.

/**
 * How an event relates to the selected one. Only direct links count.
 * @param {string} id
 * @param {string|null|undefined} selected
 * @param {{from:string, to:string}[]} links
 * @returns {'Led to this'|'Came from this'|''}
 */
export function directRole(id, selected, links) {
  if (!selected || id === selected) return '';
  if (links.some((l) => l.from === id && l.to === selected)) return 'Led to this';
  return links.some((l) => l.from === selected && l.to === id) ? 'Came from this' : '';
}

/**
 * Maximal chains (root to leaf) through the links, for the text alternative. Capped.
 * @returns {string[][]} arrays of event ids
 */
export function chains(links, limit = 10) {
  const out = new Map();
  for (const l of links) {
    if (!out.has(l.from)) out.set(l.from, []);
    out.get(l.from).push(l.to);
  }
  const hasIn = new Set(links.map((l) => l.to));
  const roots = [...out.keys()].filter((id) => !hasIn.has(id));
  const result = [];
  const walk = (path) => {
    if (result.length >= limit) return;
    const nexts = (out.get(path[path.length - 1]) ?? []).filter((n) => !path.includes(n));
    if (!nexts.length) result.push(path);
    else nexts.forEach((n) => walk([...path, n]));
  };
  roots.forEach((r) => walk([r]));
  return result;
}
