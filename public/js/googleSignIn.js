// "Continue with Google" on the login page, and messages left by a redirect that did not sign the user in.
import { supabase, arrivedAt } from './supabaseClient.js';
import { readReturn, messageFor, takeNotice, takePending } from './oauthReturn.js';

const $ = (id) => document.getElementById(id);

/** Show why a redirect back did not sign in, and clear the address bar. Call once the session is known. */
export function showReturnMessage() {
  const { error, cleanPath } = readReturn(arrivedAt);
  const stored = takeNotice();
  takePending(); // a calendar request that ended here is over; whoever signs in next did not make it
  if (cleanPath) window.history.replaceState(null, '', cleanPath);
  const key = error ?? stored ?? (new URL(arrivedAt).searchParams.has('code') ? 'no_session' : null);
  if (key) $('auth-error').textContent = messageFor(key);
}

export function initGoogleSignIn() {
  if (window.APP_CONFIG.googleEnabled !== true) return;
  const button = $('google-button');
  $('google-signin').hidden = false;
  // With Google on, email addresses must be confirmed (see README), so do not promise otherwise.
  button.addEventListener('click', async () => {
    button.disabled = true;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/app.html` },
    });
    if (error) {
      $('auth-error').textContent = messageFor('unknown');
      button.disabled = false;
    }
  });
  // Coming back with the Back button can restore the page as it was left.
  window.addEventListener('pageshow', () => (button.disabled = false));
}
