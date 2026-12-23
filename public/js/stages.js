// The six-stage wizard: stepper, one visible stage at a time, Back/Next, persisted current stage.
import { $, h, focusHeading } from './dom.js';
import { state, save } from './state.js';
import { icon } from './icons.js';
import { planLabel } from './years.js';

/** Stage definitions in order. `needsAnalysis` stages unlock once an analysis exists. */
export const STAGES = [
  { id: 'bring', label: 'Bring your year', needsAnalysis: false },
  { id: 'see', label: 'Your year', needsAnalysis: true },
  { id: 'insights', label: 'Insights', needsAnalysis: true },
  { id: 'ask', label: 'Ask & challenge', needsAnalysis: true },
  { id: 'plan', label: 'Plan next year', needsAnalysis: true },
  { id: 'story', label: 'Share your story', needsAnalysis: true },
];

/** @returns {boolean} Whether an analysis result is available. */
export const analyzed = () => state.energy.length > 0 || state.insights.length > 0;

/** @param {string} id @returns {boolean} */
export const isUnlocked = (id) => !STAGES.find((s) => s.id === id)?.needsAnalysis || analyzed();

/** A stage is complete once opened and left behind (the first also needs an analysis). */
const isComplete = (id) => state.visited.includes(id) && id !== state.stage && isUnlocked(id) && (id !== 'bring' || analyzed());

const indexOf = (id) => STAGES.findIndex((s) => s.id === id);
let onChange = () => {};

function renderStepper() {
  $('stepper').replaceChildren(
    ...STAGES.map((s, i) => {
      const label = s.id === 'plan' ? planLabel(state.coverage) : s.label;
      const done = isComplete(s.id);
      const btn = h(
        'button',
        {
          type: 'button',
          class: `step${done ? ' is-done' : ''}`,
          'aria-current': s.id === state.stage ? 'step' : null,
          disabled: !isUnlocked(s.id),
          onclick: () => goStage(s.id),
        },
        h('span', { class: 'step-dot' }, done ? icon('check', { size: 16 }) : h('span', { text: String(i + 1) })),
        h('span', { class: 'step-label', text: label }),
        done ? h('span', { class: 'sr-only', text: ' (completed)' }) : '',
      );
      return h('li', {}, btn);
    }),
  );
}

function renderNav() {
  const i = indexOf(state.stage);
  const next = STAGES[i + 1];
  $('stage-back').hidden = i === 0;
  $('stage-next').hidden = !next || i === 0;
  $('stage-next').disabled = !next || !isUnlocked(next.id);
}

/**
 * Show one stage (falls back to the first if locked) and persist it.
 * @param {string} id stage id
 * @param {{focus?: boolean}} [opts] move focus to the stage heading (default true)
 * @returns {HTMLElement} the stage heading
 */
export function goStage(id, { focus = true } = {}) {
  const target = isUnlocked(id) && indexOf(id) >= 0 ? id : STAGES[0].id;
  state.stage = target;
  if (!state.visited.includes(target)) state.visited.push(target);
  for (const s of STAGES) $(`stage-${s.id}`).hidden = s.id !== target;
  renderStepper();
  renderNav();
  save();
  onChange(target);
  const heading = $(`h-${target}`);
  if (focus) {
    focusHeading(heading);
    window.scrollTo({ top: 0 });
  }
  return heading;
}

/** Refresh stepper/nav after state changes (e.g. analysis finished). */
export function refreshStages() {
  renderStepper();
  renderNav();
}

/**
 * Wire the stepper and Back/Next, then show the persisted stage.
 * @param {(id: string) => void} stageChanged called after each stage is shown
 */
export function initStages(stageChanged) {
  onChange = stageChanged;
  $('stage-back').addEventListener('click', () => goStage(STAGES[Math.max(0, indexOf(state.stage) - 1)].id));
  $('stage-next').addEventListener('click', () => goStage(STAGES[Math.min(STAGES.length - 1, indexOf(state.stage) + 1)].id));
  goStage(state.stage, { focus: false });
}
