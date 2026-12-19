// Records a walkthrough video of the LIVE app.
// Usage: DEMO_EMAIL=... DEMO_PASSWORD=... [DEMO_URL=...] [DEMO_OUT=dir] npm run demo:record
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const { DEMO_EMAIL, DEMO_PASSWORD } = process.env;
const BASE = process.env.DEMO_URL ?? 'https://dmro-demo.onrender.com';
const OUT = path.resolve(process.env.DEMO_OUT ?? 'demo');
if (!DEMO_EMAIL || !DEMO_PASSWORD) {
  console.error('Set DEMO_EMAIL and DEMO_PASSWORD.');
  process.exit(1);
}

const pause = (page, ms = 1500) => page.waitForTimeout(ms);

/** Poll until the deployed site serves the current UI (Render may still be deploying). */
async function waitForSite() {
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/js/state.js`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  throw new Error('Site did not serve /js/state.js within 5 minutes.');
}

await waitForSite();
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ slowMo: 300 });
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: OUT, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
page.setDefaultTimeout(60_000);

// 1. Sign in
await page.goto(BASE);
await pause(page);
await page.getByLabel('Email').fill(DEMO_EMAIL);
await page.getByLabel(/Password/).fill(DEMO_PASSWORD);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(/app\.html/);
await pause(page);

// 2. Load sample year, then analyze with real Claude
await page.getByRole('button', { name: 'Load sample year' }).click();
await page.getByText('private-notes-2026.md').waitFor();
await pause(page, 2500);
await page.getByRole('button', { name: 'Analyze my year' }).click();
const chip = page.getByRole('button', { name: /^S\d+-L\d+$/ }).first();
await chip.waitFor({ timeout: 90_000 });
await pause(page);

// 3. Evidence chip, then the month timeline
await chip.scrollIntoViewIfNeeded();
await chip.click();
await pause(page, 3000);
const months = page.locator('#month-strip button');
await months.first().scrollIntoViewIfNeeded();
for (const i of [0, 2, 8]) {
  await months.nth(i).click();
  await pause(page, 2500);
}

// 4. Ask
await page.getByLabel('Your question').scrollIntoViewIfNeeded();
await page.getByLabel('Your question').fill('Which months drained me most, and why?');
await page.getByRole('button', { name: 'Ask', exact: true }).click();
await page.getByText(/Evidence sufficiency:/).waitFor({ timeout: 90_000 });
await pause(page, 3000);

// 5. Challenge an insight, regenerate the plan
const challengeBtn = page.getByRole('button', { name: 'Challenge' }).first();
await challengeBtn.scrollIntoViewIfNeeded();
await challengeBtn.click();
await page.getByLabel('Your pushback').first().fill('March was partly a planned product launch, not just overload');
await pause(page, 1000);
await page.getByRole('button', { name: 'Submit challenge' }).first().click();
await page.getByText(/Verdict: (upheld|revised|withdrawn)/).waitFor({ timeout: 90_000 });
await pause(page, 3000);
await page.getByRole('button', { name: 'Regenerate plan' }).first().click();
await page.getByRole('heading', { name: /Plan 2027/ }).waitFor();
await pause(page, 4000);

// 6. Mark a source private, generate the story, show what was left out
const sourcesList = page.locator('#sources');
await sourcesList.scrollIntoViewIfNeeded();
await page.locator('#priv-S3').check();
await pause(page, 2500);
await page.getByRole('button', { name: 'Generate story' }).scrollIntoViewIfNeeded();
await page.getByRole('button', { name: 'Generate story' }).click();
await page.locator('#story-title').waitFor({ timeout: 90_000 });
await pause(page, 3000);
await page
  .getByText(/Left out of your story/)
  .first()
  .scrollIntoViewIfNeeded();
await pause(page, 4000);

// 7. Open the share link (logged-out view is the same fragment URL)
await page.getByRole('button', { name: 'Copy share link' }).click();
const link = (await page.locator('#share-url').textContent())?.trim();
if (link) {
  await page.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  await page.locator('article h1, article h2, article h3').first().waitFor();
  await pause(page, 5000);
}

const video = page.video();
await context.close();
const target = path.join(OUT, 'year-in-review-demo.webm');
await video.saveAs(target);
await browser.close();
console.log(`Saved ${target}`);
