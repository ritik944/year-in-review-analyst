import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze } from './helpers.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Fail on serious/critical WCAG 2.2 AA violations, with a readable summary. */
async function expectNoSeriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
}

test('login page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test('app page and share page have no serious accessibility violations', async ({ page, browser }) => {
  await signUp(page);
  await loadAndAnalyze(page);
  await expectNoSeriousViolations(page);

  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await page.getByRole('button', { name: 'Copy share link' }).click();
  const link = await page.locator('#share-url').textContent();

  const ctx = await browser.newContext();
  const anon = await ctx.newPage();
  await anon.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:3100'));
  await expect(anon.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expectNoSeriousViolations(anon);
  await ctx.close();
});

test('keyboard: skip link is first tab stop and moves focus to main', async ({ page }) => {
  await signUp(page);
  await page.goto('/app.html');
  await expect(page.getByRole('button', { name: 'Load sample year' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});
