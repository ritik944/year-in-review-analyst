import { $, h, uniqueId, cap } from '../dom.js';
import { state, save } from '../state.js';
import { evidenceChips } from './chips.js';

const CONF_ICON = { high: '●●●', medium: '●●○', low: '●○○' };

/** @param {Object} insight @param {(insight:Object, pushback:string)=>void} onChallenge */
function insightCard(insight, onChallenge) {
  const pbId = uniqueId('pb');
  const privId = uniqueId('ipriv');
  const box = h(
    'div',
    { hidden: true },
    h('label', { for: pbId, text: 'Your pushback' }),
    h('textarea', { id: pbId, rows: '3', maxlength: '1000' }),
    h('button', { type: 'button', onclick: () => onChallenge(insight, $(pbId).value), text: 'Submit challenge' }),
  );
  const thin = insight.evidenceIds.length < 2 || String(insight.evidenceNote ?? '').startsWith('Thin');
  const toggle = h('button', {
    type: 'button',
    class: 'secondary',
    'aria-expanded': 'false',
    onclick: () => {
      box.hidden = !box.hidden;
      toggle.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) $(pbId).focus();
    },
    text: 'Challenge',
  });
  const history = insight.history?.length
    ? h(
        'details',
        {},
        h('summary', { text: `Revision history (${insight.history.length})` }),
        h('ol', {}, ...insight.history.map((r) => h('li', { text: `${cap(r.verdict)}: ${r.reasoning}` }))),
      )
    : '';
  return h(
    'article',
    { class: 'insight' },
    h(
      'p',
      {},
      h('span', { class: 'badge', text: insight.type.replace('_', ' ') }),
      h('span', { class: `badge ${insight.confidence}`, text: `Confidence: ${insight.confidence} ${CONF_ICON[insight.confidence] ?? ''}` }),
    ),
    h('h4', { text: insight.title }),
    h('p', { text: insight.explanation }),
    insight.evidenceNote ? h('p', { class: thin ? 'thin' : 'hint', text: insight.evidenceNote }) : '',
    evidenceChips(insight.evidenceIds),
    history,
    h(
      'div',
      { class: 'row' },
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
        h('label', { for: privId, text: 'Private (exclude from story)' }),
      ),
      toggle,
    ),
    box,
  );
}

/** Render all insight cards. */
export function renderInsights(onChallenge) {
  $('insights').replaceChildren(
    ...(state.insights.length
      ? state.insights.map((i) => insightCard(i, onChallenge))
      : [h('p', { class: 'hint', text: 'No insights yet. Analyze your year in step 1.' })]),
  );
}
