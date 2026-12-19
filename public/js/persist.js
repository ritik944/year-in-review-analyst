// Pure rules for what the app keeps in sessionStorage (no DOM, no storage access: unit-testable).

/**
 * Copy of the state that is safe to store: private sources keep their id, name and flag but not their text,
 * and evidence lines from private sources or marked private are left out. Private text lives in memory only.
 * @param {{sources: {id:string, private?:boolean, text:string}[], evidence: Object, privateEvidenceIds: string[]}} state
 * @returns {Object}
 */
export function snapshot(state) {
  const privateSources = new Set(state.sources.filter((s) => s.private).map((s) => s.id));
  const privateLines = new Set(state.privateEvidenceIds);
  const isPrivate = (id) => privateLines.has(id) || privateSources.has(id.split('-')[0]);
  return {
    ...state,
    sources: state.sources.map((s) => (s.private ? { ...s, text: '' } : s)),
    evidence: Object.fromEntries(Object.entries(state.evidence).filter(([id]) => !isPrivate(id))),
  };
}

/**
 * Read a stored snapshot for `userId`. Anything unreadable, or saved while another account was signed in, yields {}.
 * @param {string|null} raw stored JSON
 * @param {string} userId current user id
 * @returns {Object}
 */
export function restore(raw, userId) {
  try {
    const saved = JSON.parse(raw ?? 'null');
    return saved && typeof saved === 'object' && saved.owner === userId ? saved : {};
  } catch {
    return {};
  }
}
