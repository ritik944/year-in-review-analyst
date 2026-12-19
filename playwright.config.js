import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:3100', reducedMotion: 'reduce' },
  webServer: {
    command: 'node server.js',
    url: 'http://localhost:3100/healthz',
    reuseExistingServer: false,
    env: { LLM_MODE: 'fake', PORT: '3100' },
  },
});
