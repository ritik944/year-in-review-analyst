# Connectors

A connector turns something outside the app into a normal source (`addSource(name, text, isPrivate)`), so parsing,
privacy locks and the 5-source limit apply to it unchanged. Connectors live in `public/js/connectors/`:

```
{ id, label, connect(), fetch(range) }   // fetch only where there is something to fetch
```

| Connector                             | connect                                | fetch                               |
| ------------------------------------- | -------------------------------------- | ----------------------------------- |
| Google Calendar (`googleCalendar.js`) | asks Google for read-only event access | reads one year, returns `.ics` text |
| File exports (`fileExports.js`)       | opens the file picker                  | none: the file is the source        |

## Built: Google Calendar (browser only)

The browser calls `www.googleapis.com` itself with a short-lived token that Supabase Auth hands over after the redirect.
Scope `calendar.events.readonly`, primary calendar, fields `summary, start, end, status, eventType`.
Working locations and birthdays are left out. No refresh token is asked for.
The token is cut out before supabase-js writes its session to storage, used once, and never sent to our server.

## Planned, not built: Notion and Slack

Their OAuth needs a client secret and their APIs are not meant to be called from a browser, so the exchange is
server-side. Nothing below exists yet.

**Routes**

- `POST /api/connect/:provider/start` (signed in, rate limited): creates the authorisation URL.
- `GET /api/connect/:provider/callback`: exchanges the code, then redirects to `/app.html` with our own result code.
- `GET /api/connect/:provider/items`: lists pages or channels so the user can choose.
- `POST /api/connect/:provider/import`: returns the chosen content as text. The browser adds it with `addSource`.

**State checks**

- `state` is 32 random bytes, single use, expires after 10 minutes, and is stored server-side with the user id, the
  provider and the PKCE verifier (where the provider supports PKCE).
- The callback has no `Authorization` header, so it is also bound to the browser with an `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie. Unknown, reused or mismatched state is rejected without exchanging the code.
- Redirect URIs are fixed in configuration, never taken from the request.

**Tokens**

- Encrypted with AES-256-GCM under a server key from the environment, with user id and provider as authenticated data.
- Kept in memory for at most 10 minutes, deleted after the import or on sign-out. No refresh tokens, no database.
- Never logged and never sent to the browser.

**Read-only scopes**

- Notion: an integration with "Read content" only; the user picks the pages on Notion's own consent screen.
- Slack: user scopes `channels:read`, `channels:history` (and the `groups:` pair only if private channels are wanted).
  No write scopes.

**Content**

- The user chooses pages or channels and a year; nothing is imported by default.
- Imports are private by default when they contain other people's messages.
- Text is untrusted and goes through the same fencing and validation as uploaded files.

Check each provider's current documentation before building: scopes, limits and review requirements change.

## Not possible

Google Keep has no API for personal accounts, so it stays a file import.
