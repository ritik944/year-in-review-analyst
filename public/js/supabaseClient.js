// The page's Supabase client. The auth session is kept in sessionStorage, so it ends with the browser tab
// instead of staying on disk in localStorage.
const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG;

export const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey, { auth: { storage: window.sessionStorage } });
