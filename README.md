# Year-in-Review Analyst

A GenAI assistant that turns a person's or a team's year (journal notes, calendar exports, expense/activity CSVs, project logs, retros) into honest, evidence-backed reflection: patterns, turning points and blind spots, each tied to specific source lines, with a plain admission when evidence is thin. You can ask it anything, challenge its conclusions, turn the findings into a realistic 2027 plan, and publish a shareable story that provably omits anything you marked private.

**Live demo:** https://dmro-demo.onrender.com - *Sign up with any email, click **Load sample year**, then **Analyze my year**.*

## Problem statement -> feature -> file

| Problem statement clause | Feature | Where |
|---|---|---|
| Works with any input, incl. calendar | Upload/paste `.md`, `.txt`, `.csv`, `.ics` (max 5 sources); deterministic parsing into evidence items with stable ids (`S1-L12`) and monthly stats (entries, spend, meeting hours) | `src/ingest.js`, `public/js/sources.js`, `public/sample/*` |
| Patterns, turning points, blind spots | `analyze` task returns typed insights (`pattern`, `turning_point`, `blind_spot`, `highlight`) plus a month-by-month energy timeline | `src/schemas.js`, `src/prompts.js`, `src/llm/claude.js`, `public/js/render/timeline.js` |
| Every claim tied to evidence | Evidence chips reveal the exact source line; the grounding guard drops any cited id that does not exist | `src/grounding.js`, `public/js/render/chips.js` |
| Admit when evidence is thin | Fewer than 2 valid citations forces `low` confidence and "Thin evidence: based on N item(s)"; per-month data coverage flags months with fewer than 3 items | `src/grounding.js`, `src/ingest.js` (`coverage`) |
| Ask anything | `ask` task answers with cited evidence and an `evidenceSufficiency` rating (thin answers are forced to `thin`) | `src/tasks.js`, `src/schemas.js`, `public/js/app.js` |
| Challenge and reshape conclusions | `challenge` returns a verdict (upheld / revised / withdrawn) and rewrites the insight card; free-text context notes are sent with every request; stale plans can be regenerated | `src/prompts.js`, `public/js/app.js` |
| Realistic plan | `plan` task: goals linked to insight ids, quarterly milestones, a "realistic because" rationale, stop-doing list | `src/schemas.js`, `public/js/render/plan.js` |
| Private-safe shareable story | Private sources, private insights and single evidence lines are removed on the server before generation; a leak check (ids and 20-char text windows) retries once then redacts; the UI shows "Left out of your story" counts; the share link works logged out | `src/privacy.js`, `src/tasks.js`, `public/js/privacy.js`, `public/share.html` |
| Personal or team | Review-type toggle switches the system prompt framing | `src/prompts.js`, `public/app.html` |

## Architecture

```mermaid
flowchart LR
  B[Browser: vanilla JS + Supabase auth] -->|Bearer token + JSON| A[Express /api/ai]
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
- **Browser data at rest** (`public/js/state.js`, `public/js/persist.js`): app state and the Supabase session live in `sessionStorage` (they end with the tab, never in `localStorage`). The text of private sources and private evidence lines is kept in memory only. Saved state carries the owner's user id and is discarded if another account signs in. Sign-out wipes all of the app's browser storage.
- **Fail-safe config** (`src/config.js`): the server refuses to boot with `LLM_MODE=fake` when `NODE_ENV=production`. Config errors name variables, never values; the Anthropic key is server-only.
- Prompt-injection fencing; model output is schema-validated and rendered with `textContent` only. See `SECURITY.md`.

## Efficiency
- Anthropic **prompt caching** (`cache_control` on the stable system block; the same tools list is sent on every call so the prefix stays identical).
- **Analysis sessions** (`src/sessions.js`): `analyze` stores the parsed items and per-source private flags for 30 minutes (up to 100 sessions, 256 K characters each) and returns a `sessionId`. Ask, challenge, plan and story then send that 64-character id instead of re-uploading every source (in the sample year, about 1.5 KB per follow-up instead of about 10 KB). If the session is gone, `public/js/api.js` retries once with the full sources.
- **Response LRU cache** (`src/cache.js`, `src/routes/ai.js`), keyed by user + task + resolved content + private flags, so a follow-up sent with `sources` and the same one sent with a `sessionId` share an answer.
- **Parse cache** (`src/ingest.js`): `ingestSource` is memoized by sha256(id, name, text) (LRU of 50), so a source is parsed once.
- **Verified-token cache** (`src/middleware/auth.js`): successful Supabase verifications are cached under sha256(token) for min(60 s, token expiry). Failures are never cached. This saves a Supabase round-trip on most calls.
- **Immutable versioned assets** (`src/assets.js`): `public/` is also served under `/v/<build>/` (build = short git commit on Render, else version + boot time) with `Cache-Control: public, max-age=31536000, immutable`. The HTML pages are rendered once at boot with every local script/style reference rewritten to that prefix and are served `no-cache`, so a deploy changes every asset URL and a returning browser never mixes old and new modules. Unversioned paths still work and revalidate.
- **Smooth year graph** (`public/js/yearGraph.js`, `public/js/timing.js`): a passive scroll listener with work throttled to one animation frame, a debounced ResizeObserver, all layout reads batched before DOM writes, and observers and listeners disconnected whenever the graph's stage is not shown.
- **gzip compression** (`compression`) and **compact evidence**: one short line per item, text clipped to 300 characters.

## Accessibility
Skip links, landmark structure, labelled form controls, `aria-live` status and `role="alert"` errors, focus moved to the result heading after each task, text (not colour-only) energy/confidence labels, a table alternative for the timeline, visible focus rings. Automated axe-core scans (WCAG 2.2 AA) run in the e2e suite.

## Testing
```bash
npm test                  # unit tests (node:test): ingest, grounding, privacy, cache, schemas, config, auth, headers,
                          #   sessions, versioned assets, HTTP app + /api/ai, client storage, API retry and scheduling helpers
npm run test:coverage     # same, with coverage
npm run lint && npm run typecheck   # ESLint + tsc (checkJs)
npm run check             # lint + typecheck + unit tests
npx playwright install chromium
npm run e2e               # Playwright journey + axe accessibility + keyboard tests (LLM_MODE=fake, port 3100)
```
E2E needs `SUPABASE_URL` and `SUPABASE_ANON_KEY` (in `.env`), and "Confirm email" disabled in Supabase Auth so sign-up lands in the app. CI (`.github/workflows/ci.yml`) runs lint, typecheck and unit tests always, and e2e when the Supabase secrets are configured.

## Project structure
```
server.js            boot: env -> config -> app
src/app.js           Express factory (headers, compression, static, /api)
src/routes/ai.js     POST /api/ai: auth -> validate -> session -> cache -> task
src/sessions.js      per-user analysis sessions (parsed items + private flags)
src/assets.js        versioned immutable static assets + HTML rewritten at boot
src/tasks.js         ingest -> privacy -> LLM -> grounding
src/ingest.js        parsers (md/txt, csv, ics), stats, coverage
src/grounding.js     evidence guard      src/privacy.js  story filter + leak check
src/llm/             claude.js (real), fake.js (fixtures), gateway.js
src/middleware/      auth, rateLimit, security
public/              vanilla JS UI (js/, js/render/), samples, styles
tests/unit, tests/e2e
```

## Environment variables
| Variable | Purpose |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Supabase project (public values) |
| `ANTHROPIC_API_KEY` | Claude key, server only (not needed with `LLM_MODE=fake`) |
| `CLAUDE_MODEL` | default `claude-haiku-5-5` |
| `LLM_MODE` | `fake` for deterministic fixtures (refused when `NODE_ENV=production`) |
| `NODE_ENV` | set to `production` on the host (enables `upgrade-insecure-requests`, blocks fake mode) |
| `RENDER_GIT_COMMIT` | set by Render; its short hash names the versioned asset prefix |
| `PORT` | default 3000 |

## Run and deploy
```bash
npm ci
cp .env.example .env   # fill in values
npm start              # http://localhost:3000
```
Render: Web Service, build `npm ci`, start `npm start`, set the environment variables above, **including `NODE_ENV=production`** (and no `LLM_MODE`), and add the Render URL under Supabase Auth > URL configuration.

## License
MIT
