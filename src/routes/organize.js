// @ts-check
import { Router } from 'express';
import { OrganizeRequest, organize } from '../organize.js';
import { AppError } from '../errors.js';
import { LruCache, cacheKey } from '../cache.js';
import { requireAuth } from '../middleware/auth.js';
import { userLimiter } from '../middleware/rateLimit.js';

/**
 * POST /api/organize: auth -> validate -> cache lookup -> organize. Same rules as /api/ai.
 * @param {import('../config.js').Config} config
 * @param {(task: 'organize', ctx: any) => Promise<any>} generate
 * @param {(token: string) => Promise<string|null>} [verify] token verifier override (tests)
 */
export function organizeRouter(config, generate, verify) {
  const router = Router();
  /** @type {LruCache<any>} */
  const cache = new LruCache({ max: 50, ttlMs: 10 * 60_000 });

  router.post('/organize', requireAuth(config, verify), userLimiter(), async (req, res) => {
    const parsed = OrganizeRequest.safeParse(req.body);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.join('.') || 'body'))].join(', ');
      throw new AppError('VALIDATION', `Invalid request: check ${fields}.`);
    }
    const key = cacheKey(res.locals.userId, 'organize', parsed.data);
    const result = cache.get(key) ?? (await organize(parsed.data, generate));
    cache.set(key, result);
    res.json(result);
  });

  return router;
}
