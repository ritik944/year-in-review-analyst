import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { securityHeaders, PERMISSIONS_POLICY } from '../../src/middleware/security.js';
import { listen } from './http.js';

/** Response headers of GET / on an app that only has the security middleware. */
async function headersFor(production) {
  const app = express();
  app.use(...securityHeaders(/** @type {any} */ ({ supabaseUrl: 'https://example.supabase.co', production })));
  app.get('/', (_req, res) => res.send('ok'));
  const { base, close } = await listen(app);
  const res = await fetch(base);
  await close();
  return res.headers;
}

test('CSP pins framing, forms and base URI; COOP/CORP are same-origin; powerful features are denied', async () => {
  const h = await headersFor(false);
  const csp = h.get('content-security-policy');
  for (const directive of ["frame-ancestors 'none'", "form-action 'self'", "base-uri 'self'", "object-src 'none'", "script-src 'self'"]) {
    assert.ok(csp.includes(directive), directive);
  }
  assert.ok(!csp.includes('upgrade-insecure-requests'), 'plain-http localhost keeps working in development');
  assert.equal(h.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(h.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(h.get('permissions-policy'), PERMISSIONS_POLICY);
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb'])
    assert.ok(PERMISSIONS_POLICY.includes(`${feature}=()`), feature);
});

test('production adds upgrade-insecure-requests to the CSP', async () => {
  assert.match((await headersFor(true)).get('content-security-policy'), /upgrade-insecure-requests/);
});
