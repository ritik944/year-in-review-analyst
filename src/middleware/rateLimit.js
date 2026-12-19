// @ts-check
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../errors.js';

/** @param {{limit: number, key?: (req: any, res: any) => string}} opts */
const limiter = ({ limit, key }) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(key && { keyGenerator: key }),
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many requests. Please slow down and retry shortly.')),
  });

/** Coarse per-IP limit for every /api route. */
export const ipLimiter = () => limiter({ limit: 30 });

/** Per-authenticated-user limit for AI calls (mount after auth). */
export const userLimiter = () => limiter({ limit: 20, key: (_req, res) => res.locals.userId });
