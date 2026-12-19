// @ts-check
import { randomUUID } from 'node:crypto';

const STATUS = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  PAYLOAD_TOO_LARGE: 413,
  SESSION_EXPIRED: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  AI_UNAVAILABLE: 502,
};

/** @typedef {keyof typeof STATUS} ErrorCode */

/** An error that is safe to show to the client: only `code` and `message` ever leave the server. */
export class AppError extends Error {
  /**
   * @param {ErrorCode} code
   * @param {string} message client-safe text
   * @param {unknown} [cause] internal detail, logged but never sent
   */
  constructor(code, message, cause) {
    super(message, { cause });
    this.code = code;
    this.status = STATUS[code];
  }
}

/** Assigns a short id used only in server logs. @param {any} _req @param {import('express').Response} res @param {import('express').NextFunction} next */
export function requestId(_req, res, next) {
  res.locals.requestId = randomUUID().slice(0, 8);
  next();
}

/** Translate body-parser failures into AppErrors. @param {any} err */
function normalize(err) {
  if (err instanceof AppError) return err;
  if (err?.type === 'entity.too.large') return new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large.');
  if (err?.type === 'entity.parse.failed') return new AppError('VALIDATION', 'Request body is not valid JSON.');
  return new AppError('INTERNAL', 'Something went wrong. Please try again.', err);
}

/** Central error middleware. Logs name/status only (no user content, no secrets). @type {import('express').ErrorRequestHandler} */
export function errorHandler(err, _req, res, _next) {
  const appErr = normalize(err);
  const cause = /** @type {any} */ (appErr.cause);
  const detail = cause ? ` cause=${cause?.name ?? 'Error'}${cause?.status ? `/${cause.status}` : ''}` : '';
  console.error(`[${res.locals.requestId ?? '-'}] ${appErr.code} ${appErr.status}${detail}`);
  if (res.headersSent) return;
  res.status(appErr.status).json({ error: { code: appErr.code, message: appErr.message } });
}
