// Scheduling helpers for scroll/resize work (no DOM: the frame scheduler is injectable for tests).

/**
 * Run `fn` at most once per animation frame; calls made before the frame runs are coalesced.
 * @param {() => void} fn
 * @param {(cb: () => void) => unknown} [nextFrame] defaults to requestAnimationFrame
 * @returns {() => void}
 */
export function rafThrottle(fn, nextFrame = (cb) => requestAnimationFrame(cb)) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    nextFrame(() => {
      queued = false;
      fn();
    });
  };
}

/**
 * Run `fn` once, `ms` after the last call (trailing debounce). `cancel()` drops a pending call.
 * @param {() => void} fn
 * @param {number} ms
 * @returns {(() => void) & {cancel: () => void}}
 */
export function debounce(fn, ms) {
  let timer;
  const run = () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
  return Object.assign(run, { cancel: () => clearTimeout(timer) });
}
