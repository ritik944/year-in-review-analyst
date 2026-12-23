// Test server: the real app with the fake LLM and a fake token check, so end-to-end runs need no secrets and
// create no accounts. Pairs with fakeSupabase.js, which issues the tokens. Never used outside the tests.
import { createApp } from '../../src/app.js';
import { generate } from '../../src/llm/fake.js';

const port = Number(process.env.PORT);
const config = {
  port,
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  model: 'fake',
  fakeLlm: true,
  production: false,
  googleEnabled: true,
};

/** The user id inside a token made by fakeSupabase.js. */
const verify = async (token) => {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sub ?? null;
  } catch {
    return null;
  }
};

createApp(config, { generate, verify }).listen(port, '127.0.0.1');
