import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { requireAuth, cacheTtlMs } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/errors.js';
import { listen, jwt } from './http.js';

const config = { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon' };
const soon = () => Math.floor(Date.now() / 1000) + 3600;

/** App whose only route echoes the authenticated user id; `verify` counts its calls. */
async function serve(verify) {
  const app = express();
  app.get('/me', requireAuth(/** @type {any} */ (config), verify), (_req, res) => res.json({ userId: res.locals.userId }));
  app.use(errorHandler);
  return listen(app);
}
const get = (base, authorization) => fetch(`${base}/me`, { headers: authorization ? { authorization } : {} });

test('non-Bearer schemes, malformed and oversized tokens get 401 without calling the verifier', async () => {
  let calls = 0;
  const { base, close } = await serve(async () => (++calls, 'u1'));
  const huge = jwt({ exp: soon(), pad: 'x'.repeat(5000) });
  for (const header of [undefined, `Basic ${jwt({ exp: soon() })}`, 'Bearer not-a-jwt', `Bearer ${huge}`]) {
    const res = await get(base, header);
    assert.equal(res.status, 401, String(header).slice(0, 20));
    assert.equal((await res.json()).error.code, 'UNAUTHORIZED');
  }
  assert.equal(calls, 0);
  await close();
});

test('a verified token is cached (keyed by hash), so repeat requests skip the verifier', async () => {
  let calls = 0;
  const { base, close } = await serve(async () => (++calls, 'user-1'));
  const token = jwt({ exp: soon() });
  for (let i = 0; i < 3; i++) assert.equal((await (await get(base, `Bearer ${token}`)).json()).userId, 'user-1');
  assert.equal(calls, 1);
  await close();
});

test('failed verifications are never cached', async () => {
  let calls = 0;
  const { base, close } = await serve(async () => (++calls, null));
  const token = jwt({ exp: soon() });
  assert.equal((await get(base, `Bearer ${token}`)).status, 401);
  assert.equal((await get(base, `Bearer ${token}`)).status, 401);
  assert.equal(calls, 2);
  await close();
});

test('cache TTL is min(60 s, exp - now); expired, missing or unreadable exp means no caching', () => {
  const now = 1_000_000_000_000;
  const at = (secondsFromNow) => jwt({ exp: now / 1000 + secondsFromNow });
  assert.equal(cacheTtlMs(at(10), now), 10_000);
  assert.equal(cacheTtlMs(at(3600), now), 60_000);
  assert.equal(cacheTtlMs(at(-5), now), 0);
  assert.equal(cacheTtlMs(jwt({ sub: 'x' }), now), 0);
  assert.equal(cacheTtlMs('a.b.c', now), 0);
});
