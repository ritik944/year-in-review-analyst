/* global document */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze } from './helpers.js';
import { vaultTableOf } from './fakeSupabase.js';
import { createVault } from '../../public/js/vault.js';

const PASS = 'correct horse battery';
const NEXT = 'staple gun paper moon';
const PRIVATE_LINE = 'Zebra crossing diagnosis, tell nobody';
const SHOTS = process.env.SHOT_DIR;

test.skip(process.env.E2E_LIVE === '1', 'uses the in-memory vaults table');

/** The test server leaves the flag off (the default), so switch it on for this page. */
async function enableVault(page) {
  await page.route('**/config.js', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('"vaultEnabled":false', '"vaultEnabled":true') });
  });
}

const problems = new WeakMap();
test.beforeEach(({ page }) => {
  const found = [];
  problems.set(page, found);
  page.on('console', (m) => m.type() === 'error' && found.push(m.text()));
  page.on('pageerror', (e) => found.push(String(e)));
});
test.afterEach(({ page }) => expect(problems.get(page)).toEqual([]));

const dialog = (page) => page.getByRole('dialog', { name: 'Your encrypted year' });
const entry = (page) => page.getByRole('button', { name: /^Saved year/ });
const status = (page) => page.locator('.vault-state');
const badge = (page) => page.locator('.vault-badge');
const rowsOf = (page) => [...vaultTableOf(page).rows.values()];

async function start(page) {
  await enableVault(page);
  await signUp(page);
  return page.locator('#user-email').textContent();
}

async function addPrivate(page) {
  await page.getByText('Paste text').click();
  await page.getByLabel('Text', { exact: true }).fill(`## 2026-03-02\n${PRIVATE_LINE}`);
  await page.getByLabel('Source name').fill('secret.md');
  await page.getByRole('button', { name: 'Add pasted source' }).click();
  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
}

/** First save: passphrase, recovery code, confirm. Returns the code. */
async function setUp(page) {
  await entry(page).click();
  await dialog(page).getByLabel('New passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByLabel('Repeat the passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByRole('button', { name: 'Create recovery code' }).click();
  const code = await dialog(page).locator('.vault-code').textContent();
  const save = dialog(page).getByRole('button', { name: 'Save encrypted year' });
  await expect(save).toBeDisabled();
  expect(rowsOf(page)).toEqual([]); // nothing is uploaded until the code is kept
  await dialog(page).getByLabel('I saved my recovery code').check();
  await save.click();
  await expect(status(page)).toContainText('Unlocked. Saved on');
  await expect(badge(page)).toHaveText('Unlocked'); // nothing reads as unsaved right after saving
  return code;
}

const close = (page) => dialog(page).getByRole('button', { name: 'Close' }).click();

async function signOutAndIn(page, email) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signInAgain(page, email);
}

async function signInAgain(page, email) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /Bring your year/ })).toBeVisible();
}

async function unlock(page, passphrase) {
  await dialog(page).getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await dialog(page).getByRole('button', { name: 'Unlock' }).click();
}

/** Text held in the tab's storage. */
const stored = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));

async function scan(page, name) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(found, `${name}\n${found.join('\n')}`).toEqual([]);
}

/** Screenshot at both widths and both colour schemes (when SHOT_DIR is set), and check nothing overflows. */
async function look(page, name) {
  for (const [w, h] of [
    [1440, 900],
    [375, 800],
  ])
    for (const scheme of ['light', 'dark']) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      const wide = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open]')].some((el) => el.scrollWidth > el.clientWidth + 1),
      );
      expect(wide, `${name} overflows at ${w}`).toBe(false);
      await scan(page, `${name} ${w} ${scheme}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${w}-${scheme}.png` });
    }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ colorScheme: 'light' });
}

test('privacy links on the login and share pages stay readable in light and dark', async ({ page }) => {
  for (const url of ['/', '/share.html'])
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(url);
      await expect(page.getByRole('link', { name: 'Privacy' })).toBeVisible();
      await scan(page, `${url} ${scheme}`);
    }
});

test('flag off: there is no "Saved year" anywhere', async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole('button', { name: 'Load sample year' })).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('a missing table is explained and nothing else breaks', async ({ page }) => {
  await enableVault(page);
  await signUp(page);
  vaultTableOf(page).missing = true;
  await entry(page).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await entry(page).click();
  await expect(status(page)).toContainText('the database table is missing');
  await expect(dialog(page).getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('save, sign out, sign in, wrong passphrase, unlock; the table never holds readable text', async ({ page }) => {
  const email = await start(page);
  await entry(page).click();
  await expect(status(page)).toHaveText('Nothing is saved yet.');
  await expect(dialog(page)).toContainText('Add something to your year first');
  await close(page);
  await expect(entry(page)).toBeFocused();
  await entry(page).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(entry(page)).toBeFocused();

  await addPrivate(page);
  await loadAndAnalyzeKeeping(page);
  await entry(page).click();
  await dialog(page).getByLabel('New passphrase', { exact: true }).fill('too short');
  await dialog(page).getByRole('button', { name: 'Create recovery code' }).click();
  await expect(dialog(page).getByRole('alert').filter({ hasText: 'at least 12' })).toBeVisible();
  await close(page);
  await setUp(page);

  const table = JSON.stringify(rowsOf(page));
  for (const readable of ['Zebra', 'secret.md', 'journal', '2026-03', PASS, 'sessionId', 'insights']) expect(table).not.toContain(readable);
  expect(await stored(page)).not.toContain('Zebra');
  expect(await stored(page)).not.toContain(PASS);

  // Unsaved changes are shown, saved on request, and shown as saved.
  await close(page);
  await page.getByRole('button', { name: /Ask & challenge/ }).click();
  await page.getByText('Add context the AI missed').click();
  await page.getByLabel(/^Context note \(/).fill('I moved house in May.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(entry(page)).toContainText('Unsaved changes');
  await entry(page).click();
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(status(page)).toContainText('Your year is saved. Unlocked.');
  await expect(entry(page)).toContainText('Unlocked');
  await close(page);

  await signOutAndIn(page, email);
  await expect(entry(page)).toContainText('Locked');
  await entry(page).click();
  await expect(status(page)).toContainText('Saved on');
  await unlock(page, 'not the passphrase');
  await expect(dialog(page).getByRole('alert').filter({ hasText: "didn't unlock" })).toBeVisible();
  await unlock(page, PASS);
  await expect(status(page)).toContainText('Your saved year is open.');
  await expect(badge(page)).toHaveText('Unlocked');
  await expect(dialog(page).getByRole('heading', { name: 'Saved year' })).toBeFocused();
  await close(page);

  // The private text is back in memory, and still not in storage.
  await page.getByRole('button', { name: /Ask & challenge/ }).click();
  await page.getByText('Add context the AI missed').click();
  await expect(page.getByText('I moved house in May.')).toBeVisible();
  await page.getByRole('button', { name: /Bring your year/ }).click();
  await expect(page.locator('.source-chip', { hasText: 'secret.md' })).toContainText('1 item');
  expect(await stored(page)).not.toContain('Zebra');

  // A reload locks, and drops the private text: saving over the copy asks first.
  await page.reload();
  await entry(page).click();
  await unlock(page, PASS);
  await dialog(page).getByRole('button', { name: 'Keep what is in this tab' }).click();
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog(page)).toContainText('Some private text is missing');
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
});

/** The sample year plus whatever is already added (at most five sources). */
async function loadAndAnalyzeKeeping(page) {
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
}

test('recovery code, then a new passphrase and code; change passphrase', async ({ page }) => {
  const email = await start(page);
  await loadAndAnalyze(page);
  const code = await setUp(page);
  await close(page);
  await signOutAndIn(page, email);

  await entry(page).click();
  await dialog(page).getByText('Forgot the passphrase?').click();
  await dialog(page).getByLabel('Recovery code', { exact: true }).fill(code.toLowerCase().replace(/-/g, ' '));
  await dialog(page).getByLabel('New passphrase', { exact: true }).fill(NEXT);
  await dialog(page).getByLabel('Repeat the new passphrase', { exact: true }).fill(NEXT);
  await dialog(page).getByRole('button', { name: 'Recover' }).click();
  const second = await dialog(page).locator('.vault-code').textContent();
  expect(second).not.toBe(code);
  await dialog(page).getByLabel('I saved my recovery code').check();
  await dialog(page).getByRole('button', { name: 'Save encrypted year' }).click();
  await expect(status(page)).toContainText('Your saved year is open.');
  await expect(page.locator('#yg-legend')).toBeAttached();

  await dialog(page).getByText('Change passphrase', { exact: true }).first().click();
  await dialog(page).getByLabel('Current passphrase', { exact: true }).fill(NEXT);
  await dialog(page).getByLabel('New passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByLabel('Repeat the new passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByRole('button', { name: 'Change passphrase' }).click();
  await expect(status(page)).toContainText('Passphrase changed.');

  await dialog(page).getByRole('button', { name: 'Lock' }).click();
  await unlock(page, NEXT);
  await expect(dialog(page).getByRole('alert').filter({ hasText: "didn't unlock" })).toBeVisible();
  await unlock(page, PASS);
  await expect(status(page)).toContainText('Unlocked.');
});

test('a newer copy from elsewhere is not overwritten without asking; delete asks too', async ({ page }) => {
  await start(page);
  await loadAndAnalyze(page);
  await setUp(page);
  await close(page);

  const [mine] = rowsOf(page);
  const elsewhere = { ...mine, updated_at: '2026-12-24T08:00:00.000Z' };
  vaultTableOf(page).rows.set(mine.user_id, elsewhere);
  await page.getByRole('button', { name: /Ask & challenge/ }).click();
  await page.getByText('Add context the AI missed').click();
  await page.getByLabel(/^Context note \(/).fill('A change in this tab.');
  await page.getByRole('button', { name: 'Add note' }).click();

  await entry(page).click();
  await expect(status(page)).toContainText('A newer copy was saved elsewhere');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog(page)).toContainText('A newer copy was saved');
  expect(rowsOf(page)[0]).toEqual(elsewhere);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(rowsOf(page)[0]).toEqual(elsewhere);
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await dialog(page).getByRole('button', { name: 'Replace the newer copy' }).click();
  await expect(status(page)).toContainText('Your year is saved.');
  expect(rowsOf(page)[0].ciphertext).not.toBe(mine.ciphertext);

  await dialog(page).getByRole('button', { name: 'Delete saved year' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Keep it' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  expect(rowsOf(page)).toHaveLength(1);
  await dialog(page).getByRole('button', { name: 'Delete saved year' }).click();
  await dialog(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(status(page)).toContainText('Your saved year was deleted. Nothing is saved yet.');
  expect(rowsOf(page)).toEqual([]);
});

/** Hold back the answers to one kind of query until the returned function is called. */
function holdBack(page, action) {
  let release;
  const released = new Promise((resolve) => (release = resolve));
  vaultTableOf(page).pause = (query) => (query.action === action ? released : null);
  return () => {
    vaultTableOf(page).pause = null;
    release();
  };
}

test('an answer that arrives late does not undo a save, and Lock pressed during a save still locks', async ({ page }) => {
  await start(page);
  await addPrivate(page);
  const deliver = holdBack(page, 'select'); // the check made on opening: "nothing is saved"
  await setUp(page);
  deliver();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(badge(page)).toHaveText('Unlocked');
  await close(page);

  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
  await expect(badge(page)).toHaveText('Unsaved changes');
  await entry(page).click();
  const finish = holdBack(page, 'update');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await dialog(page).getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(status(page)).toContainText('locks when this is done');
  finish();
  await expect(status(page)).toHaveText(/^Saved on .* Locked\.$/);
  await expect(badge(page)).toHaveText('Locked');
});

test('Lock pressed during a save that meets a newer copy drops the pending question and its key', async ({ page }) => {
  await start(page);
  await addPrivate(page);
  await setUp(page);
  await close(page);
  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
  await entry(page).click();
  const [mine] = rowsOf(page);
  const elsewhere = { ...mine, updated_at: '2026-12-24T08:00:00.000Z' };
  vaultTableOf(page).rows.set(mine.user_id, elsewhere);
  const finish = holdBack(page, 'update');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await dialog(page).getByRole('button', { name: 'Lock', exact: true }).click();
  finish();
  await expect(status(page)).toContainText('A newer copy was saved. Your changes were not saved.');
  await expect(badge(page)).toHaveText('Locked');
  await expect(dialog(page).getByRole('button', { name: 'Replace the newer copy' })).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: 'Unlock' })).toBeVisible();
  expect(rowsOf(page)).toEqual([elsewhere]);
});

test('a save that fails, or needs an answer, after the dialog was closed is reported on the page', async ({ page }) => {
  await start(page);
  await addPrivate(page);
  await setUp(page);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
  const alert = page.locator('#error');

  const db = vaultTableOf(page);
  const saveAndClose = async (change) => {
    await entry(page).click();
    const finish = holdBack(page, 'update');
    change();
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await close(page);
    await expect(alert).toHaveText('');
    finish();
  };
  await saveAndClose(() => (db.missing = true));
  await expect(alert).toContainText('Saved year: Saving is not set up on this server yet');
  await expect(badge(page)).toHaveText('Unsaved changes');

  db.missing = false;
  const [mine] = rowsOf(page);
  await saveAndClose(() => db.rows.set(mine.user_id, { ...mine, updated_at: '2026-12-24T08:00:00.000Z' }));
  await expect(alert).toContainText('needs your answer');
  await entry(page).click();
  await expect(alert).toHaveText('');
  await expect(dialog(page).getByRole('button', { name: 'Replace the newer copy' })).toBeVisible();
});

test('a copy deleted elsewhere is explained; an analysis that ends behind the dialog can be saved', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  await setUp(page);
  await close(page);

  let reply;
  const replied = new Promise((resolve) => (reply = resolve));
  await page.route('**/api/ai', async (route) => {
    await replied;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await entry(page).click();
  await expect(dialog(page)).toContainText('No changes since the last save.');
  reply();
  await expect(status(page)).toContainText('You have unsaved changes.');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(status(page)).toContainText('Your year is saved.');

  await dialog(page).getByRole('button', { name: 'Lock', exact: true }).click();
  vaultTableOf(page).rows.clear();
  await unlock(page, PASS);
  await expect(status(page)).toHaveText('The saved year was deleted from another tab or device. Nothing is saved yet.');
});

test('signing out during an unlock or an analysis leaves nothing in the tab', async ({ page }) => {
  // Deriving the key takes long enough to sign out meanwhile, on any computer.
  await page.addInitScript(() => {
    const derive = SubtleCrypto.prototype.deriveKey;
    SubtleCrypto.prototype.deriveKey = async function (...args) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return derive.apply(this, args);
    };
  });
  const email = await start(page);
  await addPrivate(page);
  await page.getByRole('button', { name: 'Keep secret.md private' }).click(); // not private, so it would be stored
  await setUp(page);
  await close(page);
  await signOutAndIn(page, email);

  /**
   * Sign out while the login page is slow to answer, so the app page lives on for a while, and let `late` answers
   * arrive in that time. (The page cannot be inspected while it is leaving, so storage is read after it has left.)
   */
  const signOutSlowly = async (late = () => {}) => {
    const login = (url) => url.pathname === '/';
    await page.route(login, async (route) => {
      late(); // the page asks for the login page only after it wiped its storage
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.getByRole('button', { name: 'Sign out' }).click({ noWaitAfter: true });
    await expect(page.getByRole('tab', { name: 'Create account' })).toBeVisible();
    expect(await stored(page)).toBe('{}{}');
    await page.unroute(login);
  };

  await entry(page).click();
  await unlock(page, PASS);
  await page.keyboard.press('Escape');
  await signOutSlowly();

  await signInAgain(page, email);
  let reply;
  const replied = new Promise((resolve) => (reply = resolve));
  await page.route('**/api/ai', async (route) => {
    await replied;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await signOutSlowly(reply);
});

test('a saved year this version cannot show leaves the tab and the saved copy alone', async ({ page }) => {
  await start(page);
  const user = await page.evaluate(() => JSON.parse(sessionStorage.getItem('fake-supabase-session')).user.id);
  const { record } = await createVault(user, PASS, JSON.stringify({ owner: user, energy: [{}] }));
  const row = { ...record, user_id: user, updated_at: '2026-12-23T08:00:00.000Z' };
  vaultTableOf(page).rows.set(user, row);
  await addPrivate(page);
  await entry(page).click();
  await unlock(page, PASS);
  await dialog(page).getByRole('button', { name: 'Open the saved year' }).click();
  await expect(status(page)).toContainText('cannot show your saved year');
  await expect(badge(page)).toHaveText('Locked');
  expect(rowsOf(page)).toEqual([row]);
  await close(page);
  await expect(page.locator('.source-chip', { hasText: 'secret.md' })).toContainText('1 item');
  await page.reload();
  await expect(page.locator('.source-chip', { hasText: 'secret.md' })).toBeVisible();
});

test('every new screen: accessible, no overflow, in both widths and schemes', async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await loadAndAnalyze(page);
  await page.getByRole('button', { name: /Bring your year/ }).click();
  await look(page, 'header');
  await entry(page).click();
  await look(page, 'setup');
  await dialog(page).getByLabel('New passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByLabel('Repeat the passphrase', { exact: true }).fill(PASS);
  await dialog(page).getByRole('button', { name: 'Create recovery code' }).click();
  await expect(dialog(page).locator('.vault-code')).toBeVisible();
  await look(page, 'code');
  await dialog(page).getByLabel('I saved my recovery code').check();
  await dialog(page).getByRole('button', { name: 'Save encrypted year' }).click();
  await expect(status(page)).toContainText('Unlocked.');
  await dialog(page).getByText('Change passphrase', { exact: true }).first().click();
  await look(page, 'unlocked');
  await dialog(page).getByRole('button', { name: 'Lock' }).click();
  await dialog(page).getByText('Forgot the passphrase?').click();
  await unlock(page, 'not the passphrase');
  await expect(dialog(page).getByRole('alert').filter({ hasText: "didn't unlock" })).toBeVisible();
  await look(page, 'locked');
  await dialog(page).getByRole('button', { name: 'Delete saved year' }).click();
  await look(page, 'delete');

  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await look(page, 'privacy');
  await page.goto('/app.html');
  await page.locator('footer').scrollIntoViewIfNeeded();
  await expect(page.locator('footer').getByRole('link', { name: /Privacy/ })).toBeVisible();
});
