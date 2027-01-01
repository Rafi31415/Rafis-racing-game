import * as THREE from 'three';
import { createTerrainMicroPBR, createConcretePBR, createMetalPBR } from './textures.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Multi-part articulated human cheering crowd (legs, torso, shoulders, head, hair/cap, waving arms)
 * rendered via InstancedMesh for high framerate with hundreds of spectators.
 */
export function createHumanCrowd(specs, opts = {}) {
  const count = specs.length;
  const group = new THREE.Group();
  if (count === 0) return { group, update: () => {} };

  const shirtPalette = opts.shirtPalette || [
    0xe63946, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0x3b82f6,
    0xf8fafc, 0xf472b6, 0x22c55e, 0xa855f7, 0xfb7185,
  ];
  const pantsPalette = [0x1e293b, 0x334155, 0x0f172a, 0x4b5563, 0x3b4d63];
  const skinPalette = [0xf6d5b8, 0xeec19a, 0xd8a074, 0xbc8156, 0x8d5a3b];
  const hairPalette = [0x1a1412, 0x3b2a1f, 0x5c3c24, 0x7c552c, 0x1e3a8a, 0xdc2626, 0xf59e0b];

  const matCloth = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 });
  const matSkin = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02 });

  const torsoGeo = new THREE.BoxGeometry(0.46, 0.56, 0.26);
  const legGeo = new THREE.CylinderGeometry(0.085, 0.072, 0.64, 6);
  const headGeo = new THREE.SphereGeometry(0.155, 10, 8);
  const hairGeo = new THREE.SphereGeometry(0.165, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const armGeo = new THREE.CylinderGeometry(0.058, 0.048, 0.54, 6);
  armGeo.translate(0, 0.22, 0); // pivot at shoulder

  const torsos = new THREE.InstancedMesh(torsoGeo, matCloth, count);
  const legLs = new THREE.InstancedMesh(legGeo, matCloth, count);
  const legRs = new THREE.InstancedMesh(legGeo, matCloth, count);
  const heads = new THREE.InstancedMesh(headGeo, matSkin, count);
  const hairs = new THREE.InstancedMesh(hairGeo, matCloth, count);
  const armLs = new THREE.InstancedMesh(armGeo, matCloth, count);
  const armRs = new THREE.InstancedMesh(armGeo, matCloth, count);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const rand = mulberry32(opts.seed || 2027);
  const phases = new Float32Array(count);
  const cheerMask = new Uint8Array(count);
  const scales = new Float32Array(count);

  const setStatic = (i, bounce = 0, waveL = 0, waveR = 0) => {
    const sp = specs[i];
    const s = scales[i];
    const baseY = sp.y + bounce;
    const yaw = sp.rotY;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const place = (mesh, lx, ly, lz, rx = 0, rz = 0) => {
      const wx = sp.x + (lx * cosY + lz * sinY) * s;
      const wz = sp.z + (-lx * sinY + lz * cosY) * s;
      dummy.position.set(wx, baseY + ly * s, wz);
      dummy.rotation.set(rx, yaw, rz);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    };

    place(legLs, -0.12, 0.32, 0);
    place(legRs, 0.12, 0.32, 0);
    place(torsos, 0, 0.90, 0);
    place(heads, 0, 1.36, 0.02);
    place(hairs, 0, 1.39, 0.01);

    if (cheerMask[i]) {
      place(armLs, -0.29, 1.12, 0.02, 0.15, Math.PI * 0.18 + waveL);
      place(armRs, 0.29, 1.12, 0.02, 0.15, -Math.PI * 0.18 - waveR);
    } else {
      place(armLs, -0.28, 1.10, 0.02, 0.05, Math.PI * 0.92 + waveL * 0.25);
      place(armRs, 0.28, 1.10, 0.02, 0.05, -Math.PI * 0.92 - waveR * 0.25);
    }
  };

  for (let i = 0; i < count; i++) {
    phases[i] = rand() * Math.PI * 2;
    cheerMask[i] = rand() > 0.32 ? 1 : 0;
    scales[i] = 0.88 + rand() * 0.24;

    setStatic(i, 0, 0, 0);

    col.setHex(shirtPalette[Math.floor(rand() * shirtPalette.length)]);
    torsos.setColorAt(i, col);
    armLs.setColorAt(i, col);
    armRs.setColorAt(i, col);

    col.setHex(pantsPalette[Math.floor(rand() * pantsPalette.length)]);
    legLs.setColorAt(i, col);
    legRs.setColorAt(i, col);

    col.setHex(skinPalette[Math.floor(rand() * skinPalette.length)]);
    heads.setColorAt(i, col);

    col.setHex(hairPalette[Math.floor(rand() * hairPalette.length)]);
    hairs.setColorAt(i, col);
  }

  for (const m of [torsos, legLs, legRs, heads, hairs, armLs, armRs]) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  }

  let accum = 0;
  function update(time) {
    // Update every other frame equivalent for buttery CPU perf while looking lively
    accum += 1;
    if (accum % 2 !== 0) return;
    for (let i = 0; i < count; i++) {
      if (!cheerMask[i]) continue;
      const p = phases[i];
      const bounce = Math.max(0, Math.sin(time * 5.2 + p)) * 0.14;
      const waveL = Math.sin(time * 6.4 + p) * 0.28;
      const waveR = Math.sin(time * 6.4 + p + 1.1) * 0.28;
      setStatic(i, bounce, waveL, waveR);
    }
    torsos.instanceMatrix.needsUpdate = true;
    legLs.instanceMatrix.needsUpdate = true;
    legRs.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    hairs.instanceMatrix.needsUpdate = true;
    armLs.instanceMatrix.needsUpdate = true;
    armRs.instanceMatrix.needsUpdate = true;
  }

  return { group, update };
}

/**
 * Builds detailed craggy layered mountains around a track perimeter with rocky strata,
 * vegetation/scree vertex coloring, and real-world tiled micro PBR roughness/normal maps.
 */
export function buildDetailedMountains(cx, cz, baseY, opts = {}) {
  const group = new THREE.Group();
  const count = opts.count ?? 14;
  const minDist = opts.minDist ?? 380;
  const maxDist = opts.maxDist ?? 720;
  const minHeight = opts.minHeight ?? 75;
  const maxHeight = opts.maxHeight ?? 175;
  const rand = mulberry32(opts.seed ?? 5150);

  const cBase = new THREE.Color(opts.baseColor ?? 0x3b633c);
  const cMid = new THREE.Color(opts.midColor ?? 0x6b6052);
  const cPeak = new THREE.Color(opts.peakColor ?? 0x9aa4ad);
  const cRock = new THREE.Color(opts.rockColor ?? 0x4d4640);

  const microPBR = createTerrainMicroPBR(16, 16);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughnessMap: microPBR.roughnessMap,
    normalMap: microPBR.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 1.0,
    metalness: 0.02,
    flatShading: false,
  });

  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.28;
    if (opts.skipAngle && opts.skipAngle(ang)) continue;
    const dist = minDist + rand() * (maxDist - minDist);
    const radius = 95 + rand() * 85;
    const height = minHeight + rand() * (maxHeight - minHeight);

    const geo = new THREE.ConeGeometry(radius, height, 28, 12);
    const pos = geo.attributes.position;
    const colors = [];
    const tmp = new THREE.Color();

    const pPhase = rand() * Math.PI * 2;
    const ridgeFreq = 3 + Math.floor(rand() * 3);

    for (let v = 0; v < pos.count; v++) {
      let x = pos.getX(v);
      let y = pos.getY(v);
      let z = pos.getZ(v);

      const hNorm = Math.max(0, Math.min(1, (y + height * 0.5) / height));
      const r = Math.hypot(x, z);
      const a = Math.atan2(z, x);

      // Sharp craggy ridges & rocky strata terraces
      const ridge =
        Math.sin(a * ridgeFreq + pPhase) * 0.18 +
        Math.cos(a * (ridgeFreq * 2 + 1) - pPhase * 1.4) * 0.11 +
        Math.sin(hNorm * 14.0 + a * 2.0) * 0.045;
      const disp = (1.0 - hNorm * 0.55) * ridge;

      if (r > 0.1) {
        x += (x / r) * radius * disp * 0.85;
        z += (z / r) * radius * disp * 0.85;
      }
      // Subtle rocky crag steps vertically
      y += Math.sin(x * 0.04 + z * 0.03) * (1 - hNorm) * 4.5 + (Math.cos(a * 5 + pPhase) * hNorm * 6);
      pos.setXYZ(v, x, y, z);

      // Multi-zone realistic mountain coloring (lush base -> rocky strata -> high mist/stone peak)
      const rockPatch = Math.max(0, Math.sin(a * 4 + hNorm * 8 + pPhase));
      if (hNorm < 0.36) {
        tmp.copy(cBase).lerp(cMid, hNorm / 0.36);
      } else if (hNorm < 0.72) {
        tmp.copy(cMid).lerp(cRock, rockPatch * 0.65);
      } else {
        tmp.copy(cRock).lerp(cPeak, (hNorm - 0.72) / 0.28);
      }
      colors.push(tmp.r, tmp.g, tmp.b);
    }

    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(
      cx + Math.cos(ang) * dist,
      baseY + height * 0.42,
      cz + Math.sin(ang) * dist
    );
    mesh.rotation.y = rand() * Math.PI * 2;
    mesh.scale.set(1.0 + rand() * 0.45, 1.0, 0.85 + rand() * 0.4);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}

/**
 * Tall fluttering trackside racing pennant flags lining straights & sweeping bends.
 */
export function buildTracksideFlags(track, wo, colors = [0xe62429, 0xffd166, 0x0ea5e9, 0xf8fafc]) {
  const group = new THREE.Group();
  const metalPBR = createMetalPBR(1, 3);
  const poleMat = new THREE.MeshStandardMaterial({
    map: metalPBR.map,
    roughnessMap: metalPBR.roughnessMap,
    normalMap: metalPBR.normalMap,
    color: 0x334155,
    roughness: 0.55,
    metalness: 0.78,
  });
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 6.2, 6);
  const flagGeo = new THREE.PlaneGeometry(1.9, 0.85, 4, 1);
  flagGeo.translate(0.95, 0, 0);

  const flagMats = colors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, side: THREE.DoubleSide })
  );
  const flags = [];

  for (let i = 0; i < track.samples.length; i += 34) {
    const p = track.samples[i];
    const side = (i / 34) % 2 === 0 ? -1 : 1;
    const fx = p.x + p.rx * side * (wo + 2.4);
    const fz = p.z + p.rz * side * (wo + 2.4);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(fx, p.y + 3.1, fz);
    group.add(pole);

    const flag = new THREE.Mesh(flagGeo, flagMats[(i / 34) % flagMats.length]);
    flag.position.set(fx, p.y + 5.75, fz);
    flag.rotation.y = Math.atan2(p.tz, p.tx);
    group.add(flag);
    flags.push({ mesh: flag, baseRot: flag.rotation.y, phase: i * 0.37 });
  }

  function update(time) {
    for (const f of flags) {
      f.mesh.rotation.y = f.baseRot + Math.sin(time * 3.8 + f.phase) * 0.16;
    }
  }

  return { group, update };
}

/**
 * Weathered PBR granite boulder clusters placed safely outside track barriers.
 */
export function buildCoastalBoulders(track, getY, cx, cz, opts = {}) {
  const group = new THREE.Group();
  const count = opts.count ?? 42;
  const minDistFromTrack = (track.wallOffset || 11) + (opts.clearance ?? 16);
  const rand = mulberry32(opts.seed ?? 9191);
  const concPBR = createConcretePBR(2, 2);
  const rockMat = new THREE.MeshStandardMaterial({
    map: concPBR.map,
    roughnessMap: concPBR.roughnessMap,
    normalMap: concPBR.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: opts.color ?? 0x76706a,
    roughness: 1.0,
    metalness: 0.04,
  });

  const baseGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const pos = baseGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const s = 0.82 + rand() * 0.32;
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * (s * 0.72), pos.getZ(i) * s);
  }
  baseGeo.computeVertexNormals();

  let placed = 0;
  for (let a = 0; a < 450 && placed < count; a++) {
    const ang = rand() * Math.PI * 2;
    const rad = (opts.minRad ?? 80) + rand() * (opts.maxRad ?? 280);
    const bx = cx + Math.cos(ang) * rad;
    const bz = cz + Math.sin(ang) * rad;

    let near = false;
    for (let k = 0; k < track.samples.length; k += 14) {
      const s = track.samples[k];
      if (Math.hypot(bx - s.x, bz - s.z) < minDistFromTrack) {
        near = true;
        break;
      }
    }
    if (near) continue;

    const ty = getY(bx, bz);
    if (opts.minY !== undefined && ty < opts.minY) continue;

    const rock = new THREE.Mesh(baseGeo, rockMat);
    const sx = 2.2 + rand() * 4.5;
    const sy = 1.6 + rand() * 3.4;
    const sz = 2.2 + rand() * 4.2;
    rock.scale.set(sx, sy, sz);
    rock.position.set(bx, ty + sy * 0.25, bz);
    rock.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    placed++;
  }

  return group;
}

/**
 * Giant illuminated steel port cranes for Harbour City Night.
 */
export function buildHarbourCranes(cx, cz, groundY, track) {
  const group = new THREE.Group();
  const metalPBR = createMetalPBR(2, 6);
  const redSteel = new THREE.MeshStandardMaterial({
    map: metalPBR.map,
    roughnessMap: metalPBR.roughnessMap,
    normalMap: metalPBR.normalMap,
    color: 0xd93829,
    roughness: 0.6,
    metalness: 0.65,
  });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4b4b });

  let placed = 0;
  for (let i = 0; i < 6 && placed < 5; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.35;
    const rad = 250 + (i % 2) * 55;
    const bx = cx + Math.cos(ang) * rad;
    const bz = cz + Math.sin(ang) * rad;

    let near = false;
    for (let k = 0; k < track.samples.length; k += 16) {
      const s = track.samples[k];
      if (Math.hypot(bx - s.x, bz - s.z) < 55) {
        near = true;
        break;
      }
    }
    if (near) continue;

    const crane = new THREE.Group();
    crane.position.set(bx, groundY, bz);
    crane.rotation.y = ang + Math.PI * 0.5;

    for (const sx of [-5.5, 5.5]) {
      for (const sz of [-3.5, 3.5]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.4, 38, 1.4), redSteel);
        leg.position.set(sx, 19, sz);
        crane.add(leg);
      }
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 10), redSteel);
    cross.position.set(0, 38, 0);
    crane.add(cross);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(58, 1.8, 2.4), redSteel);
    boom.position.set(16, 40, 0);
    crane.add(boom);

    const tipBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8), beaconMat);
    tipBeacon.position.set(44, 41.5, 0);
    crane.add(tipBeacon);

    group.add(crane);
    placed++;
  }
  return group;
}
