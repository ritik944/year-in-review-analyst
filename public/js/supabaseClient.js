// The page's Supabase client. The auth session is kept in sessionStorage, so it ends with the browser tab
// instead of staying on disk in localStorage. PKCE: a redirect back carries a one-time code, never tokens.
import { sessionStore } from './providerToken.js';

const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG;

/** The address this page was opened with, read before supabase-js can rewrite it. */
export const arrivedAt = window.location.href;

export const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey, {
  auth: { storage: sessionStore, flowType: 'pkce' },
});
