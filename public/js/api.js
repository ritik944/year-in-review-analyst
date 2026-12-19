import { state } from './state.js';

let session = null;

/** @param {{access_token:string}|null} s Current Supabase session. */
export function setSession(s) {
  session = s;
}

/** Extract a friendly message from `{error:{message}}` or legacy `{error:string}`. */
export function errorMessage(data, fallback = 'Request failed') {
  const e = data?.error;
  return (typeof e === 'string' ? e : e?.message) || fallback;
}

/**
 * Call the AI endpoint. Always sends user context and item-level privacy.
 * Merges returned evidence lines into state.
 * @param {string} task analyze | ask | challenge | plan | story
 * @param {Object} [body] extra task fields
 * @returns {Promise<Object>}
 */
export async function callAI(task, body = {}) {
  if (!session) throw new Error('You are signed out. Please sign in again.');
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({
      task,
      reviewType: state.reviewType,
      sources: state.sources,
      context: state.context,
      privateEvidenceIds: state.privateEvidenceIds,
      ...body,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(errorMessage(data));
  Object.assign(state.evidence, data.evidence);
  return data;
}
