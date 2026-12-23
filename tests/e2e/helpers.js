import { randomInt } from 'node:crypto';
import { expect } from '@playwright/test';
import { installFakeSupabase } from './fakeSupabase.js';

/** Sign up with a random email and wait for the app page. No real account is made unless E2E_LIVE=1. */
export async function signUp(page) {
  if (process.env.E2E_LIVE !== '1') await installFakeSupabase(page);
  // An address of its own, so tests running side by side do not share the per-IP rate limit.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
  const email = `yira.e2e.${Date.now()}.${Math.floor(Math.random() * 1e4)}@${process.env.E2E_EMAIL_DOMAIN ?? 'gmail.com'}`;
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/app\.html/, { timeout: 20_000 });
  // The stepper is drawn once the app has wired its buttons.
  await expect(page.getByRole('button', { name: /Bring your year/ })).toBeVisible();
}

/** Event cards of the Vertical view. */
export const eventCards = (page) => page.locator('.ev-card');
export const detailPanel = (page) => page.locator('#yg-detail');

/** Switch the yearline to 'Horizon', 'Vertical' or 'Table'. */
export async function showView(page, name) {
  const button = page.getByRole('group', { name: 'Year view' }).getByRole('button', { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Load the sample year and run the analysis (fake LLM); lands on the "Your year" stage. */
export async function loadAndAnalyze(page) {
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
  await expect(page.locator('#yg-legend')).toBeVisible();
}

const mm = (i) => String(i + 1).padStart(2, '0');

/** Answer the next analysis with a year that has 12 long-titled events, all in March. */
export async function stubCrowdedMonth(page) {
  const kinds = ['turning_point', 'high', 'low', 'milestone'];
  const coverage = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${mm(i)}`, items: 4, thin: false }));
  const json = {
    insights: [],
    monthlyEnergy: coverage.map(({ month }) => ({ month, level: 'neutral', reason: 'A normal month.', evidenceIds: [] })),
    events: Array.from({ length: 12 }, (_, i) => ({
      id: `E${i + 1}`,
      date: `2026-03-${mm(i * 2)}`,
      kind: kinds[i % 4],
      title: `Event ${mm(i)}: a very long title that fills all sixty characters`.slice(0, 60),
      evidenceIds: [],
    })),
    links: [],
    coverage,
    stats: [],
    plan: { goals: [], stopDoing: [] },
    evidence: {},
    sessionId: null,
  };
  await page.route('**/api/ai', (route) => route.fulfill({ json }));
}

/** Go to the next wizard stage and wait for its heading to take focus. */
export async function nextStage(page, heading) {
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: heading })).toBeFocused();
}
