// The Google token must not reach storage. supabase-js saves the whole session, provider tokens included,
// so its storage is wrapped: the tokens are cut out on the way in and the access token is held in memory once.

/** @param {string} value what supabase-js wants to store @returns {{value:string, token:string|null}} */
export function scrubProviderTokens(value) {
  if (!value.includes('"provider_')) return { value, token: null };
  try {
    const session = JSON.parse(value);
    const token = session.provider_token ?? null;
    delete session.provider_token;
    delete session.provider_refresh_token;
    return { value: JSON.stringify(session), token };
  } catch {
    return { value, token: null };
  }
}

let held = null;

/** Storage for the Supabase client: sessionStorage, without provider tokens. */
export const sessionStore = {
  getItem: (key) => window.sessionStorage.getItem(key),
  removeItem: (key) => window.sessionStorage.removeItem(key),
  setItem(key, raw) {
    const { value, token } = scrubProviderTokens(raw);
    held = token ?? held;
    window.sessionStorage.setItem(key, value);
  },
};

/** The token from the sign-in that loaded this page, if any. It can be taken only once. */
export function takeProviderToken() {
  const token = held;
  held = null;
  return token;
}
