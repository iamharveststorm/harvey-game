(function (root) {
  function randomSource(seed) {
    return function () {
      seed |= 0;
      seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function mat(color, roughness = 0.85, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  function mesh(geometry, material, parent, x, y, z) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  function groundTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const random = randomSource(47);
    ctx.fillStyle = '#4d5142';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i += 1) {
      const light = 38 + Math.floor(random() * 25);
      ctx.fillStyle = `rgba(${light + 12},${light + 15},${light},${0.12 + random() * 0.2})`;
      const size = 1 + random() * 4;
      ctx.fillRect(random() * 512, random() * 512, size, size);
    }
    ctx.strokeStyle = 'rgba(37,35,29,.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 22; i += 1) {
      ctx.beginPath();
      let x = random() * 512;
      let y = random() * 512;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j += 1) {
        x += (random() - 0.5) * 70;
        y += random() * 35;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(5, 5);
    texture.anisotropy = 4;
    return texture;
  }

  function addLights(scene) {
    scene.add(new THREE.HemisphereLight(0xb9d2d3, 0x333126, 0.65));
    const sun = new THREE.DirectionalLight(0xffd6a0, 1.25);
    sun.position.set(-3, 5, -2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 12 });
    sun.shadow.bias = -0.0003;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x7ab4c2, 0.45);
    rim.position.set(2, 1, 3);
    scene.add(rim);
  }

  function addGround(scene) {
    const material = new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 0.98, color: 0xb4b39b });
    const ground = mesh(new THREE.PlaneGeometry(5.2, 5.2), material, scene, 0, -0.003, 0);
    ground.rotation.x = -Math.PI / 2;
    ground.castShadow = false;
    const path = mesh(new THREE.PlaneGeometry(4.5, 0.42), mat(0x625d4d, 1), scene, 0, -0.001, -1.55);
    path.rotation.x = -Math.PI / 2;
    path.rotation.z = -0.12;
    path.castShadow = false;
  }

  function addGrass(scene) {
    const random = randomSource(91);
    const geometry = new THREE.ConeGeometry(0.008, 0.14, 3);
    geometry.translate(0, 0.07, 0);
    const grass = new THREE.InstancedMesh(geometry, mat(0x3d552f, 0.95), 430);
    const transform = new THREE.Object3D();
    for (let i = 0; i < 430; i += 1) {
      transform.position.set((random() - 0.5) * 5, 0, (random() - 0.5) * 5);
      const scale = 0.45 + random() * 1.3;
      transform.scale.set(0.6 + random(), scale, 0.6 + random());
      transform.rotation.set((random() - 0.5) * 0.2, random() * Math.PI, (random() - 0.5) * 0.28);
      transform.updateMatrix();
      grass.setMatrixAt(i, transform.matrix);
    }
    grass.receiveShadow = true;
    scene.add(grass);
  }

  function addForest(scene) {
    const random = randomSource(17);
    const bark = mat(0x403b32, 0.96);
    const leaves = mat(0x354b3b, 0.94);
    for (let i = 0; i < 26; i += 1) {
      const angle = i / 26 * Math.PI * 2;
      const radius = 2.65 + random() * 1.2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = 1.3 + random() * 2.3;
      const trunk = mesh(new THREE.CylinderGeometry(0.06, 0.1, height, 7), bark, scene, x, height / 2, z);
      trunk.rotation.z = (random() - 0.5) * 0.1;
      for (let j = 0; j < 3; j += 1) {
        const crown = mesh(new THREE.IcosahedronGeometry(0.35 + random() * 0.35, 1), leaves, scene, x + (random() - 0.5) * 0.3, height * (0.65 + j * 0.13), z + (random() - 0.5) * 0.3);
        crown.scale.y = 0.7;
      }
    }
  }

  function addObstacles(scene, game) {
    const stump = game.obstacles.find(item => item.id === 'stump');
    mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.42, 11), mat(0x4a4032, 0.95), scene, stump.x, 0.21, stump.z);
    const wall = game.obstacles.find(item => item.id === 'wall');
    const concrete = mat(0x77766b, 0.98);
    const slab = mesh(new THREE.BoxGeometry(0.62, 0.32, 0.12), concrete, scene, wall.x, 0.16, wall.z);
    slab.rotation.y = 0.18;
    for (let i = 0; i < 4; i += 1) {
      const rod = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.25, 5), mat(0x5b3b2c, 0.7, 0.5), scene, wall.x - 0.23 + i * 0.15, 0.4, wall.z);
      rod.rotation.z = (i - 2) * 0.09;
    }
  }

  function addDock(scene, dock) {
    const group = new THREE.Group();
    group.position.set(dock.x, 0, dock.z);
    scene.add(group);
    mesh(new THREE.BoxGeometry(0.064, 0.004, 0.056), mat(0x30373a, 0.5, 0.4), group, 0, 0.002, 0);
    mesh(new THREE.BoxGeometry(0.008, 0.067, 0.06), mat(0x394247, 0.5, 0.3), group, 0.144, 0.0335, 0);
    const glow = new THREE.MeshStandardMaterial({ color: 0x77e9e5, emissive: 0x4acbc8, emissiveIntensity: 1.5 });
    mesh(new THREE.SphereGeometry(0.006, 10, 8), glow, group, 0.14, 0.06, 0);
    const ring = mesh(new THREE.RingGeometry(0.2, 0.205, 48), new THREE.MeshBasicMaterial({ color: 0x76dcd5, transparent: true, opacity: 0.42, side: THREE.DoubleSide }), group, 0.07, 0.001, 0);
    ring.rotation.x = -Math.PI / 2;
    ring.castShadow = false;
    return ring;
  }

  function addItems(scene, game) {
    const items = new Map();
    for (const item of game.items) {
      const group = new THREE.Group();
      group.position.set(item.x, 0.025, item.z);
      scene.add(group);
      if (item.kind === 'cell') {
        const cell = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.065, 16), mat(0x317f95, 0.4, 0.25), group, 0, 0, 0);
        cell.rotation.z = Math.PI / 2;
        mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.002, 12), mat(0xb5b8ae, 0.3, 0.8), group, 0.033, 0, 0).rotation.z = Math.PI / 2;
      } else if (item.kind === 'metal') {
        const plate = mesh(new THREE.BoxGeometry(0.045, 0.008, 0.025), mat(0x8b7c67, 0.48, 0.65), group, 0, 0, 0);
        plate.rotation.y = 0.35;
        mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.02, 8), mat(0x787d7c, 0.4, 0.7), group, 0.012, 0.012, 0).rotation.z = 0.5;
      } else if (item.kind === 'electronics') {
        mesh(new THREE.BoxGeometry(0.032, 0.003, 0.026), mat(0x285c40, 0.55), group, 0, 0, 0);
        mesh(new THREE.BoxGeometry(0.011, 0.004, 0.011), mat(0x171d1f, 0.4, 0.2), group, 0, 0.003, 0);
      } else {
        mesh(new THREE.BoxGeometry(0.038, 0.004, 0.03), mat(0x235b42, 0.55), group, 0, 0, 0);
        mesh(new THREE.BoxGeometry(0.014, 0.005, 0.014), mat(0x171d1f, 0.4, 0.2), group, 0, 0.004, 0);
        const antenna = mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.055, 6), mat(0xb5a36c, 0.35, 0.75), group, 0.012, 0.029, 0);
        antenna.rotation.z = -0.2;
      }
      const haloColors = { cell: 0xf0ad52, metal: 0xd1b88b, electronics: 0x72dcd6, module: 0x72dcd6 };
      const halo = mesh(new THREE.RingGeometry(0.045, 0.049, 28), new THREE.MeshBasicMaterial({ color: haloColors[item.kind], transparent: true, opacity: 0.65, side: THREE.DoubleSide }), group, 0, -0.023, 0);
      halo.rotation.x = -Math.PI / 2;
      halo.castShadow = false;
      items.set(item.id, group);
    }
    return items;
  }

  function addDust(scene) {
    const random = randomSource(123);
    const points = [];
    for (let i = 0; i < 150; i += 1) points.push((random() - 0.5) * 5, 0.05 + random() * 1.2, (random() - 0.5) * 5);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const dust = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xe8d5a6, size: 0.008, transparent: true, opacity: 0.42, depthWrite: false }));
    scene.add(dust);
    return dust;
  }

  function create(scene, game) {
    scene.background = new THREE.Color(0x526460);
    scene.fog = new THREE.FogExp2(0x526460, 0.24);
    addLights(scene);
    addGround(scene);
    addGrass(scene);
    addForest(scene);
    addObstacles(scene, game);
    const dockRing = addDock(scene, game.dock);
    const items = addItems(scene, game);
    const dust = addDust(scene);
    return {
      sync(current) {
        for (const item of current.items) items.get(item.id).visible = !item.collected;
      },
      update(elapsed) {
        dust.rotation.y = elapsed * 0.008;
        dockRing.material.opacity = 0.32 + Math.sin(elapsed * 2) * 0.12;
        for (const [id, group] of items) {
          if (group.visible) group.rotation.y = elapsed * 0.4 + (id === 'module' ? 1 : 0);
        }
      },
    };
  }

  root.HarveyWorld = { create };
})(typeof globalThis !== 'undefined' ? globalThis : this);
