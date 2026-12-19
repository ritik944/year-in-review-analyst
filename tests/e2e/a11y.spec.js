import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze, nextStage, eventCards } from './helpers.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Fail on serious/critical WCAG 2.2 AA violations, with a readable summary. */
async function expectNoSeriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
}

/** Walk every stage, opening interactive detail where there is some, and scan each. */
async function scanAllStages(page) {
  await expectNoSeriousViolations(page); // year graph (landed after analysis)
  await eventCards(page).nth(1).click();
  await page
    .locator('#yg-detail')
    .getByRole('button', { name: /^S\d-L\d+$/ })
    .first()
    .click();
  await expectNoSeriousViolations(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expectNoSeriousViolations(page);
  await page.getByRole('button', { name: 'Graph', exact: true }).click();

  await nextStage(page, 'Insights');
  await page.locator('.insight summary').first().click();
  await expectNoSeriousViolations(page);

  await nextStage(page, 'Ask & challenge');
  await page.getByLabel('Your question').fill('Which months drained me most, and why?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText(/^Evidence: /)).toBeVisible();
  await expectNoSeriousViolations(page);

  await nextStage(page, 'Plan 2027');
  await expectNoSeriousViolations(page);

  await nextStage(page, 'Share your story');
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expectNoSeriousViolations(page);
}

test('login page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test('first stage, every later stage and the share page have no serious violations', async ({ page, browser }) => {
  await signUp(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Bring your year' })).toBeVisible();
  await expectNoSeriousViolations(page);
  await loadAndAnalyze(page);
  await scanAllStages(page);

  await page.getByRole('button', { name: 'Copy share link' }).click();
  const link = await page.locator('#share-url').textContent();
  const ctx = await browser.newContext();
  const anon = await ctx.newPage();
  await anon.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:3100'));
  await expect(anon.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expectNoSeriousViolations(anon);
  await ctx.close();
});

test('dark mode: graph and insights stay accessible', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await signUp(page);
  await loadAndAnalyze(page);
  await eventCards(page).nth(1).click();
  await expectNoSeriousViolations(page);
  await nextStage(page, 'Insights');
  await expectNoSeriousViolations(page);
});

test('keyboard: skip link first, stepper reachable, event cards operable', async ({ page }) => {
  await signUp(page);
  await page.goto('/app.html');
  await expect(page.getByRole('button', { name: 'Load sample year' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  await loadAndAnalyze(page);
  const card = eventCards(page).first();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#yg-detail h4').first()).toBeVisible();
});
