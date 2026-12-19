# Year-in-Review Analyst

A GenAI assistant that turns a person's or team's year (journal notes, calendar exports, expense/activity CSVs, project logs, retros) into honest, evidence-backed reflection: patterns, turning points and blind spots, each tied to specific source lines, with a plain admission when evidence is thin. Ask it anything, challenge its conclusions, then turn the findings into a realistic 2027 plan and a shareable story that omits anything you mark private.

**Live:** https://dmro-demo.onrender.com  
**Try it:** Sign up with any email, click **Load sample year**, then **Analyze my year**.

## Requirement -> feature -> file

| Requirement | Feature | Files |
|---|---|---|
| Make sense of whatever the user brings | Upload/paste `.md/.txt/.csv`, sample year, Personal/Team toggle, deterministic parsing into evidence items and monthly stats | `src/ingest.js`, `public/js/app.js`, `public/sample/*` |
| Patterns, turning points, blind spots | Structured `analyze` task via forced tool use, validated with zod | `src/llm/claude.js`, `src/schemas.js`, `src/prompts.js` |
| Every insight tied to evidence | Evidence IDs (e.g. `S1-L12`), invalid IDs dropped, evidence chips reveal the source line | `src/grounding.js`, `public/js/app.js` |
| Admit thin evidence | <2 valid citations forces `low` confidence and "Thin evidence: based on N item(s)"; confidence shown as text | `src/grounding.js` |
| Ask anything | `ask` task with evidence sufficiency (sufficient/partial/thin) | `server.js`, `src/schemas.js` |
| Challenge and reshape conclusions | `challenge` task returns verdict (upheld/revised/withdrawn) and updates the card | `src/prompts.js`, `public/js/app.js` |
| Realistic plan for the year ahead | Plan 2027 (goals linked to insights, quarterly milestones, "realistic because", stop-doing) | `src/schemas.js`, `src/prompts.js` |
| Shareable story that omits private items | Server-side privacy filter plus post-generation leak check; share link `/share.html#<base64url>` works logged out | `src/privacy.js`, `public/share.html`, `public/js/share.js` |

## Architecture
- Node + Express (ESM, no build step); static vanilla frontend in `public/`.
- Supabase email/password auth in the browser; server verifies the bearer token (`src/auth.js`).
- `POST /api/ai` takes a zod discriminated union on `task`: ingest -> (privacy filter for story) -> LLM gateway -> grounding.
- `src/llm/gateway.js` chooses `claude.js` (Anthropic SDK, forced tool use, zod validation, one retry) or `fake.js` (`LLM_MODE=fake`, deterministic fixtures for E2E).
- No database: client state lives in `localStorage`; the story travels in the share-link fragment.

## Security
- Helmet CSP (self + Supabase only, no inline scripts), JSON body limit 1 MB, rate limit on `/api`.
- Every request body validated by zod (max 5 sources, 200 KB each, capped question/pushback).
- Uploaded text is fenced in `<untrusted_user_data>` and the system prompt treats it as data, not instructions.
- AI/user content is rendered via `textContent` only. `ANTHROPIC_API_KEY` is server-only; `.env` is git-ignored.
- Private sources never reach the story model, and story output is leak-checked (ids and text snippets >= 20 chars).

## Run
```bash
npm i
cp .env.example .env   # fill in SUPABASE_URL, SUPABASE_ANON_KEY, ANTHROPIC_API_KEY
npm start              # http://localhost:3000
```
## Test
```bash
npx playwright install chromium
npm run e2e            # starts the server with LLM_MODE=fake on :3100; needs Supabase vars in .env
```
For the E2E sign-up to land on the app, disable "Confirm email" in Supabase Auth settings.

## Deploy on Render
Web Service, build command `npm ci`, start command `npm start`. Environment: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ANTHROPIC_API_KEY`, optional `CLAUDE_MODEL` (default `claude-haiku-5-5`). Add the Render URL to Supabase Auth > URL configuration.
