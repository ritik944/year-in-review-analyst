// "Your year, month by month": a vertical spine with 12 month nodes, event cards branching off each month,
// and an SVG overlay of cause -> effect links. Scroll animation uses IntersectionObserver + CSS transitions
// (transform/opacity/stroke-dashoffset only) and is skipped entirely under prefers-reduced-motion.
import { $, h, svgEl } from './dom.js';
import { state } from './state.js';
import { icon } from './icons.js';
import { evidenceChips } from './render/chips.js';
import { KIND_LABEL, levelOf, monthName, timelineRows } from './render/timeline.js';
import { linkCurve, lineageOf, chains, linkKey } from './lineageGraph.js';
import { rafThrottle, debounce } from './timing.js';

const RELATION = { led_to: 'Led to', contributed_to: 'Contributed to', enabled: 'Enabled', recovered_from: 'Recovered from' };
const KIND_ICON = { turning_point: 'diamond', high: 'up', low: 'down', milestone: 'dot' };
const ENERGY_ICON = { energized: 'up', neutral: 'dot', drained: 'down' };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isWide = () => window.matchMedia('(min-width: 1100px)').matches;
const isSpine = () => window.matchMedia('(min-width: 900px)').matches;

let active = false; // whether stage 2 is on screen
let connect = () => {};
let disconnect = () => {};
let cleanup = () => {};
let refresh = () => {};

/**
 * Call on every stage change. The scroll listener and the Intersection/Resize observers run only while
 * stage 2 is visible; entering it also re-measures link geometry and spine progress.
 * @param {boolean} on whether the "Your year" stage is shown
 */
export function setYearGraphActive(on) {
  active = on;
  if (on) connect();
  else disconnect();
}

/** Wire the Graph | Table segmented toggle. */
export function initViewToggle() {
  const views = { graph: $('view-graph'), table: $('view-table') };
  for (const name of Object.keys(views)) {
    $(`view-btn-${name}`).addEventListener('click', () => {
      for (const [key, el] of Object.entries(views)) {
        el.hidden = key !== name;
        $(`view-btn-${key}`).setAttribute('aria-pressed', String(key === name));
      }
      refresh();
    });
  }
}

/** Render the graph, detail panel and text paths from state. */
export function renderYearGraph() {
  cleanup();
  const host = $('yg-host');
  const detail = $('yg-detail');
  const slot = $('yg-aside');
  const pathsHost = $('lineage-paths');
  const rows = timelineRows();
  const events = state.events.filter((e) => e.id);
  if (!rows.length) {
    host.replaceChildren(h('p', { class: 'hint', text: 'Analyze your year to see it month by month.' }));
    detail.hidden = true;
    pathsHost.replaceChildren();
    return;
  }
  const byId = new Map(events.map((e) => [e.id, e]));
  const links = (state.links ?? []).filter((l) => byId.has(l.from) && byId.has(l.to));
  const anim = !reducedMotion() && 'IntersectionObserver' in window;

  // ---- DOM ----
  const spineFill = h('div', { class: 'yg-spine-fill' });
  const svg = svgEl('svg', { class: 'yg-links', 'aria-hidden': 'true', focusable: 'false' });
  const root = h('div', { class: `yg${anim ? ' anim' : ''}` }, h('div', { class: 'yg-spine' }, spineFill), svg);
  const monthList = h('ol', { class: 'yg-months', 'aria-label': 'Months of the year' });
  root.append(monthList);
  const cards = new Map(); // event id -> button
  const items = new Map(); // event id -> li
  let n = 0;
  for (const row of rows) {
    const lvl = levelOf(row);
    const key = String(row.level).toLowerCase();
    const mEvents = events.filter((e) => e.date.slice(0, 7) === row.month).sort((a, b) => a.date.localeCompare(b.date));
    const node = h(
      'div',
      { class: `ym-node rv-node${row.thin ? ' is-thin' : ''}` },
      h('span', { class: 'ym-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ym-name', text: monthName(row.month) }),
      h('span', { class: `pill e-${key}` }, icon(ENERGY_ICON[key] ?? 'dot', { size: 12 }), h('span', { text: lvl.label })),
      h('span', { class: 'ym-items', text: row.items == null ? '' : `${row.items} item${row.items === 1 ? '' : 's'}` }),
      row.thin ? h('span', { class: 'pill pill-thin', text: 'Thin data' }) : '',
    );
    const li = h('li', { class: 'ym' }, node);
    mEvents.forEach((e, idx) => {
      const side = n++ % 2 === 0 ? 'l' : 'r';
      const card = h(
        'button',
        { type: 'button', class: `ev-card k-${e.kind}`, 'aria-pressed': 'false', 'data-id': e.id },
        h('span', { class: `ev-kind kind-${e.kind}` }, icon(KIND_ICON[e.kind], { size: 14 }), h('span', { text: KIND_LABEL[e.kind] })),
        h('span', { class: 'ev-title', text: e.title }),
        h('span', { class: 'ev-meta', text: `${e.date} \u00B7 ${e.evidenceIds.length} evidence` }),
      );
      card.addEventListener('click', () => select(e.id));
      const evLi = h('div', { class: `ev ev-${side} rv-ev`, 'data-id': e.id }, card);
      evLi.style.setProperty('--d', `${Math.min(idx, 4) * 60}ms`);
      cards.set(e.id, card);
      items.set(e.id, evLi);
      li.append(evLi);
    });
    monthList.append(li);
  }
  host.replaceChildren(
    root,
    h(
      'ul',
      { class: 'legend plain', 'aria-label': 'Legend' },
      ...Object.entries(KIND_LABEL).map(([k, label]) =>
        h('li', { class: `kind-${k}` }, icon(KIND_ICON[k], { size: 14 }), h('span', { text: label })),
      ),
      h(
        'li',
        {},
        svgEl(
          'svg',
          { viewBox: '0 0 36 8', width: 36, height: 8, class: 'lg-svg', 'aria-hidden': 'true' },
          svgEl('line', { x1: 1, x2: 35, y1: 4, y2: 4 }),
        ),
        h('span', { text: 'Led to' }),
      ),
      h(
        'li',
        {},
        svgEl(
          'svg',
          { viewBox: '0 0 36 8', width: 36, height: 8, class: 'lg-svg', 'aria-hidden': 'true' },
          svgEl('line', { x1: 1, x2: 35, y1: 4, y2: 4, 'stroke-dasharray': '10 5' }),
        ),
        h('span', { text: 'Contributed to' }),
      ),
      h(
        'li',
        {},
        svgEl(
          'svg',
          { viewBox: '0 0 36 8', width: 36, height: 8, class: 'lg-svg', 'aria-hidden': 'true' },
          svgEl('line', { x1: 1, x2: 35, y1: 4, y2: 4, 'stroke-dasharray': '2 5', 'stroke-linecap': 'round' }),
        ),
        h('span', { text: 'Enabled' }),
      ),
      h(
        'li',
        {},
        svgEl(
          'svg',
          { viewBox: '0 0 36 8', width: 36, height: 8, class: 'lg-svg', 'aria-hidden': 'true' },
          svgEl('line', { x1: 1, x2: 29, y1: 4, y2: 4 }),
          svgEl('circle', { cx: 32, cy: 4, r: 3, fill: 'currentColor' }),
        ),
        h('span', { text: 'Recovered from' }),
      ),
    ),
  );

  // ---- selection ----
  let sel = null; // selected event id
  const visible = new Set();
  const drawn = new Set();
  const linkEls = new Map();
  const maskPaths = new Map();

  const highlight = (hl) => {
    root.classList.toggle('has-sel', Boolean(hl));
    for (const [id, c] of cards) c.classList.toggle('in-lin', Boolean(hl?.nodes.has(id)));
    for (const [k, g] of linkEls) g.classList.toggle('in-lin', Boolean(hl?.edges.has(k)));
    for (const [id, c] of cards) c.setAttribute('aria-pressed', String(id === sel));
    if (hl) for (const id of hl.nodes) reveal(id);
  };
  const reveal = (id) => {
    items.get(id)?.classList.add('in');
    visible.add(id);
    updateDrawn();
  };
  const placeDetail = () => {
    if (!sel) {
      slot.append(detail);
      detail.hidden = !isWide();
    } else if (isWide()) {
      slot.append(detail);
      detail.hidden = false;
    } else {
      items.get(sel)?.append(detail);
      detail.hidden = false;
    }
  };
  const relList = (list, pick) =>
    list.length
      ? list.map((l) => {
          const other = byId.get(pick(l));
          return h(
            'div',
            { class: 'rel-item' },
            h('button', {
              type: 'button',
              class: 'link-btn',
              onclick: () => select(other.id, true),
              text: `${other.title} (${other.date})`,
            }),
            h(
              'p',
              { class: 'pills' },
              h('span', { class: 'pill', text: RELATION[l.relation] ?? l.relation }),
              h('span', {
                class: `pill ${l.strength === 'thin' ? 'pill-thin' : 'pill-ok'}`,
                text: l.strength === 'thin' ? 'Thin evidence' : 'Strong evidence',
              }),
            ),
            h('p', { text: l.reason }),
          );
        })
      : [h('p', { class: 'hint', text: 'Nothing recorded.' })];
  const clearBtn = () => h('button', { type: 'button', class: 'secondary small', onclick: clear, text: 'Clear' });

  function select(id, scroll = false) {
    const e = byId.get(id);
    sel = id;
    highlight(lineageOf(id, links));
    detail.replaceChildren(
      h('p', { class: `pill pill-kind k-${e.kind}` }, icon(KIND_ICON[e.kind], { size: 14 }), h('span', { text: KIND_LABEL[e.kind] })),
      h('h4', { text: e.title }),
      h('p', { class: 'hint', text: e.date }),
      h('h5', { text: 'Caused by' }),
      ...relList(
        links.filter((l) => l.to === id),
        (l) => l.from,
      ),
      h('h5', { text: 'Led to' }),
      ...relList(
        links.filter((l) => l.from === id),
        (l) => l.to,
      ),
      h('h5', { text: 'Evidence' }),
      evidenceChips(e.evidenceIds),
      clearBtn(),
    );
    placeDetail();
    if (scroll) cards.get(id).scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    schedule();
  }
  function clear() {
    sel = null;
    highlight(null);
    detail.replaceChildren(h('p', { class: 'hint', text: 'Select an event to see what led to it and what came of it.' }));
    placeDetail();
    schedule();
  }
  function selectChain(ids) {
    const set = new Set(ids);
    const used = links.filter((l) => set.has(l.from) && set.has(l.to) && ids.indexOf(l.to) === ids.indexOf(l.from) + 1);
    sel = null;
    highlight({ nodes: set, edges: new Set(used.map(linkKey)) });
    detail.replaceChildren(
      h('h4', { text: ids.map((id) => byId.get(id).title).join(' \u2192 ') }),
      h(
        'ol',
        { class: 'lineage-list' },
        ...used.map((l) =>
          h('li', {
            text: `${byId.get(l.from).title} ${RELATION[l.relation].toLowerCase()} ${byId.get(l.to).title}: ${l.reason}${l.strength === 'thin' ? ' (thin evidence)' : ''}`,
          }),
        ),
      ),
      clearBtn(),
    );
    slot.append(detail);
    detail.hidden = false;
    cards.get(ids[0]).scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  // ---- links overlay + spine: at most one pass per frame; every layout read happens before any DOM write ----
  const f = (x) => Math.round(x * 10) / 10;
  const spineProgress = (r) => Math.min(1, Math.max(0, (window.innerHeight * 0.65 - r.top) / (r.height || 1)));
  const drawSpine = (p) => {
    spineFill.style.transform = `scaleY(${anim ? p.toFixed(4) : 1})`;
  };
  /** Read the root and every linked card rectangle in one go. */
  function measure() {
    const base = root.getBoundingClientRect();
    const rects = new Map();
    if (base.width) {
      for (const id of new Set(links.flatMap((l) => [l.from, l.to]))) {
        const r = cards.get(id).getBoundingClientRect();
        rects.set(id, { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
      }
    }
    return { base, rects };
  }
  /** Rebuild the SVG overlay from measured rectangles (no layout reads until all paths are attached). */
  function drawLinks({ base, rects }) {
    if (!base.width) return; // hidden: keep the last drawing
    svg.replaceChildren();
    linkEls.clear();
    maskPaths.clear();
    if (!links.length) return;
    svg.setAttribute('viewBox', `0 0 ${f(base.width)} ${f(base.height)}`);
    const defs = svgEl('defs');
    const spine = isSpine();
    const lit = sel ? lineageOf(sel, links).edges : new Set();
    const groups = links.map((l, i) => {
      const a = rects.get(l.from);
      const b = rects.get(l.to);
      const outward = spine && a.x + a.w / 2 < base.width / 2 ? -1 : 1;
      const geo = linkCurve(a, b, outward);
      const thin = l.strength === 'thin';
      const k = linkKey(l);
      const g = svgEl('g', { class: `lk-group${thin ? ' lk-thin' : ''}${lit.has(k) ? ' in-lin' : ''}` });
      const path = svgEl('path', { d: geo.d, class: `lk lk-${l.relation}${thin ? ' lk-thin' : ''}` });
      const t = geo.tangent;
      const e = geo.end;
      const head =
        l.relation === 'recovered_from'
          ? svgEl('circle', { cx: f(e.x - t.x * 4), cy: f(e.y - t.y * 4), r: 4.5, class: 'lk-head' })
          : svgEl('path', {
              class: 'lk-head',
              d: `M${f(e.x)} ${f(e.y)} L${f(e.x - t.x * 10 - t.y * 5)} ${f(e.y - t.y * 10 + t.x * 5)} L${f(e.x - t.x * 10 + t.y * 5)} ${f(e.y - t.y * 10 - t.x * 5)}Z`,
            });
      g.append(path, head);
      if (anim) {
        const id = `lkm-${i}`;
        const mp = svgEl('path', { d: geo.d, class: `lk-mask anim-draw${drawn.has(k) ? ' drawn' : ''}` });
        defs.append(svgEl('mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: f(base.width), height: f(base.height) }, mp));
        g.setAttribute('mask', `url(#${id})`);
        maskPaths.set(k, mp);
      }
      linkEls.set(k, g);
      return g;
    });
    svg.append(defs, ...groups);
    // Batch: read every mask length, then write every dash pattern.
    const masks = [...maskPaths.values()];
    const lengths = masks.map((mp) => String(f(mp.getTotalLength() + 2)));
    masks.forEach((mp, i) => {
      mp.setAttribute('stroke-dasharray', lengths[i]);
      mp.setAttribute('stroke-dashoffset', lengths[i]);
    });
  }
  function updateDrawn() {
    for (const l of links) {
      const k = linkKey(l);
      if (drawn.has(k) || !visible.has(l.from) || !visible.has(l.to)) continue;
      drawn.add(k);
      maskPaths.get(k)?.classList.add('drawn');
    }
  }
  const schedule = rafThrottle(() => {
    const geo = measure();
    drawLinks(geo);
    drawSpine(spineProgress(geo.base));
  });
  const onScroll = rafThrottle(() => drawSpine(spineProgress(root.getBoundingClientRect())));
  const onResize = debounce(schedule, 120);

  // ---- reveal on scroll; observers run only while the stage is visible ----
  const io = anim
    ? new IntersectionObserver(
        (entries) => {
          for (const en of entries) {
            if (!en.isIntersecting) continue;
            en.target.classList.add('in');
            io.unobserve(en.target);
            if (en.target.dataset.id) visible.add(en.target.dataset.id);
          }
          updateDrawn();
        },
        { threshold: 0.15, rootMargin: '0px 0px -6% 0px' },
      )
    : null;
  if (!anim) {
    root.querySelectorAll('.rv-node, .rv-ev').forEach((el) => el.classList.add('in'));
    for (const id of cards.keys()) visible.add(id);
    for (const l of links) drawn.add(linkKey(l));
  }
  const ro = new ResizeObserver(onResize);
  const mqs = ['(min-width: 900px)', '(min-width: 1100px)'].map((q) => window.matchMedia(q));
  const onMq = () => {
    placeDetail();
    schedule();
  };
  let connected = false;
  connect = () => {
    if (connected) return;
    connected = true;
    if (io) {
      window.addEventListener('scroll', onScroll, { passive: true });
      root.querySelectorAll('.rv-node:not(.in), .rv-ev:not(.in)').forEach((el) => io.observe(el));
    }
    ro.observe(root);
    mqs.forEach((m) => m.addEventListener('change', onMq));
    schedule();
  };
  disconnect = () => {
    if (!connected) return;
    connected = false;
    window.removeEventListener('scroll', onScroll);
    io?.disconnect();
    ro.disconnect();
    onResize.cancel();
    mqs.forEach((m) => m.removeEventListener('change', onMq));
  };
  refresh = schedule;
  cleanup = () => {
    disconnect();
    slot.append(detail);
    connect = disconnect = refresh = () => {};
  };

  // ---- text alternative ----
  const all = chains(links);
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const lone = events.filter((e) => !linked.has(e.id));
  pathsHost.replaceChildren(
    h('h4', { text: 'Lineage paths' }),
    all.length
      ? h(
          'ol',
          { class: 'lineage-paths', 'aria-label': 'Lineage paths' },
          ...all.map((ids) =>
            h(
              'li',
              {},
              h('button', {
                type: 'button',
                class: 'link-btn',
                onclick: () => selectChain(ids),
                text: ids.map((id) => byId.get(id).title).join(' \u2192 '),
              }),
            ),
          ),
        )
      : h('p', { class: 'hint', text: 'No cause-and-effect links were supported strongly enough by the evidence, so none are drawn.' }),
    lone.length && all.length ? h('p', { class: 'hint small', text: `Not linked to others: ${lone.map((e) => e.title).join(', ')}.` }) : '',
  );
  clear();
  if (active) connect();
}
