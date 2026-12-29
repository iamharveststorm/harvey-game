const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('standalone HTML bundles all code, styles and CAD meshes', () => {
  const gameDir = path.resolve(__dirname, '..');
  const built = spawnSync(process.execPath, ['build.js'], { cwd: gameDir, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  const output = path.join(gameDir, 'Харви — Остаточный сигнал.html');
  const html = fs.readFileSync(output, 'utf8');
  assert.equal(/<script\s+src=/i.test(html), false);
  assert.equal(/<link\s+rel="stylesheet"/i.test(html), false);
  assert.ok(html.includes('window.HARVEY_MINI'));
  assert.ok(html.includes('harvey-residual-signal-v1'));
  assert.ok(html.includes('data-recipe="speed"'));
  assert.ok(fs.statSync(output).size > 100000);
});
