import { $, h } from '../dom.js';
import { state } from '../state.js';

/** Render the 2027 plan. @param {HTMLElement} regenButton shown when the plan is stale */
export function renderPlan(regenButton) {
  const plan = state.plan;
  if (!plan) return $('plan').replaceChildren(h('p', { class: 'hint', text: 'Run an analysis to see a plan.' }));
  $('plan').replaceChildren(
    state.planStale
      ? h('div', { class: 'notice' }, h('p', { text: 'Your plan may be out of date after a challenge or new context.' }), regenButton)
      : '',
    ...plan.goals.map((g) =>
      h(
        'div',
        { class: 'insight' },
        h('h4', { text: g.title }),
        h('p', { text: g.why }),
        h('p', { class: 'hint', text: `Linked insights: ${g.linkedInsightIds.join(', ') || 'none'}` }),
        h('ul', {}, ...g.quarterlyMilestones.map((q) => h('li', { text: q }))),
        h('p', { text: `Why this is realistic: ${g.realisticBecause}` }),
      ),
    ),
    h('h4', { text: 'Stop doing' }),
    h('ul', {}, ...plan.stopDoing.map((s) => h('li', { text: s }))),
  );
}
