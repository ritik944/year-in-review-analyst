const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG;
const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey);

const form = document.getElementById('auth-form');
const status = document.getElementById('auth-status');
const credentials = () => ({ email: form.email.value.trim(), password: form.password.value });

function say(message) {
  status.textContent = message;
}

async function submit(action) {
  say('Working...');
  const { data, error } = await action(credentials());
  if (error) return say(error.message);
  if (data.session) return window.location.assign('/app.html');
  say('Account created. If email confirmation is enabled, confirm your email and then sign in.');
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  submit((c) => supabase.auth.signInWithPassword(c));
});
document.getElementById('signup').addEventListener('click', () => {
  if (form.reportValidity()) submit((c) => supabase.auth.signUp(c));
});

supabase.auth.getSession().then(({ data }) => {
  if (data.session) window.location.assign('/app.html');
});
