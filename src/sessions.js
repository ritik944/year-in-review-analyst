// @ts-check
import { LruCache, sha256 } from './cache.js';
import { AppError } from './errors.js';
import { ingestSource } from './ingest.js';

/** @typedef {{id:string, name:string, private:boolean}} SourceMeta */
/** @typedef {{userId:string, sources:SourceMeta[], items:import('./ingest.js').EvidenceItem[]}} Session */
/**
 * @typedef {{contentId:string, sessionId?:string, sources:SourceMeta[], items:import('./ingest.js').EvidenceItem[]}} Resolved
 * `contentId` identifies the parsed content; `sessionId` is set only when the session was stored.
 */

/** Content id of one user's sources (private flags excluded: they are re-sent with each request). */
const contentId = (userId, sources) => sha256(userId, ...sources.flatMap((s) => [s.id, s.name, s.text]));

/**
 * Per-user store of parsed analysis input, so follow-up requests can send a 64-character `sessionId`
 * instead of re-uploading (and re-parsing) up to 1 MB of source text. Holds parsed evidence items and
 * source metadata (id, name, private flag) only, never the raw text. Bounded by entry count, TTL and per-session size.
 */
export class AnalysisSessions {
  /** @param {{max?: number, ttlMs?: number, maxChars?: number}} [opts] */
  constructor({ max = 100, ttlMs = 30 * 60_000, maxChars = 256_000 } = {}) {
    this.maxChars = maxChars;
    /** @type {LruCache<Session>} */
    this.store = new LruCache({ max, ttlMs });
  }

  /**
   * Parse sources and remember them for `userId`. Oversized inputs are parsed but not stored (no `sessionId`),
   * so those clients simply keep sending their sources.
   * @param {string} userId
   * @param {{id:string, name:string, text:string, private?:boolean}[]} sources
   * @returns {Resolved}
   */
  put(userId, sources) {
    const items = sources.flatMap(ingestSource);
    const meta = sources.map((s) => ({ id: s.id, name: s.name, private: Boolean(s.private) }));
    const id = contentId(userId, sources);
    const size = items.reduce((n, i) => n + i.text.length, 0);
    if (size > this.maxChars) return { contentId: id, sources: meta, items };
    this.store.set(id, { userId, sources: meta, items });
    return { contentId: id, sessionId: id, sources: meta, items };
  }

  /**
   * Look up a session owned by `userId`.
   * @param {string} userId
   * @param {string} sessionId
   * @param {string[]} [privateSourceIds] the client's current private sources; when given, replaces the stored flags
   * @returns {Resolved}
   * @throws {AppError} SESSION_EXPIRED when unknown, expired or owned by someone else
   */
  get(userId, sessionId, privateSourceIds) {
    const hit = this.store.get(sessionId);
    if (!hit || hit.userId !== userId) throw new AppError('SESSION_EXPIRED', 'Your analysis session expired. Resend your sources.');
    const flags = privateSourceIds && new Set(privateSourceIds);
    const sources = flags ? hit.sources.map((s) => ({ ...s, private: flags.has(s.id) })) : hit.sources;
    return { contentId: sessionId, sessionId, sources, items: hit.items };
  }
}
