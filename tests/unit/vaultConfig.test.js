import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ITERATIONS, MAX_ITERATIONS, MAX_PLAINTEXT_BYTES, RECORD_FIELDS } from '../../public/js/vault.js';
import { loadConfig } from '../../src/config.js';
import { createApp } from '../../src/app.js';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', LLM_MODE: 'fake' };

test('feature flags are off unless the variable is exactly "true"', () => {
  for (const value of [undefined, '', '1', 'TRUE', 'false']) {
    const c = loadConfig({ ...env, VAULT_ENABLED: value, GOOGLE_ENABLED: value });
    assert.equal(c.vaultEnabled, false, String(value));
    assert.equal(c.googleEnabled, false, String(value));
  }
  assert.equal(loadConfig({ ...env, VAULT_ENABLED: 'true' }).vaultEnabled, true);
});

test('/config.js carries the flags, and the privacy page is served', async (t) => {
  const server = createApp(loadConfig({ ...env, VAULT_ENABLED: 'true' }), { buildId: 'b1' }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  const config = await (await fetch(`${base}/config.js`)).text();
  assert.match(config, /"vaultEnabled":true/);
  assert.match(config, /"googleEnabled":false/);
  const page = await fetch(`${base}/privacy.html`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match(await page.text(), /\/v\/b1\/styles\.css/);
});

test('the migration has a column for every stored field and room for the largest year', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/001_vaults.sql', import.meta.url), 'utf8');
  for (const field of RECORD_FIELDS) assert.match(sql, new RegExp(`^  ${field} `, 'm'), field);
  const limit = Number(/char_length\(ciphertext\) <= (\d+)/.exec(sql)[1]);
  assert.ok(limit >= Math.ceil((MAX_PLAINTEXT_BYTES + 16) / 3) * 4);
  assert.ok(sql.includes(`between ${ITERATIONS} and ${MAX_ITERATIONS}`));
});
