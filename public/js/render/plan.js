import { $, h } from '../dom.js';
import { state } from '../state.js';
import { planLabel } from '../years.js';

const stripQuarter = (s) => String(s).replace(/^\s*Q[1-4]\s*[:\-.]\s*/i, '');

/** Q1-Q4 horizontal milestone track. */
function track(milestones) {
  return h(
    'ol',
    { class: 'track', 'aria-label': 'Quarterly milestones' },
    ...milestones
      .slice(0, 4)
      .map((m, i) => h('li', {}, h('span', { class: 'q-dot', text: `Q${i + 1}` }), h('span', { text: stripQuarter(m) }))),
  );
}

/** Render next year's plan. @param {HTMLElement} regenButton always available; highlighted when the plan is stale */
export function renderPlan(regenButton) {
  const plan = state.plan;
  $('h-plan').textContent = planLabel(state.coverage);
  const byId = new Map(state.insights.map((i) => [i.id, i.title]));
  $('plan-actions').replaceChildren(regenButton);
  $('plan-stale').hidden = !state.planStale;
  if (!plan) return $('plan').replaceChildren(h('p', { class: 'hint', text: 'Analyze your year to see a plan.' }));
  $('plan').replaceChildren(
    ...plan.goals.map((g) =>
      h(
        'article',
        { class: 'goal' },
        h('h4', { text: g.title }),
        g.linkedInsightIds.length
          ? h(
              'p',
              { class: 'pills' },
              ...g.linkedInsightIds.map((id) => h('span', { class: 'pill', title: byId.get(id) ?? id, text: byId.get(id) ?? id })),
            )
          : '',
        track(g.quarterlyMilestones),
        h('p', { class: 'because' }, h('strong', { text: 'Realistic because ' }), h('span', { text: g.realisticBecause })),
      ),
    ),
    h(
      'section',
      { class: 'stop-doing', 'aria-labelledby': 'h-stop' },
      h('h3', { id: 'h-stop', text: 'Stop doing' }),
      h('ul', { class: 'chips plain' }, ...plan.stopDoing.map((s) => h('li', { class: 'stop-chip', text: s }))),
    ),
  );
}
