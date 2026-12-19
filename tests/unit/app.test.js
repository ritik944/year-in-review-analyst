import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';

let server;
let base;

before(async () => {
  const config = loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', LLM_MODE: 'fake' });
  server = createApp(config).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const post = (body, headers = {}) =>
  fetch(`${base}/api/ai`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

test('no token => 401 UNAUTHORIZED', async () => {
  const res = await post(JSON.stringify({ task: 'analyze' }));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error.code, 'UNAUTHORIZED');
});

test('malformed JSON => 400 VALIDATION', async () => {
  const res = await post('{not json');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'VALIDATION');
});

test('oversized body => 413', async () => {
  const res = await post(JSON.stringify({ pad: 'x'.repeat(1_100_000) }));
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('security headers are present and x-powered-by is hidden', async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(res.headers.get('strict-transport-security'), /max-age=31536000/);
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('html, js and css revalidate (no-cache); sample data is cacheable', async () => {
  for (const file of ['index.html', 'styles.css', 'js/app.js']) {
    const res = await fetch(`${base}/${file}`);
    assert.equal(res.headers.get('cache-control'), 'no-cache', file);
  }
  const sample = await fetch(`${base}/sample/journal-2026.md`);
  assert.match(sample.headers.get('cache-control'), /max-age=86400/);
});

test('config.js exposes only public Supabase values', async () => {
  const body = await (await fetch(`${base}/config.js`)).text();
  assert.match(body, /supabaseUrl/);
  assert.ok(!/ANTHROPIC/i.test(body));
});
