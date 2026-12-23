// "Your year": the controller for the Horizon, Vertical and Table views. It owns the one selection they share,
// the detail panel, and the listeners, which run only while the stage is on screen.
import { $, h } from './dom.js';
import { state, save } from './state.js';
import { buildYear } from './yearModel.js';
import { chains, directRole } from './lineageGraph.js';
import { rafThrottle, debounce } from './timing.js';
import { createHorizon } from './render/horizon.js';
import { createVertical } from './render/vertical.js';
import { createTable } from './render/yearTable.js';
import { detailContent } from './render/yearDetail.js';
import { reducedMotion } from './render/yearParts.js';

const VIEWS = { horizon: createHorizon, vertical: createVertical, table: createTable };
/** Horizon needs this much width for readable month columns. */
const HORIZON_MIN = 1180;
const sideBySide = window.matchMedia('(min-width: 1100px)');

let active = false; // whether stage 2 is on screen
let connect = () => {};
let disconnect = () => {};
let refresh = () => {};
let selection = null;
let selectionData = null; // the events the selection refers to

/**
 * Call on every stage change. Listeners and the ResizeObserver run only while stage 2 is visible.
 * @param {boolean} on whether the "Your year" stage is shown
 */
export function setYearGraphActive(on) {
  active = on;
  if (on) connect();
  else disconnect();
}

/** Wire the Horizon | Vertical | Table toggle. */
export function initViewToggle() {
  for (const name of Object.keys(VIEWS)) {
    $(`view-btn-${name}`).addEventListener('click', () => {
      state.yearView = name;
      save();
      refresh();
    });
  }
}

function legend(model) {
  const levels = [
    ['energized', 'Energized month'],
    ['neutral', 'Steady month'],
    ['drained', 'Drained month'],
    ...(model.months.some((m) => !m.level) ? [['none', 'Not rated']] : []),
  ];
  return levels.map(([level, label]) =>
    h('li', { class: `m-${level}` }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), h('span', { text: label })),
  );
}

/** Render the views, detail panel and text paths from state. */
export function renderYearGraph() {
  disconnect();
  connect = disconnect = refresh = () => {};
  const root = $('year');
  const host = $('yg-host');
  const slot = $('yg-aside');
  const detail = $('yg-detail');
  const pathsHost = $('lineage-paths');
  slot.append(detail);
  if (!state.energy.length && !state.events.length) {
    root.hidden = true;
    pathsHost.replaceChildren(h('p', { class: 'hint', text: 'Analyze your year to see it month by month.' }));
    return;
  }
  root.hidden = false;

  const events = state.events.filter((e) => e.id);
  const model = buildYear(state.energy, state.coverage ?? [], events);
  const byId = new Map(events.map((e) => [e.id, e]));
  const links = (state.links ?? []).filter((l) => byId.has(l.from) && byId.has(l.to));
  if (selectionData !== state.events) selection = null;
  selectionData = state.events;
  $('yg-legend').replaceChildren(...legend(model));

  const ctx = { model, links, byId, select };
  const views = Object.fromEntries(Object.entries(VIEWS).map(([name, create]) => [name, create(model, select)]));
  for (const view of Object.values(views)) view.el.hidden = true;
  host.replaceChildren(...Object.values(views).map((v) => v.el));
  let current = null; // name of the view on screen

  const marks = () => {
    const event = selection?.type === 'event' ? selection.id : null;
    const roles = (id) => directRole(id, event, links);
    let lit = null;
    if (event) lit = new Set([event, ...events.filter((e) => roles(e.id)).map((e) => e.id)]);
    else if (selection?.type === 'path') lit = new Set(selection.ids);
    return { event, month: selection?.type === 'month' ? selection.month : null, lit, role: roles };
  };

  function placeDetail() {
    views.table.release();
    const panelBeside = current !== 'horizon' && sideBySide.matches;
    // No view yet while the stage is hidden: applyView places the panel when it is shown.
    if (!current || current === 'horizon' || panelBeside || !selection) slot.append(detail);
    else views[current].insert(detail, selection);
    detail.hidden = !selection && current !== 'horizon' && !panelBeside;
    detail.classList.toggle('is-empty', !selection);
    if (!panelBeside) detail.style.removeProperty('max-height');
  }

  /** Keep the sticky side panel inside the viewport, before and after it sticks. Measures, then returns the write. */
  function clampPanel() {
    if (current === 'horizon' || !sideBySide.matches || detail.hidden) return null;
    const jump = current === 'vertical' ? views.vertical.el.firstElementChild.offsetHeight : 0;
    const column = slot.getBoundingClientRect();
    const top = Math.max(jump + 16, column.top);
    const height = Math.max(200, Math.min(window.innerHeight - top - 16, column.bottom - top));
    return () => detail.style.setProperty('max-height', `${Math.round(height)}px`);
  }

  /** One scroll pass: every layout read happens before any write. */
  function onFrame() {
    const writes = [current === 'vertical' ? views.vertical.scroll() : null, clampPanel()];
    for (const write of writes) write?.();
  }

  function draw() {
    if (!current) return;
    views[current].draw();
    onFrame();
  }

  /** Show the preferred view, or Vertical while the page is too narrow for Horizon. */
  function applyView() {
    const width = host.parentElement.clientWidth;
    if (!width) return; // stage hidden
    const fits = width >= HORIZON_MIN;
    const wanted = VIEWS[state.yearView] ? state.yearView : 'horizon';
    const next = wanted === 'horizon' && !fits ? 'vertical' : wanted;
    $('view-btn-horizon').hidden = !fits;
    for (const name of Object.keys(VIEWS)) {
      $(`view-btn-${name}`).setAttribute('aria-pressed', String(name === next));
      views[name].el.hidden = name !== next;
    }
    current = next;
    root.dataset.view = next;
    if (next !== 'vertical') root.style.setProperty('--jh', '0px');
    placeDetail();
    draw();
  }

  /**
   * @param {Object|null} next the new selection
   * @param {boolean} [reveal] scroll the selected item into view (used by links, Prev/Next and paths)
   */
  function select(next, reveal = false) {
    const focused = detail.contains(document.activeElement) ? document.activeElement : null;
    const key = focused?.dataset.key;
    const previous = selection;
    selection = next;
    const marked = marks();
    for (const view of Object.values(views)) view.mark(marked);
    detail.replaceChildren(...detailContent(ctx, selection));
    placeDetail();
    detail.scrollTop = 0;
    // An inline panel changes the height of the page, so the vertical line has to be measured again.
    if (current === 'vertical') views.vertical.draw();
    onFrame();
    if (!current) return;
    const behavior = reducedMotion() ? 'auto' : 'smooth';
    if (selection && current === 'horizon') detail.scrollIntoView({ block: 'nearest', behavior });
    else if (selection && reveal) {
      views[current].target(selection)?.scrollIntoView({ block: sideBySide.matches ? 'center' : 'start', behavior });
    }
    if (!focused) return;
    const again = key && detail.querySelector(`[data-key="${key}"]:not(:disabled)`);
    const fallback = selection ? detail.querySelector('button:not(:disabled)') : previous && views[current].target(previous);
    (again || fallback)?.focus({ preventScroll: true });
  }

  const onScroll = rafThrottle(onFrame);
  const onResize = debounce(applyView, 120);
  let width = 0;
  const observer = new ResizeObserver(([entry]) => {
    // Only width changes matter: drawing changes the height, and reacting to that would loop.
    if (Math.abs(entry.contentRect.width - width) < 1) return;
    width = entry.contentRect.width;
    onResize();
  });
  let connected = false;
  connect = () => {
    if (connected) return;
    connected = true;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    sideBySide.addEventListener('change', onResize);
    width = host.parentElement.clientWidth;
    observer.observe(host.parentElement);
    applyView();
    document.fonts?.ready.then(() => connected && draw());
  };
  disconnect = () => {
    if (!connected) return;
    connected = false;
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    sideBySide.removeEventListener('change', onResize);
    observer.disconnect();
    onResize.cancel();
  };
  refresh = applyView;

  // ---- text alternative ----
  const all = chains(links);
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const lone = events.filter((e) => !linked.has(e.id));
  pathsHost.replaceChildren(
    h('h3', { text: 'Lineage paths' }),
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
                onclick: () => select({ type: 'path', ids }, true),
                text: ids.map((id) => byId.get(id).title).join(' \u2192 '),
              }),
            ),
          ),
        )
      : h('p', { class: 'hint', text: 'No cause-and-effect links were supported strongly enough by the evidence, so none are drawn.' }),
    lone.length && all.length ? h('p', { class: 'hint small', text: `Not linked to others: ${lone.map((e) => e.title).join(', ')}.` }) : '',
  );
  select(selection);
  if (active) connect();
}
