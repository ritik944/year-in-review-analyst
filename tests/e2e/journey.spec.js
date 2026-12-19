import { test, expect } from '@playwright/test';

test('API rejects unauthenticated AI calls', async ({ request }) => {
  const res = await request.post('/api/ai', { data: { task: 'analyze' } });
  expect(res.status()).toBe(401);
});

test('full journey: sign up, analyze, ask, challenge, story, private-safe share', async ({ page, browser }) => {
  const email = `e2e+${Date.now()}@${process.env.E2E_EMAIL_DOMAIN ?? "example.com"}`; // Supabase may reject example.com
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/app\.html/, { timeout: 20_000 });

  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  await page.getByRole('button', { name: 'Analyze my year' }).click();

  const chip = page.getByRole('button', { name: /^S\d-L\d+$/ }).first();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page.locator('.evidence-line').first()).toBeVisible();
  await expect(page.getByText(/Thin evidence: based on \d+ item/).first()).toBeVisible();

  await page.getByLabel('Your question').fill('Which months drained me most, and why?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText(/Evidence sufficiency:/)).toBeVisible();

  await page.getByRole('button', { name: 'Challenge' }).first().click();
  await page.getByLabel('Your pushback').first().fill('I think you are overstating this.');
  await page.getByRole('button', { name: 'Submit challenge' }).first().click();
  await expect(page.getByText(/Verdict: (upheld|revised|withdrawn)/)).toBeVisible();

  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expect(page.locator('#story-out')).not.toContainText(/therapy|burnout symptoms/i);

  await page.getByRole('button', { name: 'Copy share link' }).click();
  const link = await page.locator('#share-url').textContent();
  expect(link).toContain('/share.html#');

  const ctx = await browser.newContext(); // logged-out
  const anon = await ctx.newPage();
  await anon.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:3100'));
  await expect(anon.getByRole('heading', { name: 'My 2026 in review' })).toBeVisible();
  await expect(anon.locator('body')).not.toContainText(/therapy/i);
  await ctx.close();
});
