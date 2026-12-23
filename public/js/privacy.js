import { state, save } from './state.js';
import { baseId } from './evidenceId.js';

/** @returns {boolean} Whether an evidence line (or any part of the same entry) is marked private. */
export const isEvidencePrivate = (id) => state.privateEvidenceIds.some((x) => baseId(x) === baseId(id));

/** Mark/unmark an evidence line private. */
export function setEvidencePrivate(id, value) {
  const set = new Set(state.privateEvidenceIds.map(baseId));
  if (value) set.add(baseId(id));
  else set.delete(baseId(id));
  state.privateEvidenceIds = [...set];
  save();
}

/** What is private now, to compare with when the story was written. */
export const privacyPrint = () =>
  JSON.stringify([
    state.sources.map((s) => [s.id, Boolean(s.private)]),
    [...state.privateEvidenceIds].sort(),
    state.insights.filter((i) => i.private).map((i) => i.id),
  ]);

/** @returns {string} Sentence describing what the story left out. */
export function privacySummary(excluded) {
  const e = excluded ?? { sources: 0, insights: 0, evidence: 0 };
  const n = (v, w) => `${v ?? 0} ${w}${v === 1 ? '' : 's'}`;
  return `Left out of your story: ${n(e.sources, 'source')}, ${n(e.insights, 'insight')}, ${n(e.evidence, 'evidence line')}`;
}
