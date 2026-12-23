// What a redirect back from Google or an email link left behind. Nothing taken from the URL is ever shown:
// error codes are mapped to our own messages.

const MESSAGES = {
  access_denied: 'Google access was not granted. Nothing was changed.',
  identity_already_exists:
    'That Google account already belongs to another Yearline account. Sign out and use "Continue with Google", or pick a different Google account.',
  expired: 'Google sign-in took too long or was started in another tab. Please try again.',
  link_expired: 'That email link has expired or was already used. Sign in with your password, or create the account again.',
  signup_disabled: 'New accounts are turned off at the moment.',
  unverified: 'Confirm your email address first, then try again.',
  no_session: 'That link could not sign you in here. If you were confirming your email, sign in with your password. Otherwise try again.',
  different_account:
    'Google returned a different account from the one you started with, so nothing was imported. Sign in again with your original account.',
  unknown: 'Google sign-in did not work. Please try again.',
};

const CODES = {
  access_denied: 'access_denied',
  identity_already_exists: 'identity_already_exists',
  bad_oauth_state: 'expired',
  bad_oauth_callback: 'expired',
  flow_state_expired: 'expired',
  flow_state_not_found: 'expired',
  bad_code_verifier: 'expired',
  otp_expired: 'link_expired',
  signup_disabled: 'signup_disabled',
  email_not_confirmed: 'unverified',
  provider_email_needs_verification: 'unverified',
};

const RETURN_PARAMS = ['code', 'sb_flow_id', 'error', 'error_code', 'error_description'];

/** @param {string} key one of our own message keys */
export const messageFor = (key) => (Object.hasOwn(MESSAGES, key) ? MESSAGES[key] : MESSAGES.unknown);

/**
 * @param {string} href the address the page was opened with
 * @returns {{error:string|null, cleanPath:string|null}} our message key, and the address to show instead
 */
export function readReturn(href) {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const get = (name) => url.searchParams.get(name) ?? hash.get(name);
  const failed = ['error', 'error_code', 'error_description'].some((name) => get(name) !== null);
  const code = [get('error_code'), get('error')].find((c) => c && Object.hasOwn(CODES, c));
  const error = failed ? (CODES[code] ?? 'unknown') : null;
  if (!RETURN_PARAMS.some((name) => get(name) !== null)) return { error, cleanPath: null };
  for (const name of RETURN_PARAMS) url.searchParams.delete(name);
  const keepHash = RETURN_PARAMS.some((name) => hash.has(name)) ? '' : url.hash;
  return { error, cleanPath: `${url.pathname}${url.search}${keepHash}` };
}

/** @returns {{userId:string, year:number}|null} the calendar import that was waiting for Google */
export function readPending(raw) {
  try {
    const p = JSON.parse(raw);
    // Never too old: it also says whose account must come back, however long the user was away.
    return typeof p?.userId === 'string' && Number.isInteger(p.year) ? { userId: p.userId, year: p.year } : null;
  } catch {
    return null;
  }
}

// Both live in sessionStorage and hold no user text.
const PENDING = 'yir-calendar-pending';
const NOTICE = 'yir-signin-notice';

export const setPending = (userId, year) => sessionStorage.setItem(PENDING, JSON.stringify({ userId, year }));

export function takePending() {
  const pending = readPending(sessionStorage.getItem(PENDING));
  sessionStorage.removeItem(PENDING);
  return pending;
}

/** Remember a message key for the next page. */
export const setNotice = (key) => sessionStorage.setItem(NOTICE, key);

export function takeNotice() {
  const key = sessionStorage.getItem(NOTICE);
  sessionStorage.removeItem(NOTICE);
  return key;
}
