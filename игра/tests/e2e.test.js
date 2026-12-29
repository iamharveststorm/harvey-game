const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '../..');
const CHROME = process.env.CHROME_EXE || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function serveWorkspace() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.resolve(ROOT, `.${pathname}`);
    if (!file.startsWith(`${ROOT}${path.sep}`)) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).on('error', () => response.writeHead(404).end()).pipe(response);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function launchChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'harvey-game-'));
  const child = spawn(CHROME, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--window-size=1280,720', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let wsUrl;
  try {
    wsUrl = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Chrome DevTools endpoint timeout')), 15000);
      child.stderr.on('data', chunk => {
        const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/);
        if (match) {
          clearTimeout(timeout);
          resolve(match[1]);
        }
      });
      child.once('error', reject);
      child.once('exit', code => {
        clearTimeout(timeout);
        reject(new Error(`Chrome exited: ${code}`));
      });
    });
    return { child, profile, wsUrl };
  } catch (error) {
    child.kill();
    if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    fs.rmSync(profile, { recursive: true, force: true });
    throw error;
  }
}

class CDP {
  constructor(socket) {
    this.socket = socket;
    this.serial = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
      if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') this.consoleErrors.push(message.params.args.map(arg => arg.value || arg.description).join(' '));
    };
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    return new CDP(socket);
  }

  send(method, params = {}, sessionId) {
    const id = ++this.serial;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify(message));
    });
  }

  close() {
    this.socket.close();
  }
}

async function waitFor(cdp, session, expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(cdp, session, expression)) return;
    await delay(100);
  }
  throw new Error(`Timeout: ${expression}`);
}

async function evaluate(cdp, session, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, userGesture: true }, session);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

async function click(cdp, session, selector) {
  const point = await evaluate(cdp, session, `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 }, session);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 }, session);
}

async function key(cdp, session, type, code) {
  const codes = { KeyW: ['w', 87], KeyE: ['e', 69], KeyF: ['f', 70], Space: [' ', 32] };
  const [value, virtual] = codes[code];
  await cdp.send('Input.dispatchKeyEvent', { type, key: value, code, windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual }, session);
}

async function tap(cdp, session, code) {
  await key(cdp, session, 'keyDown', code);
  await delay(60);
  await key(cdp, session, 'keyUp', code);
}

test('real browser workflow: move, collect, fight, finish, fail and restart', { timeout: 180000 }, async t => {
  if (!fs.existsSync(CHROME)) {
    t.skip('Chrome not found; set CHROME_EXE');
    return;
  }
  const server = await serveWorkspace();
  let chrome;
  let cdp;
  let session;
  t.after(() => {
    if (cdp) cdp.close();
    if (chrome) {
      chrome.child.kill();
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(chrome.child.pid), '/T', '/F'], { stdio: 'ignore' });
      fs.rmSync(chrome.profile, { recursive: true, force: true });
    }
    server.close();
  });
  chrome = await launchChrome();
  cdp = await CDP.connect(chrome.wsUrl);
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    session = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await cdp.send('Page.enable', {}, session);
    await cdp.send('Runtime.enable', {}, session);
    const address = server.address();
    const url = `http://127.0.0.1:${address.port}/${encodeURIComponent('игра')}/index.html`;
    await cdp.send('Page.navigate', { url }, session);
    await waitFor(cdp, session, `window.__harvey && document.getElementById('screen').open`);
    const footHeights = await evaluate(cdp, session, `__harvey.playerRobot.legs.map(leg => leg.knee.localToWorld(new THREE.Vector3(HARVEY_MINI.geo.G.tib - HARVEY_MINI.geo.G.foot_r, 0, 0)).y)`);
    assert.equal(footHeights.length, 6);
    for (const height of footHeights) assert.ok(Math.abs(height - 0.005) < 0.002, `foot height: ${height}; all: ${footHeights}`);

    await click(cdp, session, '#primary');
    const startX = await evaluate(cdp, session, '__harvey.game.player.x');
    const startCharge = await evaluate(cdp, session, '__harvey.game.player.charge');
    await key(cdp, session, 'keyDown', 'KeyW');
    try {
      await waitFor(cdp, session, `__harvey.game.player.x > ${startX} + 0.04`);
    } finally {
      await key(cdp, session, 'keyUp', 'KeyW');
    }
    const movedX = await evaluate(cdp, session, '__harvey.game.player.x');
    const movingFeet = await evaluate(cdp, session, `__harvey.playerRobot.legs.map(leg => leg.knee.localToWorld(new THREE.Vector3(HARVEY_MINI.geo.G.tib - HARVEY_MINI.geo.G.foot_r, 0, 0)).y)`);
    assert.ok(movingFeet.filter(height => Math.abs(height - 0.005) < 0.002).length >= 3, `moving support: ${movingFeet}`);
    assert.ok(Math.max(...movingFeet) < 0.015, `moving lift: ${movingFeet}`);
    assert.ok(await evaluate(cdp, session, `__harvey.game.player.charge < ${startCharge}`));

    await click(cdp, session, '#pause');
    const paused = await evaluate(cdp, session, '({ x: __harvey.game.player.x, charge: __harvey.game.player.charge })');
    await delay(250);
    assert.deepEqual(await evaluate(cdp, session, '({ x: __harvey.game.player.x, charge: __harvey.game.player.charge })'), paused);
    await click(cdp, session, '#primary');

    await evaluate(cdp, session, `__harvey.game.player.z = __harvey.game.items.find(i => i.id === 'cell').z`);
    await key(cdp, session, 'keyDown', 'KeyW');
    try {
      await waitFor(cdp, session, `(() => { const g = __harvey.game; const c = g.items.find(i => i.id === 'cell'); return HarveyGame.distance(g.player, c) < 0.1; })()`);
    } finally {
      await key(cdp, session, 'keyUp', 'KeyW');
    }
    await tap(cdp, session, 'KeyE');
    await waitFor(cdp, session, `__harvey.game.items.find(i => i.id === 'cell').collected`);
    assert.equal(await evaluate(cdp, session, `__harvey.game.items.find(i => i.id === 'cell').collected`), true, JSON.stringify(await evaluate(cdp, session, `({ player: __harvey.game.player, cell: __harvey.game.items[0], input: __harvey.input, events: __harvey.game.events, dialog: document.getElementById('screen').open })`)));
    assert.equal(await evaluate(cdp, session, `document.querySelector('#toast').textContent.includes('+35')`), true);

    await evaluate(cdp, session, `(() => { const g = __harvey.game; const e = g.enemies[0]; Object.assign(g.player, { x: e.x - 0.2, z: e.z, heading: 0 }); e.cooldown = 0; })()`);
    await tap(cdp, session, 'Space');
    await waitFor(cdp, session, '__harvey.game.enemies[0].health === 40');
    assert.equal(await evaluate(cdp, session, '__harvey.game.enemies[0].health'), 40);
    await delay(1100);
    assert.ok(await evaluate(cdp, session, '__harvey.game.player.health < 100'));

    await evaluate(cdp, session, `(() => { const g = __harvey.game; Object.assign(g.player, { x: g.dock.x, z: g.dock.z }); Object.assign(g.inventory, { metal: 4, electronics: 2, cells: 1 }); })()`);
    await tap(cdp, session, 'KeyF');
    await waitFor(cdp, session, `document.getElementById('workbench').open`);
    await click(cdp, session, '[data-recipe="speed"]');
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.speedModule'), true);
    await click(cdp, session, '[data-recipe="battery"]');
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.maxCharge'), 150);
    await click(cdp, session, '[data-recipe="repair"]');
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.legs.every(value => value === 100)'), true);
    await click(cdp, session, '#close-workbench');
    assert.equal(await evaluate(cdp, session, `localStorage.getItem('harvey-residual-signal-v1') !== null`), true);
    await cdp.send('Page.reload', { ignoreCache: true }, session);
    await waitFor(cdp, session, `window.__harvey && document.getElementById('screen').open`);
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.speedModule'), true);
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.maxCharge'), 150);
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.legs.every(value => value === 100)'), true);
    await click(cdp, session, '#primary');

    await evaluate(cdp, session, `(() => { const g = __harvey.game; const m = g.items.find(i => i.id === 'module'); Object.assign(g.player, { x: m.x, z: m.z }); })()`);
    await tap(cdp, session, 'KeyE');
    await waitFor(cdp, session, '__harvey.game.player.module');
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.module'), true);
    await waitFor(cdp, session, `document.getElementById('module').textContent.includes('установлен')`);
    assert.equal(await evaluate(cdp, session, `document.querySelector('#objective').textContent.includes('станции')`), true);

    await evaluate(cdp, session, `(() => { const g = __harvey.game; Object.assign(g.player, { x: g.dock.x, z: g.dock.z }); })()`);
    await tap(cdp, session, 'KeyE');
    await waitFor(cdp, session, `document.getElementById('screen-title').textContent === 'След найден'`);
    assert.equal(await evaluate(cdp, session, '__harvey.game.completed'), true);
    await click(cdp, session, '#primary');

    await evaluate(cdp, session, '__harvey.game.player.charge = 0.001');
    await waitFor(cdp, session, `document.getElementById('screen-title').textContent === 'Заряд исчерпан'`);
    await click(cdp, session, '#primary');
    await waitFor(cdp, session, `window.__harvey && document.getElementById('screen').open && document.getElementById('screen-title').textContent === 'Сигнал ещё не исчез'`);
    assert.equal(await evaluate(cdp, session, '__harvey.game.player.charge'), 78);

    for (const width of [320, 768, 1024, 1440]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width <= 768 }, session);
      assert.equal(await evaluate(cdp, session, 'document.documentElement.scrollWidth <= window.innerWidth'), true, `overflow at ${width}`);
      if (width <= 768) assert.equal(await evaluate(cdp, session, `getComputedStyle(document.querySelector('.touch-controls')).display`), 'flex');
      if (width === 320) {
        await click(cdp, session, '#primary');
        const beforeTouch = await evaluate(cdp, session, '__harvey.game.player.x');
        const point = await evaluate(cdp, session, `(() => { const r = document.querySelector('[data-control="forward"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] }, session);
        await delay(1500);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, session);
        await waitFor(cdp, session, `__harvey.game.player.x > ${beforeTouch + 0.01}`);
      }
    }
    const gameDir = path.join(ROOT, 'игра');
    const built = spawnSync(process.execPath, ['build.js'], { cwd: gameDir, encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    await cdp.send('Page.navigate', { url: pathToFileURL(path.join(gameDir, 'Харви — Остаточный сигнал.html')).href }, session);
    await waitFor(cdp, session, `window.__harvey && document.getElementById('screen').open`);
    const resources = await evaluate(cdp, session, `performance.getEntriesByType('resource').map(entry => entry.name)`);
    assert.ok(resources.every(resource => resource.startsWith('file:') || resource.startsWith('data:')), resources.join('\n'));
    await click(cdp, session, '#primary');
    const standaloneX = await evaluate(cdp, session, '__harvey.game.player.x');
    await key(cdp, session, 'keyDown', 'KeyW');
    await delay(1000);
    await key(cdp, session, 'keyUp', 'KeyW');
    await waitFor(cdp, session, `__harvey.game.player.x > ${standaloneX + 0.01}`);
    const packaged = spawnSync('C:/venvs/harvey-cad/Scripts/python.exe', ['package_model.py'], { cwd: gameDir, encoding: 'utf8' });
    assert.equal(packaged.status, 0, packaged.stderr);
    await cdp.send('Page.navigate', { url: pathToFileURL(path.join(gameDir, 'модель', 'harvey.html')).href }, session);
    await waitFor(cdp, session, 'Boolean(window.__harveyViewer)');
    assert.equal(await evaluate(cdp, session, '__harveyViewer.robot.legs.length'), 6);
    const viewerResources = await evaluate(cdp, session, `performance.getEntriesByType('resource').map(entry => entry.name)`);
    assert.ok(viewerResources.every(resource => resource.startsWith('file:') || resource.startsWith('data:')), viewerResources.join('\n'));
    await click(cdp, session, '[data-view="side"]');
    await click(cdp, session, '#gait');
    await waitFor(cdp, session, `document.getElementById('gait').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(cdp.exceptions, []);
    assert.deepEqual(cdp.consoleErrors, []);
  } finally {
    await server.close();
  }
});
