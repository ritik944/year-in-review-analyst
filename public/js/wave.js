// Pure geometry for the yearline: the energy wave, horizontal label lanes and the vertical line. No DOM.

const PRIORITY = { turning_point: 0, high: 1, low: 1, milestone: 2 };

const halfCosine = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

/**
 * Height of the wave at time `t` (0..12). Month i is centred at i + 0.5; neighbouring centres are joined by a
 * half cosine, so the line is flat between equal months and only moves when the energy changes.
 * @param {number} t
 * @param {(number|null)[]} values one per month; null (no data) sits at the middle height
 */
export function energyAt(t, values) {
  const u = t - 0.5;
  const i = Math.floor(u);
  const at = (j) => values[Math.max(0, Math.min(values.length - 1, j))] ?? 0;
  return halfCosine(at(i), at(i + 1), u - i);
}

/**
 * Position of a date on the 0..12 month axis, using the real length of its month.
 * @param {string} date YYYY-MM-DD, or YYYY-MM (placed mid-month)
 */
export function dayPosition(date) {
  const [y, m, d] = date.split('-').map(Number);
  if (!d) return m - 0.5;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return m - 1 + (Math.min(Math.max(d, 1), days) - 1) / days;
}

/** Try to place every label; null when they cannot all fit without a clash. */
function arrange(events, width, maxLanes, gap) {
  const boxes = events.map((e) => ({ id: e.id, x: e.x, w: e.w, h: e.h, flip: e.x + e.w > width }));
  // A flipped label's pole must not run through a label hanging right from further left, so flip that one too.
  for (let changed = true; changed;) {
    changed = false;
    for (const a of boxes) {
      if (!a.flip && a.x - a.w >= 0 && boxes.some((b) => b.flip && b.x > a.x && b.x < a.x + a.w)) a.flip = changed = true;
    }
  }
  for (const b of boxes) b.left = b.flip ? b.x - b.w : b.x;
  if (boxes.some((b) => b.left < 0 || b.left + b.w > width)) return null;
  // Right-to-left, then flipped left-to-right: each label goes above everything it overlaps.
  const order = [...boxes.filter((b) => !b.flip).sort((a, b) => b.x - a.x), ...boxes.filter((b) => b.flip).sort((a, b) => a.x - b.x)];
  const done = [];
  for (const q of order) {
    const under = done.filter((d) => q.left < d.left + d.w + gap && d.left < q.left + q.w + gap);
    q.lane = Math.max(-1, ...under.map((d) => d.lane)) + 1;
    if (q.lane >= maxLanes) return null;
    done.push(q);
  }
  const crossed = boxes.some((a) => boxes.some((b) => b.lane > a.lane && b.x > a.left && b.x < a.left + a.w));
  return crossed ? null : boxes;
}

/**
 * Lay out the labels on one side of the horizontal wave.
 * @param {{events: {id:string, x:number, w:number, h:number, kind:string, date:string}[], width:number,
 *   maxLanes?:number, gap?:number, laneGap?:number}} opts `x` is the pole position, `w`/`h` the label size
 * @returns {{placed: {id:string, lane:number, left:number, flip:boolean, offset:number}[], height:number, overflow:string[]}}
 *   `offset` is the distance of the lane from the wave side; events in `overflow` get no label
 */
export function layoutHorizon({ events, width, maxLanes = 2, gap = 10, laneGap = 12 }) {
  let kept = events;
  let boxes = arrange(kept, width, maxLanes, gap);
  if (!boxes) {
    kept = [];
    boxes = [];
    const byPriority = [...events].sort(
      (a, b) => (PRIORITY[a.kind] ?? 2) - (PRIORITY[b.kind] ?? 2) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
    );
    for (const e of byPriority) {
      const next = arrange([...kept, e], width, maxLanes, gap);
      if (!next) continue;
      kept = [...kept, e];
      boxes = next;
    }
  }
  const heights = [];
  for (const b of boxes) heights[b.lane] = Math.max(heights[b.lane] ?? 0, b.h + laneGap);
  const below = (lane) => heights.slice(0, lane).reduce((a, b) => a + (b ?? 0), 0);
  const shown = new Set(boxes.map((b) => b.id));
  return {
    placed: boxes.map(({ id, lane, left, flip }) => ({ id, lane, left, flip, offset: below(lane) })),
    height: below(heights.length),
    overflow: events.filter((e) => !shown.has(e.id)).map((e) => e.id),
  };
}

/**
 * x of the vertical line at height `y`: a half cosine between neighbouring month dots.
 * @param {number} y
 * @param {{x:number, y:number}[]} points month dots, top to bottom
 */
export function verticalX(y, points) {
  if (!points.length) return 0;
  if (y <= points[0].y) return points[0].x;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (y <= b.y) return halfCosine(a.x, b.x, (y - a.y) / (b.y - a.y || 1));
  }
  return points[points.length - 1].x;
}

/**
 * Space a card needs between itself and its month dot so the line never runs through it.
 * @param {{x:number, y:number}[]} points
 * @param {number} top card top
 * @param {number} bottom card bottom
 * @param {number} x the month dot
 */
export function gapFor(points, top, bottom, x, { min = 56, pad = 34 } = {}) {
  let far = 0;
  for (let y = top - 6; y <= bottom + 6; y += 4) far = Math.max(far, Math.abs(verticalX(y, points) - x));
  return Math.round(Math.max(min, far + pad));
}
