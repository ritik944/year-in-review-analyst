// Test helper: run an Express app on a random port.

/**
 * @param {import('express').Express} app
 * @returns {Promise<{base: string, close: () => Promise<void>}>}
 */
export async function listen(app) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

/** A JWT-shaped token with the given payload (unsigned: tests inject their own verifier). */
export const jwt = (payload) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');
