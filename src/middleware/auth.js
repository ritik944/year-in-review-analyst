// @ts-check
import { createClient } from '@supabase/supabase-js';
import { AppError } from '../errors.js';
import { LruCache, sha256 } from '../cache.js';

/** Longest accepted access token; Supabase JWTs are about 1 KB. */
const MAX_TOKEN_BYTES = 4096;
const MAX_CACHE_MS = 60_000;
/** `Bearer <header>.<payload>.<signature>` (base64url parts); any other scheme or shape is rejected. */
const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;

/**
 * How long a verified token may stay cached: 60 s, or until its `exp` claim if sooner.
 * The payload is decoded only to bound the TTL, never to authenticate (the verifier has already checked it);
 * a missing or unreadable `exp` yields 0, meaning "do not cache".
 * @param {string} token JWT
 * @param {number} [now] epoch ms
 * @returns {number} milliseconds
 */
export function cacheTtlMs(token, now = Date.now()) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof exp === 'number' ? Math.max(0, Math.min(MAX_CACHE_MS, exp * 1000 - now)) : 0;
  } catch {
    return 0;
  }
}

/**
 * Default verifier: asks Supabase who owns the token.
 * @param {import('../config.js').Config} config
 * @returns {(token: string) => Promise<string|null>} user id, or null when the token is invalid
 */
export function supabaseVerifier(config) {
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false } });
  return async (token) => {
    const { data, error } = await supabase.auth.getUser(token);
    return error || !data?.user ? null : data.user.id;
  };
}

/**
 * Verifies the Bearer token and exposes the user id as `res.locals.userId`.
 * Other schemes, malformed and oversized tokens are rejected before any network call. Successful verifications
 * are cached under the token's sha256 (never the token itself) for at most 60 s and never past the token's expiry;
 * failures are never cached.
 * @param {import('../config.js').Config} config
 * @param {(token: string) => Promise<string|null>} [verify] injectable for tests
 * @returns {import('express').RequestHandler}
 */
export function requireAuth(config, verify = supabaseVerifier(config)) {
  /** @type {LruCache<string>} */
  const verified = new LruCache({ max: 500, ttlMs: MAX_CACHE_MS });
  return async (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const token = header.length <= MAX_TOKEN_BYTES + 7 ? BEARER.exec(header)?.[1] : undefined;
    if (!token) return next(new AppError('UNAUTHORIZED', 'Authentication required.'));
    const key = sha256(token);
    try {
      let userId = verified.get(key);
      if (!userId) {
        userId = await verify(token);
        if (!userId) return next(new AppError('UNAUTHORIZED', 'Invalid or expired session.'));
        const ttl = cacheTtlMs(token);
        if (ttl > 0) verified.set(key, userId, ttl);
      }
      res.locals.userId = userId;
      return next();
    } catch {
      return next(new AppError('UNAUTHORIZED', 'Authentication failed.'));
    }
  };
}
