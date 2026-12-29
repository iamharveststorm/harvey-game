(function () {
  const $ = id => document.getElementById(id);
  const input = { forward: false, back: false, left: false, right: false, interact: false, attack: false };
  const pressed = { interact: false, attack: false };
  const keyMap = {
    KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    KeyE: 'interact', Space: 'attack',
  };
  let game;
  let renderer;
  let scene;
  let camera;
  let playerRobot;
  let enemyRobots;
  let world;
  let running = false;
  let started = false;
  let endingShown = '';
  let lastTime = performance.now();
  let elapsed = 0;
  let toastUntil = 0;
  let cameraOrbit = 0.25;
  let cameraDistance = 0.52;
  let cameraHeight = 0.27;
  let pixelCap = 1.5;
  let softwareRenderer = false;
  let drag = null;
  let lastSave = 0;
  let hasSave = false;
  const SAVE_KEY = 'harvey-residual-signal-v1';

  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch (error) { console.warn(error); }
    hasSave = false;
  }

  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(HarveyGame.snapshot(game)));
      hasSave = true;
      $('save-status').textContent = 'Сохранено';
    } catch (error) {
      $('save-status').textContent = 'Ошибка сохранения';
      console.warn(error);
    }
  }

  function readSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const restored = HarveyGame.restoreSnapshot(JSON.parse(raw));
      if (restored.gameOver) return null;
      hasSave = true;
      return restored;
    } catch (error) {
      console.warn(error);
      clearSave();
      return null;
    }
  }

  function showScreen(mode) {
    running = false;
    Object.keys(input).forEach(key => { input[key] = false; });
    const screen = $('screen');
    $('restart').hidden = mode === 'dead' || (mode === 'start' && !hasSave);
    if (mode === 'start' && hasSave) $('primary').textContent = 'Продолжить сохранение';
    if (mode === 'pause') {
      $('screen-kicker').textContent = 'Система приостановлена';
      $('screen-title').textContent = 'Пауза';
      $('screen-text').textContent = 'Заряд и противники не изменяются, пока игра стоит на паузе.';
      $('screen-detail').textContent = 'Продолжи путь или начни попытку заново.';
      $('primary').textContent = 'Продолжить';
    } else if (mode === 'complete') {
      $('screen-kicker').textContent = 'Северный сектор';
      $('screen-title').textContent = 'След найден';
      $('screen-text').textContent = 'В модуле сохранилась короткая метка: хозяин покинул мастерскую и направился на север. Сигнал оборвался у старой кибердеревни.';
      $('screen-detail').textContent = `Время: ${Math.floor(game.elapsed / 60)}:${String(Math.floor(game.elapsed % 60)).padStart(2, '0')} · Металл: ${game.inventory.metal} · Корпус: ${Math.ceil(game.player.health)}%`;
      $('primary').textContent = 'Продолжить исследование';
    } else if (mode === 'dead') {
      $('screen-kicker').textContent = 'Связь потеряна';
      $('screen-title').textContent = game.player.charge <= 0 ? 'Заряд исчерпан' : 'Корпус разрушен';
      $('screen-text').textContent = game.player.charge <= 0 ? 'Харви остановился без энергии. В следующей попытке ищи батареи и возвращайся к станции.' : 'Враждебный краб повредил приводы. Держись на расстоянии и бей после его приближения.';
      $('screen-detail').textContent = `Пройдено времени: ${Math.floor(game.elapsed)} с · Найден модуль: ${game.player.module ? 'да' : 'нет'}`;
      $('primary').textContent = 'Начать заново';
    }
    if (!screen.open) screen.showModal();
  }

  function resume() {
    if (game.gameOver) {
      clearSave();
      location.reload();
      return;
    }
    $('screen').close();
    running = true;
    started = true;
    lastTime = performance.now();
    renderer.domElement.focus();
  }

  function nearestPrompt() {
    const item = game.items.find(other => !other.collected && HarveyGame.distance(game.player, other) <= 0.24);
    if (item) {
      const names = { cell: 'подключить батарею 18650', metal: 'взять металл', electronics: 'взять электронику', module: 'установить навигационный модуль' };
      return `E — ${names[item.kind]}`;
    }
    if (HarveyGame.distance(game.player, game.dock) <= 0.3) {
      if (game.player.module && !game.completed) return 'E — расшифровать сигнал · F — верстак';
      if (game.player.charge < game.player.maxCharge) return 'Удерживай E — зарядка · F — верстак';
      return 'F — открыть верстак';
    }
    const enemy = game.enemies.find(other => other.active && HarveyGame.distance(game.player, other) <= 0.32);
    return enemy ? 'Space — ударить клешнёй' : '';
  }

  function updateReadout(name, value, maximum = 100) {
    const percent = Math.ceil(value / maximum * 100);
    $(name).textContent = `${percent}%`;
    $(`${name}-bar`).style.transform = `scaleX(${Math.max(0, value) / maximum})`;
    $(`${name}-bar`).classList.toggle('low', percent < 20);
    $(`${name}-track`).setAttribute('aria-valuemax', String(maximum));
    $(`${name}-track`).setAttribute('aria-valuenow', String(Math.ceil(value)));
  }

  function syncHUD() {
    updateReadout('charge', game.player.charge, game.player.maxCharge);
    updateReadout('health', game.player.health);
    $('module').textContent = `Модуль: ${game.player.module ? 'установлен' : 'не найден'}`;
    $('legs').textContent = `Ноги: ${Math.round(game.player.legs.reduce((sum, value) => sum + value, 0) / 6)}%`;
    $('metal').textContent = `Металл: ${game.inventory.metal}`;
    $('electronics').textContent = `Электроника: ${game.inventory.electronics}`;
    $('cells').textContent = `Элементы: ${game.inventory.cells}`;
    $('objective').textContent = game.completed ? 'След ведёт в северный сектор' : game.player.module ? 'Вернись к бирюзовому маяку станции' : 'Найди навигационный модуль в мастерской';
    $('prompt').textContent = running ? nearestPrompt() : '';
  }

  function processEvents(now) {
    if (!game.events.length) return;
    $('toast').textContent = game.events[game.events.length - 1];
    $('toast').classList.add('visible');
    toastUntil = now + 2400;
  }

  function syncWorkbench() {
    $('workbench-resources').textContent = `Металл: ${game.inventory.metal} · Электроника: ${game.inventory.electronics} · Элементы: ${game.inventory.cells}`;
    document.querySelectorAll('[data-recipe]').forEach(button => {
      const recipe = button.dataset.recipe;
      const affordable = Object.entries(HarveyGame.RECIPES[recipe]).every(([resource, amount]) => game.inventory[resource] >= amount);
      const used = recipe === 'speed' && game.player.speedModule || recipe === 'battery' && game.player.maxCharge > 100 || recipe === 'repair' && game.player.legs.every(condition => condition === 100);
      button.disabled = !affordable || used;
    });
  }

  function openWorkbench() {
    if (!running || HarveyGame.distance(game.player, game.dock) > 0.3) return;
    running = false;
    Object.keys(input).forEach(key => { input[key] = false; });
    $('workbench-status').textContent = 'Выбери модуль или ремонт.';
    syncWorkbench();
    $('workbench').showModal();
  }

  function closeWorkbench() {
    $('workbench').close();
    running = true;
    lastTime = performance.now();
    persist();
    renderer.domElement.focus();
  }

  function updateCamera(dt) {
    const player = game.player;
    const angle = player.heading + cameraOrbit;
    const target = new THREE.Vector3(player.x, 0.055, player.z);
    const wanted = new THREE.Vector3(
      player.x - Math.cos(angle) * cameraDistance,
      cameraHeight,
      player.z - Math.sin(angle) * cameraDistance,
    );
    camera.position.lerp(wanted, 1 - Math.exp(-dt * 7));
    camera.lookAt(target);
  }

  function updateEnemies(dt) {
    for (const enemy of game.enemies) {
      const robot = enemyRobots.get(enemy.id);
      enemy.heading = Math.atan2(game.player.z - enemy.z, game.player.x - enemy.x);
      enemy.attackCooldown = enemy.cooldown > 0.85 ? 0.05 : 0;
      robot.update(enemy, enemy.active && HarveyGame.distance(game.player, enemy) < 1.25, dt, elapsed);
      robot.root.rotation.z = enemy.active ? 0 : Math.PI * 0.42;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (running) {
      elapsed += dt;
      const actions = { ...input, interact: input.interact || pressed.interact, attack: input.attack || pressed.attack };
      pressed.interact = false;
      pressed.attack = false;
      HarveyGame.step(game, actions, dt);
      world.sync(game);
      world.update(elapsed);
      processEvents(now);
      if (now - lastSave >= 2000) {
        persist();
        lastSave = now;
      }
      if (game.gameOver && endingShown !== 'dead') {
        endingShown = 'dead';
        showScreen('dead');
      } else if (game.completed && endingShown !== 'complete') {
        endingShown = 'complete';
        showScreen('complete');
      }
    }
    playerRobot.update(game.player, running && (input.forward || input.back), dt, elapsed);
    updateEnemies(dt);
    updateCamera(dt);
    syncHUD();
    if (now > toastUntil) $('toast').classList.remove('visible');
    renderer.render(scene, camera);
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function bindKeyboard() {
    document.addEventListener('keydown', event => {
      if (event.code === 'Escape' && started && running) {
        event.preventDefault();
        showScreen('pause');
        return;
      }
      if (event.code === 'KeyF' && running) {
        event.preventDefault();
        openWorkbench();
        return;
      }
      const control = keyMap[event.code];
      if (!control || !running) return;
      event.preventDefault();
      input[control] = true;
      if (control === 'interact' || control === 'attack') pressed[control] = true;
    });
    document.addEventListener('keyup', event => {
      const control = keyMap[event.code];
      if (!control) return;
      event.preventDefault();
      input[control] = false;
    });
  }

  function bindTouch() {
    document.querySelectorAll('[data-control]').forEach(button => {
      const control = button.dataset.control;
      const release = () => { input[control] = false; };
      button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        input[control] = true;
        if (control === 'interact' || control === 'attack') pressed[control] = true;
      });
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
    });
  }

  function bindCamera() {
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Трёхмерный мир. W и S — движение, A и D — поворот, E — действие, пробел — удар.');
    canvas.addEventListener('pointerdown', event => {
      if (!running || event.pointerType === 'touch') return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      cameraOrbit -= (event.clientX - drag.x) * 0.006;
      cameraHeight = Math.max(0.16, Math.min(0.65, cameraHeight + (event.clientY - drag.y) * 0.002));
      drag.x = event.clientX;
      drag.y = event.clientY;
    });
    const release = () => { drag = null; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      cameraDistance = Math.max(0.28, Math.min(0.95, cameraDistance + event.deltaY * 0.0005));
    }, { passive: false });
  }

  function init() {
    game = readSave() || HarveyGame.createGame();
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
    softwareRenderer = /swiftshader|llvmpipe|software/i.test(gpu);
    pixelCap = softwareRenderer ? 0.75 : 1.5;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.shadowMap.enabled = !softwareRenderer;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
    $('stage').appendChild(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(48, 1, 0.005, 25);
    world = HarveyWorld.create(scene, game);
    playerRobot = HarveyRobot.build(false);
    scene.add(playerRobot.root);
    enemyRobots = new Map();
    for (const enemy of game.enemies) {
      const robot = HarveyRobot.build(true);
      robot.root.scale.setScalar(0.86);
      scene.add(robot.root);
      enemyRobots.set(enemy.id, robot);
    }
    world.sync(game);
    playerRobot.update(game.player, false, 0, 0);
    updateEnemies(0);
    updateCamera(1);
    resize();
    bindKeyboard();
    bindTouch();
    bindCamera();
    $('primary').addEventListener('click', resume);
    $('restart').addEventListener('click', () => { clearSave(); location.reload(); });
    $('pause').addEventListener('click', () => { if (running) { persist(); showScreen('pause'); } });
    $('workbench-control').addEventListener('click', openWorkbench);
    $('close-workbench').addEventListener('click', closeWorkbench);
    $('workbench').addEventListener('cancel', event => { event.preventDefault(); closeWorkbench(); });
    document.querySelectorAll('[data-recipe]').forEach(button => {
      button.addEventListener('click', () => {
        const crafted = HarveyGame.craft(game, button.dataset.recipe);
        $('workbench-status').textContent = crafted ? game.events[game.events.length - 1] : 'Недостаточно ресурсов или модуль уже установлен.';
        persist();
        syncWorkbench();
        syncHUD();
      });
    });
    $('screen').addEventListener('cancel', event => {
      event.preventDefault();
      if (started && !game.gameOver) resume();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && running) { persist(); showScreen('pause'); }
    });
    window.addEventListener('resize', resize);
    window.__harvey = { game, scene, camera, renderer, input, playerRobot, enemyRobots, showScreen, softwareRenderer };
    showScreen('start');
    requestAnimationFrame(frame);
  }

  try {
    init();
  } catch (error) {
    console.error(error);
    $('screen-kicker').textContent = 'Ошибка запуска';
    $('screen-title').textContent = 'Не удалось открыть мир';
    $('screen-text').textContent = 'Для игры нужен браузер с WebGL. Обнови браузер или включи аппаратное ускорение.';
    $('screen-detail').textContent = error.message;
    $('primary').hidden = true;
    $('restart').hidden = true;
    $('screen').showModal();
  }
})();
