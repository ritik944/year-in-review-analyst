import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCache, cacheKey } from '../../src/cache.js';

test('evicts the least recently used entry beyond max', () => {
  const c = new LruCache({ max: 2 });
  c.set('a', 1);
  c.set('b', 2);
  assert.equal(c.get('a'), 1); // refresh a
  c.set('c', 3); // evicts b
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
  assert.equal(c.get('c'), 3);
});

test('entries expire after the TTL', async () => {
  const c = new LruCache({ ttlMs: 20 });
  c.set('k', 'v');
  assert.equal(c.get('k'), 'v');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(c.get('k'), undefined);
});

test('an expired entry leaves memory even if nobody reads it again', async () => {
  const c = new LruCache({ ttlMs: 10 });
  c.set('k', 'v');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(c.store.size, 0);
});

test('cacheKey is stable and scoped per user, task and payload', () => {
  const k = cacheKey('u1', 'ask', { q: 1 });
  assert.equal(k, cacheKey('u1', 'ask', { q: 1 }));
  assert.notEqual(k, cacheKey('u2', 'ask', { q: 1 }));
  assert.notEqual(k, cacheKey('u1', 'plan', { q: 1 }));
  assert.notEqual(k, cacheKey('u1', 'ask', { q: 2 }));
});
