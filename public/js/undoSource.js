// "Removed X. Undo" for sources. The removed source (with its text) is held in this module's memory only,
// so it is never written to storage.
import { $, h, say, showError } from './dom.js';
import { state, save, MAX_SOURCES } from './state.js';
import { sourceOf } from './results.js';

const removed = []; // newest last
let render = () => {};

const MAX_ID = 999; // what the server accepts

/**
 * The id for a new source, never one that was used before: private marks, results and Undo name a source's lines by
 * its id, so an id must always mean the same text.
 * @returns {string|null} null when all ids are used up
 */
export function freeSourceId(target) {
  const taken = new Set([
    ...target.sources.map((s) => s.id),
    ...(target.sealedSources ?? []),
    // State saved before ids were sealed for every source: what it still refers to counts as used.
    ...[...(target.privateEvidenceIds ?? []), ...Object.keys(target.evidence ?? {})].map(sourceOf),
  ]);
  return Array.from({ length: MAX_ID }, (_, i) => `S${i + 1}`).find((id) => !taken.has(id)) ?? null;
}

/**
 * Give a source whose text is about to change a new id, so nothing made from the old text points into the new one.
 * @param {string} [former] the id this very text had before (Undo): it is taken back
 * @returns {boolean} false when there is no id left; the text must then stay as it is
 */
export function retireId(target, source, former) {
  const id = former ?? freeSourceId(target);
  if (!id) return false;
  target.sealedSources = [...target.sealedSources.filter((x) => x !== id), source.id];
  source.id = id;
  target.sessionId = null; // the server session describes the previous text
  return true;
}

/** Take a source out of the state and describe how to put it back. */
export function takeOut(target, source) {
  const index = target.sources.indexOf(source);
  target.sources.splice(index, 1);
  target.sessionId = null; // the server session describes the previous set of sources
  target.sealedSources.push(source.id);
  return { source, index };
}

/** Put a removed source back where it was; false when the list is already full. */
export function putBack(target, { source, index }) {
  if (target.sources.length >= MAX_SOURCES) return false;
  target.sealedSources = target.sealedSources.filter((id) => id !== source.id);
  target.sources.splice(index, 0, source);
  target.sessionId = null;
  return true;
}

function show() {
  const last = removed.at(-1);
  $('undo-source').replaceChildren(
    ...(last
      ? [
          h('span', { text: `Removed ${last.source.name}.` }),
          h('button', { type: 'button', class: 'secondary small', onclick: undo, text: 'Undo' }),
        ]
      : []),
  );
}

function undo() {
  const entry = removed.at(-1);
  if (!putBack(state, entry)) return showError(`Maximum of ${MAX_SOURCES} sources. Remove one first.`);
  removed.pop();
  showError('');
  render();
  show();
  save();
  say(`Restored ${entry.source.name}.`);
  $('sources').children[state.sources.indexOf(entry.source)]?.querySelector('button')?.focus();
}

/**
 * Remove a source, offer Undo and move focus to it.
 * @param {Object} source one of `state.sources`
 * @param {() => void} renderList redraws the source chips
 */
export function removeSource(source, renderList) {
  render = renderList;
  removed.push(takeOut(state, source));
  render();
  show();
  save();
  say(`Removed ${source.name}. Undo is available.`);
  $('undo-source').querySelector('button').focus();
}

/** Forget removed sources, for when the whole list is replaced. */
export function clearUndo() {
  state.sealedSources.push(...state.sources.map((s) => s.id));
  removed.length = 0;
  show();
}
