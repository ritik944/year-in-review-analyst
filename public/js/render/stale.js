// "Your sources changed. Analyze again", above every result screen while the results are not from the current sources.
import { $, h } from '../dom.js';
import { state, saveListeners } from '../state.js';
import { isStale } from '../results.js';
import { goStage } from '../stages.js';
import { icon } from '../icons.js';

/** @param {() => void} analyze starts the analysis from the first stage */
export function initStaleNote(analyze) {
  const note = $('stale-note');
  let shown = '';
  const update = () => {
    const show = state.stage !== 'bring' && isStale(state);
    const next = !show ? '' : state.sources.length ? 'Analyze again' : 'Add a source';
    if (next === shown) return; // redrawing would take the focus off the button
    shown = next;
    if (!show) return note.replaceChildren();
    const start = () => {
      goStage('bring', { focus: !state.sources.length });
      if (state.sources.length) analyze();
    };
    note.replaceChildren(
      h('p', {}, h('strong', { text: 'Your sources changed. Analyze again to update these results.' })),
      h('p', {
        class: 'small',
        text: 'Until then you see results from before. Those from a source you removed or changed stay out of your story and are gone after a reload.',
      }),
      h('button', { type: 'button', class: 'small', onclick: start }, icon('refresh', { size: 14 }), h('span', { text: next })),
    );
  };
  saveListeners.add(update);
  update();
}
