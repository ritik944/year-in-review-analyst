import { $, h, cap } from '../dom.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { evidenceChips } from './chips.js';

export const SUGGESTIONS = [
  'Which months drained me most, and why?',
  'What was my biggest turning point?',
  'Where are my blind spots?',
  'What should I protect next year?',
];

const SUFFICIENCY = { sufficient: 'Well supported', partial: 'Partly supported', thin: 'Thin evidence' };

function askEntry(e) {
  return [
    h('div', { class: 'bubble bubble-user' }, h('p', { text: e.question })),
    h(
      'div',
      { class: 'bubble bubble-ai' },
      h('p', { text: e.answer }),
      h('p', {
        class: `pill pill-${e.sufficiency === 'thin' ? 'thin' : 'ok'}`,
        text: `Evidence: ${SUFFICIENCY[e.sufficiency] ?? e.sufficiency}`,
      }),
      evidenceChips(e.evidenceIds),
    ),
  ];
}

function challengeEntry(e) {
  return [
    h(
      'div',
      { class: 'bubble bubble-ai verdict-card' },
      h(
        'p',
        {},
        h('span', { class: `verdict-badge v-${e.verdict}`, text: cap(e.verdict) }),
        h('span', { class: 'hint', text: ' Challenge' }),
      ),
      h(
        'p',
        { class: 'before-after' },
        h('span', { text: e.before }),
        icon('next', { size: 14 }),
        h('strong', { text: e.after ?? 'Withdrawn' }),
      ),
      h('p', { class: 'hint', text: e.reasoning }),
    ),
  ];
}

/** Render the conversation log (questions, answers and challenge verdicts). */
export function renderChat() {
  $('chat-log').replaceChildren(
    ...(state.chat.length
      ? state.chat.flatMap((e) => (e.kind === 'challenge' ? challengeEntry(e) : askEntry(e)))
      : [h('p', { class: 'hint', text: 'Pick a question below or type your own.' })]),
  );
}

/** Render the suggested-question chips. @param {(q:string)=>void} onAsk */
export function renderSuggestions(onAsk) {
  $('suggestions').replaceChildren(
    ...SUGGESTIONS.map((q) => h('button', { type: 'button', class: 'chip-filter', onclick: () => onAsk(q), text: q })),
  );
}
