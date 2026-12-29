const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function glbJson(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.readUInt32LE(0), 0x46546c67);
  assert.equal(data.readUInt32LE(4), 2);
  assert.equal(data.readUInt32LE(8), data.length);
  const jsonLength = data.readUInt32LE(12);
  assert.equal(data.readUInt32LE(16), 0x4e4f534a);
  return JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
}

test('GLB exports contain real geometry, materials and 28 articulated joints', () => {
  const gameDir = path.resolve(__dirname, '..');
  const result = spawnSync('C:/venvs/harvey-cad/Scripts/python.exe', ['export_model.py'], { cwd: gameDir, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.triangles, 118988);
  assert.equal(report.validation, 'PASS');
  const modelDir = path.join(gameDir, 'модель');
  const staticModel = glbJson(path.join(modelDir, 'harvey-static.glb'));
  const articulated = glbJson(path.join(modelDir, 'harvey-articulated.glb'));
  assert.ok(staticModel.meshes.length > 0);
  assert.ok(staticModel.materials.every(material => material.name.startsWith('MAT_')));
  assert.equal(articulated.nodes.filter(node => node.name && node.name.startsWith('joint_')).length, 28);
  assert.ok(articulated.meshes.length >= 30);
  assert.equal(report.articulated_joints, 28);
  assert.ok(report.dimensions_mm[0] >= 190 && report.dimensions_mm[0] <= 240);
});
