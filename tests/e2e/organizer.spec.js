/* global document, window */
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, showView } from './helpers.js';

const TRANSCRIPT = fileURLToPath(new URL('../fixtures/messy-transcript.txt', import.meta.url));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Console errors (CSP violations are reported there) and uncaught exceptions. */
function watchErrors(page) {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const upload = (page, name, text) => page.locator('#file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const panel = (page) => page.locator('#organize-panel');
const row = (page, name) => panel(page).getByRole('group', { name });
const analyzeButton = (page) => page.getByRole('button', { name: 'Analyze my year' });
const yearHeading = (page) => page.getByRole('heading', { level: 2, name: 'Your year, month by month' });
const tableRows = (page, month) => page.locator(`tr[data-month="${month}"]`);

test('messy transcript: organize, review, analyze, events land in their months, undo', async ({ page }) => {
  const errors = watchErrors(page);
  await signUp(page);
  await page.locator('#file-input').setInputFiles(TRANSCRIPT);
  const chip = page.locator('.source-chip');
  await expect(chip.getByText('Needs organizing')).toBeVisible();
  await expectAccessible(page);

  await analyzeButton(page).click();
  const heading = panel(page).getByRole('heading', { name: /^Check the dates/ });
  await expect(heading).toBeFocused();
  await expect(row(page, /meeting on 12 March/).getByLabel('Date')).toHaveValue('2026-03-12');
  await expect(row(page, /sometime in April/).getByLabel('Month')).toHaveValue('2026-04');
  await expect(row(page, /honestly the on-call/).getByText('No date found')).toBeVisible();
  const use = panel(page).getByRole('button', { name: 'Use this and analyze' });
  await expect(use).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: 'Analyze without organizing' })).toBeVisible();
  await expectAccessible(page);

  await row(page, /Platform weekly sync/)
    .getByLabel('Leave out')
    .check();
  await row(page, /hire a second|oh and at some point/)
    .getByLabel('Leave out')
    .check();
  await row(page, /crosstalk/)
    .getByLabel('Month')
    .selectOption('2026-03');
  await row(page, /honestly the on-call/)
    .getByLabel('Month')
    .selectOption('2026-05');
  await expect(panel(page).getByText('2 sections will be left out.')).toBeVisible();
  await use.click();

  await expect(yearHeading(page)).toBeFocused();
  await showView(page, 'Table');
  await expect(tableRows(page, '2026-03').getByRole('button', { name: 'Role change' })).toBeVisible();
  await expect(tableRows(page, '2026-05').getByRole('button', { name: 'A low point' })).toBeVisible();
  await expect(tableRows(page, '2026-06').getByRole('button', { name: 'A high point' })).toBeVisible();
  await expect(tableRows(page, '2026-09').getByRole('button', { name: 'A milestone' })).toBeVisible();

  await page.getByRole('button', { name: /Bring your year/ }).click();
  await expect(chip.getByText('Organized')).toBeVisible();
  await expect(chip.getByText('Needs organizing')).toHaveCount(0);
  await chip.getByRole('button', { name: /^Undo changes/ }).click();
  await expect(chip.getByText('Needs organizing')).toBeVisible();
  await expect(chip.getByRole('button', { name: /^Organize / })).toBeFocused();
  expect(errors).toEqual([]);
});

test('a month-only event shows its month, never a day', async ({ page }) => {
  await signUp(page);
  await upload(page, 'notes.md', '## March 2026\nFinished the course on project leadership.');
  await expect(page.getByText('Needs organizing')).toHaveCount(0);
  await analyzeButton(page).click();
  await expect(yearHeading(page)).toBeFocused();
  await showView(page, 'Table');
  await expect(tableRows(page, '2026-03').locator('.tb-date').first()).toHaveText('Mar 2026');
  await showView(page, 'Horizon');
  await expect(page.locator('.hz-d').first()).toContainText('Mar 2026');
  await showView(page, 'Vertical');
  await expect(page.locator('.ev-meta').first()).toHaveText(/, Mar 2026$/);
  await page.locator('.ev-card').first().click();
  await expect(page.locator('#yg-detail').getByText('Mar 2026', { exact: true })).toBeVisible();
  await page.locator('#yg-detail .chip').first().click();
  await expect(page.locator('#yg-detail .evidence-line p')).toContainText('(Mar 2026):');
});

test('when organizing fails the user can retry or analyze anyway', async ({ page }) => {
  await signUp(page);
  await page.route('**/api/organize', (route) =>
    route.fulfill({ status: 502, json: { error: { code: 'AI_UNAVAILABLE', message: 'The AI service returned an unusable answer.' } } }),
  );
  await upload(page, 'raw.txt', 'we shipped it\nand then rested');
  await analyzeButton(page).click();
  await expect(panel(page).getByRole('alert')).toHaveText('The AI service returned an unusable answer.');
  await expect(panel(page).getByRole('button', { name: 'Try again' })).toBeVisible();
  await expectAccessible(page);
  await panel(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Organize raw.txt' })).toBeFocused();

  await analyzeButton(page).click();
  await panel(page).getByRole('button', { name: 'Analyze without organizing' }).click();
  await expect(yearHeading(page)).toBeFocused();
});

test('a WhatsApp export becomes days, starts private, and an unclear date order is asked', async ({ page }) => {
  await signUp(page);
  await upload(
    page,
    'chat.txt',
    '03/04/2026, 09:05 - Ana: we launched\n05/04/2026, 09:06 - Ben: <Media omitted>\n06/04/2026, 09:07 - Ben: great',
  );
  const chip = page.locator('.source-chip');
  await expect(chip.getByText(/other people's messages/)).toBeVisible();
  await expect(chip.getByRole('button', { name: 'Keep chat.txt private' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chip.getByText(/Which comes first/)).toBeVisible();
  await expectAccessible(page);
  await chip.getByRole('button', { name: 'Day first (3 Apr 2026)' }).click();
  await expect(chip.getByText('2 items')).toBeVisible();
  await expect(chip.getByText('Dates set')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('we launched');

  await page.getByText('Paste text').click();
  await page.getByLabel('Text', { exact: true }).fill('[3/13/26, 9:00:12 PM] Ana: hello\n[3/14/26, 9:00:12 PM] Ben: hi');
  await page.getByRole('button', { name: 'Add pasted source' }).click();
  await expect(page.locator('.source-chip').nth(1).getByText('2 items')).toBeVisible();
  await expect(page.locator('.source-chip').nth(1).getByText('Chat', { exact: true })).toBeVisible();
});

test('shortened entries are reported, with a way to organize the source', async ({ page }) => {
  await signUp(page);
  const long = 'We talked about the plan for the quarter at length. '.repeat(40);
  await upload(page, 'long.md', `## 2026-03-01\n${long}\n## 2026-04-01\n${long}`);
  await analyzeButton(page).click();
  await expect(yearHeading(page)).toBeFocused();
  const note = page.locator('#shortened-note');
  await expect(note).toContainText('2 long entries were shortened in long.md.');
  await expectAccessible(page);
  await note.getByRole('button', { name: 'Organize long.md' }).click();
  await expect(panel(page).getByRole('heading', { name: /^Check the dates/ })).toBeFocused();
  await expect(panel(page).getByRole('button', { name: 'Use this', exact: true })).toBeEnabled();
});

test('review panel works by keyboard, on a narrow dark screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const errors = watchErrors(page);
  await signUp(page);
  await page.locator('#file-input').setInputFiles(TRANSCRIPT);
  const organize = page.getByRole('button', { name: 'Organize messy-transcript.txt' });
  await organize.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: /^Check the dates/ })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press('Tab');
  await expect(row(page, /Platform weekly sync/).getByLabel('Month')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(row(page, /Platform weekly sync/).getByLabel('Leave out')).toBeChecked();
  expect(errors).toEqual([]);
});

test('organizing a source with private lines keeps all of it private', async ({ page }) => {
  await signUp(page);
  const long = 'We talked about the plan for the quarter at length. '.repeat(40);
  await upload(page, 'long.md', `## 2026-03-01\nsecret salary talk\n## 2026-04-01\n${long}`);
  const lock = page.getByRole('button', { name: 'Keep long.md private' });
  await analyzeButton(page).click();
  await expect(yearHeading(page)).toBeFocused();
  // Mark one line private, as the checkbox under an evidence line does.
  await page.evaluate(async () => {
    const src = document.querySelector('script[type=module]').src;
    const { setEvidencePrivate } = await import(new URL('privacy.js', src).href);
    setEvidencePrivate('S1-L2', true);
  });
  await page.locator('#shortened-note').getByRole('button', { name: 'Organize long.md' }).click();
  await panel(page).getByRole('button', { name: 'Use this', exact: true }).click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.source-chip').getByText(/whole source is now private/)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('secret salary');
});

test('the chat note follows the lock, and an organized long source loses nothing', async ({ page }) => {
  await signUp(page);
  await upload(page, 'chat.txt', '13/03/2026, 09:05 - Ana: hi\n14/03/2026, 09:07 - Ben: yo');
  const chip = page.locator('.source-chip');
  const lock = chip.getByRole('button', { name: 'Keep chat.txt private' });
  await lock.click();
  await expect(lock).toBeFocused();
  await expect(chip.getByText(/It is not marked private/)).toBeVisible();

  const long = 'We talked about the plan for the quarter at length. '.repeat(40);
  await upload(page, 'long.md', `${long}`);
  await page.getByRole('button', { name: 'Organize long.md' }).click();
  await row(page, /We talked/)
    .getByLabel('Month')
    .selectOption('2026-03');
  await panel(page).getByRole('button', { name: 'Use this', exact: true }).click();
  await analyzeButton(page).click();
  await expect(yearHeading(page)).toBeFocused();
  await expect(page.locator('#shortened-note')).toBeHidden(); // organizing left nothing out
});

test('a half-typed year is not accepted as a date', async ({ page }) => {
  await signUp(page);
  await upload(page, 'raw.txt', 'we met on 12 March 2026\nand then rested');
  await page.getByRole('button', { name: 'Organize raw.txt' }).click();
  const group = panel(page).getByRole('group').first();
  await group.getByLabel('Date').fill('0002-03-12');
  await group.getByLabel('Date').dispatchEvent('change');
  await expect(panel(page).getByRole('button', { name: 'Use this', exact: true })).toBeDisabled();
});
