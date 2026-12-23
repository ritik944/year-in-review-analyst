/* global document, getComputedStyle */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze, nextStage, eventCards, detailPanel, showView } from './helpers.js';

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
  await expectNoSeriousViolations(page); // Horizon (landed after analysis)
  await showView(page, 'Vertical');
  await expectNoSeriousViolations(page);
  await eventCards(page).nth(1).click();
  await detailPanel(page)
    .getByRole('button', { name: /^S\d-L\d+$/ })
    .first()
    .click();
  await expectNoSeriousViolations(page);
  await showView(page, 'Table');
  await expectNoSeriousViolations(page);
  await page.getByRole('button', { name: 'March', exact: true }).click(); // an open month
  await expectNoSeriousViolations(page);
  await showView(page, 'Horizon');
  await expectNoSeriousViolations(page);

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
  await anon.goto(link);
  await expect(anon.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expectNoSeriousViolations(anon);
  await ctx.close();
});

test('dark mode: the yearline and insights stay accessible', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await signUp(page);
  await loadAndAnalyze(page);
  await showView(page, 'Vertical');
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
  await showView(page, 'Vertical');
  const card = eventCards(page).first();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(detailPanel(page).getByRole('heading', { name: 'Caused by' })).toBeVisible();

  // Stepping through events from the panel keeps the focus on the button that was used.
  const next = detailPanel(page).getByRole('button', { name: 'Next' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(eventCards(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(next).toBeFocused();
});

/** Tab through the whole page: every stop must show the focus ring, and be at least 24px unless it is a link in text. */
async function expectVisibleFocus(page, where) {
  const problems = [];
  await page.locator('.skip').focus();
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (el === document.body || el.matches('.skip')) return null;
      const drawn = el.matches('.segmented input') ? el.nextElementSibling : el; // the radio itself is invisible
      const { boxShadow, outlineStyle } = getComputedStyle(drawn);
      const { width, height } = el.getBoundingClientRect();
      const name = `${el.tagName} ${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40)}`;
      // The outline is transparent: it is what forced colours (Windows high contrast) draw in place of the shadow.
      const ring = boxShadow.includes('0px 0px 0px 4px') && outlineStyle === 'solid';
      return { name, ring, small: el.tagName !== 'A' && Math.min(width, height) < 24 };
    });
    if (!stop) break;
    if (!stop.ring) problems.push(`${where}: no focus ring on ${stop.name}`);
    if (stop.small) problems.push(`${where}: under 24px: ${stop.name}`);
  }
  expect(problems, problems.join('\n')).toEqual([]);
}

test('keyboard focus is visible on every control, and every target is at least 24px', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').waitFor();
  await expectVisibleFocus(page, 'sign in');
  await signUp(page);
  await expectVisibleFocus(page, 'bring');
  await loadAndAnalyze(page);
  await expectVisibleFocus(page, 'year');
  await nextStage(page, 'Insights');
  await page.locator('.insight summary').first().click();
  await page.locator('.insight .chip').first().click();
  await expectVisibleFocus(page, 'insights');
  await nextStage(page, 'Ask & challenge');
  await page.locator('#suggestions button').first().click();
  await expect(page.getByText(/^Evidence: /)).toBeVisible();
  await expectVisibleFocus(page, 'ask');
  await nextStage(page, 'Plan 2027');
  await expectVisibleFocus(page, 'plan');
  await nextStage(page, 'Share your story');
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.locator('#story-title')).toBeVisible();
  await expectVisibleFocus(page, 'story');
});
