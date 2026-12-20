/**
 * Hit The Bar — Wall players (human blockers) between ball and goal.
 *
 * Each entry in levels.json:
 *   { id, x, z, h, w?, d?, kit? }
 *   h = standing height in meters (typical 1.55–1.95; shorter = chip window)
 *   w/d optional collision width/depth (auto from height if omitted)
 *
 * Coordinate system: goal line z = 0, +z toward the taker.
 */
(function (HTB) {
  'use strict';

  const KITS = [
    { jersey: 0x1d4ed8, shorts: 0xf8fafc, skin: 0xe8b898 },
    { jersey: 0xb91c1c, shorts: 0x0f172a, skin: 0xc68642 },
    { jersey: 0x047857, shorts: 0xf8fafc, skin: 0xf1c27d },
    { jersey: 0xf59e0b, shorts: 0x1e293b, skin: 0xd4a574 },
    { jersey: 0x7c3aed, shorts: 0xf8fafc, skin: 0x8d5524 }
  ];

  const HEIGHT_PRESETS = [
    { id: 'short', label: 'Short', h: 1.55 },
    { id: 'avg', label: 'Average', h: 1.75 },
    { id: 'tall', label: 'Tall', h: 1.90 },
    { id: 'chip', label: 'Crouch', h: 1.35 }
  ];

  const DEFAULT_LAYOUT = [
    { id: 'P-L', x: -2.55, z: 4.0, h: 1.82, kit: 0 },
    { id: 'P-C', x: 0.00, z: 4.0, h: 1.35, kit: 1 },
    { id: 'P-R', x: 2.55, z: 4.0, h: 1.78, kit: 2 },
    { id: 'P-RL', x: -1.35, z: 6.5, h: 1.72, kit: 3 },
    { id: 'P-RR', x: 1.35, z: 6.5, h: 1.88, kit: 4 }
  ];

  const _closest = new THREE.Vector3();
  const _normal = new THREE.Vector3();

  function kitFor(def, index) {
    const i = def.kit != null ? Number(def.kit) : index;
    return KITS[((i % KITS.length) + KITS.length) % KITS.length];
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /** Normalize player def used by game + editor + JSON (no THREE required). */
  function normalizeDef(raw, index) {
    const h = clamp(Number(raw && raw.h) || 1.75, 1.05, 2.15);
    const w = raw && raw.w != null
      ? clamp(Number(raw.w), 0.28, 0.7)
      : clamp(0.38 + (h - 1.6) * 0.12, 0.34, 0.5);
    const d = raw && raw.d != null
      ? clamp(Number(raw.d), 0.22, 0.55)
      : 0.30;
    return {
      id: (raw && raw.id) || `P-${(index || 0) + 1}`,
      x: Number(raw && raw.x) || 0,
      z: Number(raw && raw.z) || 4,
      h,
      w,
      d,
      kit: raw && raw.kit != null ? Number(raw.kit) : (index || 0) % KITS.length
    };
  }

  function makeMat(color, extras) {
    return new THREE.MeshStandardMaterial(Object.assign({
      color,
      roughness: 0.72,
      metalness: 0.08,
      emissive: 0x000000
    }, extras || {}));
  }

  /**
   * Stylized wall player — legs, torso, arms, head — scaled to height h.
   * Collision uses the AABB of w × h × d on the def.
   */
  function buildMesh(def, index) {
    const n = normalizeDef(def, index);
    const kit = kitFor(n, index);
    const group = new THREE.Group();
    const mats = [];

    const skinMat = makeMat(kit.skin);
    const jerseyMat = makeMat(kit.jersey);
    const shortsMat = makeMat(kit.shorts);
    const bootMat = makeMat(0x111827);
    mats.push(skinMat, jerseyMat, shortsMat, bootMat);

    const H = n.h;
    const bodyW = n.w * 0.85;
    const headR = H * 0.072;
    const torsoH = H * 0.30;
    const pelvisH = H * 0.10;
    const legH = H * 0.46;
    const armH = H * 0.28;
    const shoulderY = legH + pelvisH + torsoH * 0.85;

    // Boots + legs
    const legGeo = new THREE.CylinderGeometry(bodyW * 0.16, bodyW * 0.18, legH * 0.92, 8);
    [-1, 1].forEach((side) => {
      const boot = new THREE.Mesh(
        new THREE.BoxGeometry(bodyW * 0.28, H * 0.04, n.d * 0.7),
        bootMat
      );
      boot.position.set(side * bodyW * 0.18, H * 0.02, n.d * 0.05);
      boot.castShadow = true;
      group.add(boot);

      const leg = new THREE.Mesh(legGeo, shortsMat);
      leg.position.set(side * bodyW * 0.18, legH * 0.48, 0);
      leg.castShadow = true;
      group.add(leg);
    });

    // Pelvis / shorts
    const pelvis = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.95, pelvisH, n.d * 0.75),
      shortsMat
    );
    pelvis.position.set(0, legH + pelvisH * 0.4, 0);
    pelvis.castShadow = true;
    group.add(pelvis);

    // Torso (jersey)
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW, torsoH, n.d * 0.7),
      jerseyMat
    );
    torso.position.set(0, legH + pelvisH + torsoH * 0.5, 0);
    torso.castShadow = true;
    group.add(torso);

    // Arms
    const armGeo = new THREE.CylinderGeometry(bodyW * 0.1, bodyW * 0.11, armH, 7);
    [-1, 1].forEach((side) => {
      const arm = new THREE.Mesh(armGeo, jerseyMat);
      arm.position.set(side * (bodyW * 0.58), shoulderY - armH * 0.25, 0);
      arm.rotation.z = side * 0.18;
      arm.castShadow = true;
      group.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(bodyW * 0.11, 8, 8), skinMat);
      hand.position.set(side * (bodyW * 0.62), shoulderY - armH * 0.55, 0);
      group.add(hand);
    });

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 12, 12), skinMat);
    head.position.set(0, H - headR * 1.05, 0);
    head.castShadow = true;
    group.add(head);

    // Hair cap
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(headR * 1.02, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      makeMat(0x1c1917)
    );
    mats.push(hair.material);
    hair.position.copy(head.position);
    hair.position.y += headR * 0.08;
    group.add(hair);

    group.position.set(n.x, 0, n.z);

    return {
      def: n,
      mesh: group,
      mat: jerseyMat,
      mats,
      setEmissive(hex) {
        for (let i = 0; i < mats.length; i++) mats[i].emissive.setHex(hex);
      },
      decayEmissive(factor) {
        for (let i = 0; i < mats.length; i++) mats[i].emissive.multiplyScalar(factor);
      }
    };
  }

  function resolveCollisions(body, ballRadius, blockers, contactImpulse, info) {
    for (let i = 0; i < blockers.length; i++) {
      const blk = blockers[i];
      const d = blk.def;
      const hx = d.w * 0.5;
      const hy = d.h * 0.5;
      const hz = d.d * 0.5;
      const cx = d.x;
      const cy = d.h * 0.5;
      const cz = d.z;

      _closest.set(
        THREE.MathUtils.clamp(body.pos.x, cx - hx, cx + hx),
        THREE.MathUtils.clamp(body.pos.y, cy - hy, cy + hy),
        THREE.MathUtils.clamp(body.pos.z, cz - hz, cz + hz)
      );

      _normal.subVectors(body.pos, _closest);
      const dist = _normal.length();
      if (dist >= ballRadius || dist < 1e-6) {
        if (dist < 1e-6) {
          const ox = hx - Math.abs(body.pos.x - cx);
          const oy = hy - Math.abs(body.pos.y - cy);
          const oz = hz - Math.abs(body.pos.z - cz);
          if (ox <= oy && ox <= oz) {
            _normal.set(body.pos.x >= cx ? 1 : -1, 0, 0);
            body.pos.x = cx + (hx + ballRadius + 0.002) * _normal.x;
          } else if (oy <= ox && oy <= oz) {
            _normal.set(0, body.pos.y >= cy ? 1 : -1, 0);
            body.pos.y = cy + (hy + ballRadius + 0.002) * _normal.y;
          } else {
            _normal.set(0, 0, body.pos.z >= cz ? 1 : -1);
            body.pos.z = cz + (hz + ballRadius + 0.002) * _normal.z;
          }
          const impact = contactImpulse(body, _normal, 0.48, 0.4);
          if (impact > 0.3 && !info.blocker && !info.seg) {
            info.blocker = blk;
            info.impact = impact;
            info.point.copy(_closest);
          }
        }
        continue;
      }

      _normal.multiplyScalar(1 / dist);
      body.pos.copy(_closest).addScaledVector(_normal, ballRadius + 0.002);
      // Players: slightly softer than posts, more friction (kit / body)
      const impact = contactImpulse(body, _normal, 0.48, 0.4);
      if (impact > 0.3 && !info.blocker && !info.seg) {
        info.blocker = blk;
        info.impact = impact;
        info.point.copy(_closest);
      }
    }
  }

  function disposeBlocker(blk) {
    blk.mesh.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }

  function create(scene, layout) {
    if (typeof THREE === 'undefined') {
      throw new Error('HTB.Blockers.create requires THREE.js');
    }
    let blockers = [];
    let currentLayout = [];

    function clear() {
      for (let i = 0; i < blockers.length; i++) {
        scene.remove(blockers[i].mesh);
        disposeBlocker(blockers[i]);
      }
      blockers = [];
      currentLayout = [];
    }

    function setLayout(defs) {
      clear();
      const list = Array.isArray(defs) ? defs : [];
      currentLayout = list.map((def, i) => normalizeDef(def, i));
      blockers = currentLayout.map((def, i) => {
        const blk = buildMesh(def, i);
        scene.add(blk.mesh);
        return blk;
      });
    }

    setLayout(layout || []);

    return {
      get list() { return blockers; },
      get layout() { return currentLayout; },
      setLayout,
      clear,
      resolve(body, ballRadius, contactImpulse, info) {
        resolveCollisions(body, ballRadius, blockers, contactImpulse, info);
      },
      decayEmissive(factor) {
        for (let i = 0; i < blockers.length; i++) {
          blockers[i].decayEmissive(factor);
        }
      }
    };
  }

  HTB.Blockers = {
    DEFAULT_LAYOUT,
    HEIGHT_PRESETS,
    KITS,
    normalizeDef,
    create
  };
})(window.HTB = window.HTB || {});
