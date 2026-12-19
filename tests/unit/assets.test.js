import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { buildIdOf, versionHtml } from '../../src/assets.js';
import { listen } from './http.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';
let srv;

before(async () => {
  const config = loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', LLM_MODE: 'fake' });
  srv = await listen(createApp(config, { buildId: 'abc123' }));
});
after(() => srv.close());

const get = (path) => fetch(`${srv.base}${path}`);

test('build id: short Render commit, else version + boot time; always a safe path segment', () => {
  assert.equal(buildIdOf({ RENDER_GIT_COMMIT: '0123456789abcdef' }, '1.0.0'), '01234567');
  assert.equal(buildIdOf({}, '1.0.0', 36 ** 3), '1.0.0-1000');
  assert.equal(buildIdOf({ RENDER_GIT_COMMIT: '../:x*' }, '1.0.0'), '..x');
});

test('versionHtml rewrites local script, style and vendor refs, but not /config.js or anchors', () => {
  const html =
    '<link rel="stylesheet" href="/styles.css" /><a href="#main">x</a><script src="/config.js"></script>' +
    '<script src="/vendor/supabase.js"></script><script type="module" src="/js/app.js"></script>';
  const out = versionHtml(html, 'B1');
  assert.match(out, /href="\/v\/B1\/styles\.css"/);
  assert.match(out, /src="\/v\/B1\/vendor\/supabase\.js"/);
  assert.match(out, /src="\/v\/B1\/js\/app\.js"/);
  assert.match(out, /src="\/config\.js"/);
  assert.match(out, /href="#main"/);
});

test('HTML pages are served no-cache with every asset pointing at /v/<build>/', async () => {
  for (const page of ['/', '/index.html', '/app.html', '/share.html']) {
    const res = await get(page);
    assert.equal(res.status, 200, page);
    assert.equal(res.headers.get('cache-control'), 'no-cache', page);
    const html = await res.text();
    assert.match(html, /src="\/v\/abc123\/js\/\w+\.js"/, page);
    assert.ok(!/(src|href)="\/(js\/|styles\.css|vendor\/)/.test(html), `${page} has an unversioned asset ref`);
  }
});

test('versioned assets are immutable for a year; unversioned paths still work but revalidate', async () => {
  for (const path of ['/v/abc123/js/app.js', '/v/abc123/js/state.js', '/v/abc123/styles.css', '/v/abc123/vendor/supabase.js']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), IMMUTABLE, path);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/, path);
  }
  assert.equal((await get('/js/app.js')).headers.get('cache-control'), 'no-cache');
  assert.equal((await get('/v/old-build/js/app.js')).status, 404);
});
