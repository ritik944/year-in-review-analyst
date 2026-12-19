import { state, save } from './state.js';

/** @returns {boolean} Whether an evidence line is marked private. */
export const isEvidencePrivate = (id) => state.privateEvidenceIds.includes(id);

/** Mark/unmark an evidence line private. */
export function setEvidencePrivate(id, value) {
  const set = new Set(state.privateEvidenceIds);
  if (value) set.add(id);
  else set.delete(id);
  state.privateEvidenceIds = [...set];
  save();
}

/** @returns {string} Sentence describing what the story left out. */
export function privacySummary(excluded) {
  const e = excluded ?? { sources: 0, insights: 0, evidence: 0 };
  const n = (v, w) => `${v ?? 0} ${w}${v === 1 ? '' : 's'}`;
  return `Left out of your story: ${n(e.sources, 'source')}, ${n(e.insights, 'insight')}, ${n(e.evidence, 'evidence line')}`;
}
