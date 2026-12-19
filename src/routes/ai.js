// @ts-check
import { Router } from 'express';
import { RequestSchema } from '../schemas.js';
import { runTask } from '../tasks.js';
import { AppError } from '../errors.js';
import { LruCache, cacheKey } from '../cache.js';
import { AnalysisSessions } from '../sessions.js';
import { requireAuth } from '../middleware/auth.js';
import { userLimiter } from '../middleware/rateLimit.js';

/** Fields that only say how the sources travel; the cache key uses the resolved content and flags instead. */
const TRANSPORT_FIELDS = new Set(['sources', 'sessionId', 'privateSourceIds']);

/**
 * Resolve a validated request to its sources and parsed items.
 * Requests with `sources` (re)create the user's session; requests with `sessionId` read it.
 * @param {import('../schemas.js').AiRequest} req
 * @param {string} userId
 * @param {AnalysisSessions} sessions
 * @returns {import('../sessions.js').Resolved}
 */
function resolveInput(req, userId, sessions) {
  if ('sessionId' in req && req.sessionId) return sessions.get(userId, req.sessionId, req.privateSourceIds);
  return sessions.put(userId, /** @type {NonNullable<typeof req.sources>} */ (req.sources));
}

/**
 * POST /api/ai: auth -> validate -> resolve sources or session -> cache lookup -> run task.
 * The response cache is keyed by the resolved content and private flags (not the transport), so a request sent
 * with `sources` and one sent with `sessionId` share cached answers. Responses carry the `sessionId` to reuse.
 * @param {import('../config.js').Config} config
 * @param {(task: import('../schemas.js').Task, ctx: any) => Promise<any>} generate
 * @param {(token: string) => Promise<string|null>} [verify] token verifier override (tests)
 */
export function aiRouter(config, generate, verify) {
  const router = Router();
  const sessions = new AnalysisSessions();
  /** @type {LruCache<any>} */
  const cache = new LruCache({ max: 100, ttlMs: 10 * 60_000 });

  router.post('/ai', requireAuth(config, verify), userLimiter(), async (req, res) => {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.join('.') || 'body'))].join(', ');
      throw new AppError('VALIDATION', `Invalid request: check ${fields}.`);
    }
    const input = resolveInput(parsed.data, res.locals.userId, sessions);
    const rest = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => !TRANSPORT_FIELDS.has(k)));
    const key = cacheKey(res.locals.userId, parsed.data.task, { ...rest, content: input.contentId, flags: input.sources });
    const result = cache.get(key) ?? (await runTask(parsed.data, generate, input));
    cache.set(key, result);
    res.json({ ...result, sessionId: input.sessionId });
  });

  return router;
}
