/* global window, document, getComputedStyle */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, loadAndAnalyze, showView } from './helpers.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
}

/** Collect console errors, which include CSP violations. */
function watchConsole(page) {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const chart = (page, name) => page.locator('#charts').getByRole('region', { name, exact: false }).first();
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const stored = (page) => page.evaluate(() => sessionStorage.getItem('yir-state-v4'));

/** Entries with meeting hours, spend with a refund, and one private source, all in one year other than the sample's. */
async function addOwnYear(page) {
  const paste = async (name, text) => {
    await page.getByText('Paste text', { exact: true }).click();
    await page.getByLabel('Source name').fill(name);
    await page.getByLabel('Text', { exact: true }).fill(text);
    await page.getByRole('button', { name: 'Add pasted source' }).click();
  };
  await paste('notes.md', '## 2031-03-04\nShipped it, proud.\n\n## 2031-03-04\nLate night, exhausted.');
  await paste('secret.md', '## 2031-03-04\nZebra therapy session.');
  await page.getByRole('button', { name: 'Keep secret.md private' }).click();
  await paste('money.csv', 'date,amount (₹),category\n2031-01-05,900,rent\n2031-02-05,120,food\n2031-02-09,-200,food');
}

test('charts: tooltips, day details, table views and keyboard use', async ({ page }) => {
  const errors = watchConsole(page);
  await signUp(page);
  await loadAndAnalyze(page);

  for (const name of [/Daily activity, 2026/, /Meeting load and energy/, /Spend by category/]) {
    await expect(chart(page, name)).toBeVisible();
  }
  const day = page.locator('.day[data-date="2026-01-01"]');
  await day.focus();
  await expect(page.locator('.chart-tip')).toContainText('1 January 2026');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.day[data-date="2026-01-08"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.day[data-date="2026-01-09"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.chart-tip')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(page.locator('.day-entries h4')).toHaveText('9 January 2026');
  await expect(page.locator('.heat .day[tabindex="0"]')).toHaveCount(1);

  const column = chart(page, /Spend by category/)
    .locator('.column')
    .first();
  await column.focus();
  await expect(page.locator('.chart-tip')).toContainText('January');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.chart-tip')).toContainText('February');

  for (const name of [/Daily activity/, /Meeting load/, /Spend by category/]) {
    const card = chart(page, name);
    const toggle = card.getByRole('button', { name: 'Show as table' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(card.getByRole('table')).toBeVisible();
  }
  await expectNoViolations(page);
  expect(errors).toEqual([]);
});

test('years, refunds and currency come from the data; private entries are never stored', async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole('button', { name: /Plan next year/ })).toBeVisible();
  await addOwnYear(page);
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect(page.getByRole('heading', { name: /Daily activity, 2031/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Plan 2032/ })).toBeVisible();
  await expect(chart(page, /Spend by category/)).toContainText('₹820 net in 2031');
  await expect(chart(page, /Spend by category/)).toContainText('1 refund');
  await expect(chart(page, /Spend by category/).locator('.seg.is-below')).toHaveCount(1);
  await expect(page.getByText('Meeting load and energy: no data.')).toBeVisible();

  await page.locator('.day[data-date="2031-03-04"]').click();
  await expect(page.locator('.day-entries')).toContainText('Zebra therapy session');
  expect(await stored(page)).not.toContain('Zebra');

  await page.reload();
  await page.locator('.day[data-date="2031-03-04"]').click();
  await expect(page.locator('.day-entries')).toContainText('1 more entry not shown');
  await expect(page.locator('.day-entries')).not.toContainText('Zebra');
});

test('progress shows real steps while Claude is slow, then goes away', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route('**/api/ai', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  const current = page.locator('.progress-step[data-status="current"]');
  await expect(current).toContainText('Waiting for Claude');
  await expect(current.locator('.progress-time')).toHaveText(/^[1-9]\d* s$/);
  await expect(page.locator('#status')).toHaveText('Step 2 of 3: Waiting for Claude');
  await expectNoViolations(page);
  release();
  await expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
  await expect(page.locator('#progress')).toBeHidden();
});

test('removing a source can be undone, in place, with its private flag and text', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.locator('#sources li')).toHaveCount(4);
  const before = await page.locator('#sources').innerText();

  await page.getByRole('button', { name: 'Remove private-notes-2026.md' }).click();
  await expect(page.locator('#sources li')).toHaveCount(3);
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  await expectNoViolations(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#sources li')).toHaveCount(4);
  expect(await page.locator('#sources').innerText()).toBe(before);
  await expect(page.getByRole('button', { name: 'Keep private-notes-2026.md private' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sources li').nth(3).getByRole('button').first()).toBeFocused();
  await expect(undo).toHaveCount(0);
});

test('theme switch: overrides the system both ways, survives sign-out and reaches the other pages', async ({ page }) => {
  const errors = watchConsole(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await signUp(page);
  await page.getByLabel('Theme').selectOption('dark');
  expect(await background()).toBe('rgb(9, 9, 11)');
  await loadAndAnalyze(page);
  await expectNoViolations(page);
  await showView(page, 'Table');
  await expectNoViolations(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['yearline-theme']);
  await expectNoViolations(page);
  await page.goto('/share.html');
  expect(await background()).toBe('rgb(9, 9, 11)');

  await page.emulateMedia({ colorScheme: 'dark' });
  await signUp(page);
  await page.getByLabel('Theme').selectOption('light');
  expect(await background()).toBe('rgb(255, 255, 255)');
  await loadAndAnalyze(page);
  await expectNoViolations(page);
  await page.getByLabel('Theme').selectOption('system');
  expect(await background()).toBe('rgb(9, 9, 11)');
  expect(errors).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [375, 800],
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`screens at ${width}px, ${colorScheme}: accessible, no page overflow`, async ({ page }) => {
      const errors = watchConsole(page);
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await signUp(page);
      await page.getByRole('button', { name: 'Load sample year' }).click();
      await page.getByRole('button', { name: 'Remove calendar-2026.ics' }).click();
      await page.getByRole('button', { name: 'Undo' }).click();
      await page.getByRole('button', { name: 'Analyze my year' }).click();
      await expect(page.locator('#charts section')).toHaveCount(3);
      await page.locator('.day[data-date="2026-03-04"]').click();
      await expectNoViolations(page);
      expect(await noOverflow(page)).toBe(true);
      // Focusing a mark that is off screen scrolls to it; its tooltip must survive that.
      await page.mouse.move(0, 0); // a resting pointer would open its own tooltip after the scroll
      await page.evaluate(() => window.scrollTo(0, 0));
      await chart(page, /Spend by category/)
        .locator('.column')
        .nth(2)
        .focus();
      await page.waitForTimeout(300);
      await expect(page.locator('.chart-tip')).toContainText('March');
      expect(errors).toEqual([]);
    });
  }
}

test('the energy strip: words stay inside their month, and are still read out where only symbols fit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page);
  await loadAndAnalyze(page);
  const strip = page.getByRole('list', { name: 'Energy by month' });
  const words = () =>
    strip.locator('li').evaluateAll((items) =>
      items.map((li) => {
        const word = li.querySelector('.word').getBoundingClientRect();
        return word.width <= 1 ? 'symbol' : word.width + 6 <= li.clientWidth ? 'fits' : 'too wide';
      }),
    );
  for (const [width, how] of [
    [1440, 'fits'],
    [1001, 'fits'],
    [900, 'symbol'],
    [701, 'symbol'],
    [375, 'symbol'],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    expect(new Set(await words()), `${width}px`).toEqual(new Set([how]));
    await expect(strip).toMatchAriaSnapshot('- listitem: /January. (Energized|Steady|Drained)/');
    await expect(page.locator('.energy-key')).toBeVisible({ visible: how === 'symbol' });
  }
});

test('repeated Enter on Analyze starts one analysis', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  let calls = 0;
  page.on('request', (r) => r.url().includes('/api/ai') && calls++);
  await page.locator('#analyze').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
  expect(calls).toBe(1);
});
