import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/config.js';
import { createApp } from '../../src/app.js';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'k', LLM_MODE: 'fake' };

async function served(extra) {
  const server = createApp(loadConfig({ ...env, ...extra })).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/config.js`);
    return { csp: res.headers.get('content-security-policy'), body: await res.text() };
  } finally {
    server.close();
  }
}

test('Google and the vault are off unless the variable is exactly "true"', async () => {
  const { csp, body } = await served({ GOOGLE_ENABLED: '1' });
  assert.match(body, /"googleEnabled":false,"vaultEnabled":false/);
  assert.ok(!csp.includes('googleapis'));
});

test('GOOGLE_ENABLED=true sets the flag and lets the browser call Google', async () => {
  const { csp, body } = await served({ GOOGLE_ENABLED: 'true' });
  assert.match(body, /"googleEnabled":true/);
  assert.match(csp, /connect-src 'self' https:\/\/example\.supabase\.co https:\/\/www\.googleapis\.com/);
});
