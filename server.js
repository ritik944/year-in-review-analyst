import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from './src/auth.js';
import { RequestSchema } from './src/schemas.js';
import { ingestSource, monthlyStats } from './src/ingest.js';
import { groundOutput } from './src/grounding.js';
import { filterForStory, findLeaks, redactLeaks } from './src/privacy.js';
import { generate } from './src/llm/gateway.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const { SUPABASE_URL = '', SUPABASE_ANON_KEY = '' } = process.env;

/** Map of cited evidence id -> {date, text}, so the UI can reveal the exact source line. */
function citedEvidence(output, items) {
  const cited = new Set(JSON.stringify(output).match(/S\d{1,2}-L\d+/g));
  return Object.fromEntries(items.filter((i) => cited.has(i.id)).map((i) => [i.id, { date: i.date, text: i.text }]));
}

/** Run one AI task end to end: ingest -> privacy -> LLM -> grounding. */
async function runTask(req) {
  const { task, reviewType, sources } = req;
  const allItems = sources.flatMap(ingestSource);
  if (!allItems.length) throw Object.assign(new Error('No readable entries found in the sources.'), { status: 422 });
  const validIds = new Set(allItems.map((i) => i.id));
  const ctx = { ...req, reviewType, items: allItems, stats: monthlyStats(allItems) };

  if (task !== 'story') {
    const output = groundOutput(task, await generate(task, ctx), validIds);
    return { ...output, evidence: citedEvidence(output, allItems) };
  }

  // Story: private data never reaches the model, and the output is leak-checked.
  const safe = filterForStory(allItems, sources, req.insights);
  const storyCtx = { ...ctx, items: safe.items, stats: monthlyStats(safe.items), insights: safe.insights };
  let story = await generate('story', storyCtx);
  if (findLeaks(story, safe.privateItems).length) story = await generate('story', storyCtx);
  if (findLeaks(story, safe.privateItems).length) story = redactLeaks(story, safe.privateItems);
  return story;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", SUPABASE_URL].filter(Boolean),
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/config.js', (_req, res) => {
    res.type('application/javascript').send(`window.APP_CONFIG=${JSON.stringify({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY })};`);
  });
  app.get('/vendor/supabase.js', (_req, res) =>
    res.sendFile(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js')),
  );
  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  app.use('/api', rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));
  app.post('/api/ai', requireAuth(), async (req, res) => {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
    try {
      res.json(await runTask(parsed.data));
    } catch (err) {
      console.error('AI task failed:', err.message);
      res.status(err.status ?? 502).json({ error: err.status ? err.message : 'The AI service could not complete this request. Please try again.' });
    }
  });

  app.use(express.static(path.join(root, 'public')));
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`Year-in-Review Analyst listening on :${port}`));
}
