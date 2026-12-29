const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ROBOT,
  createGame,
  step,
  interact,
  craft,
  snapshot,
  restoreSnapshot,
  distance,
} = require('../core.js');

function near(item) {
  return { x: item.x, z: item.z };
}

test('player uses the real mini footprint and a faster game speed', () => {
  assert.equal(ROBOT.body.length, 0.114);
  assert.equal(ROBOT.body.width, 0.088);
  assert.equal(ROBOT.body.height, 0.039);
  assert.equal(ROBOT.footSpan, 0.198);
  assert.equal(ROBOT.eyeHeight, 0.119);
  assert.equal(ROBOT.mass, 0.893);
  assert.equal(ROBOT.physicalWalkSpeed, 0.062);
  assert.equal(ROBOT.walkSpeed, 0.18);
});

test('walking uses the game speed, consumes charge and respects the boundary', () => {
  const game = createGame();
  const charge = game.player.charge;
  const startX = game.player.x;
  step(game, { forward: 1 }, 1);
  assert.ok(Math.abs(game.player.x - startX - ROBOT.walkSpeed) < 1e-9);
  assert.ok(game.player.charge < charge);
  game.player.x = 2.49;
  step(game, { forward: 1 }, 1);
  assert.equal(game.player.x, 2.4);
});

test('a cell can be collected once and only at arm range', () => {
  const game = createGame();
  const cell = game.items.find(item => item.kind === 'cell');
  game.player.charge = 40;
  interact(game);
  assert.equal(cell.collected, false);
  Object.assign(game.player, near(cell));
  interact(game);
  assert.equal(cell.collected, true);
  assert.equal(game.player.charge, 75);
  const charge = game.player.charge;
  interact(game);
  assert.equal(game.player.charge, charge);
});

test('the navigation module and dock complete the first story beat', () => {
  const game = createGame();
  const module = game.items.find(item => item.kind === 'module');
  Object.assign(game.player, near(module));
  interact(game);
  assert.equal(game.player.module, true);
  assert.equal(game.completed, false);
  Object.assign(game.player, near(game.dock));
  interact(game);
  assert.equal(game.completed, true);
});

test('the dock recharges while interacting', () => {
  const game = createGame();
  Object.assign(game.player, near(game.dock));
  game.player.charge = 20;
  step(game, { interact: true }, 1);
  assert.equal(game.player.charge, 40);
});

test('a hostile crab pursues and hurts Harvey, and Harvey can disable it', () => {
  const game = createGame();
  const enemy = game.enemies[0];
  Object.assign(game.player, { x: enemy.x - 0.18, z: enemy.z, heading: 0 });
  step(game, {}, 1);
  assert.ok(game.player.health < 100);
  const health = game.player.health;
  step(game, { attack: true }, 0.1);
  assert.equal(enemy.health, 40);
  assert.ok(game.player.health >= health);
  step(game, { attack: true }, 0.1);
  step(game, { attack: true }, 0.1);
  assert.equal(enemy.active, false);
  assert.equal(game.inventory.metal, 2);
});

test('an empty battery ends movement and actions', () => {
  const game = createGame();
  game.player.charge = 0.01;
  step(game, { forward: 1 }, 1);
  assert.equal(game.gameOver, true);
  const x = game.player.x;
  step(game, { forward: 1, attack: true, interact: true }, 1);
  assert.equal(game.player.x, x);
  assert.equal(game.gameOver, true);
});

test('solid ruins block the player', () => {
  const game = createGame();
  const obstacle = game.obstacles[0];
  Object.assign(game.player, {
    x: obstacle.x - obstacle.radius - ROBOT.radius - 0.01,
    z: obstacle.z,
    heading: 0,
  });
  step(game, { forward: 1 }, 1);
  assert.ok(game.player.x <= obstacle.x - obstacle.radius - ROBOT.radius + 1e-9);
});

test('distance is measured in metres in the ground plane', () => {
  assert.equal(distance({ x: 0, z: 0 }, { x: 0.03, z: 0.04 }), 0.05);
});

test('three resource types are collected into the inventory', () => {
  const game = createGame();
  for (const kind of ['cell', 'metal', 'electronics']) {
    const item = game.items.find(other => other.kind === kind);
    Object.assign(game.player, near(item));
    interact(game);
  }
  assert.deepEqual(game.inventory, { metal: 1, electronics: 1, cells: 1 });
});

test('speed and battery modules require the workbench and consume resources', () => {
  const game = createGame();
  Object.assign(game.inventory, { metal: 3, electronics: 2, cells: 1 });
  assert.equal(craft(game, 'speed'), false);
  Object.assign(game.player, near(game.dock));
  assert.equal(craft(game, 'speed'), true);
  assert.equal(game.player.speedModule, true);
  assert.deepEqual(game.inventory, { metal: 1, electronics: 1, cells: 1 });
  step(game, { forward: 1 }, 1);
  assert.ok(Math.abs(game.player.x - game.dock.x - 0.27) < 1e-9);
  assert.equal(distance(game.player, game.dock) <= 0.3, true);
  game.player.charge = 100;
  assert.equal(craft(game, 'battery'), true);
  assert.equal(game.player.maxCharge, 150);
  assert.equal(game.player.charge, 150);
  assert.deepEqual(game.inventory, { metal: 0, electronics: 0, cells: 0 });
  assert.equal(craft(game, 'speed'), false);
});

test('enemy hits damage individual legs and the workbench repairs them', () => {
  const game = createGame();
  const enemy = game.enemies[0];
  Object.assign(game.player, { x: enemy.x - 0.18, z: enemy.z });
  step(game, {}, 1);
  assert.equal(game.player.legs.length, 6);
  assert.ok(game.player.legs.some(condition => condition < 100));
  game.inventory.metal = 1;
  Object.assign(game.player, near(game.dock));
  assert.equal(craft(game, 'repair'), true);
  assert.ok(game.player.legs.every(condition => condition === 100));
  assert.equal(game.inventory.metal, 0);
});

test('a save snapshot restores the complete survival state and rejects bad data', () => {
  const game = createGame();
  game.player.module = true;
  game.player.charge = 63;
  game.player.legs[2] = 40;
  Object.assign(game.inventory, { metal: 2, electronics: 1, cells: 1 });
  const saved = JSON.stringify(snapshot(game));
  const restored = restoreSnapshot(JSON.parse(saved));
  assert.equal(restored.player.module, true);
  assert.equal(restored.player.charge, 63);
  assert.deepEqual(restored.player.legs, game.player.legs);
  assert.deepEqual(restored.inventory, game.inventory);
  assert.deepEqual(restored.items, game.items);
  assert.throws(() => restoreSnapshot({ version: 99 }));
});
