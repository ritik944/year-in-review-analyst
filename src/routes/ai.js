// @ts-check
import { Router } from 'express';
import { RequestSchema } from '../schemas.js';
import { runTask } from '../tasks.js';
import { AppError } from '../errors.js';
import { LruCache, cacheKey } from '../cache.js';
import { requireAuth } from '../middleware/auth.js';
import { userLimiter } from '../middleware/rateLimit.js';

/**
 * POST /api/ai: validate -> cache lookup -> run task.
 * @param {import('../config.js').Config} config
 * @param {(task: import('../schemas.js').Task, ctx: any) => Promise<any>} generate
 */
export function aiRouter(config, generate) {
  const router = Router();
  /** @type {LruCache<any>} */
  const cache = new LruCache({ max: 100, ttlMs: 10 * 60_000 });

  router.post('/ai', requireAuth(config), userLimiter(), async (req, res) => {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.join('.') || 'body'))].join(', ');
      throw new AppError('VALIDATION', `Invalid request: check ${fields}.`);
    }
    const key = cacheKey(res.locals.userId, parsed.data.task, parsed.data);
    const result = cache.get(key) ?? (await runTask(parsed.data, generate));
    cache.set(key, result);
    res.json(result);
  });

  return router;
}
