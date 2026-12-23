// Browsers without light-dark() must still get every colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../public/${path}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const SHEETS = ['styles.css', 'css/charts.css', 'css/google.css', 'css/login.css', 'css/organizer.css', 'css/vault.css'];

/** The sheet as an older browser reads it: without the blocks that need light-dark(). */
function withoutSupports(css) {
  let out = css;
  for (let start; (start = out.indexOf('@supports (color: light-dark(')) >= 0;) {
    let depth = 0;
    let end = out.indexOf('{', start);
    do depth += { '{': 1, '}': -1 }[out[end++]] ?? 0;
    while (depth);
    out = out.slice(0, start) + out.slice(end);
  }
  return out;
}

test('every colour has a plain light value, and light-dark() is used only where it is supported', () => {
  const old = SHEETS.map(read).map(withoutSupports).join('\n');
  assert.ok(read('styles.css').includes('light-dark(#fff, #09090b)'), 'the two-sided values are still there');
  assert.doesNotMatch(old.replace('@supports not (color: light-dark(#fff, #000))', ''), /light-dark\(/);
  const defined = new Set([...old.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = [
    ...SHEETS.map(read)
      .join('\n')
      .matchAll(/var\((--[\w-]+)\)/g),
  ].map((m) => m[1]);
  const fromScript = ['--jh', '--weeks', '--reveal', '--amp']; // set on the element by the script that draws it
  assert.deepEqual(
    [...new Set(used)].filter((name) => !defined.has(name) && !fromScript.includes(name)),
    [],
  );
});
