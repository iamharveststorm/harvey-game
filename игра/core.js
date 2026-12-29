(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HarveyGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ROBOT = Object.freeze({
    body: Object.freeze({ length: 0.114, width: 0.088, height: 0.039 }),
    footSpan: 0.198,
    foldedLength: 0.22,
    eyeHeight: 0.119,
    mass: 0.893,
    physicalWalkSpeed: 0.062,
    walkSpeed: 0.18,
    radius: 0.099,
  });
  const LIMIT = 2.4;
  const CELL_CHARGE = 35;
  const DOCK_RATE = 20;
  const RECIPES = Object.freeze({
    speed: Object.freeze({ metal: 2, electronics: 1 }),
    battery: Object.freeze({ metal: 1, electronics: 1, cells: 1 }),
    repair: Object.freeze({ metal: 1 }),
  });

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  function createGame() {
    return {
      player: {
        x: -1.55, z: -1.45, heading: 0, charge: 78, maxCharge: 100, health: 100,
        module: false, speedModule: false, attackCooldown: 0,
        legs: [100, 100, 100, 100, 100, 100],
      },
      inventory: { metal: 0, electronics: 0, cells: 0 },
      items: [
        { id: 'cell', kind: 'cell', x: -0.8, z: -1.3, collected: false },
        { id: 'metal-a', kind: 'metal', x: -0.25, z: -1.55, collected: false },
        { id: 'metal-b', kind: 'metal', x: 0.55, z: 1.65, collected: false },
        { id: 'electronics', kind: 'electronics', x: 0.95, z: 1.65, collected: false },
        { id: 'module', kind: 'module', x: 1.4, z: 1.25, collected: false },
      ],
      dock: { x: -1.9, z: -1.8 },
      obstacles: [
        { id: 'stump', x: 0, z: 0, radius: 0.28 },
        { id: 'wall', x: 0.9, z: -0.65, radius: 0.32 },
      ],
      enemies: [{ id: 'feral', x: 0.7, z: 0.6, health: 60, active: true, cooldown: 0 }],
      events: [],
      completed: false,
      gameOver: false,
      elapsed: 0,
    };
  }

  function nearby(game) {
    return game.items.find(item => !item.collected && distance(game.player, item) <= 0.24);
  }

  function interact(game, dt = 0) {
    if (game.gameOver) return;
    const item = nearby(game);
    if (item) {
      item.collected = true;
      if (item.kind === 'cell') {
        game.player.charge = Math.min(game.player.maxCharge, game.player.charge + CELL_CHARGE);
        game.inventory.cells += 1;
        game.events.push('Батарея подключена: +35 заряда, элемент сохранён для крафта');
      } else if (item.kind === 'module') {
        game.player.module = true;
        game.events.push('Навигационный модуль установлен. Вернись на станцию');
      } else {
        game.inventory[item.kind] += 1;
        game.events.push(item.kind === 'metal' ? 'Найден металл' : 'Найдена электроника');
      }
      return;
    }
    if (distance(game.player, game.dock) <= 0.24) {
      if (game.player.module && !game.completed) {
        game.completed = true;
        game.events.push('Сигнал расшифрован: хозяин был в северном секторе');
      } else if (dt > 0 && game.player.charge < 100) {
        game.player.charge = Math.min(game.player.maxCharge, game.player.charge + DOCK_RATE * dt);
        game.events.push('Идёт зарядка');
      }
    }
  }

  function movePlayer(game, input, dt) {
    const turn = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    game.player.heading += turn * 1.8 * dt;
    const drive = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    if (!drive) return false;
    const legCondition = game.player.legs.reduce((sum, value) => sum + value, 0) / 600;
    const baseSpeed = game.player.speedModule ? 0.27 : ROBOT.walkSpeed;
    const speed = baseSpeed * (0.6 + 0.4 * legCondition) * drive * dt;
    game.player.x = Math.max(-LIMIT, Math.min(LIMIT, game.player.x + Math.cos(game.player.heading) * speed));
    game.player.z = Math.max(-LIMIT, Math.min(LIMIT, game.player.z + Math.sin(game.player.heading) * speed));
    for (const obstacle of game.obstacles) {
      const dx = game.player.x - obstacle.x;
      const dz = game.player.z - obstacle.z;
      const d = Math.hypot(dx, dz);
      const minimum = obstacle.radius + ROBOT.radius;
      if (d < minimum) {
        const nx = d > 1e-9 ? dx / d : -1;
        const nz = d > 1e-9 ? dz / d : 0;
        game.player.x = obstacle.x + nx * minimum;
        game.player.z = obstacle.z + nz * minimum;
      }
    }
    return true;
  }

  function playerAttack(game) {
    const player = game.player;
    if (player.attackCooldown > 0) return;
    const enemy = game.enemies.find(other => other.active && distance(player, other) <= 0.28);
    player.attackCooldown = 0.09;
    player.charge = Math.max(0, player.charge - 0.5);
    if (!enemy) return;
    enemy.health = Math.max(0, enemy.health - 20);
    game.events.push('Удар клешнёй');
    if (enemy.health === 0) {
      enemy.active = false;
      game.inventory.metal += 2;
      game.events.push('Враждебный краб отключён. Получен металл: 2');
    }
  }

  function updateEnemy(game, enemy, dt) {
    if (!enemy.active) return;
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    const d = distance(game.player, enemy);
    if (d > 1.25) return;
    if (d > 0.17) {
      const travel = Math.min(0.055 * dt, d - 0.17);
      enemy.x += (game.player.x - enemy.x) / d * travel;
      enemy.z += (game.player.z - enemy.z) / d * travel;
    }
    if (d <= 0.22 && enemy.cooldown === 0) {
      game.player.health = Math.max(0, game.player.health - 8);
      const leg = Math.floor(game.elapsed) % game.player.legs.length;
      game.player.legs[leg] = Math.max(0, game.player.legs[leg] - 18);
      enemy.cooldown = 1;
      game.events.push(`Повреждение корпуса: −8, нога ${leg + 1}: −18`);
    }
  }

  function craft(game, recipe) {
    if (game.gameOver || distance(game.player, game.dock) > 0.3 || !RECIPES[recipe]) return false;
    if (recipe === 'speed' && game.player.speedModule) return false;
    if (recipe === 'battery' && game.player.maxCharge > 100) return false;
    if (recipe === 'repair' && game.player.legs.every(condition => condition === 100)) return false;
    const cost = RECIPES[recipe];
    if (!Object.entries(cost).every(([resource, amount]) => game.inventory[resource] >= amount)) return false;
    for (const [resource, amount] of Object.entries(cost)) game.inventory[resource] -= amount;
    if (recipe === 'speed') {
      game.player.speedModule = true;
      game.events.push('Ускоренные приводы установлены: скорость +50%');
    } else if (recipe === 'battery') {
      game.player.maxCharge = 150;
      game.player.charge = Math.min(150, game.player.charge + 50);
      game.events.push('Дополнительный аккумулятор: ёмкость 150');
    } else {
      game.player.legs = game.player.legs.map(() => 100);
      game.events.push('Все ноги отремонтированы');
    }
    return true;
  }

  function snapshot(game) {
    return { version: 1, state: JSON.parse(JSON.stringify(game)) };
  }

  function restoreSnapshot(data) {
    if (!data || data.version !== 1 || !data.state || !data.state.player || !Array.isArray(data.state.player.legs) || data.state.player.legs.length !== 6 || !Array.isArray(data.state.items) || !Array.isArray(data.state.enemies)) {
      throw new Error('Неподдерживаемое сохранение');
    }
    const restored = JSON.parse(JSON.stringify(data.state));
    if (![restored.player.x, restored.player.z, restored.player.charge, restored.player.health].every(Number.isFinite)) {
      throw new Error('Повреждённое сохранение');
    }
    restored.events = [];
    return restored;
  }

  function step(game, input = {}, dt = 0) {
    game.events = [];
    if (game.gameOver) return game;
    dt = Math.max(0, Math.min(dt, 1));
    game.elapsed += dt;
    game.player.attackCooldown = Math.max(0, game.player.attackCooldown - dt);
    const moving = movePlayer(game, input, dt);
    if (input.attack) playerAttack(game);
    const charging = input.interact && distance(game.player, game.dock) <= 0.24 && !nearby(game);
    if (!charging) game.player.charge = Math.max(0, game.player.charge - (0.04 + (moving ? 0.06 : 0)) * dt);
    for (const enemy of game.enemies) updateEnemy(game, enemy, dt);
    if (input.interact) interact(game, dt);
    if (game.player.charge <= 0 || game.player.health <= 0) {
      game.gameOver = true;
      game.events.push(game.player.charge <= 0 ? 'Батарея разряжена' : 'Корпус разрушен');
    }
    return game;
  }

  return { ROBOT, RECIPES, createGame, step, interact, craft, snapshot, restoreSnapshot, distance };
});
