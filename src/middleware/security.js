// @ts-check
import helmet from 'helmet';

const DENIED_FEATURES = [
  'camera',
  'microphone',
  'geolocation',
  'payment',
  'usb',
  'bluetooth',
  'serial',
  'midi',
  'magnetometer',
  'gyroscope',
  'accelerometer',
];

/** Permissions-Policy value that denies every powerful browser feature the app never uses. */
export const PERMISSIONS_POLICY = DENIED_FEATURES.map((f) => `${f}=()`).join(', ');

/** @type {import('express').RequestHandler} */
const permissionsPolicy = (_req, res, next) => {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  next();
};

/**
 * Strict security headers: CSP without inline script/style (no framing, forms and base pinned to self,
 * HTTP subresources upgraded in production), HSTS, no-referrer, same-origin COOP/CORP and a deny-all Permissions-Policy.
 * @param {import('../config.js').Config} config
 * @returns {import('express').RequestHandler[]}
 */
export const securityHeaders = (config) => [
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", config.supabaseUrl, ...(config.googleEnabled ? ['https://www.googleapis.com'] : [])],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // Upgrading http subresources breaks plain-http localhost in some browsers, so only enforce it in production.
        upgradeInsecureRequests: config.production ? [] : null,
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    referrerPolicy: { policy: 'no-referrer' },
  }),
  permissionsPolicy,
];
