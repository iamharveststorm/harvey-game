(function () {
  const stage = document.getElementById('stage');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  const software = /swiftshader|llvmpipe|software/i.test(gpu);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x172123);
  scene.fog = new THREE.FogExp2(0x172123, 1.4);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.001, 10);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.set(0.025, 0.055, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.18;
  controls.maxDistance = 0.85;
  controls.maxPolarAngle = Math.PI * 0.495;
  scene.add(new THREE.HemisphereLight(0xc4d7d5, 0x272a23, 1.05));
  const key = new THREE.DirectionalLight(0xffd8a8, 1.8);
  key.position.set(0.4, 0.7, -0.25);
  key.castShadow = !software;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -0.3, right: 0.3, top: 0.3, bottom: -0.3, near: 0.01, far: 2 });
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x75c8d2, 0.9);
  rim.position.set(-0.4, 0.25, 0.35);
  scene.add(rim);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(0.3, 80), new THREE.MeshStandardMaterial({ color: 0x3b4642, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.295, 0.298, 80), new THREE.MeshBasicMaterial({ color: 0x7b9b8f, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.0002;
  scene.add(ring);
  const robot = HarveyRobot.build(false);
  scene.add(robot.root);
  const player = { x: 0, z: 0, heading: 0, attackCooldown: 0 };
  let moving = false;
  let elapsed = 0;
  let previous = performance.now();
  const views = {
    hero: [0.3, 0.18, -0.32],
    side: [0.02, 0.15, 0.39],
    top: [0.02, 0.44, 0.001],
  };
  function setView(name) {
    camera.position.set(...views[name]);
    controls.target.set(0.025, 0.055, 0);
    controls.update();
  }
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  document.getElementById('gait').addEventListener('click', event => {
    moving = !moving;
    event.currentTarget.setAttribute('aria-pressed', String(moving));
    event.currentTarget.textContent = moving ? 'Остановить походку' : 'Включить походку';
  });
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, software ? 1 : 1.5));
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - previous) / 1000);
    previous = now;
    elapsed += dt;
    robot.update(player, moving, dt, elapsed);
    controls.update();
    renderer.render(scene, camera);
  }
  setView('hero');
  resize();
  robot.update(player, false, 0, 0);
  window.__harveyViewer = { robot, renderer, scene, camera, setView };
  requestAnimationFrame(frame);
})();
