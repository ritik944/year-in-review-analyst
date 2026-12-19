// @ts-check
import { createClient } from '@supabase/supabase-js';
import { AppError } from '../errors.js';

/**
 * Verifies the Supabase access token from the Authorization header and exposes the user id
 * as `res.locals.userId`.
 * @param {import('../config.js').Config} config
 * @returns {import('express').RequestHandler}
 */
export function requireAuth(config) {
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false } });
  return async (req, res, next) => {
    const token = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1];
    if (!token) return next(new AppError('UNAUTHORIZED', 'Authentication required.'));
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return next(new AppError('UNAUTHORIZED', 'Invalid or expired session.'));
      res.locals.userId = data.user.id;
      return next();
    } catch {
      return next(new AppError('UNAUTHORIZED', 'Authentication failed.'));
    }
  };
}
