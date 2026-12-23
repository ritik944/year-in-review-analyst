// What the results on screen rest on. A source's id always means the same text (undoSource.js gives a changed source a
// new one), so a result that names an id which is no longer in the list rests on something that is gone. No DOM.

/** The source an evidence id, or a source id itself, belongs to. */
export const sourceOf = (id) => id.split('-')[0];

/** Everything a result rests on: the lines it cites, and `basis`: earlier lines, or whole sources, it was made from. */
export const basisOf = (result) => [...(result.evidenceIds ?? []), ...(result.basis ?? [])];

/** A result that cites nothing may come from anything the model read, so it is tied to all of those sources. */
export const withBasis = (result, sourceIds) => (basisOf(result).length ? result : { ...result, basis: sourceIds });

/** @returns {(id: string) => boolean} whether an id's source was removed, or its text changed */
export function goneFrom(sources) {
  const present = new Set(sources.map((s) => s.id));
  return (id) => !present.has(sourceOf(id));
}

/** Whether the sources are no longer the ones the results came from. */
export function isStale({ analyzedSources, sources }) {
  if (!analyzedSources?.length) return false;
  return sources.length !== analyzedSources.length || analyzedSources.some(goneFrom(sources));
}

const GONE_REASON = 'Not kept: a source behind this was removed or changed.';

/**
 * The results without anything that rests on a gone source, for storage: whoever takes a source out expects its
 * content to go with it. A month keeps its place on the line but loses the words.
 * @param {Object} state
 */
export function withoutGone(state) {
  const gone = goneFrom(state.sources);
  const kept = (result) => !basisOf(result).some(gone);
  const events = (state.events ?? []).filter(kept);
  const drawn = new Set(events.map((e) => e.id));
  return {
    insights: (state.insights ?? []).filter(kept),
    events,
    links: (state.links ?? []).filter((l) => kept(l) && drawn.has(l.from) && drawn.has(l.to)),
    energy: (state.energy ?? []).map((m) => (kept(m) ? m : { month: m.month, level: m.level, reason: GONE_REASON, evidenceIds: [] })),
    chat: (state.chat ?? []).filter(kept),
    plan: state.plan && kept(state.plan) ? state.plan : null,
    story: (state.storyBasis ?? []).some(gone) ? null : state.story,
  };
}
