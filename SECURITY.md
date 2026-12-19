# Security

## Reporting
Please report vulnerabilities privately by opening a GitHub security advisory on this repository (or contacting the owner, ritikjain944). Do not file public issues for security problems.

## Design notes
- Secrets (`ANTHROPIC_API_KEY`) are server-only and loaded from the environment; `.env` is git-ignored. Config errors name variables, never values.
- Every `/api` request requires a verified Supabase bearer token, is rate limited (per IP and per user) and is validated with zod (size caps on sources, text, questions and notes).
- Strict CSP (no inline script or style), HSTS, `no-referrer`, `nosniff`; request bodies are capped at 1 MB.
- User text is fenced as untrusted data in prompts; model output is schema-validated and rendered with `textContent` only.
- Private sources and lines are removed server-side before the story is generated, and the story is leak-checked.
