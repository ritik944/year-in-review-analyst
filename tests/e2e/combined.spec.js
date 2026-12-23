// The whole app together: organize a messy transcript, analyze, charts, save, sign out, sign in, unlock.
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { signUp, showView } from './helpers.js';
import { vaultTableOf } from './fakeSupabase.js';

test.skip(process.env.E2E_LIVE === '1', 'uses the in-memory vaults table');

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const PASSPHRASE = 'correct horse battery';
const PRIVATE_LINE = 'Zebra clinic visit, tell nobody';
const YEAR = [
  file('../fixtures/messy-transcript.txt'),
  file('../../public/sample/calendar-2026.ics'),
  file('../../public/sample/expenses-2026.csv'),
];

test('messy transcript to a saved year and back: organize, analyze, charts, save, sign out, unlock', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  // The flag is off by default, so switch it on for this page.
  await page.route('**/config.js', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('"vaultEnabled":false', '"vaultEnabled":true') });
  });
  await signUp(page);
  const email = await page.locator('#user-email').textContent();
  const sources = page.locator('#sources > li');
  const chip = (name) => sources.filter({ hasText: name });
  const stored = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));
  const dialog = page.getByRole('dialog', { name: 'Your encrypted year' });
  const entry = page.getByRole('button', { name: /^Saved year/ });
  const panel = page.locator('#organize-panel');

  await page.locator('#file-input').setInputFiles(YEAR);
  await page.locator('#file-input').setInputFiles({
    name: 'secret.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(`## 2026-03-02\n${PRIVATE_LINE}`),
  });
  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
  await expect(sources).toHaveCount(4);

  // Organize, then remove the source and undo: the organized text and its own undo come back with it.
  await chip('messy-transcript').getByRole('button', { name: 'Organize messy-transcript.txt' }).click();
  await expect(panel.getByRole('heading', { name: /^Check the dates/ })).toBeFocused();
  await panel
    .getByRole('group', { name: /crosstalk/ })
    .getByLabel('Month')
    .selectOption('2026-03');
  await panel
    .getByRole('group', { name: /honestly the on-call/ })
    .getByLabel('Month')
    .selectOption('2026-05');
  for (const name of [/Platform weekly sync/, /oh and at some point/]) {
    const group = panel.getByRole('group', { name });
    if (await group.count()) await group.getByLabel('Leave out').check();
  }
  await panel.getByRole('button', { name: 'Use this', exact: true }).click();
  await page.getByRole('button', { name: 'Remove messy-transcript.txt' }).click();
  await expect(sources).toHaveCount(3);
  await page.locator('#undo-source').getByRole('button', { name: 'Undo' }).click();
  await expect(chip('messy-transcript').getByText('Organized')).toBeVisible();
  await expect(chip('messy-transcript').getByRole('button', { name: /^Undo changes/ })).toBeVisible();

  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
  await showView(page, 'Table');
  const events = await page.locator('#yg-host').innerText();
  const charts = await page.locator('#charts').innerText();
  expect(charts).toMatch(/entries|entry/);
  expect(charts).toMatch(/hours/);
  expect(await stored()).not.toContain('Zebra');

  await entry.click();
  await dialog.getByLabel('New passphrase', { exact: true }).fill(PASSPHRASE);
  await dialog.getByLabel('Repeat the passphrase', { exact: true }).fill(PASSPHRASE);
  await dialog.getByRole('button', { name: 'Create recovery code' }).click();
  await dialog.getByLabel('I saved my recovery code').check();
  await dialog.getByRole('button', { name: 'Save encrypted year' }).click();
  await expect(dialog.locator('.vault-state')).toContainText('Unlocked. Saved on');
  const table = JSON.stringify([...vaultTableOf(page).rows.values()]);
  for (const readable of ['Zebra', 'messy', 'checkout', PASSPHRASE]) expect(table).not.toContain(readable);
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(await stored()).not.toContain('checkout');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /Bring your year/ })).toBeVisible();
  await expect(sources).toHaveText(['Nothing added yet.']);
  await expect(page.locator('#charts')).toBeEmpty();

  await entry.click();
  await dialog.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await dialog.getByRole('button', { name: 'Unlock' }).click();
  await expect(dialog.locator('.vault-state')).toContainText('Your saved year is open.');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Everything is back, on every screen.
  await page
    .getByRole('button', { name: /Your year/ })
    .first()
    .click();
  await showView(page, 'Table');
  expect(await page.locator('#yg-host').innerText()).toBe(events);
  expect(await page.locator('#charts').innerText()).toBe(charts);
  await page
    .getByRole('button', { name: /Insights/ })
    .first()
    .click();
  await expect(page.locator('#insights > *').first()).toBeVisible();
  await page.getByRole('button', { name: /Bring your year/ }).click();
  await expect(sources).toHaveCount(4);
  await expect(chip('secret.md')).toContainText('1 item');
  await expect(page.getByRole('button', { name: 'Keep secret.md private' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chip('messy-transcript').getByText('Needs organizing')).toHaveCount(0);
  expect(await stored()).not.toContain('Zebra');
  expect(errors).toEqual([]);
});
