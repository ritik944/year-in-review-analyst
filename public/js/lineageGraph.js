// Pure helpers for the year graph: link curve geometry, lineage ancestry and text chains. No DOM.

const f = (n) => Math.round(n * 10) / 10;

/**
 * Cubic Bezier between two card rectangles ({x,y,w,h}). Cards in different columns connect facing edges;
 * cards in the same column connect their outer edges with a bulge, so the curve never crosses other cards.
 * @param {{x:number,y:number,w:number,h:number}} a
 * @param {{x:number,y:number,w:number,h:number}} b
 * @param {1|-1} outward side to bulge to when the cards share a column
 * @returns {{d:string, end:{x:number,y:number}, tangent:{x:number,y:number}}} end tangent is a unit vector
 */
export function linkCurve(a, b, outward = 1, k = 44) {
  const mid = (r) => r.y + r.h / 2;
  let p1;
  let p2;
  let c1;
  let c2;
  const sideways = (l, r) => {
    p1 = { x: l.x + l.w, y: mid(l) };
    p2 = { x: r.x, y: mid(r) };
    const kk = Math.max(k, (p2.x - p1.x) / 2);
    c1 = { x: p1.x + kk, y: p1.y };
    c2 = { x: p2.x - kk, y: p2.y };
  };
  if (a.x + a.w + 8 <= b.x) sideways(a, b);
  else if (b.x + b.w + 8 <= a.x) {
    p1 = { x: a.x, y: mid(a) };
    p2 = { x: b.x + b.w, y: mid(b) };
    const kk = Math.max(k, (p1.x - p2.x) / 2);
    c1 = { x: p1.x - kk, y: p1.y };
    c2 = { x: p2.x + kk, y: p2.y };
  } else {
    const edge = (r) => (outward > 0 ? r.x + r.w : r.x);
    p1 = { x: edge(a), y: mid(a) };
    p2 = { x: edge(b), y: mid(b) };
    c1 = { x: p1.x + outward * k, y: p1.y };
    c2 = { x: p2.x + outward * k, y: p2.y };
  }
  const tx = p2.x - c2.x;
  const ty = p2.y - c2.y;
  const len = Math.hypot(tx, ty) || 1;
  return {
    d: `M${f(p1.x)} ${f(p1.y)} C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`,
    end: p2,
    tangent: { x: tx / len, y: ty / len },
  };
}

export const linkKey = (l) => `${l.from}>${l.to}`;

/**
 * All ancestors and descendants of an event, plus the links among them.
 * @returns {{nodes:Set<string>, edges:Set<string>}}
 */
export function lineageOf(id, links) {
  const nodes = new Set([id]);
  const edges = new Set();
  for (const dir of ['up', 'down']) {
    const queue = [id];
    const seen = new Set([id]);
    while (queue.length) {
      const cur = queue.shift();
      for (const l of links) {
        const [here, next] = dir === 'up' ? [l.to, l.from] : [l.from, l.to];
        if (here !== cur) continue;
        edges.add(linkKey(l));
        nodes.add(next);
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return { nodes, edges };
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
