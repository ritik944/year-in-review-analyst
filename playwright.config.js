import { defineConfig } from '@playwright/test';

// By default the tests use a fake sign-in and the fake LLM. E2E_LIVE=1 signs up real users in the Supabase project from .env.
const live = process.env.E2E_LIVE === '1';
const port = process.env.E2E_PORT ?? '3100';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  use: { baseURL, reducedMotion: 'reduce' },
  webServer: {
    command: live ? 'node server.js' : 'node tests/e2e/server.js',
    url: `${baseURL}/healthz`,
    reuseExistingServer: false,
    env: { LLM_MODE: 'fake', PORT: port },
  },
});
