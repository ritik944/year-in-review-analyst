// @ts-check
import { readFileSync } from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const PAGES = ['index.html', 'app.html', 'share.html', 'privacy.html'];
/** Root-relative static references in HTML (`href="/styles.css"`, `src="/js/app.js"`), except the dynamic `/config.js`. */
const LOCAL_ASSET = /\b(href|src)="\/(?!\/|v\/|config\.js")([^"?#]+\.(?:js|css|svg|png|ico|webp|woff2))"/g;

/**
 * Identifier of this build: the short git commit on Render, else package version + boot time.
 * Only `[A-Za-z0-9_.-]` survive, so the id is always a safe path segment.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} version package version
 * @param {number} [now] epoch ms
 */
export const buildIdOf = (env, version, now = Date.now()) =>
  (env.RENDER_GIT_COMMIT ? env.RENDER_GIT_COMMIT.slice(0, 8) : `${version}-${now.toString(36)}`).replace(/[^\w.-]/g, '');

/**
 * Point an HTML page's local script, style and image references at the immutable `/v/<id>/` prefix.
 * @param {string} html
 * @param {string} id build id
 */
export const versionHtml = (html, id) => html.replace(LOCAL_ASSET, `$1="/v/${id}/$2"`);

/**
 * Static serving with long-lived caching and no stale-module risk:
 *  - `/v/<id>/...` serves `public/` (and the Supabase bundle) as `public, max-age=31536000, immutable`;
 *  - HTML pages are rendered once at boot with references rewritten to that prefix and served `no-cache`,
 *    so each deploy changes every asset URL, and relative ES-module imports resolve under the same prefix;
 *  - unversioned paths keep working (revalidated by the static handler mounted after this router).
 * @param {{root: string, buildId: string, supabasePath: string}} opts
 * @returns {import('express').Router}
 */
export function staticAssets({ root, buildId, supabasePath }) {
  const publicDir = path.join(root, 'public');
  const router = Router();
  const prefix = `/v/${buildId}`;

  router.get(`${prefix}/vendor/supabase.js`, (_req, res) => res.sendFile(supabasePath, { maxAge: YEAR_MS, immutable: true }));
  router.use(prefix, express.static(publicDir, { index: false, maxAge: YEAR_MS, immutable: true }));

  for (const page of PAGES) {
    const html = versionHtml(readFileSync(path.join(publicDir, page), 'utf8'), buildId);
    /** @type {import('express').RequestHandler} */
    const serve = (_req, res) => {
      res.type('html').set('Cache-Control', 'no-cache').send(html);
    };
    router.get(`/${page}`, serve);
    if (page === 'index.html') router.get('/', serve);
  }
  return router;
}
