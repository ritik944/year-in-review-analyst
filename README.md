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
  A --> V[zod request validation]
  V --> C{LRU cache}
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
Helmet CSP (self + Supabase only, no inline script/style), HSTS, `no-referrer`; Supabase bearer-token verification on every AI call; per-IP and per-user rate limits; zod validation with size caps (5 sources, 200 KB each, 1 MB body); prompt-injection fencing; `textContent`-only rendering; API key server-only; config errors never echo values. See `SECURITY.md`.

## Efficiency
- Anthropic **prompt caching** (`cache_control` on the stable system block; the same tools list is sent on every call so the prefix stays identical).
- **Server LRU cache** with TTL, keyed by user + task + payload (`src/cache.js`).
- **gzip compression** (`compression`) and long-lived cache headers for static assets (HTML is `no-cache`).
- **Compact evidence**: one short line per item, text clipped to 300 characters.

## Accessibility
Skip links, landmark structure, labelled form controls, `aria-live` status and `role="alert"` errors, focus moved to the result heading after each task, text (not colour-only) energy/confidence labels, a table alternative for the timeline, visible focus rings. Automated axe-core scans (WCAG 2.2 AA) run in the e2e suite.

## Testing
```bash
npm test                  # unit tests (node:test): ingest, grounding, privacy, cache, schemas, config, HTTP app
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
src/routes/ai.js     POST /api/ai: auth -> validate -> cache -> task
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
| `LLM_MODE` | `fake` for deterministic fixtures |
| `PORT` | default 3000 |

## Run and deploy
```bash
npm ci
cp .env.example .env   # fill in values
npm start              # http://localhost:3000
```
Render: Web Service, build `npm ci`, start `npm start`, set the environment variables above, and add the Render URL under Supabase Auth > URL configuration.

## License
MIT
