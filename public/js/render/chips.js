import { h, uniqueId } from '../dom.js';
import { state } from '../state.js';
import { isEvidencePrivate, setEvidencePrivate } from '../privacy.js';

/** One revealed evidence line with an item-level privacy checkbox. */
function evidenceLine(id) {
  const ev = state.evidence[id];
  const cbId = uniqueId('keep');
  return h(
    'div',
    { class: 'evidence-line' },
    h('p', { text: `${id} (${ev?.date ?? 'undated'}): ${ev?.text ?? 'source line unavailable'}` }),
    h(
      'span',
      { class: 'inline' },
      h('input', { type: 'checkbox', id: cbId, checked: isEvidencePrivate(id), onchange: (e) => setEvidencePrivate(id, e.target.checked) }),
      h('label', { for: cbId, text: 'Keep this line private' }),
    ),
  );
}

/**
 * Evidence chips: each is a toggle button that reveals its source line.
 * @param {string[]} ids evidence ids like S1-L12
 * @returns {HTMLElement}
 */
export function evidenceChips(ids) {
  const panel = h('div', { id: uniqueId('ev') });
  const chips = (ids ?? []).map((id) =>
    h('button', {
      type: 'button',
      class: 'chip',
      'aria-expanded': 'false',
      'aria-controls': panel.id,
      onclick: (e) => {
        const btn = e.currentTarget;
        const open = btn.getAttribute('aria-expanded') === 'true';
        chips.forEach((c) => c.setAttribute('aria-expanded', 'false'));
        btn.setAttribute('aria-expanded', String(!open));
        panel.replaceChildren(...(open ? [] : [evidenceLine(id)]));
      },
      text: id,
    }),
  );
  return h('div', {}, h('div', { class: 'chips' }, ...chips), panel);
}
