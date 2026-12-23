/* global document, window */
// What must hold after an analysis when the sources, or what is private, change; and what the first stage says about them.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signUp, showView } from './helpers.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const JOURNAL =
  '## 2026-03-02\nBack-to-back meetings, tired\n## 2026-04-02\nProud: we shipped the big launch\n## 2026-06-01\nMy role changed to lead';
const SECRET = 'Zebra clinic visit, exhausted after a late night';
const PRIVATE = `## 2026-05-02\n${SECRET}\n## 2026-05-03\nZebra again, drained`;

const upload = (page, name, text) => page.locator('#file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const chip = (page, name) => page.locator('.source-chip', { hasText: name });
const stage = (page, name) => page.getByRole('navigation', { name: 'Stages' }).getByRole('button', { name }).click();
const stored = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));
const staleNote = (page) => page.locator('#stale-note');
const analyzed = (page) => expect(page.getByRole('heading', { level: 2, name: 'Your year, month by month' })).toBeFocused();
const analyze = async (page) => {
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await analyzed(page);
};
const twoSources = async (page) => {
  await signUp(page);
  await upload(page, 'journal.md', JOURNAL);
  await upload(page, 'health.md', PRIVATE);
  await page.getByRole('button', { name: 'Keep health.md private' }).click();
};
const RESULT_STAGES = [/Your year/, /Insights/, /Ask/, /Plan/, /story/i];

test('removing a private source after the analysis keeps it out of storage and the story, and every result screen says so', async ({
  page,
}) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await twoSources(page);
  await analyze(page);
  await stage(page, /Ask/);
  await page.locator('#suggestions button').first().click();
  await expect(page.locator('.bubble-ai')).toHaveCount(1);
  for (const name of RESULT_STAGES) {
    await stage(page, name);
    await expect(staleNote(page)).toBeEmpty();
  }

  await stage(page, /Bring your year/);
  await page.getByRole('button', { name: 'Remove health.md' }).click();
  await expect(staleNote(page)).toBeHidden(); // the first stage has the Analyze button itself
  for (const name of RESULT_STAGES) {
    await stage(page, name);
    await expect(staleNote(page)).toContainText('Your sources changed. Analyze again');
  }
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  // The line still shows its own text, and cannot be made public any more.
  await stage(page, /Insights/);
  const card = page.locator('article.insight', { hasText: 'Meeting overload' });
  await card.getByText('Why?').click();
  await card.getByRole('button', { name: /^S2-/ }).first().click();
  await expect(card).toContainText('Zebra');
  await expect(card).toContainText('The line counts as private.');
  await expect(card.getByLabel('Keep this line private')).toHaveCount(0);

  await stage(page, /story/i);
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.locator('#story-title')).toBeVisible();
  await expect(page.locator('#story-out')).not.toContainText('Meeting overload');

  expect(await stored(page)).not.toContain('Zebra');
  await page.reload();
  await expect(staleNote(page)).toContainText('Your sources changed.');
  await stage(page, /Insights/);
  await expect(card).toHaveCount(0);

  // A new file gets an id of its own, and analyzing again clears the note.
  await stage(page, /Bring your year/);
  await upload(page, 'work.md', '## 2026-07-01\nA tiring week of meetings');
  await stage(page, /Your year/);
  await staleNote(page).getByRole('button', { name: 'Analyze again' }).click();
  await analyzed(page);
  await expect(staleNote(page)).toBeEmpty();
  const ids = await page.evaluate(() =>
    JSON.parse(Object.entries(sessionStorage).find(([k]) => k.startsWith('yir-state'))[1]).sources.map((s) => s.id),
  );
  expect(ids).toEqual(['S1', 'S3']);
  expect(errors).toEqual([]);
});

test('Undo after the analysis makes the results current again', async ({ page }) => {
  await twoSources(page);
  await analyze(page);
  await stage(page, /Bring your year/);
  await page.getByRole('button', { name: 'Remove journal.md' }).click();
  await page.locator('#undo-source').getByRole('button', { name: 'Undo' }).click();
  await stage(page, /Your year/);
  await expect(staleNote(page)).toBeEmpty();
});

test('a private source removed while Claude is working is not in the server session a story then uses', async ({ page }) => {
  await twoSources(page);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const sent = [];
  await page.route('**/api/ai', async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    if (body.task === 'analyze') await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await expect.poll(() => sent.length).toBe(1);
  await page.getByRole('button', { name: 'Remove health.md' }).click();
  release();
  await analyzed(page);
  await expect(staleNote(page)).toContainText('Your sources changed.');
  await stage(page, /story/i);
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(page.locator('#story-title')).toBeVisible();
  expect(sent[1].sessionId).toBeUndefined();
  expect(sent[1].sources.map((s) => s.name)).toEqual(['journal.md']);
  expect(await stored(page)).not.toContain('Zebra');
});

test('organizing after the analysis never puts another line under an old evidence id', async ({ page }) => {
  await signUp(page);
  await upload(page, 'notes.txt', 'We had back-to-back meetings on 12 March 2026\n\nAnother meeting, exhausted, on 14 April 2026');
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  await page.getByRole('button', { name: 'Analyze without organizing' }).click();
  await analyzed(page);
  await stage(page, /Bring your year/);
  await chip(page, 'notes.txt').getByRole('button', { name: 'Organize notes.txt' }).click();
  await expect(page.locator('#organize-panel')).toContainText('You can undo this until you reload the page.');
  await page.locator('#organize-panel').getByRole('button', { name: 'Use this', exact: true }).click();
  await expect(chip(page, 'notes.txt')).toContainText('Possible until you reload the page.');

  await stage(page, /Ask/);
  await expect(staleNote(page)).toContainText('Your sources changed.');
  await page.locator('#suggestions button').first().click();
  await expect(page.locator('.bubble-ai .chip').first()).toHaveText(/^S2-/); // the organized text has an id of its own
  await stage(page, /Insights/);
  const card = page.locator('article.insight', { hasText: 'Meeting overload' });
  await card.getByText('Why?').click();
  await card.getByRole('button', { name: /^S1-/ }).first().click();
  await expect(card.locator('.evidence-line')).toContainText('We had back-to-back meetings on 12 March 2026');

  // Undo brings the text back under its first id: the results are current again.
  await stage(page, /Bring your year/);
  await chip(page, 'notes.txt')
    .getByRole('button', { name: /^Undo changes/ })
    .click();
  await stage(page, /Your year/);
  await expect(staleNote(page)).toBeEmpty();
});

test('a story written before something was made private cannot be shared as it is', async ({ page }) => {
  await signUp(page);
  await upload(page, 'journal.md', JOURNAL);
  await analyze(page);
  await stage(page, /story/i);
  await page.getByRole('button', { name: 'Generate story' }).click();
  const copy = page.getByRole('button', { name: 'Copy share link' });
  await copy.click();
  const url = await page.locator('#share-url').textContent();
  const story = JSON.parse(Buffer.from(url.split('#')[1], 'base64url').toString('utf8'));
  expect(Object.keys(story)).toEqual(['title', 'sections']); // nothing else travels in the link

  await stage(page, /Insights/);
  await page.locator('article.insight').first().getByLabel('Private', { exact: true }).check();
  await stage(page, /story/i);
  await expect(page.locator('#story-stale')).toBeVisible();
  await expect(copy).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download Markdown' })).toBeDisabled();
  await expect(page.locator('#share-url')).toBeEmpty();
  await page.getByRole('button', { name: 'Generate story' }).click();
  await expect(copy).toBeEnabled();
  await expect(page.locator('#story-stale')).toBeHidden();
});

test('an expense file: the date order is asked, and unread or mixed amounts are named', async ({ page }) => {
  await signUp(page);
  const rows = ['date,amount,category', '03/04/2026,"$1,200",Rent', '05/04/2026,€300,Food', '06/04/2026,twelve,Food'];
  await upload(page, 'spend.csv', rows.join('\n'));
  await page.getByRole('button', { name: 'Analyze my year' }).click();
  const panel = page.locator('#organize-panel');
  await expect(panel).toContainText('Dates like 03/04/2026 can be read two ways.');
  await panel.getByRole('button', { name: 'Day first (3 Apr 2026)' }).click();
  await analyzed(page);
  const charts = page.locator('#charts');
  await expect(charts).toContainText('This mixes currencies: $1,200 and €300 are added up as plain numbers, not converted.');
  await expect(charts).toContainText('1 amount could not be read and is not included.');
  await expect(charts).toContainText('Largest category: Rent (1,200)');
  await expect(page.locator('#stats')).toContainText('in mixed currencies');

  await stage(page, /Bring your year/);
  await page.getByRole('button', { name: 'Remove spend.csv' }).click();
  await upload(page, 'spend.csv', 'date,amount\n2026-04-03,twelve');
  await analyze(page);
  await expect(charts).toContainText('Your .csv was read, but no amount could be used. 1 amount could not be read and is not included.');
});

test('a source that is too long says how much was left out, also after a reload', async ({ page }) => {
  await signUp(page);
  await upload(page, 'long.md', `## 2026-03-01\n${'A line of a long journal.\n'.repeat(8000)}`);
  const note = 'This source is longer than 200,000 characters, so its last 8,035 were left out.';
  await expect(chip(page, 'long.md')).toContainText(note);
  await page.reload();
  await expect(chip(page, 'long.md')).toContainText(note);
});

test('chats start private however they arrive', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('#connectors')).toContainText('a chat is marked private when you add it');
  const isPrivate = (name) => expect(page.getByRole('button', { name: `Keep ${name} private` })).toHaveAttribute('aria-pressed', 'true');
  const chat = '13/03/2026, 09:05 - Ana: hi\n13/03/2026, 09:06 - Ben: yo';

  // From the tile: also when the export is in a form the app does not recognise.
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose chat .txt' }).click();
  await (await picker).setFiles({ name: 'odd.txt', mimeType: 'text/plain', buffer: Buffer.from('Ana, vendredi: salut') });
  await isPrivate('odd.txt');

  // Dropped.
  const data = await page.evaluateHandle((text) => {
    const transfer = new window.DataTransfer();
    transfer.items.add(new window.File([text], 'dropped.txt', { type: 'text/plain' }));
    return transfer;
  }, chat);
  await page.locator('#dropzone').dispatchEvent('drop', { dataTransfer: data });
  await isPrivate('dropped.txt');

  // Pasted, starting in the middle of a message.
  await page.getByText('Paste text', { exact: true }).click();
  await page.locator('#paste-text').fill(`the end of a message\n${chat}`);
  await page.getByRole('button', { name: 'Add pasted source' }).click();
  await isPrivate('pasted-notes.md');

  // An ordinary file chosen next is not private.
  const next = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Browse files' }).click();
  await (await next).setFiles({ name: 'plain.md', mimeType: 'text/plain', buffer: Buffer.from('## 2026-01-01\nhello') });
  await expect(page.getByRole('button', { name: 'Keep plain.md private' })).toHaveAttribute('aria-pressed', 'false');
});

test('sign-up says to open the email only when no session came back; a broken share link promises nothing', async ({ page }) => {
  await page.route('**/vendor/supabase.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session: null } }),
        signUp: async () => ({ data: { user: {}, session: null }, error: null }),
      } }) };`,
    }),
  );
  await page.goto('/');
  await expect(page.locator('body')).not.toContainText(/confirmation/i);
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel(/Password/).fill('Sup3r-secret-pw!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('#auth-status')).toContainText('Open the link in the email we sent you');

  await page.goto('/share.html#broken');
  await expect(page.getByRole('heading', { name: 'Shared story unavailable' })).toBeVisible();
  await expect(page.getByText('Private items were removed')).toHaveCount(0);
});

test('without light-dark() the page keeps readable light colours and hides the theme switch', async ({ page }) => {
  // An older browser, imitated: the support check fails and light-dark() values are not understood.
  await page.route(/\.css$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replaceAll('light-dark(', 'unknown-function(') });
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await signUp(page);
  await expect(page.locator('#theme')).toBeHidden();
  const colours = await page.evaluate(() => {
    const { color, backgroundColor } = window.getComputedStyle(document.body);
    return [color, backgroundColor];
  });
  expect(colours).toEqual(['rgb(9, 9, 11)', 'rgb(255, 255, 255)']);
  await page.getByRole('button', { name: 'Load sample year' }).click();
  await analyze(page);
  await showView(page, 'Vertical');
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});
