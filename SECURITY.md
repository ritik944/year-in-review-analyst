# Security

## Reporting
Please report vulnerabilities privately by opening a GitHub security advisory on this repository (or contacting the owner, ritikjain944). Do not file public issues for security problems.

## Design notes
- Secrets (`ANTHROPIC_API_KEY`) are server-only and loaded from the environment; `.env` is git-ignored. Config errors name variables, never values.
- The server refuses to start with `LLM_MODE=fake` when `NODE_ENV=production`, so fixture mode can never ship by accident. Production hosts must set `NODE_ENV=production`.
- Every `/api` request requires a Supabase `Bearer` JWT. Other schemes, malformed tokens and tokens over 4 KB are rejected with 401 before any network call. Successful verifications are cached in memory under the token's sha256 (never the token) for at most 60 seconds and never past the token's `exp`. Failures are never cached. So a revoked token may be accepted for up to 60 seconds.
- Requests are rate limited (per IP and per user) and validated with zod (size caps on sources, text, questions and notes; follow-ups send exactly one of `sources` or `sessionId`). Request bodies are capped at 1 MB.
- Analysis sessions hold parsed evidence items and per-source private flags, never raw uploads. They are bound to the user who created them, expire after 30 minutes and are bounded in count and size. A `sessionId` presented by another user gets `409 SESSION_EXPIRED`.
- Headers: CSP `default-src 'self'` (+ Supabase for `connect-src`), no inline script or style, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`, `upgrade-insecure-requests` in production; HSTS (1 year, subdomains); `Referrer-Policy: no-referrer`; `nosniff`; `Cross-Origin-Opener-Policy: same-origin`; `Cross-Origin-Resource-Policy: same-origin`; `Permissions-Policy` denying camera, microphone, geolocation, payment, usb, bluetooth, serial, midi, magnetometer, gyroscope and accelerometer.
- Browser storage: app state and the Supabase session use `sessionStorage` (cleared when the tab closes), never `localStorage`. Leftovers from older versions are removed. The text of private sources and private evidence lines is kept in memory only and never written to storage. Saved state records its owner's user id and is discarded if a different account signs in. Sign-out clears all of the app's storage, even if the sign-out request fails.
- User text is fenced as untrusted data in prompts; model output is schema-validated and rendered with `textContent` only.
- Private sources and lines are removed server-side before the story is generated (using the session's stored flags, or the flags the request sends), and the story is leak-checked.
