// @ts-check
import 'dotenv/config';
import { loadConfig } from './src/config.js';
import { createApp } from './src/app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err instanceof Error ? err.message : 'Invalid environment configuration.');
  process.exit(1);
}

createApp(config).listen(config.port, () => console.log(`Year-in-Review Analyst listening on :${config.port}`));
