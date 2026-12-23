# Security

## Reporting

Please report vulnerabilities privately by opening a GitHub security advisory on this repository (or contacting the owner, ritikjain944). Do not file public issues for security problems.

## Design notes

- Secrets (`ANTHROPIC_API_KEY`) are server-only and loaded from the environment; `.env` is git-ignored. Config errors name variables, never values.
- The server refuses to start with `LLM_MODE=fake` when `NODE_ENV=production`, so fixture mode can never ship by accident. Production hosts must set `NODE_ENV=production`.
- Every `/api` request (`/api/ai` and `/api/organize`) requires a Supabase `Bearer` JWT. Other schemes, malformed tokens and tokens over 4 KB are rejected with 401 before any network call. Successful verifications are cached in memory under the token's sha256 (never the token) for at most 60 seconds and never past the token's `exp`. Failures are never cached. So a revoked token may be accepted for up to 60 seconds.
- Requests are rate limited (per IP and per user) and validated with zod (size caps on sources, text, questions and notes; follow-ups send exactly one of `sources` or `sessionId`). Request bodies are capped at 1 MB.
- Analysis sessions hold parsed evidence items and per-source private flags, never raw uploads. They are bound to the user who created them, are removed from memory when they expire after 30 minutes, and are bounded in count and size. A `sessionId` presented by another user gets `409 SESSION_EXPIRED`.
- Headers: CSP `default-src 'self'` (+ Supabase for `connect-src`), no inline script or style, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`, `upgrade-insecure-requests` in production; HSTS (1 year, subdomains); `Referrer-Policy: no-referrer`; `nosniff`; `Cross-Origin-Opener-Policy: same-origin`; `Cross-Origin-Resource-Policy: same-origin`; `Permissions-Policy` denying camera, microphone, geolocation, payment, usb, bluetooth, serial, midi, magnetometer, gyroscope and accelerometer.
- Browser storage: app state and the Supabase session use `sessionStorage` (cleared when the tab closes), not `localStorage`, which holds only the light/dark choice (`yearline-theme`, kept across sign-out). Leftovers from older versions are removed. The text of private sources and private evidence lines is kept in memory only and never written to storage. Saved state records its owner's user id and is discarded if a different account signs in. Sign-out clears all of the app's storage except the theme choice, even if the sign-out request fails.
- User text is fenced as untrusted data in prompts; model output is schema-validated and rendered with `textContent` only.
- Private sources and lines are removed server-side before the story is generated (using the session's stored flags, or the flags the request sends), and the story is leak-checked. An insight is used only if everything it rests on is present and public: one that cites a line or source which is no longer there (removed, or its text changed) counts as private, and one that cites nothing is tied to every source the analysis read. A story written before a source or a privacy choice changed cannot be copied or downloaded until it is generated again.
- Marking something private does not hide it from analysis: analysis and organizing send it to the server and Claude. Organizing sends the whole source. The organized reply, which contains that text, is cached in server memory for up to 10 minutes, per user.
- A source id always means the same text: removing a source retires its id, and changing its text gives it a new one. Results that rest on a source which is gone are not written to tab storage; a month keeps its energy level without the reason. If the sources change while an answer is on its way, the server session that answer came with is not used again.
- Text kept only in tab memory: private sources, removed sources (for Undo) and the text from before organizing. Chart entries from private sources and lines are not stored. A WhatsApp chat is private when added, however it arrives. When the text of a source with private-marked lines changes (organizing), the whole source becomes private.

## Google sign-in and Calendar (`GOOGLE_ENABLED`)

- The browser calls `www.googleapis.com` itself; the CSP allows it only when the flag is on. Scope `calendar.events.readonly`.
- The Google access token passes through Supabase Auth, which performs the exchange. It is removed before the session is written to `sessionStorage`, used for one import, never sent to our server and never logged. No refresh token is requested.
- Redirect errors are mapped to fixed messages; text from the URL is never shown. A different Google account than expected imports nothing.
- Turn "Confirm email" on before enabling Google (see README, Owner setup).

## Saved year (`VAULT_ENABLED`)

- Encrypted in the browser. AES-256-GCM with a fresh IV each time; user id, format version and purpose are authenticated; stored iteration counts and sizes are bounded; keys are non-extractable and held in memory only. The server session id is never included.
- Table `vaults`: row-level security enabled and forced, owner-only policies, no anonymous access.
- Limits: you trust the code the site serves; a weak passphrase can be guessed offline; whoever controls the database can delete the row or restore an older one. Changing the passphrase keeps the same data key; using the recovery code makes a new one.
- What the app tells users is in `public/privacy.html`. Update it when any of this changes.
