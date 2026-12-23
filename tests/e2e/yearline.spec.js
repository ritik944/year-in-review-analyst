/* global document */
import { test, expect } from '@playwright/test';
import { signUp, loadAndAnalyze, stubCrowdedMonth, eventCards, detailPanel, showView } from './helpers.js';

const pressed = (locator) => expect(locator).toHaveAttribute('aria-pressed', 'true');

/** The panel's box lies completely inside the window. */
async function expectInsideViewport(page) {
  await expect
    .poll(async () => {
      const box = await detailPanel(page).boundingBox();
      return box && box.y >= 0 && box.y + box.height <= page.viewportSize().height + 1;
    })
    .toBe(true);
}

test('one selection is shared by the three views and the view choice is remembered', async ({ page }) => {
  await signUp(page);
  await loadAndAnalyze(page);
  const title = await page.locator('.hz-ev .hz-t').nth(1).textContent();
  await page.locator('.hz-ev').nth(1).click();
  const heading = detailPanel(page).getByRole('heading', { level: 3, name: title });
  await expect(heading).toBeVisible();

  await showView(page, 'Vertical');
  await pressed(eventCards(page).nth(1));
  await expect(heading).toBeVisible();
  await showView(page, 'Table');
  await pressed(page.locator('.tb-ev').nth(1));
  await expect(heading).toBeVisible();

  await page.reload();
  await pressed(page.getByRole('button', { name: 'Table', exact: true }));
  await expect(page.locator('.ytab')).toBeVisible();
});

test('at 1280x720 the detail panel stays in reach while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signUp(page);
  await loadAndAnalyze(page);
  await page.locator('.hz-ev').last().click();
  await expect(detailPanel(page)).toBeInViewport();

  for (const [view, items] of [
    ['Vertical', eventCards(page)],
    ['Table', page.locator('.tb-ev')],
  ]) {
    await showView(page, view);
    await items.last().click();
    await expectInsideViewport(page);
    for (const dy of [-350, -200, 150]) {
      await page.mouse.move(200, 400);
      await page.mouse.wheel(0, dy);
      await expectInsideViewport(page);
    }
  }
});

test('a crowded month shows "+N more", which opens the month', async ({ page }) => {
  await stubCrowdedMonth(page);
  await signUp(page);
  await loadAndAnalyze(page);
  const march = page.locator('.hz-m', { hasText: 'Mar' });
  await expect(march).toContainText(/\+\d+ more/);
  await march.click();
  await pressed(march);
  await expect(detailPanel(page).getByRole('heading', { level: 3, name: 'March 2026' })).toBeVisible();
  await expect(detailPanel(page).locator('.month-events li')).toHaveCount(12);
});

test('at 375px nothing overflows; Horizon gives way to Vertical and returns when there is room', async ({ page }) => {
  await signUp(page);
  await loadAndAnalyze(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole('button', { name: 'Horizon', exact: true })).toBeHidden();
  await pressed(page.getByRole('button', { name: 'Vertical', exact: true }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await pressed(page.getByRole('button', { name: 'Horizon', exact: true }));

  await page.setViewportSize({ width: 375, height: 800 });
  for (const view of ['Vertical', 'Table']) {
    await showView(page, view);
    await (view === 'Table' ? page.locator('.tb-ev') : eventCards(page)).first().click();
    await expect(detailPanel(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('a selection survives a re-render while the stage is hidden', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 800, height: 900 });
  await signUp(page);
  await loadAndAnalyze(page);
  await eventCards(page).nth(1).click();
  await page.getByRole('button', { name: /Ask & challenge/ }).click();
  await page.getByText('Add context the AI missed').click();
  await page.getByLabel('Context note (max 500 characters)').fill('I took March off.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.locator('#context-list li')).toHaveCount(1);
  await page.getByRole('button', { name: /Your year/ }).click();
  await pressed(eventCards(page).nth(1));
  await expect(detailPanel(page)).toBeVisible();
  expect(errors).toEqual([]);
});
