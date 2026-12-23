# Year-in-Review Analyst

A GenAI assistant that turns a person's or a team's year (journal notes, calendar exports, expense/activity CSVs, project logs, retros) into honest, evidence-backed reflection: patterns, turning points and blind spots, each tied to specific source lines, with a plain admission when evidence is thin. You can ask it anything, challenge its conclusions, turn the findings into a realistic plan for the next year, and publish a shareable story with everything you marked private filtered out on the server.

**Live demo:** https://dmro-demo.onrender.com - _Create an account, click **Load sample year**, then **Analyze my year**._

## Problem statement -> feature -> file

| Problem statement clause              | Feature                                                                                                                                                                                                                                                       | Where                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Works with any input, incl. calendar  | Upload/paste `.md`, `.txt`, `.csv`, `.ics` (max 5 sources); deterministic parsing into evidence items with stable ids (`S1-L12`) and monthly stats (entries, spend, meeting hours)                                                                            | `src/ingest.js`, `public/js/dates.js`, `public/js/sources.js`, `public/sample/*`  |
| Patterns, turning points, blind spots | `analyze` task returns typed insights (`pattern`, `turning_point`, `blind_spot`, `highlight`) plus a month-by-month energy timeline shown as a yearline in three views (see below)                                                                            | `src/schemas.js`, `src/prompts.js`, `src/llm/claude.js`, `public/js/yearGraph.js` |
| Every claim tied to evidence          | Evidence chips reveal the exact source line; the grounding guard drops any cited id that does not exist                                                                                                                                                       | `src/grounding.js`, `public/js/render/chips.js`                                   |
| Admit when evidence is thin           | Fewer than 2 valid citations forces `low` confidence and "Thin evidence: based on N item(s)"; per-month data coverage flags months with fewer than 3 items                                                                                                    | `src/grounding.js`, `src/ingest.js` (`coverage`)                                  |
| Ask anything                          | `ask` task answers with cited evidence and an `evidenceSufficiency` rating (thin answers are forced to `thin`)                                                                                                                                                | `src/tasks.js`, `src/schemas.js`, `public/js/app.js`                              |
| Challenge and reshape conclusions     | `challenge` returns a verdict (upheld / revised / withdrawn) and rewrites the insight card; free-text context notes are sent with every request; stale plans can be regenerated                                                                               | `src/prompts.js`, `public/js/app.js`                                              |
| Realistic plan                        | `plan` task: goals linked to insight ids, quarterly milestones, a "realistic because" rationale, stop-doing list                                                                                                                                              | `src/schemas.js`, `public/js/render/plan.js`                                      |
| Private-safe shareable story          | Private sources, private insights and single evidence lines are removed on the server before generation; a leak check (ids and 20-char text windows) retries once then redacts; the UI shows "Left out of your story" counts; the share link works logged out | `src/privacy.js`, `src/tasks.js`, `public/js/privacy.js`, `public/share.html`     |
| Personal or team                      | Review-type toggle switches the system prompt framing                                                                                                                                                                                                         | `src/prompts.js`, `public/app.html`                                               |

## What you can add

- **Files or pasted text**: `.md`, `.txt`, `.csv`, `.ics`, up to 1 MB each, at most 5 sources. The first 200,000 characters of a source are kept; the source says how much was left out.
- **Dates**: `2026-03-12` anywhere in a line. `12 March 2026`, `Mar 12, 2026` and `12/03/2026` only at the start of a line or heading, and month headings such as `March 2026`. If day and month could be either way round, the app asks. A CSV date column is read the same way, with the order taken from the whole column.
- **Long entries** are read as up to 5 parts of about 300 characters. CSV rows and calendar titles are cut at 300 characters. The app says which sources were shortened and offers to organize the text ones.
- **Amounts** in a CSV may carry a currency sign or code, thousands separators (`$1,200.50`, `1,20,000`) and a minus sign or brackets for refunds. A decimal comma (`12,50`) is used only when the column shows that it is one. A cell that cannot be read is left out of the total, and the chart says how many were. CSV rows with a line break inside quotes are not supported.
- **WhatsApp chat export** (`.txt`): one entry per day, system messages removed, marked private however it is added (tile, drop, browse or paste).
- **Google Calendar** (optional, off by default): sign in with Google and import one year of the primary calendar, read-only. Birthdays and working locations are left out. Without it, upload an `.ics` export. Design notes: [docs/connectors.md](docs/connectors.md).

## Organizing undated text

A source with little or no dating gets a **Needs organizing** badge. **Organize** (or **Analyze my year**) sends its text to Claude (`POST /api/organize`, same sign-in, limits and validation as `/api/ai`). Claude returns only line ranges, titles and dates; the code rebuilds the text from your original lines. You check the dates, edit or leave out sections, and then use the result. A date is labelled as found in the text only when the month and day are quoted and the year appears in the file; anything else is marked as a guess. **Undo** restores the original until the page is reloaded. You can also **Analyze without organizing**.

## Charts, progress and theme

- "Your year" has three charts: daily activity, meeting hours beside energy, and spend by category. Each has a text summary and a table view. The numbers are computed in code. Activity needs full dates, meeting hours need timed `.ics` events, spend needs a `.csv` with date, amount and category columns. Refunds reduce their category. A currency is shown when the cells or the column header name one; if there is more than one, the chart says that they are added up without conversion.
- Analysis and organizing show their real steps with elapsed seconds.
- Removing a source offers **Undo** until the page is reloaded.
- If the sources change after an analysis, every result screen says so and offers **Analyze again**. A source id is never given to another text, so an old citation cannot point at a new line.
- A System / Light / Dark switch. It needs Chrome 123, Firefox 120 or Safari 17.5 or later; older browsers stay light and do not show the switch.

## Saved year (optional, off by default)

With `VAULT_ENABLED=true`, a signed-in user can save the whole year, private text included, encrypted in the browser. A random AES-256-GCM key is wrapped by a passphrase (PBKDF2-SHA-256, 600,000 rounds) and by a one-time recovery code. **If both are lost, the data cannot be recovered.** See `public/privacy.html`, linked from the app.

## Sign-in

Email and password through Supabase Auth, plus Google when `GOOGLE_ENABLED=true`. The browser uses the PKCE flow, so a redirect carries a one-time code instead of tokens and the session stays in `sessionStorage`. The catch: an email confirmation link opened in another tab confirms the address but cannot sign that tab in; sign in with the password.

## Architecture

```mermaid
flowchart LR
  B[Browser: vanilla JS + Supabase auth] -->|Bearer token + JSON| A[Express /api/ai and /api/organize]
  A --> AU[token check + 60 s verified-token cache]
  AU --> V[zod request validation]
  V --> S[sources or sessionId -> parsed items]
  S --> C{LRU cache}
  C -->|miss| T[runTask]
  T --> I[ingest: parse + stats]
  I --> P[privacy filter - story only]
  P --> G[LLM gateway]
  G -->|real| CL[Claude: forced tool use + zod]
  G -->|LLM_MODE=fake| F[deterministic fixtures]
  CL --> GR[grounding guard]
  F --> GR
  GR --> LK[leak check - story only]
  LK --> B
```

## The yearline

The "Your year" stage draws the year as a wave that rises in energized months and dips in drained ones. Months without an energy rating are dashed and never given a level, and thin months say so.

- **Horizon** (pages about 1180 px wide or more): one wave across the page with event labels on two rows above and below it. A month with more events than fit shows "+N more".
- **Vertical**: a month at each bend, a sticky month jump bar and a sticky detail panel (inline on narrow screens). Narrow pages use this in place of Horizon.
- **Table**: every month and event with the reason, entry count and coverage.

All three share one selection (an event, a month or a lineage path), and the chosen view is kept for the tab. Direct causes and effects of the selected event are labelled "Led to this" and "Came from this". The geometry is in `public/js/wave.js` (no DOM, unit-tested).

## AI pipeline

1. **Deterministic parse and stats** (`src/ingest.js`): sources become evidence items and per-month statistics in code, not by the model.
2. **Claude structured output** (`src/llm/claude.js`): each task forces a tool call (`submit_<task>`) whose input schema is derived from zod; output is validated with zod and retried once if invalid. Uploaded text is fenced in `<untrusted_user_data>` and the system prompt treats it as data.
3. **Grounding guard** (`src/grounding.js`): invalid evidence ids and plan links are dropped; thin evidence is downgraded and labelled.
4. **Privacy filter** (`src/privacy.js`): for the story, private data never reaches the model, and output is leak-checked and redacted as a last resort.

## Security

- **Headers** (`src/middleware/security.js`): Helmet CSP with `default-src 'self'` (+ Supabase for `connect-src`), no inline script or style, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'` and, in production, `upgrade-insecure-requests`; HSTS; `Referrer-Policy: no-referrer`; `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`; a `Permissions-Policy` that denies camera, microphone, geolocation, payment, USB, Bluetooth, serial, MIDI and motion sensors.
- **Auth** (`src/middleware/auth.js`): every AI call needs a Supabase `Bearer` JWT. Other schemes, malformed tokens and tokens over 4 KB get 401 before any network call.
- **Sessions are per user**: a `sessionId` only works for the account that created it; anyone else gets `409 SESSION_EXPIRED`. Story privacy is enforced on the server from the stored private flags (or the flags the request sends).
- **Input limits**: per-IP and per-user rate limits; zod validation with size caps (5 sources, 200 KB each, 1 MB body).
- **Browser data at rest** (`public/js/state.js`, `public/js/persist.js`): app state and the Supabase session live in `sessionStorage` (they end with the tab). The only thing kept in `localStorage` is the theme choice. The text of private sources and private evidence lines is kept in memory only. Saved state carries the owner's user id and is discarded if another account signs in. Sign-out wipes all of the app's browser storage except the theme choice.
- **Fail-safe config** (`src/config.js`): the server refuses to boot with `LLM_MODE=fake` when `NODE_ENV=production`. Config errors name variables, never values; the Anthropic key is server-only.
- Prompt-injection fencing; model output is schema-validated and rendered with `textContent` only. See `SECURITY.md`.

## Efficiency

- Anthropic **prompt caching** (`cache_control` on the stable system block; the same tools list is sent on every call so the prefix stays identical).
- **Analysis sessions** (`src/sessions.js`): `analyze` stores the parsed items and per-source private flags for 30 minutes (up to 100 sessions, 256 K characters each) and returns a `sessionId`. Ask, challenge, plan and story then send that 64-character id instead of re-uploading every source (in the sample year, about 1.5 KB per follow-up instead of about 10 KB). If the session is gone, `public/js/api.js` retries once with the full sources.
- **Response LRU cache** (`src/cache.js`, `src/routes/ai.js`), keyed by user + task + resolved content + private flags, so a follow-up sent with `sources` and the same one sent with a `sessionId` share an answer.
- **Parse cache** (`src/ingest.js`): `ingestSource` is memoized by sha256(id, name, text) (LRU of 50), so a source is parsed once.
- **Verified-token cache** (`src/middleware/auth.js`): successful Supabase verifications are cached under sha256(token) for min(60 s, token expiry). Failures are never cached. This saves a Supabase round-trip on most calls.
- **Immutable versioned assets** (`src/assets.js`): `public/` is also served under `/v/<build>/` (build = short git commit on Render, else version + boot time) with `Cache-Control: public, max-age=31536000, immutable`. The HTML pages are rendered once at boot with every local script/style reference rewritten to that prefix and are served `no-cache`, so a deploy changes every asset URL and a returning browser never mixes old and new modules. Unversioned paths still work and revalidate.
- **Smooth yearline** (`public/js/yearGraph.js`, `public/js/timing.js`): passive scroll and resize listeners with work throttled to one animation frame, a debounced ResizeObserver that reacts to width changes only, layout reads batched before DOM writes, and observer and listeners disconnected whenever the stage is not shown.
- **gzip compression** (`compression`) and **compact evidence**: one short line per item, text clipped to 300 characters.

## Accessibility

Skip links, landmark structure, labelled form controls, `aria-live` status and `role="alert"` errors, focus moved to the result heading after each task, text (not colour-only) energy/confidence labels, a table view of the yearline, visible focus rings, targets of at least 24 px, and no scroll reveal under reduced motion. Automated axe-core scans (WCAG 2.2 AA) run in the e2e suite.

## Testing

```bash
npm test                  # unit tests (node:test): ingest, grounding, privacy, cache, schemas, config, auth, headers,
                          #   sessions, versioned assets, HTTP app + /api/ai, client storage, API retry, scheduling helpers,
                          #   yearline geometry and month model, dates, amounts, removed sources, organizing, charts,
                          #   connectors, vault
npm run test:coverage     # same, with coverage
npm run lint && npm run typecheck   # ESLint + tsc (checkJs)
npm run check             # lint + typecheck + unit tests
npx playwright install chromium
npm run e2e               # Playwright journey + axe accessibility + keyboard tests (fake LLM and fake sign-in, port 3100)
```

E2E needs no secrets: `tests/e2e/server.js` runs the app with the fake LLM and `tests/e2e/fakeSupabase.js` stands in for Supabase, so no accounts are created. `E2E_LIVE=1` runs the same tests against the Supabase project in `.env`; that creates real users and needs "Confirm email" disabled. CI (`.github/workflows/ci.yml`) runs lint, typecheck and unit tests always, and e2e when the Supabase secrets are configured.

## Project structure

```
server.js            boot: env -> config -> app
src/app.js           Express factory (headers, compression, static, /api)
src/routes/ai.js     POST /api/ai: auth -> validate -> session -> cache -> task
src/routes/organize.js  POST /api/organize      src/organize.js  line ranges -> dated text
src/charts.js        chart numbers, computed in code      src/amounts.js  amounts and currencies in a CSV column
src/sessions.js      per-user analysis sessions (parsed items + private flags)
src/assets.js        versioned immutable static assets + HTML rewritten at boot
src/tasks.js         ingest -> privacy -> LLM -> grounding
src/ingest.js        parsers (md/txt, csv, ics), stats, coverage
src/grounding.js     evidence guard      src/privacy.js  story filter + leak check
src/llm/             claude.js (real), fake.js (fixtures), gateway.js
src/middleware/      auth, rateLimit, security
public/              vanilla JS UI (js/, js/render/), samples, styles
public/js/           yearGraph.js (yearline controller), wave.js + yearModel.js (pure), render/ (views, detail panel)
public/js/results.js what a result rests on, and whether it is still there (shared with the server)
public/js/dates.js, csv.js  dates in text and CSV columns (shared with the server)
public/js/connectors/  Google Calendar, WhatsApp     public/js/vault*.js  saved year
public/privacy.html  what happens to your data
public/fonts/        self-hosted fonts and their licences
supabase/            vaults table migration and row-level security check
tests/unit, tests/e2e
```

## Fonts

[Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (headings) and [Instrument Sans](https://github.com/Instrument/instrument-sans) (body), both under the SIL Open Font License 1.1; see `public/fonts/*-OFL.txt`.

## Environment variables

| Variable                            | Purpose                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Supabase project (public values)                                                        |
| `ANTHROPIC_API_KEY`                 | Claude key, server only (not needed with `LLM_MODE=fake`)                               |
| `CLAUDE_MODEL`                      | default `claude-haiku-5-5`                                                              |
| `LLM_MODE`                          | `fake` for deterministic fixtures (refused when `NODE_ENV=production`)                  |
| `NODE_ENV`                          | set to `production` on the host (enables `upgrade-insecure-requests`, blocks fake mode) |
| `RENDER_GIT_COMMIT`                 | set by Render; its short hash names the versioned asset prefix                          |
| `PORT`                              | default 3000                                                                            |
| `GOOGLE_ENABLED`                    | `true` shows Google sign-in and Calendar connect. Default off                           |
| `VAULT_ENABLED`                     | `true` shows "Saved year". Default off                                                  |

## Run and deploy

```bash
npm ci
cp .env.example .env   # fill in values
npm start              # http://localhost:3000
```

Render: Web Service, build `npm ci`, start `npm start`, set the environment variables above, **including `NODE_ENV=production`** (and no `LLM_MODE`), and add the Render URL under Supabase Auth > URL configuration.

## Owner setup

Both features are off until you do this. With both flags off the app deploys as before and needs none of it.

**Confirm email (do this first, before Google)**

1. Supabase > Authentication > Providers > Email: turn **Confirm email** on and check that the emails arrive. With it off, someone can register another person's address and then share the account when that person signs in with Google. Accounts made while it was off are already marked confirmed, so review them. `E2E_LIVE=1` needs it off, so use a separate Supabase project for live tests.
2. Supabase > URL Configuration: set Site URL to your site, and add the redirect URLs `https://<your-site>/app.html` and `http://localhost:3000/app.html`.

**Google sign-in and Calendar**

3. Google Cloud: create a project and enable the Google Calendar API.
4. Google Auth Platform: Branding (app name, support email, privacy policy URL `https://<your-site>/privacy.html`); Audience "External" with your test users; Data access: `openid`, `email`, `profile` and `https://www.googleapis.com/auth/calendar.events.readonly`.
5. Clients > OAuth client ID > Web application. Authorized JavaScript origins: your site and `http://localhost:3000`. Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
6. Supabase > Providers > Google: enable it and paste the client ID and secret.
7. Supabase > Authentication settings: enable manual identity linking (email accounts need it to connect a calendar).

**Saved year**

8. Run `supabase/migrations/001_vaults.sql` once in the Supabase SQL editor.
9. Run `supabase/tests/vaults_rls.sql`. It must end with "vaults RLS checks passed"; it rolls itself back.

**Switch on**

10. Set `GOOGLE_ENABLED=true` and `VAULT_ENABLED=true` (each on its own, when ready) and redeploy.
11. On the real site: sign in with a Google test user; connect a calendar from an email account; save a year, sign out, sign in and unlock it.
12. Enable private vulnerability reporting on the GitHub repository, so the contact link in the privacy page works.

Until Google verifies the app, calendar access is limited to the listed test users.

## License

MIT
