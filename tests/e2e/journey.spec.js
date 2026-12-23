import { test, expect } from '@playwright/test';
import { signUp, loadAndAnalyze, nextStage, eventCards, detailPanel, showView } from './helpers.js';

test('API rejects unauthenticated AI calls', async ({ request }) => {
  const res = await request.post('/api/ai', { data: { task: 'analyze' } });
  expect(res.status()).toBe(401);
});

test('full journey through the stages: analyze, graph, insights, ask, challenge, plan, private-safe share', async ({ page, browser }) => {
  await signUp(page);
  await expect(page.getByRole('button', { name: /Bring your year/ })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: /Insights/ })).toBeDisabled(); // locked until analysis

  // Stage 2: the yearline, an event, its direct causes and effects, and evidence
  await loadAndAnalyze(page);
  await expect(page.getByRole('button', { name: /Your year/ })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: /Bring your year/ })).toContainText('completed');
  await expect(page.locator('#stats .stat-card')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  const detail = detailPanel(page);
  await expect(detail.getByRole('heading', { name: '2026 at a glance' })).toBeVisible();
  await showView(page, 'Vertical');
  await eventCards(page).nth(1).click();
  await expect(eventCards(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(detail.getByRole('heading', { name: 'Led to' })).toBeVisible();
  await expect(detail.getByRole('heading', { name: 'Caused by' })).toBeVisible();
  expect(await page.locator('.ev-card.in-lin').count()).toBeGreaterThan(1);
  await expect(page.locator('.ev-card').getByText('Led to this')).toBeVisible();
  await expect(page.locator('.ev-card').getByText('Came from this')).toBeVisible();
  await detail
    .getByRole('button', { name: /^S\d-L\d+$/ })
    .first()
    .click();
  await expect(detail.locator('.evidence-line')).toBeVisible();
  await page.getByRole('list', { name: 'Lineage paths' }).getByRole('button').first().click();
  await detail.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.ev-card.in-lin')).toHaveCount(0);
  await showView(page, 'Table');
  await expect(page.getByRole('table', { name: /Every month of 2026/ })).toBeVisible();
  await showView(page, 'Horizon');

  // Stage 3: compact cards, thin-evidence pill, filters, private
  await nextStage(page, 'Insights');
  await expect(page.getByText('Thin evidence', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Blind spots/ }).click();
  await expect(page.locator('.insight')).toHaveCount(1);
  await page.getByRole('button', { name: /^All/ }).click();
  const first = page.locator('.insight').first();
  await first.getByLabel('Private').check();
  await first.getByRole('button', { name: 'Challenge' }).click();
  await first.getByLabel('Your pushback').fill('I think you are overstating this.');
  await first.getByRole('button', { name: 'Submit challenge' }).click();
  await expect(page.locator('#challenge-result .verdict-badge')).toBeVisible();

  // Stage 4: chat
  await nextStage(page, 'Ask & challenge');
  await expect(page.locator('.verdict-card')).toBeVisible();
  await page.getByLabel('Your question').fill('Which months drained me most, and why?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText(/^Evidence: /)).toBeVisible();

  // Stage 5: plan
  await nextStage(page, 'Plan 2027');
  await expect(page.locator('#plan-stale')).toBeVisible();
  await page.getByRole('button', { name: 'Regenerate plan' }).click();
  await expect(page.locator('#plan-stale')).toBeHidden();
  await expect(page.locator('.goal .track').first()).toBeVisible();
  await expect(page.locator('.stop-chip').first()).toBeVisible();

  // Stage 6: private-safe story
  await nextStage(page, 'Share your story');
  await expect(page.locator('#privacy-checklist')).toContainText('Insights kept private');
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expect(page.locator('#privacy-preview')).toContainText('Left out of your story');
  await expect(page.locator('#story-out')).not.toContainText(/therapy|burnout symptoms/i);

  await page.getByRole('button', { name: 'Copy share link' }).click();
  const link = await page.locator('#share-url').textContent();
  expect(link).toContain('/share.html#');

  const ctx = await browser.newContext(); // logged-out
  const anon = await ctx.newPage();
  await anon.goto(link);
  await expect(anon.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expect(anon.locator('body')).not.toContainText(/therapy/i);
  await ctx.close();
});
