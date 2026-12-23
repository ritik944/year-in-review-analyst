import { h, uniqueId } from '../dom.js';
import { state } from '../state.js';
import { isEvidencePrivate, setEvidencePrivate } from '../privacy.js';
import { evidenceLabel } from '../evidenceId.js';
import { goneFrom } from '../results.js';
import { shortDate } from './yearParts.js';

const when = (ev) => ev?.date ?? (ev?.month ? shortDate(ev.month) : 'undated');

/** One revealed evidence line with an item-level privacy checkbox. */
function evidenceLine(id) {
  const ev = state.evidence[id];
  const cbId = uniqueId('keep');
  const line = h('p', { text: `${evidenceLabel(id)} (${when(ev)}): ${ev?.text ?? 'source line unavailable'}` });
  if (goneFrom(state.sources)(id)) {
    const text = 'This source was removed or changed after the analysis. The line counts as private.';
    return h('div', { class: 'evidence-line' }, line, h('p', { class: 'hint small', text }));
  }
  return h(
    'div',
    { class: 'evidence-line' },
    line,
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
      text: evidenceLabel(id),
    }),
  );
  return h('div', {}, h('div', { class: 'chips' }, ...chips), panel);
}
