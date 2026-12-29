const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('standalone viewer and web package contain the complete Harvey model', () => {
  const gameDir = path.resolve(__dirname, '..');
  const result = spawnSync('C:/venvs/harvey-cad/Scripts/python.exe', ['package_model.py'], { cwd: gameDir, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.validation, 'PASS');
  assert.deepEqual(report.entries.sort(), ['harvey-articulated.glb', 'harvey-static.glb', 'harvey.html'].sort());
  const html = fs.readFileSync(path.join(gameDir, 'модель', 'harvey.html'), 'utf8');
  assert.equal(/<script\s+src=/i.test(html), false);
  assert.equal(/<link\s+rel="stylesheet"/i.test(html), false);
  assert.ok(html.includes('window.HARVEY_MINI'));
  assert.ok(html.includes('HarveyRobot.build'));
  assert.ok(fs.statSync(path.join(gameDir, 'модель', 'harvey-web.zip')).size > 100000);
});
