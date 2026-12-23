/* global document */
import { test, expect } from '@playwright/test';
import { signUp, loadAndAnalyze } from './helpers.js';

test('the copied share link does not widen the page on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signUp(page);
  await loadAndAnalyze(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('button', { name: /story/i }).click();
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.locator('#story-title')).toBeVisible();
  await page.getByRole('button', { name: 'Copy share link' }).click();
  await expect(page.locator('#share-url')).toContainText('share.html#');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
