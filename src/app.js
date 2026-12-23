// @ts-check
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { securityHeaders } from './middleware/security.js';
import { ipLimiter } from './middleware/rateLimit.js';
import { requestId, errorHandler } from './errors.js';
import { aiRouter } from './routes/ai.js';
import { organizeRouter } from './routes/organize.js';
import { createGenerator } from './llm/gateway.js';
import { staticAssets, buildIdOf } from './assets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 24 * 60 * 60 * 1000;
const SUPABASE_BUNDLE = path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

/**
 * Unversioned HTML, JS and CSS (kept for old links) must revalidate (ETag makes repeat loads cheap 304s)
 * or a returning browser mixes new HTML with stale modules; the versioned `/v/<id>/` copies are immutable.
 * Samples and images cache for a day.
 */
function setStaticHeaders(res, filePath) {
  res.setHeader('Cache-Control', /\.(html|js|css)$/.test(filePath) ? 'no-cache' : 'public, max-age=86400');
}

/**
 * Express app factory (exported for tests; `server.js` only boots it).
 * @param {import('./config.js').Config} config
 * @param {{generate?: (task: any, ctx: any) => Promise<any>, verify?: (token: string) => Promise<string|null>, buildId?: string}} [deps]
 */
export function createApp(config, { generate = createGenerator(config), verify, buildId = buildIdOf(process.env, version) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestId, ...securityHeaders(config), compression());
  app.use(express.json({ limit: '1mb' }));

  app.get('/config.js', (_req, res) => {
    res.type('application/javascript').set('Cache-Control', 'no-cache');
    const { supabaseUrl, supabaseAnonKey, googleEnabled = false, vaultEnabled = false } = config;
    res.send(`window.APP_CONFIG=${JSON.stringify({ supabaseUrl, supabaseAnonKey, googleEnabled, vaultEnabled })};`);
  });
  app.get('/vendor/supabase.js', (_req, res) => res.sendFile(SUPABASE_BUNDLE, { maxAge: 30 * DAY }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  app.use('/api', ipLimiter(), aiRouter(config, generate, verify), organizeRouter(config, generate, verify));
  app.use(staticAssets({ root, buildId, supabasePath: SUPABASE_BUNDLE }));
  app.use(express.static(path.join(root, 'public'), { setHeaders: setStaticHeaders }));
  app.use(errorHandler);
  return app;
}
