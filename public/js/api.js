import { state } from './state.js';

let session = null;

/** @param {{access_token:string}|null} s Current Supabase session. */
export function setSession(s) {
  session = s && { access_token: s.access_token }; // nothing else is needed, so nothing else is held
}

/** Extract a friendly message from `{error:{message}}` or legacy `{error:string}`. */
export function errorMessage(data, fallback = 'Request failed') {
  const e = data?.error;
  return (typeof e === 'string' ? e : e?.message) || fallback;
}

/** POST one request body; resolves with the status and parsed JSON (or {}). */
async function post(body, url = '/api/ai', signal = undefined) {
  const res = await fetch(url, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

const expired = ({ res, data }) => res.status === 409 && data?.error?.code === 'SESSION_EXPIRED';

/**
 * Call the AI endpoint. Always sends user context and item-level privacy.
 * Follow-up tasks send the server's `sessionId` (plus the current private source ids) instead of every source;
 * if the server no longer has that session, the call is retried once with the full sources.
 * Merges returned evidence lines into state and remembers the returned session.
 * @param {string} task analyze | ask | challenge | plan | story
 * @param {Object} [body] extra task fields
 * @returns {Promise<Object>}
 */
export async function callAI(task, body = {}) {
  if (!session) throw new Error('You are signed out. Please sign in again.');
  const common = { task, reviewType: state.reviewType, context: state.context, privateEvidenceIds: state.privateEvidenceIds, ...body };
  const withSources = () => post({ ...common, sources: state.sources });
  const sourceIds = () => state.sources.map((s) => s.id).join();
  const asked = sourceIds();
  let reply;
  if (task !== 'analyze' && state.sessionId) {
    const privateSourceIds = state.sources.filter((s) => s.private).map((s) => s.id);
    reply = await post({ ...common, sessionId: state.sessionId, privateSourceIds });
    if (expired(reply)) reply = await withSources();
  } else {
    reply = await withSources();
  }
  const { res, data } = reply;
  if (!res.ok) throw new Error(errorMessage(data));
  // Sources changed while waiting: that session still holds the old ones, a removed private one included, so drop it.
  state.sessionId = sourceIds() === asked ? (data.sessionId ?? null) : null;
  Object.assign(state.evidence, data.evidence);
  return data;
}

/**
 * Ask the server to file a text source by date.
 * @param {{name:string, text:string, modified?:string, reviewType:string}} body
 * @param {AbortSignal} [signal]
 */
export async function organizeText(body, signal) {
  if (!session) throw new Error('You are signed out. Please sign in again.');
  const { res, data } = await post(body, '/api/organize', signal);
  if (!res.ok) throw new Error(errorMessage(data));
  return data;
}
