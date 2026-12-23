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
    /** @type {Map<string, NodeJS.Timeout>} removes each entry when it expires, even if it is never read again */
    this.timers = new Map();
  }

  /** @param {string} key */
  delete(key) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    this.store.delete(key);
  }

  /** @param {string} key @returns {T|undefined} */
  get(key) {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    this.store.delete(key);
    if (hit.expires < Date.now()) {
      this.delete(key);
      return undefined;
    }
    this.store.set(key, hit);
    return hit.value;
  }

  /** @param {string} key @param {T} value @param {number} [ttlMs] overrides the default TTL for this entry */
  set(key, value, ttlMs = this.ttlMs) {
    this.delete(key);
    this.store.set(key, { value, expires: Date.now() + ttlMs });
    this.timers.set(key, setTimeout(() => this.delete(key), ttlMs).unref());
    if (this.store.size > this.max) this.delete(/** @type {string} */ (this.store.keys().next().value));
  }
}

/** Cache key: per user, per task, over the validated request payload. */
export const cacheKey = (userId, task, payload) =>
  createHash('sha256')
    .update(`${userId}\n${task}\n${JSON.stringify(payload)}`)
    .digest('hex');

/**
 * sha256 hex over a list of strings. The parts are JSON-encoded, so different splits never collide
 * (`['a\nb', 'c']` and `['a', 'b\nc']` hash differently).
 * @param {...string} parts
 */
export const sha256 = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
