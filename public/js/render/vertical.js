// Vertical view: the line runs down the page with a month at each bend and its events on the open side.
import { h, svgEl } from '../dom.js';
import { icon } from '../icons.js';
import { KIND_LABEL, MONTHS } from './timeline.js';
import { verticalX, gapFor } from '../wave.js';
import {
  KIND_ICON,
  entriesText,
  levelClass,
  longMonth,
  monthIndex,
  monthLabel,
  outsideNote,
  reducedMotion,
  rolePill,
  eventDate,
  thinPill,
} from './yearParts.js';

const f = (n) => Math.round(n * 10) / 10;
/** Below this width of the view the line stays at the left and cards use the full width. */
const ALTERNATE = 600;

/**
 * @param {Object} model from buildYear
 * @param {(sel:Object) => void} select
 */
export function createVertical(model, select) {
  const cards = new Map(); // event id -> button
  const dots = [];
  const lists = [];
  const heads = []; // month buttons
  const rows = model.months.map((m, i) => {
    const dot = h('span', { class: 'ym-dot', 'aria-hidden': 'true' });
    const name = h(
      'button',
      { type: 'button', class: 'ym-btn', 'aria-pressed': 'false', onclick: () => select({ type: 'month', month: m.month }) },
      longMonth(m.month),
    );
    const list = h(
      'div',
      { class: 'ym-cards' },
      ...m.events.map((e) => {
        const card = h(
          'button',
          {
            type: 'button',
            class: `ev-card k-${e.kind}`,
            'aria-pressed': 'false',
            'data-id': e.id,
            onclick: () => select({ type: 'event', id: e.id }),
          },
          h('span', { class: 'ev-badge' }, icon(KIND_ICON[e.kind], { size: 20 })),
          h(
            'span',
            { class: 'ev-text' },
            h('span', { class: 'ev-title', text: e.title }),
            h('span', { class: 'ev-meta', text: `${KIND_LABEL[e.kind]}, ${eventDate(e, model.year)}` }),
            rolePill(),
          ),
        );
        cards.set(e.id, card);
        return h('div', { class: 'ev' }, card);
      }),
    );
    dots.push(dot);
    lists.push(list);
    heads.push(name);
    return h(
      'li',
      { class: `ym ${levelClass(m.level)} ${i % 2 ? 'rgt' : 'lft'}` },
      dot,
      h(
        'div',
        { class: `ym-node${m.thin ? ' is-thin' : ''}` },
        h('h3', { class: 'ym-name' }, name),
        h(
          'p',
          { class: 'ym-sub' },
          h('b', { text: monthLabel(m) }),
          m.items == null ? '' : h('span', { text: entriesText(m.items) }),
          m.thin ? thinPill() : '',
        ),
      ),
      list,
    );
  });

  const jumps = model.months.map((m, i) =>
    h('button', {
      type: 'button',
      'aria-label': `${MONTHS[i]}, jump to ${longMonth(m.month)}`,
      text: MONTHS[i],
      onclick: () =>
        rows[i].scrollIntoView({
          block: el.classList.contains('alt') ? 'center' : 'start',
          behavior: reducedMotion() ? 'auto' : 'smooth',
        }),
    }),
  );
  const jumpList = h('ul', { class: 'plain' }, ...jumps.map((b) => h('li', {}, b)));
  const jump = h('nav', { class: 'jump', 'aria-label': 'Jump to month' }, jumpList);
  const wave = (cls) => svgEl('svg', { class: `yg-wave ${cls}`, 'aria-hidden': 'true', focusable: 'false' });
  const track = wave('yg-track');
  const fill = wave('yg-fill');
  const yg = h('div', { class: 'yg' }, track, fill, h('ol', { class: 'yg-months', 'aria-label': 'Months of the year' }, ...rows));
  const el = h('div', { class: 'vt' }, jump, yg, outsideNote(model));
  let points = []; // month dots relative to the graph

  function draw() {
    const width = yg.clientWidth;
    if (!width) return;
    const alt = width >= ALTERNATE;
    el.classList.toggle('alt', alt);
    yg.style.setProperty('--amp', `${Math.round(Math.min(112, width * 0.125))}px`);
    const measure = () => {
      const base = yg.getBoundingClientRect();
      points = dots.map((d) => {
        const r = d.getBoundingClientRect();
        return { x: r.left + r.width / 2 - base.left, y: r.top + r.height / 2 - base.top };
      });
      return base;
    };
    // Cards sit on the open side of each bend; push them clear of the line over their full height.
    // Widening the gap can change card heights, so settle over a few passes.
    for (let pass = 0; alt && pass < 3; pass++) {
      const base = measure();
      const rects = lists.map((l) => l.getBoundingClientRect());
      rects.forEach((r, i) => {
        if (r.height) rows[i].style.setProperty('--gap', `${gapFor(points, r.top - base.top, r.bottom - base.top, points[i].x)}px`);
      });
    }
    const base = measure();
    const jumpHeight = jump.offsetHeight;

    // Each month owns the stretch from half way to the month before to half way to the month after.
    const stretch = (i) => {
      const from = i ? (points[i - 1].y + points[i].y) / 2 : points[0].y;
      const to = i < 11 ? (points[i].y + points[i + 1].y) / 2 : Math.min(base.height, points[11].y + 32);
      const steps = Math.max(2, Math.ceil((to - from) / 3));
      let d = `M${f(verticalX(from, points))} ${f(from)}`;
      for (let k = 1; k <= steps; k++) {
        const y = from + ((to - from) * k) / steps;
        d += ` L${f(verticalX(y, points))} ${f(y)}`;
      }
      return d;
    };
    const paths = model.months.map((_, i) => stretch(i));
    const span = points[11].y - points[0].y || 1;
    const gradient = svgEl(
      'linearGradient',
      { id: 'yg-vgrad', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: f(points[0].y), y2: f(points[11].y) },
      // Stops only for months with data, so a gap never greys the colour of its neighbours.
      ...model.months.flatMap((m, i) =>
        m.level ? [svgEl('stop', { offset: f(((points[i].y - points[0].y) / span) * 1000) / 1000, class: `stop-${m.level}` })] : [],
      ),
    );
    track.replaceChildren(...paths.map((d, i) => svgEl('path', { d, class: `trk${model.months[i].level ? '' : ' wv-none'}` })));
    fill.replaceChildren(
      svgEl('defs', {}, gradient),
      ...paths.map((d, i) => {
        const level = model.months[i].level;
        return svgEl('path', { d, class: `wv${level ? '' : ' wv-none'}`, stroke: level ? 'url(#yg-vgrad)' : null });
      }),
    );
    el.closest('.year')?.style.setProperty('--jh', `${jumpHeight}px`);
    scroll()?.();
  }

  /** Scroll work in two phases: measure now, return the function that writes. */
  function scroll() {
    const r = yg.getBoundingClientRect();
    if (!r.height || !points.length) return null;
    const reveal = reducedMotion() ? r.height : Math.max(0, Math.min(r.height, window.innerHeight * 0.95 - r.top));
    const mid = window.innerHeight * 0.5 - r.top;
    let current = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.y - mid) < Math.abs(points[current].y - mid)) current = i;
    });
    const item = jumps[current].parentElement;
    const left = item.offsetLeft - (jumpList.clientWidth - item.offsetWidth) / 2;
    const scrolls = jumpList.scrollWidth > jumpList.clientWidth;
    return () => {
      fill.classList.toggle('revealing', reveal < r.height);
      fill.style.setProperty('--reveal', `${f(reveal)}px`);
      jumps.forEach((b, i) => (i === current ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
      if (scrolls) jumpList.scrollLeft = left;
    };
  }

  function mark(marks) {
    yg.classList.toggle('has-sel', Boolean(marks.lit));
    for (const [id, card] of cards) {
      card.classList.toggle('in-lin', Boolean(marks.lit?.has(id)));
      card.setAttribute('aria-pressed', String(id === marks.event));
      card.querySelector('.ev-role').textContent = marks.role(id);
    }
    heads.forEach((b, i) => b.setAttribute('aria-pressed', String(model.months[i].month === marks.month)));
  }

  const eventOf = (sel) => (sel.type === 'path' ? sel.ids[0] : sel.id);
  return {
    el,
    draw,
    scroll,
    mark,
    target: (sel) => {
      if (sel.type === 'month') return heads[model.months.findIndex((m) => m.month === sel.month)] ?? null;
      return cards.get(eventOf(sel)) ?? null;
    },
    /** Narrow screens: show the panel right under what is selected. */
    insert: (detail, sel) => {
      if (sel.type === 'month') {
        const i = model.months.findIndex((m) => m.month === sel.month);
        if (i >= 0) return rows[i].append(detail);
      }
      const card = cards.get(eventOf(sel));
      if (card) return card.after(detail);
      // Events outside the year have no card.
      const date = model.events.find((e) => e.id === eventOf(sel))?.date;
      return date?.startsWith(model.year) ? rows[monthIndex(date)].append(detail) : yg.after(detail);
    },
  };
}
