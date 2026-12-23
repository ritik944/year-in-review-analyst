/* global window */
// Browser stand-in for the Supabase bundle. fakeBundle() runs inside the page, so it cannot use anything from this module.

function fakeBundle() {
  const KEY = 'fake-supabase-session';
  const b64 = (value) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  /** The same email always gives the same user, so signing in again finds that user's data. */
  const sessionFor = (email, providers = ['email']) => {
    const id = `user-${email.replace(/\W/g, '-')}`;
    const identities = providers.map((provider) => ({ provider, identity_data: { email } }));
    return { access_token: `${b64({ alg: 'none' })}.${b64({ sub: id, exp: 4102444800 })}.sig`, user: { id, email, identities } };
  };

  const createClient = (_url, _key, options) => {
    const storage = options?.auth?.storage ?? sessionStorage;
    const read = () => JSON.parse(storage.getItem(KEY) ?? 'null');
    const write = (session) => storage.setItem(KEY, JSON.stringify(session));
    const signIn = async ({ email }) => {
      const session = sessionFor(email);
      write(session);
      return { data: { session, user: session.user }, error: null };
    };

    // The return trip: like the real client, exchange the code in the address for a session with a provider token.
    const url = new URL(window.location.href);
    const flow = JSON.parse(sessionStorage.getItem('fake-oauth-flow') ?? 'null');
    if (flow && url.searchParams.get('code') === 'fake') {
      sessionStorage.removeItem('fake-oauth-flow');
      write({ ...sessionFor(flow.email, flow.providers), provider_token: 'google-token', provider_refresh_token: 'google-refresh' });
    }

    /**
     * "Go to Google" and come straight back. A test chooses the outcome by setting sessionStorage['fake-oauth-next']
     * to {error} (refused or failed) or {email} (the account picked at Google).
     */
    const leave = async (kind, { provider, options: opts }) => {
      const next = JSON.parse(sessionStorage.getItem('fake-oauth-next') ?? '{}');
      const calls = JSON.parse(sessionStorage.getItem('fake-oauth-calls') ?? '[]');
      sessionStorage.setItem('fake-oauth-calls', JSON.stringify([...calls, { kind, provider, ...opts }]));
      const current = read()?.user;
      const to = new URL(opts.redirectTo);
      if (next.error) {
        const details = { error: next.error, error_code: next.error, error_description: 'Call 0800 000000 now' };
        to.search = new URLSearchParams(details).toString();
        to.hash = to.search.slice(1);
      } else {
        // Linking keeps the signed-in user; signing in gives whoever was picked.
        const email = kind === 'link' ? current.email : (next.email ?? current?.email ?? 'google.user@example.com');
        sessionStorage.setItem('fake-oauth-flow', JSON.stringify({ email, providers: ['email', 'google'] }));
        to.searchParams.set('code', 'fake');
      }
      window.location.assign(to);
      return { data: {}, error: null };
    };

    /** A chainable query, like supabase-js, answered by the table held in the test process. */
    const from = (table) => {
      const query = { table, action: 'select', filters: {} };
      const run = () => window.__fakeDb({ ...query, user: read()?.user.id });
      const chain = {
        select: () => chain,
        insert: (row) => Object.assign(query, { action: 'insert', row }) && chain,
        upsert: (row) => Object.assign(query, { action: 'upsert', row }) && chain,
        update: (row) => Object.assign(query, { action: 'update', row }) && chain,
        delete: () => Object.assign(query, { action: 'delete' }) && chain,
        eq: (column, value) => Object.assign(query.filters, { [column]: value }) && chain,
        maybeSingle: run,
        then: (resolve, reject) => run().then(resolve, reject),
      };
      return chain;
    };

    return {
      from,
      auth: {
        getSession: async () => ({ data: { session: read() }, error: null }),
        getUser: async () => ({ data: { user: read()?.user ?? null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signUp: signIn,
        signInWithPassword: signIn,
        signInWithOAuth: (args) => leave('oauth', args),
        linkIdentity: (args) => leave('link', args),
        signOut: async () => {
          storage.removeItem(KEY);
          return { error: null };
        },
      },
    };
  };

  window.supabase = { createClient };
}

const tables = new WeakMap();

/**
 * The in-memory `vaults` table of one page: it lives in the test process, so it survives sign-out and reloads.
 * `rows` is keyed by user id and behaves like the real table behind row-level security.
 * Set `missing` to answer as a project that has not run the migration, and `pause` to a function that returns a
 * promise to deliver an answer late (the table itself changes at once).
 */
export const vaultTableOf = (page) => tables.get(page);

function createDb() {
  const db = { rows: new Map(), missing: false, pause: null, clock: 0 };
  const stamp = () => new Date(Date.UTC(2026, 11, 23, 10, 0, db.clock++)).toISOString();
  const answer = ({ action, row, filters, user }) => {
    if (db.missing) return { data: null, error: { code: 'PGRST205', message: 'table not found' } };
    const found = db.rows.get(user);
    const hit = found && Object.entries(filters).every(([k, v]) => found[k] === v) ? found : null;
    if (action === 'select') return { data: hit, error: null };
    if (action === 'delete') {
      if (hit) db.rows.delete(user);
      return { data: null, error: null };
    }
    if (row.user_id !== undefined && row.user_id !== user) return { data: null, error: { code: '42501', message: 'denied' } };
    if (action === 'insert' && found) return { data: null, error: { code: '23505', message: 'duplicate' } };
    if (action === 'update' && !hit) return { data: null, error: null };
    const saved = { ...found, ...row, user_id: user, created_at: found?.created_at ?? stamp(), updated_at: stamp() };
    db.rows.set(user, saved);
    return { data: saved, error: null };
  };
  db.query = async (query) => {
    const reply = answer(query);
    await db.pause?.(query);
    return reply;
  };
  return db;
}

/** Serve the stand-in to this page in place of the real Supabase bundle. */
export async function installFakeSupabase(page) {
  if (tables.has(page)) return; // a test may sign up twice on one page
  const db = createDb();
  tables.set(page, db);
  await page.exposeFunction('__fakeDb', db.query);
  await page.route('**/vendor/supabase.js', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: `(${fakeBundle})();` }),
  );
}
