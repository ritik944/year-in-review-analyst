import { supabase } from './supabaseClient.js';
import { initGoogleSignIn, showReturnMessage } from './googleSignIn.js';

const form = document.getElementById('auth-form');
const panel = document.getElementById('auth-panel');
const tabs = [...document.querySelectorAll('[role="tab"]')];
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const toggle = document.getElementById('pw-toggle');
const submitBtn = document.getElementById('submit');
const submitLabel = document.getElementById('submit-label');
const hint = document.getElementById('password-hint');
const alertEl = document.getElementById('auth-error');
const statusEl = document.getElementById('auth-status');

const MODES = {
  signin: { label: 'Sign in', busy: 'Signing in...', hint: 'Your password for Yearline.', autocomplete: 'current-password' },
  signup: { label: 'Create account', busy: 'Creating account...', hint: 'At least 6 characters.', autocomplete: 'new-password' },
};
let mode = 'signin';
let busy = false;

function setMode(next, focus = false) {
  mode = next;
  const m = MODES[next];
  for (const t of tabs) {
    const on = t.dataset.mode === next;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on) {
      panel.setAttribute('aria-labelledby', t.id);
      if (focus) t.focus();
    }
  }
  submitLabel.textContent = m.label;
  hint.textContent = m.hint;
  passwordInput.autocomplete = m.autocomplete;
  clearMessages();
}

function clearMessages() {
  alertEl.textContent = '';
  statusEl.textContent = '';
  for (const [input, id] of [[emailInput, 'email-error'], [passwordInput, 'password-error']]) {
    const el = document.getElementById(id);
    el.hidden = true;
    el.textContent = '';
    input.removeAttribute('aria-invalid');
  }
}

function fieldError(input, id, message) {
  const el = document.getElementById(id);
  el.textContent = message;
  el.hidden = false;
  input.setAttribute('aria-invalid', 'true');
}

function validate() {
  clearMessages();
  const email = emailInput.value.trim();
  let first = null;
  if (!email) {
    fieldError(emailInput, 'email-error', 'Enter your email address.');
    first = emailInput;
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fieldError(emailInput, 'email-error', 'Enter a valid email address, like name@example.com.');
    first = emailInput;
  }
  if (passwordInput.value.length < 6) {
    fieldError(passwordInput, 'password-error', 'Password must be at least 6 characters.');
    first ??= passwordInput;
  }
  first?.focus();
  return !first;
}

function setBusy(on) {
  busy = on;
  submitBtn.disabled = on;
  submitBtn.classList.toggle('is-busy', on);
  submitBtn.setAttribute('aria-busy', String(on));
  submitLabel.textContent = on ? MODES[mode].busy : MODES[mode].label;
}

async function submit() {
  if (busy || !validate()) return;
  setBusy(true);
  const creds = { email: emailInput.value.trim(), password: passwordInput.value };
  try {
    const { data, error } =
      mode === 'signup' ? await supabase.auth.signUp(creds) : await supabase.auth.signInWithPassword(creds);
    if (error) {
      alertEl.textContent = error.message;
      setBusy(false);
      return;
    }
    if (data.session) return window.location.assign('/app.html');
    // No session means this project asks for a confirmation, or the address already has an account (which Supabase does not say).
    statusEl.textContent = 'Almost done. New here? Open the link in the email we sent you, then sign in. Already have an account? Just sign in.';
  } catch {
    alertEl.textContent = 'Something went wrong. Check your connection and try again.';
  }
  setBusy(false);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  submit();
});

for (const t of tabs) t.addEventListener('click', () => setMode(t.dataset.mode));
document.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  setMode(tabs[to].dataset.mode, true);
});

toggle.addEventListener('click', () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(show));
  toggle.classList.toggle('is-on', show);
});

supabase.auth.getSession().then(({ data }) => {
  if (data.session) window.location.assign('/app.html');
  else showReturnMessage();
});
initGoogleSignIn();
