// Content of the detail panel: an event, a month, a lineage path, or the year at a glance.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { evidenceChips } from './chips.js';
import { KIND_LABEL } from './timeline.js';
import { KIND_ICON, entriesText, fullDate, levelClass, levelLabel, longMonth, monthLabel, eventDate, thinPill } from './yearParts.js';

const RELATION = { led_to: 'Led to', contributed_to: 'Contributed to', enabled: 'Enabled', recovered_from: 'Recovered from' };

/** `data-key` lets the controller put focus back after the panel is re-rendered. */
const button = (key, cls, text, onclick, extra = {}) =>
  h('button', { type: 'button', class: cls, 'data-key': key, onclick, text, ...extra });
const clearButton = (select) => button('clear', 'secondary small', 'Clear', () => select(null));
const section = (...kids) => h('div', { class: 'detail-col' }, ...kids);

function relations(list, pick, byId, select) {
  if (!list.length) return [h('p', { class: 'hint', text: 'Nothing recorded.' })];
  return list.map((l) => {
    const other = byId.get(pick(l));
    return h(
      'div',
      { class: 'rel-item' },
      button(`rel-${other.id}`, 'link-btn', `${other.title} (${fullDate(other.date)})`, () =>
        select({ type: 'event', id: other.id }, true),
      ),
      h(
        'p',
        { class: 'pills' },
        h('span', { class: 'pill', text: RELATION[l.relation] ?? l.relation }),
        l.strength === 'thin' ? h('span', { class: 'pill pill-thin', text: 'Thin evidence' }) : '',
      ),
      h('p', { text: l.reason }),
    );
  });
}

function eventDetail({ model, links, byId, select }, id) {
  const e = byId.get(id);
  const i = model.events.indexOf(e);
  const step = (key, text, to) =>
    button(key, 'secondary small', text, () => select({ type: 'event', id: to.id }, true), {
      disabled: !to,
      'aria-label': `${text} event`,
    });
  return [
    section(
      h('p', { class: `pill pill-kind k-${e.kind}` }, icon(KIND_ICON[e.kind], { size: 14 }), h('span', { text: KIND_LABEL[e.kind] })),
      h('h3', { text: e.title }),
      h('p', { class: 'hint', text: fullDate(e.date) }),
      e.guessed ? h('p', { class: 'hint', text: 'The lines it cites have no date, so this date is a guess.' }) : '',
      h('div', { class: 'row' }, step('prev', 'Prev', model.events[i - 1]), step('next', 'Next', model.events[i + 1]), clearButton(select)),
    ),
    section(
      h('h4', { text: 'Caused by' }),
      ...relations(
        links.filter((l) => l.to === id),
        (l) => l.from,
        byId,
        select,
      ),
    ),
    section(
      h('h4', { text: 'Led to' }),
      ...relations(
        links.filter((l) => l.from === id),
        (l) => l.to,
        byId,
        select,
      ),
    ),
    section(h('h4', { text: 'Evidence' }), evidenceChips(e.evidenceIds)),
  ];
}

function monthDetail({ model, select }, month) {
  const m = [...model.months, ...model.otherMonths].find((x) => x.month === month);
  return [
    section(
      h('h3', { text: `${longMonth(month)} ${month.slice(0, 4)}` }),
      h('p', { class: `energy ${levelClass(m.level)}` }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), monthLabel(m)),
      h('p', { class: 'hint', text: entriesText(m.items) }),
      m.thin ? h('p', {}, thinPill()) : '',
      h('div', { class: 'row' }, clearButton(select)),
    ),
    section(
      h('h4', { text: 'Why' }),
      h('p', { text: m.level ? m.reason : `${monthLabel(m)}: nothing in your sources shows how this month felt.` }),
      m.thin ? h('p', { class: 'hint', text: 'There are only a few entries, so read this month with care.' }) : '',
    ),
    section(h('h4', { text: 'Evidence' }), m.evidenceIds.length ? evidenceChips(m.evidenceIds) : h('p', { class: 'hint', text: 'None.' })),
    h(
      'div',
      { class: `detail-col${m.events.length > 3 ? ' is-long' : ''}` },
      h('h4', { text: 'Events' }),
      m.events.length
        ? h(
            'ul',
            { class: 'month-events plain' },
            ...m.events.map((e) =>
              h(
                'li',
                {},
                button(`ev-${e.id}`, 'link-btn', e.title, () => select({ type: 'event', id: e.id }, true)),
                h('span', { class: 'hint', text: ` ${KIND_LABEL[e.kind]}, ${eventDate(e, model.year)}` }),
              ),
            ),
          )
        : h('p', { class: 'hint', text: 'No key event.' }),
    ),
  ];
}

function pathDetail({ links, byId, select }, ids) {
  const used = links.filter((l) => ids.includes(l.from) && ids.indexOf(l.to) === ids.indexOf(l.from) + 1);
  return [
    section(
      h('h3', { text: ids.map((id) => byId.get(id).title).join(' \u2192 ') }),
      h(
        'ol',
        { class: 'lineage-list' },
        ...used.map((l) =>
          h('li', {
            text: `${byId.get(l.from).title} ${(RELATION[l.relation] ?? l.relation).toLowerCase()} ${byId.get(l.to).title}: ${l.reason}${l.strength === 'thin' ? ' (thin evidence)' : ''}`,
          }),
        ),
      ),
      h('div', { class: 'row' }, clearButton(select)),
    ),
  ];
}

function glance({ model }) {
  const counts = ['energized', 'neutral', 'drained', null].map((level) => [level, model.months.filter((m) => m.level === level).length]);
  const max = Math.max(...counts.map(([, n]) => n), 1);
  return [
    h('h3', { text: `${model.year} at a glance` }),
    h('p', { class: 'hint', text: 'Select an event or a month to look closer.' }),
    h(
      'ul',
      { class: 'tally plain', 'aria-label': 'Months by energy' },
      ...counts
        .filter(([level, n]) => level || n)
        .map(([level, n]) => {
          const bar = h('i', { 'aria-hidden': 'true' });
          bar.style.setProperty('width', `${(n / max) * 100}%`);
          return h(
            'li',
            { class: levelClass(level) },
            h('span', { text: levelLabel(level) }),
            h('span', { class: 'bar-track' }, bar),
            h('strong', { text: String(n) }),
          );
        }),
    ),
  ];
}

/**
 * @param {{model:Object, links:Object[], byId:Map<string,Object>, select:(sel:Object|null, reveal?:boolean) => void}} ctx
 * @param {{type:'event', id:string}|{type:'month', month:string}|{type:'path', ids:string[]}|null} sel
 */
export function detailContent(ctx, sel) {
  if (sel?.type === 'event') return eventDetail(ctx, sel.id);
  if (sel?.type === 'month') return monthDetail(ctx, sel.month);
  if (sel?.type === 'path') return pathDetail(ctx, sel.ids);
  return glance(ctx);
}
