// The real supabase-js bundle against a stubbed Auth server: checks what the library itself does with PKCE,
// linking, redirect errors and what it writes to storage. No request leaves the machine.
import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: 'user-real', email: 'real.client@example.com', identities: [{ provider: 'email', identity_data: {} }] };
const session = (extra) => ({
  access_token: `${b64({ alg: 'none' })}.${b64({ sub: user.id, exp: 4102444800 })}.c2ln`,
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 4102444800,
  provider_token: 'google-token',
  provider_refresh_token: 'google-refresh',
  user,
  ...extra,
});
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function fakeAuthServer(page, { back = 'code=abc' } = {}) {
  const seen = [];
  const goingBack = (url) => `${url.searchParams.get('redirect_to')}?${back}`;
  await page.route('https://example.supabase.co/auth/v1/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    seen.push({ path: url.pathname, query: url.searchParams, body: request.postData() });
    if (url.pathname.endsWith('/authorize') && !url.pathname.includes('identities')) {
      return route.fulfill({ status: 302, headers: { location: goingBack(url) } });
    }
    if (url.pathname.endsWith('/identities/authorize')) {
      const to = `https://example.supabase.co/auth/v1/authorize?redirect_to=${encodeURIComponent(url.searchParams.get('redirect_to'))}`;
      return route.fulfill({ headers: cors, json: { url: to } });
    }
    if (url.pathname.endsWith('/token')) return route.fulfill({ headers: cors, json: session() });
    return route.fulfill({ headers: cors, json: user });
  });
  return seen;
}

const storage = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage }));

test('real client: PKCE sign-in, then linking for Calendar, with no Google token in storage', async ({ page }) => {
  const seen = await fakeAuthServer(page);
  const calendar = [];
  await page.route('https://www.googleapis.com/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calendar.push(route.request().headers().authorization);
    return route.fulfill({ headers: cors, json: { items: [{ summary: 'A', start: { date: '2026-01-05' } }] } });
  });
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));

  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.locator('#user-email')).toHaveText(user.email);
  await expect(page).toHaveURL(/\/app\.html$/);
  expect(seen[0].query.get('code_challenge')).toBeTruthy();
  expect(seen[0].query.get('redirect_to')).toMatch(/\/app\.html$/);
  expect(await storage(page)).not.toMatch(/google-token|google-refresh/);
  expect(calendar).toHaveLength(0);

  await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await expect(page.locator('#connect-status')).toContainText('Added 1 event from 2026');
  const link = seen.find((r) => r.path.endsWith('/identities/authorize'));
  expect(link.query.get('scopes')).toBe('https://www.googleapis.com/auth/calendar.events.readonly');
  expect(calendar).toEqual(['Bearer google-token']);
  expect(await storage(page)).not.toMatch(/google-token|google-refresh/);
});

test('real client: a redirect error leaves the user signed out with our message', async ({ page }) => {
  await fakeAuthServer(page, { back: 'error=access_denied&error_code=access_denied&error_description=Call+0800' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('alert')).toHaveText('Google access was not granted. Nothing was changed.');
  await expect(page).toHaveURL(/:\d+\/$/);
});

/** An Auth server that checks the code verifier and links Google only once, like the real one. */
async function strictAuthServer(page, { linkDelay = 0 } = {}) {
  const auth = { linked: false, exchangeFails: false, links: 0 };
  let challenge;
  const who = () => ({ ...user, identities: [...user.identities, ...(auth.linked ? [{ provider: 'google', identity_data: {} }] : [])] });
  await page.route('https://example.supabase.co/auth/v1/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const query = url.searchParams;
    if (query.get('grant_type') === 'password') {
      return route.fulfill({ headers: cors, json: session({ user: who(), provider_token: undefined, provider_refresh_token: undefined }) });
    }
    if (url.pathname.endsWith('/identities/authorize')) {
      auth.links += 1;
      const next = new URL('https://example.supabase.co/auth/v1/authorize?link=1');
      for (const key of ['redirect_to', 'code_challenge']) next.searchParams.set(key, query.get(key));
      await new Promise((resolve) => setTimeout(resolve, linkDelay));
      return route.fulfill({ headers: cors, json: { url: next.href } }).catch(() => {});
    }
    if (url.pathname.endsWith('/authorize')) {
      const refused = query.has('link') && auth.linked;
      auth.linked = true;
      challenge = query.get('code_challenge');
      const tail = refused ? 'error=server_error&error_code=identity_already_exists' : 'code=abc';
      return route.fulfill({ status: 302, headers: { location: `${query.get('redirect_to')}?${tail}` } });
    }
    if (url.pathname.endsWith('/token')) {
      const { code_verifier: verifier } = JSON.parse(request.postData());
      const matches = createHash('sha256').update(verifier).digest('base64url') === challenge;
      if (auth.exchangeFails || !matches)
        return route.fulfill({ status: 400, headers: cors, json: { code: 'bad_code_verifier', message: 'no' } });
      return route.fulfill({ headers: cors, json: session({ user: who() }) });
    }
    return route.fulfill({ headers: cors, json: who() });
  });
  await page.route('https://www.googleapis.com/**', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({ headers: cors, json: { items: [{ summary: 'A', start: { date: '2026-01-05' } }] } }),
  );
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  await page.goto('/');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toBeVisible();
  return auth;
}

test('real client: a second click while Google is opening does not break the first', async ({ page }) => {
  const auth = await strictAuthServer(page, { linkDelay: 500 });
  await page.getByRole('button', { name: 'Connect Google Calendar' }).evaluate((button) => {
    button.click();
    setTimeout(() => button.click(), 250);
  });
  await expect(page.locator('#connect-status')).toContainText('Added 1 event from 2026');
  expect(auth.links).toBe(1);
});

test('real client: when Google was linked but the return failed, Connect works the next time', async ({ page }) => {
  const auth = await strictAuthServer(page);
  auth.exchangeFails = true;
  await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await expect(page.locator('#connect-status')).toContainText('Calendar was not connected');
  auth.exchangeFails = false;
  await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await expect(page.locator('#connect-status')).toContainText('Added 1 event from 2026');
});

test('real client: refusing the calendar keeps the user signed in', async ({ page }) => {
  await strictAuthServer(page);
  await page.route('https://example.supabase.co/auth/v1/authorize**', (route) => {
    const to = new URL(route.request().url()).searchParams.get('redirect_to');
    return route.fulfill({
      status: 302,
      headers: { location: `${to}?error=access_denied&error_code=access_denied&error_description=Call+0800` },
    });
  });
  await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await expect(page.locator('#connect-status')).toContainText('Calendar was not connected. Google access was not granted.');
  await expect(page.locator('#user-email')).toHaveText(user.email);
  await expect(page).toHaveURL(/\/app\.html$/);
});
