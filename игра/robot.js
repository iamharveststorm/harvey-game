(function (root) {
  const HM = root.HARVEY_MINI;
  if (!HM) throw new Error('Не загружены CAD-меши Харви');
  const G = HM.geo.G;
  const GX = HM.geo.GX;
  const GY = HM.geo.GY;
  const D = Math.PI / 180;
  const COX = G.cox;
  const FEM = G.fem;
  const L2 = G.tib - G.foot_r;
  const REACH = COX + FEM * Math.cos(20 * D);
  const ZJ = G.tib - FEM * Math.sin(20 * D);
  const mounts = Object.entries(G.mounts).map(([name, value]) => ({ name, x: value[0], y: value[1], yaw: value[2] }));
  const tripod = ['RF', 'LM', 'RB'];
  const geometries = new Map();

  function material(color, roughness, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  function palette(hostile) {
    return {
      orange: material(hostile ? 0x553b31 : 0xe66724, 0.58),
      grey: material(hostile ? 0x292b2c : 0x394047, 0.42, 0.18),
      servo: material(0x15171a, 0.38, 0.2),
      tpu: material(0x111315, 0.9),
      pcb: material(0x24583d, 0.56),
      battery: material(0x236b83, 0.38, 0.1),
      screen: new THREE.MeshStandardMaterial({
        color: hostile ? 0xff6555 : 0x6ee7ef,
        emissive: hostile ? 0xff281c : 0x48d9e5,
        emissiveIntensity: 1.1,
      }),
    };
  }

  function geometry(data) {
    if (geometries.has(data.v)) return geometries.get(data.v);
    const binary = atob(data.v);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const packed = new Int16Array(bytes.buffer);
    const positions = new Float32Array(packed.length);
    for (let i = 0; i < packed.length; i += 1) positions[i] = packed[i] * data.s;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    geometries.set(data.v, geo);
    return geo;
  }

  function part(name, materials) {
    const group = new THREE.Group();
    for (const data of HM.meshes[name] || []) {
      const mesh = new THREE.Mesh(geometry(data), materials[data.m] || materials.orange);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  function legIK(leg, foot) {
    const dx = foot.x - leg.x;
    const dy = foot.y - leg.y;
    const angle = leg.yaw * D;
    const lx = Math.cos(angle) * dx + Math.sin(angle) * dy;
    const ly = -Math.sin(angle) * dx + Math.cos(angle) * dy;
    const qc = Math.atan2(ly, lx);
    const rr = Math.hypot(lx, ly) - COX;
    const h = foot.z - ZJ;
    const raw = Math.hypot(rr, h);
    const d = Math.min(Math.max(raw, Math.abs(L2 - FEM) + 0.001), FEM + L2 - 0.001);
    const qf = Math.atan2(h, rr) + Math.acos(Math.max(-1, Math.min(1, (FEM * FEM + d * d - L2 * L2) / (2 * FEM * d))));
    const qk = -(Math.PI - Math.acos(Math.max(-1, Math.min(1, (FEM * FEM + L2 * L2 - d * d) / (2 * FEM * L2)))));
    return { qc, qf, qk };
  }

  function build(hostile = false) {
    const root = new THREE.Group();
    const frame = new THREE.Group();
    frame.rotation.x = -Math.PI / 2;
    frame.scale.setScalar(0.001);
    root.add(frame);
    const torso = new THREE.Group();
    torso.position.z = ZJ;
    frame.add(torso);
    const materials = palette(hostile);
    torso.add(part('torso', materials));
    const legs = mounts.map(leg => {
      const coxa = new THREE.Group();
      coxa.position.set(leg.x, leg.y, 0);
      torso.add(coxa);
      coxa.add(part('leg_coxa', materials));
      const femur = new THREE.Group();
      femur.position.set(COX, 0, 0);
      coxa.add(femur);
      femur.add(part('leg_femur', materials));
      const knee = new THREE.Group();
      knee.position.set(FEM, 0, 0);
      femur.add(knee);
      knee.add(part('leg_tibia', materials));
      return { ...leg, coxa, femur, knee };
    });
    const arms = ['L', 'R'].map(side => {
      const sign = side === 'L' ? 1 : -1;
      const yaw = new THREE.Group();
      yaw.position.set(...G.arm_s[side]);
      torso.add(yaw);
      yaw.add(part(`${side}_ay`, materials));
      const lift = new THREE.Group();
      yaw.add(lift);
      lift.add(part(`${side}_up`, materials));
      const elbow = new THREE.Group();
      elbow.position.set(G.a1, 0, 0);
      lift.add(elbow);
      elbow.add(part(`${side}_fore`, materials));
      const hand = new THREE.Group();
      hand.position.set(G.fore, 0, 0);
      elbow.add(hand);
      hand.add(part(`${side}_hand`, materials));
      const jaw = new THREE.Group();
      jaw.position.set(GX, sign * GY, 0);
      hand.add(jaw);
      jaw.add(part(`${side}_jaw`, materials));
      yaw.rotation.z = sign * 8 * D;
      lift.rotation.y = -50 * D;
      elbow.rotation.y = 130 * D;
      jaw.rotation.z = sign * 10 * D;
      return { side, sign, yaw, lift, elbow, jaw };
    });
    const eyes = ['L', 'R'].map(side => {
      const eye = new THREE.Group();
      eye.position.set(...G.eye[side]);
      torso.add(eye);
      eye.add(part(`${side}_eye`, materials));
      return { side, sign: side === 'L' ? 1 : -1, eye };
    });
    let phase = 0;
    let stride = 0;

    function update(player, moving, dt, elapsed) {
      root.position.set(player.x, 0, player.z);
      root.rotation.y = -player.heading;
      phase += dt * (moving ? 8 : 2);
      stride += ((moving ? 1 : 0) - stride) * Math.min(1, dt * 9);
      for (const leg of legs) {
        const offset = (tripod.includes(leg.name) ? 0 : Math.PI) + phase;
        const foot = new THREE.Vector3(
          leg.x + (REACH + Math.cos(offset) * 10 * stride) * Math.cos(leg.yaw * D),
          leg.y + (REACH + Math.cos(offset) * 10 * stride) * Math.sin(leg.yaw * D),
          G.foot_r + Math.max(0, Math.sin(offset)) * 8 * stride,
        );
        const q = legIK(leg, foot);
        leg.coxa.rotation.z = leg.yaw * D + q.qc;
        leg.femur.rotation.y = -q.qf;
        leg.knee.rotation.y = -q.qk;
      }
      for (const arm of arms) {
        const attack = player.attackCooldown > 0 ? 24 * D : 0;
        arm.lift.rotation.y = -50 * D - attack;
        arm.elbow.rotation.y = 130 * D + attack * 1.4;
      }
      for (const eye of eyes) eye.eye.rotation.x = eye.sign * Math.sin(elapsed * 0.8) * 4 * D;
      torso.position.z = ZJ + Math.sin(phase * 2) * 0.8 * stride;
    }

    return { root, update, arms, legs, eyes };
  }

  root.HarveyRobot = { build, ZJ };
})(typeof globalThis !== 'undefined' ? globalThis : this);
