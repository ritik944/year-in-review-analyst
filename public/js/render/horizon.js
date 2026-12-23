// Horizon view: one wave across the page, event labels on poles above and below it, months along the foot.
import { h, svgEl } from '../dom.js';
import { KIND_LABEL, LEVEL, MONTHS } from './timeline.js';
import { energyAt, dayPosition, layoutHorizon } from '../wave.js';
import { levelClass, monthIndex, monthLabel, outsideNote, rolePill, eventDate, thinPill } from './yearParts.js';

const AMP = 74;
const PAD = 16;
const f = (n) => Math.round(n * 10) / 10;

/**
 * @param {Object} model from buildYear
 * @param {(sel:Object) => void} select
 */
export function createHorizon(model, select) {
  const values = model.months.map((m) => LEVEL[m.level]?.value ?? null);
  const shown = model.events.filter((e) => e.date.startsWith(model.year));

  const svg = svgEl('svg', { class: 'hz-svg', 'aria-hidden': 'true', focusable: 'false' });
  const labels = new Map(
    shown.map((e) => [
      e.id,
      h(
        'button',
        { type: 'button', class: 'hz-ev', 'aria-pressed': 'false', 'data-id': e.id, onclick: () => select({ type: 'event', id: e.id }) },
        h('span', { class: 'hz-t', text: e.title }),
        h(
          'span',
          { class: 'hz-d' },
          rolePill(),
          h('span', { class: 'hz-k', text: `${KIND_LABEL[e.kind]}, ` }),
          h('span', { text: eventDate(e, model.year) }),
        ),
      ),
    ]),
  );
  const more = model.months.map(() => h('span', { class: 'hz-more' }));
  const months = model.months.map((m, i) =>
    h(
      'button',
      {
        type: 'button',
        class: `hz-m ${levelClass(m.level)}`,
        'aria-pressed': 'false',
        'data-month': m.month,
        onclick: () => select({ type: 'month', month: m.month }),
      },
      h('span', { class: 'hz-n', text: MONTHS[i] }),
      h('span', { class: 'hz-l', text: monthLabel(m) }),
      m.thin ? thinPill() : '',
      more[i],
    ),
  );
  const stage = h('div', { class: 'hz' }, svg, ...labels.values(), ...months);
  const el = h('div', { class: 'hz-wrap' }, stage, outsideNote(model));
  const dots = new Map();
  const poles = new Map();
  let marks = null;

  function mark(next) {
    marks = next;
    stage.classList.toggle('has-sel', Boolean(next.lit));
    for (const [id, b] of labels) {
      const role = next.role(id);
      const lit = Boolean(next.lit?.has(id));
      b.classList.toggle('in-lin', lit);
      b.classList.toggle('has-role', Boolean(role));
      b.setAttribute('aria-pressed', String(id === next.event));
      b.querySelector('.ev-role').textContent = role;
    }
    for (const [id, dot] of dots) {
      dot.classList.toggle('on', Boolean(next.lit?.has(id)));
      dot.classList.toggle('sel', id === next.event);
      poles.get(id)?.classList.toggle('on', Boolean(next.lit?.has(id)));
    }
    months.forEach((b, i) => b.setAttribute('aria-pressed', String(model.months[i].month === next.month)));
  }

  function draw() {
    const width = stage.clientWidth;
    if (!width) return;
    const X = (t) => PAD + (t / 12) * (width - 2 * PAD);
    for (const b of labels.values()) {
      b.hidden = false;
      b.classList.remove('flip');
      b.style.removeProperty('width');
    }
    // A wrapped title leaves its button at the maximum width. Shrink each label to its text so more of them fit.
    const range = document.createRange();
    const widths = [...labels.values()].map((b) => {
      range.selectNodeContents(b.firstElementChild);
      return b.offsetWidth - b.firstElementChild.clientWidth + Math.ceil(range.getBoundingClientRect().width) + 1;
    });
    [...labels.values()].forEach((b, i) => b.style.setProperty('width', `${widths[i]}px`));
    // Then all the other reads.
    const items = shown.map((e) => {
      const t = dayPosition(e.date);
      const b = labels.get(e.id);
      return { ...e, t, x: X(t), w: b.offsetWidth, h: b.offsetHeight, up: energyAt(t, values) > -0.12 };
    });
    const footHeight = Math.max(...months.map((b) => b.offsetHeight));
    const lay = (up) => layoutHorizon({ events: items.filter((i) => i.up === up), width, maxLanes: 2 });
    const above = lay(true);
    const below = lay(false);

    const mid = above.height + 18 + AMP;
    const low = mid + AMP + 22;
    const bottom = low + below.height;
    const Y = (t) => mid - energyAt(t, values) * AMP;
    const slice = (i) => {
      let d = `M${f(X(i))} ${f(Y(i))}`;
      for (let k = 1; k <= 20; k++) d += ` L${f(X(i + k / 20))} ${f(Y(i + k / 20))}`;
      return d;
    };
    let area = `M${f(X(0))} ${f(Y(0))}`;
    for (let k = 1; k <= 240; k++) area += ` L${f(X(k / 20))} ${f(Y(k / 20))}`;

    const gradient = svgEl(
      'linearGradient',
      { id: 'yg-hgrad', gradientUnits: 'userSpaceOnUse', x1: f(X(0)), x2: f(X(12)), y1: 0, y2: 0 },
      // Stops only for months with data, so a gap never greys the colour of its neighbours.
      ...model.months.flatMap((m, i) =>
        m.level ? [svgEl('stop', { offset: f(((i + 0.5) / 12) * 1000) / 1000, class: `stop-${m.level}` })] : [],
      ),
    );
    const fade = svgEl(
      'linearGradient',
      { id: 'yg-hfade', x1: 0, x2: 0, y1: 0, y2: 1 },
      svgEl('stop', { offset: 0, class: 'stop-fade', 'stop-opacity': 0.22 }),
      svgEl('stop', { offset: 1, class: 'stop-fade', 'stop-opacity': 0 }),
    );

    dots.clear();
    poles.clear();
    const layer = [];
    const points = [];
    const overflow = new Set([...above.overflow, ...below.overflow]);
    for (const [side, up] of [
      [above, true],
      [below, false],
    ]) {
      for (const p of side.placed) {
        const item = items.find((i) => i.id === p.id);
        const top = up ? above.height - p.offset - item.h : low + p.offset;
        const b = labels.get(p.id);
        b.classList.toggle('flip', p.flip);
        b.style.setProperty('left', `${f(p.left)}px`);
        b.style.setProperty('top', `${f(top)}px`);
        const pole = svgEl('line', {
          class: 'pole',
          x1: f(item.x),
          x2: f(item.x),
          y1: f(Y(item.t)),
          y2: f(up ? top + 4 : top + item.h - 4),
        });
        poles.set(p.id, pole);
        layer.push(pole);
      }
    }
    for (const item of items) {
      const small = overflow.has(item.id);
      labels.get(item.id).hidden = small;
      const dot = svgEl('circle', { class: `pt${small ? ' pt-small' : ''}`, cx: f(item.x), cy: f(Y(item.t)), r: small ? 5 : 9 });
      dots.set(item.id, dot);
      points.push(dot);
    }
    svg.replaceChildren(
      svgEl('defs', {}, gradient, fade),
      svgEl('path', { class: 'hz-area', d: `${area} L${f(X(12))} ${f(bottom)} L${f(X(0))} ${f(bottom)}Z`, fill: 'url(#yg-hfade)' }),
      ...layer,
      ...model.months.map((m, i) =>
        svgEl('path', { class: `wv${m.level ? '' : ' wv-none'}`, d: slice(i), stroke: m.level ? 'url(#yg-hgrad)' : null }),
      ),
      ...points,
    );
    months.forEach((b, i) => {
      const n = items.filter((item) => overflow.has(item.id) && monthIndex(item.date) === i).length;
      more[i].textContent = n ? `+${n} more` : '';
      b.style.setProperty('left', `${f(X(i + 0.5))}px`);
      b.style.setProperty('top', `${f(bottom + 12)}px`);
    });
    // "+N more" can make a month label one line taller than it was when measured.
    const extra = overflow.size ? 24 : 0;
    stage.style.setProperty('height', `${f(bottom + 12 + footHeight + extra)}px`);
    if (marks) mark(marks);
  }

  return {
    el,
    draw,
    mark,
    target: (sel) => {
      if (sel.type === 'month') return months.find((b) => b.dataset.month === sel.month) ?? null;
      const id = sel.type === 'path' ? sel.ids[0] : sel.id;
      const label = labels.get(id);
      if (!label?.hidden) return label ?? null;
      return months[monthIndex(model.events.find((e) => e.id === id).date)];
    },
  };
}
