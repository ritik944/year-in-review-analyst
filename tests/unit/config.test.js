import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/config.js';

const base = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon-secret-value', ANTHROPIC_API_KEY: 'sk-secret-value' };

test('valid env loads with defaults', () => {
  const c = loadConfig(base);
  assert.equal(c.model, 'claude-haiku-5-5');
  assert.equal(c.port, 3000);
  assert.equal(c.fakeLlm, false);
});

test('fake LLM mode does not need an Anthropic key', () => {
  const c = loadConfig({ SUPABASE_URL: base.SUPABASE_URL, SUPABASE_ANON_KEY: base.SUPABASE_ANON_KEY, LLM_MODE: 'fake' });
  assert.equal(c.fakeLlm, true);
});

test('missing variables produce a clear error naming them', () => {
  assert.throws(() => loadConfig({}), /SUPABASE_URL.*SUPABASE_ANON_KEY|SUPABASE_ANON_KEY.*SUPABASE_URL/);
  assert.throws(() => loadConfig({ SUPABASE_URL: base.SUPABASE_URL, SUPABASE_ANON_KEY: 'x' }), /ANTHROPIC_API_KEY/);
});

test('error messages never leak values', () => {
  try {
    loadConfig({ SUPABASE_URL: 'not-a-url-leaky-value', SUPABASE_ANON_KEY: 'anon-secret-value', PORT: 'bad-port-leak' });
    assert.fail('expected throw');
  } catch (err) {
    assert.match(err.message, /SUPABASE_URL/);
    for (const v of ['not-a-url-leaky-value', 'anon-secret-value', 'bad-port-leak']) assert.ok(!err.message.includes(v));
  }
});

test('refuses to boot with fake LLM fixtures in production', () => {
  const env = { SUPABASE_URL: base.SUPABASE_URL, SUPABASE_ANON_KEY: base.SUPABASE_ANON_KEY, LLM_MODE: 'fake' };
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production' }), /LLM_MODE=fake is not allowed when NODE_ENV=production/);
  assert.equal(loadConfig({ ...base, NODE_ENV: 'production' }).production, true);
  assert.equal(loadConfig(env).production, false);
});
