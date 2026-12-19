import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { rafThrottle, debounce } from '../../public/js/timing.js';

test('rafThrottle runs once per frame no matter how often it is called', () => {
  const frames = [];
  let runs = 0;
  const throttled = rafThrottle(
    () => runs++,
    (cb) => frames.push(cb),
  );
  throttled();
  throttled();
  throttled();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(runs, 1);
  throttled();
  assert.equal(frames.length, 1, 'a new frame is requested after the previous one ran');
});

test('debounce runs once after the last call, and cancel drops a pending call', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let runs = 0;
    const d = debounce(() => runs++, 100);
    d();
    mock.timers.tick(60);
    d();
    mock.timers.tick(60);
    assert.equal(runs, 0);
    mock.timers.tick(40);
    assert.equal(runs, 1);
    d();
    d.cancel();
    mock.timers.tick(200);
    assert.equal(runs, 1);
  } finally {
    mock.timers.reset();
  }
});
