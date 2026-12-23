import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze } from './helpers.js';
import { installFakeSupabase } from './fakeSupabase.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const YEAR = new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1;
const EVENTS = [
  { summary: 'Kickoff, phase 1', start: { dateTime: `${YEAR}-01-12T09:00:00Z` }, end: { dateTime: `${YEAR}-01-12T10:00:00Z` } },
  { summary: 'Offsite', start: { date: `${YEAR}-03-02` }, end: { date: `${YEAR}-03-04` } },
  { summary: 'Dropped', status: 'cancelled', start: { date: `${YEAR}-03-09` }, end: { date: `${YEAR}-03-10` } },
];

/** Problems the browser reports. A failed Google request is expected in the error tests. */
let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

/** @param {Promise<void>} [gate] when given, Google answers only once it resolves */
async function fakeGoogleApi(page, status = 200, body = { items: EVENTS }, gate = undefined) {
  const requests = [];
  await page.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    }
    requests.push({ url: request.url(), auth: request.headers().authorization });
    await gate;
    return route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*' } });
  });
  return requests;
}

async function expectNoViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(found, found.join('\n')).toEqual([]);
}

const nextGoogle = (page, outcome) => page.evaluate((o) => sessionStorage.setItem('fake-oauth-next', JSON.stringify(o)), outcome);
const connect = (page) => page.getByRole('button', { name: 'Connect Google Calendar' }).click();
const status = (page) => page.locator('#connect-status');
const storage = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage }));

test('Continue with Google signs in, and the Google token is not stored', async ({ page }) => {
  await installFakeSupabase(page);
  await page.goto('/');
  await expect(page.getByText('No email confirmation needed')).toHaveCount(0);
  await expectNoViolations(page);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL(/\/app\.html$/);
  await expect(page.locator('#user-email')).toHaveText('google.user@example.com');
  await expect(status(page)).toBeEmpty();
  expect(await storage(page)).not.toContain('google-token');
  expect(await storage(page)).not.toContain('google-refresh');
});

test('a refused or failed sign-in lands on the login page with our own message', async ({ page }) => {
  await installFakeSupabase(page);
  await page.goto('/');
  for (const [error, message] of [
    ['access_denied', 'Google access was not granted. Nothing was changed.'],
    ['<b>oops', 'Google sign-in did not work. Please try again.'],
  ]) {
    await nextGoogle(page, { error });
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page).toHaveURL(/:\d+\/$/);
  }
  await expect(page.locator('body')).not.toContainText('0800');

  // The same when the provider sends the user back to the site root.
  await page.goto('/?error=server_error&error_code=otp_expired&error_description=Call+0800');
  await expect(page.getByRole('alert')).toContainText('email link has expired');
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.goto('/?code=abc');
  await expect(page.getByRole('alert')).toContainText('If you were confirming your email');
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('connect links Google, imports the calendar and keeps no token', async ({ page }) => {
  await signUp(page);
  const email = await page.locator('#user-email').textContent();
  const sentToServer = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('https://www.googleapis.com')) sentToServer.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData()}`);
  });
  const requests = await fakeGoogleApi(page);
  await expectNoViolations(page);
  await connect(page);

  await expect(status(page)).toContainText(`Added 2 events from ${YEAR} as google-calendar-${YEAR}.ics.`);
  await expect(status(page)).toContainText('sent for analysis');
  await expect(status(page)).toBeFocused();
  await expect(page.locator('#sources')).toContainText('2 items');
  await expect(page.locator('#user-email')).toHaveText(email);
  await expect(page).toHaveURL(/\/app\.html$/);
  expect(requests).toHaveLength(1);
  expect(requests[0].auth).toBe('Bearer google-token');
  expect(await storage(page)).not.toContain('google-token');
  expect(sentToServer.join('\n')).not.toContain('google-token');
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('fake-oauth-calls')));
  expect(calls.map((c) => [c.kind, c.scopes])).toEqual([['link', 'https://www.googleapis.com/auth/calendar.events.readonly']]);
  await expectNoViolations(page);

  // Connecting again signs in with the linked identity and replaces the earlier import.
  await connect(page);
  await expect(status(page)).toContainText('replacing the earlier import');
  await expect(page.locator('#sources li')).toHaveCount(1);
});

test('a different Google account imports nothing and mixes no data', async ({ page }) => {
  await signUp(page);
  const email = await page.locator('#user-email').textContent();
  const requests = await fakeGoogleApi(page);
  await connect(page); // links Google, so the next connect signs in with it
  await expect(status(page)).toContainText('Added 2 events');

  await nextGoogle(page, { email: 'someone.else@example.com' });
  await connect(page);
  await expect(page.getByRole('alert')).toContainText('different account');
  await expect(page).toHaveURL(/:\d+\/$/);
  expect(requests).toHaveLength(1);
  expect(await storage(page)).not.toContain('google-token');

  // The first user signs in again and finds their own sources.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#sources li')).toHaveCount(1);
});

test('a different account is caught however long the user spent at Google', async ({ page }) => {
  await signUp(page);
  await fakeGoogleApi(page);
  await connect(page);
  await expect(status(page)).toContainText('Added 2 events');
  // The page that comes back finds the clock 20 minutes on.
  await page.addInitScript((later) => (Date.now = () => later), Date.now() + 20 * 60_000);
  await nextGoogle(page, { email: 'someone.else@example.com' });
  await connect(page);
  await expect(page.getByRole('alert')).toContainText('different account');
  const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem('yir-state-v4')).sources.length);
  expect(kept).toBe(1);
});

test('a calendar request that ended on the login page does not block the next sign-in', async ({ page }) => {
  await installFakeSupabase(page);
  await page.goto('/');
  await page.evaluate(() =>
    sessionStorage.setItem('yir-calendar-pending', JSON.stringify({ userId: 'user-old', year: 2026, at: Date.now() })),
  );
  await page.goto('/?error=server_error&error_code=bad_oauth_state');
  await expect(page.getByRole('alert')).toContainText('took too long');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.locator('#user-email')).toHaveText('google.user@example.com');
});

test('a slow import does not take the keyboard, and signing out leaves nothing stored', async ({ page }) => {
  await signUp(page);
  let answer;
  await fakeGoogleApi(page, 200, { items: EVENTS }, new Promise((resolve) => (answer = resolve)));
  await connect(page);
  await expect(status(page)).toContainText('Reading your');
  await page.getByText('Paste text').click();
  const box = page.getByLabel('Text', { exact: true });
  await box.pressSequentially('abc');
  answer();
  await expect(status(page)).toContainText('Added 2 events');
  await expect(page.locator('#status')).toContainText('Added 2 events');
  await page.keyboard.type('def');
  await expect(box).toHaveValue('abcdef');
  await box.fill('');

  let late;
  await page.unroute('https://www.googleapis.com/**');
  await fakeGoogleApi(page, 200, { items: EVENTS }, new Promise((resolve) => (late = resolve)));
  await connect(page);
  await expect(status(page)).toContainText('Reading your');
  // Hold the login page back, so the app page is still running when Google answers.
  const replied = page.waitForResponse('https://www.googleapis.com/**');
  await page.route(/:\d+\/$/, async (route) => {
    late();
    await replied;
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(await storage(page)).not.toContain('Kickoff');
});

test('private text is warned about before leaving, and Cancel stays', async ({ page }) => {
  await signUp(page);
  await fakeGoogleApi(page);
  await loadAndAnalyze(page);
  await page.getByRole('button', { name: /Bring your year/ }).click();
  await page.getByRole('button', { name: /^Remove calendar/ }).click();
  await connect(page);
  const title = page.getByRole('heading', { name: 'Unsaved text will be lost' });
  await expect(title).toBeFocused();
  await expect(page.locator('#connect-warning')).toContainText('private-notes-2026.md');
  await expectNoViolations(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toBeHidden();
  await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem('fake-oauth-calls'))).toBeNull();

  // The year shown when the user continues is the one that is read, not the one from the first click.
  await connect(page);
  await page.locator('#calendar-year').selectOption(String(new Date().getFullYear() - 3));
  await page.getByRole('button', { name: 'Continue to Google' }).click();
  await expect(status(page)).toContainText(`No events found in ${new Date().getFullYear() - 3}`);
  await expect(page.locator('#sources')).toContainText('Text not kept; add it again');
});

test('expired token, quota, refused consent and an empty calendar are explained', async ({ page }) => {
  await signUp(page);
  const reason = (r) => ({ error: { errors: [{ reason: r }] } });
  for (const [code, body, message] of [
    [401, reason('authError'), 'Google access expired. Click Connect again.'],
    [403, reason('insufficientPermissions'), 'tick the calendar box'],
    [429, reason('rateLimitExceeded'), 'too many requests'],
    [200, { items: [] }, `No events found in ${YEAR}`],
  ]) {
    await page.unroute('https://www.googleapis.com/**');
    await fakeGoogleApi(page, code, body);
    await connect(page);
    await expect(status(page)).toContainText(message);
    await expect(page.locator('#sources')).toContainText('Nothing added yet.');
  }
  await nextGoogle(page, { error: 'access_denied' });
  await connect(page);
  await expect(status(page)).toContainText('Calendar was not connected. Google access was not granted.');
  await expect(page.getByRole('alert')).toContainText('Calendar was not connected.');
  await expect(page).toHaveURL(/\/app\.html$/);
});

test('with Google off there is no Google button, and the calendar is an .ics import', async ({ page }) => {
  await page.route('**/config.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'window.APP_CONFIG={"supabaseUrl":"https://example.supabase.co","supabaseAnonKey":"k","googleEnabled":false};',
    }),
  );
  await installFakeSupabase(page);
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'Create account' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeHidden();
  await signUp(page);
  await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toHaveCount(0);
  await page.getByText('How to export from Google Calendar').click();
  await expectNoViolations(page);
  for (const name of ['Choose .ics file', 'Choose chat .txt']) {
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name }).click();
    await picker;
  }
  await expect(page.locator('#connectors')).toContainText('Planned');
});
