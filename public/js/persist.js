import { baseId } from './evidenceId.js';
import { MAX_TEXT_CHARS } from './textParts.js';
import { goneFrom, sourceOf, withoutGone } from './results.js';

// Pure rules for what the app keeps in sessionStorage (no DOM, no storage access: unit-testable).

/**
 * Copy of the state that is safe to store: private sources keep their id, name and flag but not their text;
 * evidence lines and chart entries from private sources or marked private are left out, and spend categories that only
 * they name are renamed. Private text lives in memory only.
 * A source that was removed, or whose text was changed, is treated the same way, and results that rest on it are left
 * out too (see results.js).
 * @param {{sources: {id:string, private?:boolean, text:string}[], evidence: Object, privateEvidenceIds: string[],
 *   charts?: {days: {entries: {id:string}[]}[]}|null}} state
 * @returns {Object}
 */
export function snapshot(state) {
  const privateSources = new Set(state.sources.filter((s) => s.private).map((s) => s.id));
  const privateLines = new Set(state.privateEvidenceIds.map(baseId));
  const gone = goneFrom(state.sources);
  const isPrivate = (id) => privateLines.has(baseId(id)) || privateSources.has(sourceOf(id)) || gone(id);
  return {
    ...state,
    ...withoutGone(state),
    sources: state.sources.map((s) => (s.private ? { ...s, text: '' } : s)),
    evidence: Object.fromEntries(Object.entries(state.evidence).filter(([id]) => !isPrivate(id))),
    charts: state.charts && {
      ...state.charts,
      days: state.charts.days.map((d) => ({ ...d, entries: d.entries.filter((e) => !isPrivate(e.id)) })),
      spend: state.charts.spend && { ...state.charts.spend, series: hidePrivateNames(state.charts.spend.series, isPrivate) },
    },
  };
}

/** A spend category that only private rows name is stored without its name (a category is source text). */
function hidePrivateNames(series, isPrivate) {
  let n = 0;
  return series.map((s) => (s.ids?.every(isPrivate) ? { ...s, name: `Private category ${++n}` } : s));
}

/**
 * Whether this tab no longer has some private text (it is never stored, so a reload drops it): a private source with
 * no text, or a line marked private in a kept source whose words are gone.
 * @param {{sources: {id:string, private?:boolean, text:string}[], privateEvidenceIds: string[], evidence: Object}} state
 */
export function missingPrivateText(state) {
  const have = new Set(Object.keys(state.evidence).map(baseId));
  const marksIn = new Set(state.sources.filter((s) => !s.private).map((s) => s.id));
  return (
    state.sources.some((s) => s.private && !s.text) ||
    state.privateEvidenceIds.some((id) => marksIn.has(sourceOf(id)) && !have.has(baseId(id)))
  );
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

// ---- The saved (encrypted) year: see vault.js. ----

/** Where the user is looking and server handles: not part of the year, so changing them is not an "unsaved change". */
const NOT_CONTENT = new Set(['owner', 'sessionId', 'stage', 'visited', 'insightFilter', 'yearView']);

/**
 * The text that gets encrypted: the whole year, private text included, without the server session id.
 * It must never be written to storage unencrypted.
 * @param {Object} state
 */
export const yearPayload = (state) => JSON.stringify({ ...state, sessionId: null });

/** A comparable form of the year's content, to tell whether there are unsaved changes. */
export const yearPrint = (state) => JSON.stringify(state, (key, value) => (NOT_CONTENT.has(key) ? undefined : value));

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const strings = (list, max = 100_000) => list.filter((x) => typeof x === 'string').map((x) => x.slice(0, max));

/** The sources of a saved year that the app could have made itself: ids as the server accepts them, and plain values. */
function cleanSources(list) {
  const seen = new Set();
  return list.flatMap((s) => {
    const ok = isObject(s) && /^S\d{1,3}$/.test(s.id) && typeof s.name === 'string' && typeof s.text === 'string';
    if (!ok || seen.has(s.id)) return [];
    seen.add(s.id);
    const plain = Object.entries(s).filter(
      ([key, value]) => ['string', 'boolean'].includes(typeof value) || (key === 'cut' && Number.isSafeInteger(value)),
    );
    return [{ ...Object.fromEntries(plain), text: s.text.slice(0, MAX_TEXT_CHARS), private: Boolean(s.private) }];
  });
}

/**
 * Read a decrypted year. It passes the same owner check as a stored snapshot and is then treated as untrusted:
 * only keys the app's state has, each of the right shape; anything else falls back to the blank value.
 * @param {string} raw decrypted JSON
 * @param {string} userId
 * @param {Object} blank a fresh default state, which defines the keys and their types
 * @returns {Object|null} a complete state, or null when this is not this user's year
 */
export function restoreYear(raw, userId, blank) {
  const saved = restore(raw, userId);
  if (saved.owner !== userId) return null;
  const out = { ...blank };
  for (const [key, empty] of Object.entries(blank)) {
    const value = Object.hasOwn(saved, key) ? saved[key] : undefined;
    if (Array.isArray(empty)) {
      if (Array.isArray(value)) out[key] = value.filter((x) => x != null);
    } else if (empty === null || isObject(empty)) {
      if (isObject(value)) out[key] = value;
    } else if (typeof value === typeof empty) out[key] = value;
  }
  out.sources = cleanSources(out.sources);
  out.context = strings(out.context, 500).slice(0, 10);
  out.visited = strings(out.visited);
  for (const key of ['privateEvidenceIds', 'sealedSources', 'analyzedSources', 'storyBasis']) if (key in out) out[key] = strings(out[key]);
  if (!['personal', 'team'].includes(out.reviewType)) out.reviewType = blank.reviewType;
  if (out.plan && !(Array.isArray(out.plan.goals) && Array.isArray(out.plan.stopDoing))) out.plan = null;
  if (out.story && !(typeof out.story.title === 'string' && Array.isArray(out.story.sections))) out.story = null;
  return { ...out, owner: userId, sessionId: null };
}
