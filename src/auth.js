import { createClient } from '@supabase/supabase-js';

/** Express middleware: verifies the Supabase access token from the Authorization header. */
export function requireAuth() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  const supabase = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return async (req, res, next) => {
    const token = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1];
    if (!token || !supabase) return res.status(401).json({ error: 'Authentication required' });
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return res.status(401).json({ error: 'Invalid or expired session' });
      req.user = data.user;
      return next();
    } catch {
      return res.status(401).json({ error: 'Authentication failed' });
    }
  };
}
