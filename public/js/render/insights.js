import { $, h, uniqueId } from '../dom.js';
import { state, save } from '../state.js';
import { icon } from '../icons.js';
import { evidenceChips } from './chips.js';

export const TYPES = [
  { id: 'pattern', label: 'Patterns', one: 'Pattern' },
  { id: 'turning_point', label: 'Turning points', one: 'Turning point' },
  { id: 'blind_spot', label: 'Blind spots', one: 'Blind spot' },
  { id: 'highlight', label: 'Highlights', one: 'Highlight' },
];
const CONF = { high: 3, medium: 2, low: 1 };
const typeInfo = (id) => TYPES.find((t) => t.id === id) ?? { id, label: id, one: id };

/** @returns {boolean} Whether an insight rests on too little evidence. */
export const isThin = (i) => i.evidenceIds.length < 2 || String(i.evidenceNote ?? '').startsWith('Thin');

/** Three-segment confidence meter with a text label (never colour alone). */
function confidenceMeter(level) {
  const n = CONF[level] ?? 1;
  return h(
    'span',
    { class: `meter meter-${level}` },
    h('span', { class: 'meter-bar', 'aria-hidden': 'true' }, ...[1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' }))),
    h('span', { text: `${level[0].toUpperCase()}${level.slice(1)} confidence` }),
  );
}

/** @param {Object} insight @param {(insight:Object, pushback:string)=>void} onChallenge */
function insightCard(insight, onChallenge) {
  const pbId = uniqueId('pb');
  const privId = uniqueId('ipriv');
  const type = typeInfo(insight.type);
  const box = h(
    'div',
    { class: 'challenge-box', hidden: true },
    h('label', { for: pbId, text: 'Your pushback' }),
    h('textarea', { id: pbId, rows: '3', maxlength: '1000' }),
    h('button', { type: 'button', onclick: () => onChallenge(insight, $(pbId).value), text: 'Submit challenge' }),
  );
  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'secondary',
      'aria-expanded': 'false',
      onclick: () => {
        box.hidden = !box.hidden;
        toggle.setAttribute('aria-expanded', String(!box.hidden));
        if (!box.hidden) $(pbId).focus();
      },
    },
    icon('flag', { size: 16 }),
    h('span', { text: 'Challenge' }),
  );
  const n = insight.evidenceIds.length;
  return h(
    'article',
    { class: `insight t-${insight.type}` },
    h(
      'div',
      { class: 'insight-head' },
      h('span', { class: 'type-badge' }, icon(insight.type, { size: 18 }), h('span', { text: type.one })),
      isThin(insight) ? h('span', { class: 'pill pill-thin', text: 'Thin evidence' }) : '',
    ),
    h('h4', { class: 'insight-title', text: insight.title }),
    h('p', { class: 'insight-meta' }, confidenceMeter(insight.confidence), h('span', { class: 'hint', text: `${n} evidence` })),
    h(
      'details',
      { class: 'why' },
      h('summary', { text: 'Why?' }),
      h('p', { text: insight.explanation }),
      insight.evidenceNote ? h('p', { class: 'hint', text: insight.evidenceNote }) : '',
      evidenceChips(insight.evidenceIds),
      insight.history?.length
        ? h(
            'ol',
            { class: 'history' },
            ...insight.history.map((r) => h('li', { text: `${r.verdict[0].toUpperCase()}${r.verdict.slice(1)}: ${r.reasoning}` })),
          )
        : '',
    ),
    h(
      'div',
      { class: 'row card-actions' },
      h(
        'span',
        { class: 'inline' },
        h('input', {
          type: 'checkbox',
          id: privId,
          checked: insight.private,
          onchange: (e) => {
            insight.private = e.target.checked;
            save();
          },
        }),
        h('label', { for: privId, text: 'Private' }),
      ),
      toggle,
    ),
    box,
  );
}

function filterChips(onFilter) {
  const count = (id) => (id === 'all' ? state.insights.length : state.insights.filter((i) => i.type === id).length);
  return h(
    'div',
    { class: 'chips filter-chips', role: 'group', 'aria-label': 'Filter insights by type' },
    ...[{ id: 'all', label: 'All' }, ...TYPES].map((t) =>
      h('button', {
        type: 'button',
        class: 'chip-filter',
        'aria-pressed': String(state.insightFilter === t.id),
        onclick: () => {
          state.insightFilter = t.id;
          save();
          onFilter();
          $('insight-filters').querySelector(`[aria-pressed="true"]`)?.focus();
        },
        text: `${t.label} (${count(t.id)})`,
      }),
    ),
  );
}

/** Render filter chips and insight cards. @param {(insight:Object, pushback:string)=>void} onChallenge */
export function renderInsights(onChallenge) {
  const shown = state.insights.filter((i) => state.insightFilter === 'all' || i.type === state.insightFilter);
  $('insight-filters').replaceChildren(state.insights.length ? filterChips(() => renderInsights(onChallenge)) : '');
  $('insights').replaceChildren(
    ...(shown.length
      ? shown.map((i) => insightCard(i, onChallenge))
      : [
          h('p', {
            class: 'hint',
            text: state.insights.length ? 'No insights of this type.' : 'No insights yet. Analyze your year first.',
          }),
        ]),
  );
}
