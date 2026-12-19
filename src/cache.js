// @ts-check
import { createHash } from 'node:crypto';

/**
 * Tiny in-memory LRU with TTL (Map preserves insertion order, so the first key is the oldest).
 * @template T
 */
export class LruCache {
  /** @param {{max?: number, ttlMs?: number}} [opts] */
  constructor({ max = 100, ttlMs = 10 * 60_000 } = {}) {
    this.max = max;
    this.ttlMs = ttlMs;
    /** @type {Map<string, {value: T, expires: number}>} */
    this.store = new Map();
  }

  /** @param {string} key @returns {T|undefined} */
  get(key) {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    this.store.delete(key);
    if (hit.expires < Date.now()) return undefined;
    this.store.set(key, hit);
    return hit.value;
  }

  /** @param {string} key @param {T} value */
  set(key, value) {
    this.store.delete(key);
    this.store.set(key, { value, expires: Date.now() + this.ttlMs });
    if (this.store.size > this.max) this.store.delete(/** @type {string} */ (this.store.keys().next().value));
  }
}

/** Cache key: per user, per task, over the validated request payload. */
export const cacheKey = (userId, task, payload) =>
  createHash('sha256')
    .update(`${userId}\n${task}\n${JSON.stringify(payload)}`)
    .digest('hex');
