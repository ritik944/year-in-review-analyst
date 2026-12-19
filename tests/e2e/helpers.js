import { expect } from '@playwright/test';

/** Sign up with a random email and wait for the app page. */
export async function signUp(page) {
  const email = `yira.e2e.${Date.now()}.${Math.floor(Math.random() * 1e4)}@${process.env.E2E_EMAIL_DOMAIN ?? 'gmail.com'}`;
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/app\.html/, { timeout: 20_000 });
}

/** Chart event markers are buttons named "<Kind>, <date>: <title>". */
export const eventMarkers = (page) => page.getByRole('button', { name: /^(Turning point|High|Low|Milestone), \d{4}-\d{2}-\d{2}: / });

/** Load the sample year and run the analysis (fake LLM); lands on the "See your year" stage. */
export async function loadAndAnalyze(page) {
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await expect(page.getByText('private-notes-2026.md')).toBeVisible();
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'See your year' })).toBeFocused();
  await expect(eventMarkers(page).first()).toBeVisible();
}

/** Go to the next wizard stage and wait for its heading to take focus. */
export async function nextStage(page, heading) {
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: heading })).toBeFocused();
}
