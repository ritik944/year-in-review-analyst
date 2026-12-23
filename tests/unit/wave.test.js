import { test } from 'node:test';
import assert from 'node:assert/strict';
import { energyAt, dayPosition, layoutHorizon, verticalX, gapFor } from '../../public/js/wave.js';

const values = [1, 1, -1, 1, 0, 0, null, 1, -1, 1, -1, 0];

test('energyAt passes through every month centre and holds flat between equal months', () => {
  values.forEach((v, i) => assert.equal(energyAt(i + 0.5, values), v ?? 0));
  for (let t = 0.5; t <= 1.5; t += 0.05) assert.equal(energyAt(t, values), 1, 'no ripple between equal months');
  assert.equal(energyAt(0, values), 1);
  assert.equal(energyAt(12, values), 0);
  assert.ok(Math.abs(energyAt(2, values)) < 1e-9, 'half way between +1 and -1');
});

test('dayPosition uses the real month length', () => {
  assert.equal(dayPosition('2026-01-01'), 0);
  assert.equal(dayPosition('2026-02-15'), 1 + 14 / 28);
  assert.equal(dayPosition('2028-02-15'), 1 + 14 / 29);
  assert.equal(dayPosition('2026-12-31'), 11 + 30 / 31);
  assert.ok(dayPosition('2026-02-31') < 2, 'an impossible day stays inside its month');
});

const ev = (id, x, extra = {}) => ({ id, x, w: 170, h: 70, kind: 'milestone', date: `2026-01-${id.padStart(2, '0')}`, ...extra });

/** The rules every layout must keep. */
function check(events, width, maxLanes) {
  const { placed, overflow, height } = layoutHorizon({ events, width, maxLanes });
  const info = JSON.stringify({ width, events: events.map((e) => [e.id, Math.round(e.x), Math.round(e.w)]) });
  assert.deepEqual([...placed.map((p) => p.id), ...overflow].sort(), events.map((e) => e.id).sort(), `all accounted for ${info}`);
  const boxes = placed.map((p) => ({ ...p, ...events.find((e) => e.id === p.id) }));
  for (const a of boxes) {
    assert.ok(a.lane >= 0 && a.lane < maxLanes, `lane ${info}`);
    assert.ok(a.left >= -1e-9 && a.left + a.w <= width + 1e-9, `inside ${info}`);
    assert.ok(Math.abs(a.left - (a.flip ? a.x - a.w : a.x)) < 1e-9, `label hangs off its pole ${info}`);
    assert.ok(a.offset + a.h <= height, `height ${info}`);
    for (const b of boxes) {
      if (a === b) continue;
      if (a.lane === b.lane) assert.ok(a.left + a.w <= b.left || b.left + b.w <= a.left, `overlap ${a.id}/${b.id} ${info}`);
      if (b.lane > a.lane) assert.ok(!(b.x > a.left + 1e-9 && b.x < a.left + a.w - 1e-9), `pole ${b.id} through ${a.id} ${info}`);
    }
  }
  return { placed, overflow };
}

test('layoutHorizon: labels sit right of the pole and flip at the right edge', () => {
  const { placed } = check([ev('1', 20), ev('2', 990)], 1000, 2);
  assert.deepEqual(placed.map((p) => [p.id, p.flip, p.left]).sort(), [
    ['1', false, 20],
    ['2', true, 820],
  ]);
});

test('layoutHorizon: several late-December events never cross each other', () => {
  const { placed } = check([ev('1', 820), ev('2', 900), ev('3', 960), ev('4', 985)], 1000, 2);
  assert.ok(placed.length >= 2);
});

test('layoutHorizon: turning points keep labels first, then highs and lows, then milestones', () => {
  const events = [
    ev('1', 100),
    ev('2', 105, { kind: 'low' }),
    ev('3', 110),
    ev('4', 115, { kind: 'turning_point' }),
    ev('5', 120, { kind: 'high' }),
  ];
  const { placed, overflow } = check(events, 1000, 2);
  assert.deepEqual(placed.map((p) => p.id).sort(), ['2', '4']);
  assert.deepEqual(overflow.sort(), ['1', '3', '5']);
});

test('layoutHorizon: property test over many generated sets', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const kinds = ['turning_point', 'high', 'low', 'milestone'];
  for (let run = 0; run < 6000; run++) {
    const width = 700 + rnd() * 700;
    const from = run % 3 === 0 ? 0.85 : 0; // a third of the runs crowd the right edge
    const events = Array.from({ length: 1 + Math.floor(rnd() * 12) }, (_, i) =>
      ev(String(i + 1), 16 + (from + rnd() * (1 - from)) * (width - 32), {
        w: 90 + rnd() * 90,
        h: 40 + rnd() * 60,
        kind: kinds[Math.floor(rnd() * 4)],
      }),
    );
    const { placed } = check(events, width, 1 + (run % 2));
    assert.ok(placed.length >= 1);
  }
});

test('verticalX goes through each month dot and gapFor clears the line', () => {
  const points = [
    { x: 100, y: 0 },
    { x: 300, y: 200 },
    { x: 100, y: 400 },
  ];
  for (const p of points) assert.ok(Math.abs(verticalX(p.y, points) - p.x) < 1e-9);
  assert.equal(verticalX(-50, points), 100);
  assert.equal(verticalX(900, points), 100);
  assert.ok(Math.abs(verticalX(100, points) - 200) < 1e-9);
  assert.equal(verticalX(10, []), 0);
  assert.equal(gapFor(points, -10, 10, 100), 56, 'minimum gap');
  assert.ok(gapFor(points, 100, 200, 100) >= 234, 'far bend pushes the card out');
});
