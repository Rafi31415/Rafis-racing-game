import * as THREE from 'three';

function createSoftParticleTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Pool-based sparks, tire smoke / sand dust plumes, and banked-surface tyre skid marks.
 */
export function createEffects(scene) {
  // --- SPARKS (bright golden-white streaks on wall hits) ---
  const MAX_SPARKS = 220;
  const sparkPositions = new Float32Array(MAX_SPARKS * 3);
  const sparkColors = new Float32Array(MAX_SPARKS * 3);
  const sparkData = Array.from({ length: MAX_SPARKS }, () => ({
    alive: false,
    life: 0,
    maxLife: 0.4,
    vx: 0,
    vy: 0,
    vz: 0,
  }));

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 0.42,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    map: createSoftParticleTexture(),
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  let sparkCursor = 0;

  function emitSparks(x, y, z, frame, side, intensity = 0.7) {
    const count = Math.floor(18 + intensity * 30);
    for (let i = 0; i < count; i++) {
      const idx = sparkCursor % MAX_SPARKS;
      sparkCursor++;
      const p = sparkData[idx];
      p.alive = true;
      p.maxLife = 0.25 + Math.random() * 0.42;
      p.life = p.maxLife;

      sparkPositions[idx * 3] = x + (Math.random() - 0.5) * 0.4;
      sparkPositions[idx * 3 + 1] = y + (Math.random() - 0.5) * 0.35;
      sparkPositions[idx * 3 + 2] = z + (Math.random() - 0.5) * 0.4;

      const back = -10 - Math.random() * 20 * intensity;
      const inward = -side * (3 + Math.random() * 10 * intensity);
      const up = 2.5 + Math.random() * 9 * intensity;

      p.vx = frame.tx * back + frame.rx * inward + (Math.random() - 0.5) * 3.5;
      p.vy = frame.ty * back + up;
      p.vz = frame.tz * back + frame.rz * inward + (Math.random() - 0.5) * 3.5;

      const hot = Math.random();
      sparkColors[idx * 3] = 1.6;
      sparkColors[idx * 3 + 1] = hot > 0.4 ? 1.2 : 0.65;
      sparkColors[idx * 3 + 2] = hot > 0.72 ? 0.8 : 0.12;
    }
  }

  // --- SMOKE / SAND DUST ---
  const MAX_SMOKE = 180;
  const smokePositions = new Float32Array(MAX_SMOKE * 3);
  const smokeColors = new Float32Array(MAX_SMOKE * 3);
  const smokeData = Array.from({ length: MAX_SMOKE }, () => ({
    alive: false,
    life: 0,
    maxLife: 0.6,
    vx: 0,
    vy: 0,
    vz: 0,
  }));

  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePositions, 3));
  smokeGeo.setAttribute('color', new THREE.BufferAttribute(smokeColors, 3));
  const smokeMat = new THREE.PointsMaterial({
    size: 0.95,
    vertexColors: true,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    map: createSoftParticleTexture(),
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  scene.add(smokePoints);

  let smokeCursor = 0;

  function emitSmoke(x, y, z, isDirt) {
    const idx = smokeCursor % MAX_SMOKE;
    smokeCursor++;
    const p = smokeData[idx];
    p.alive = true;
    p.maxLife = isDirt ? 0.55 + Math.random() * 0.35 : 0.42 + Math.random() * 0.24;
    p.life = p.maxLife;

    smokePositions[idx * 3] = x + (Math.random() - 0.5) * 0.18;
    smokePositions[idx * 3 + 1] = y + 0.08;
    smokePositions[idx * 3 + 2] = z + (Math.random() - 0.5) * 0.18;

    p.vx = (Math.random() - 0.5) * 1.1;
    p.vy = 0.45 + Math.random() * 0.75;
    p.vz = (Math.random() - 0.5) * 1.1;

    if (isDirt) {
      smokeColors[idx * 3] = 0.88;
      smokeColors[idx * 3 + 1] = 0.72;
      smokeColors[idx * 3 + 2] = 0.5;
    } else {
      smokeColors[idx * 3] = 0.92;
      smokeColors[idx * 3 + 1] = 0.94;
      smokeColors[idx * 3 + 2] = 0.97;
    }
  }

  // --- TYRE SKID MARKS (ring buffer of flat quads laid on the banked road) ---
  const MAX_MARKS = 600;
  const markPositions = new Float32Array(MAX_MARKS * 6 * 3); // 2 triangles per quad
  const markColors = new Float32Array(MAX_MARKS * 6 * 3);
  const markGeo = new THREE.BufferGeometry();
  markGeo.setAttribute('position', new THREE.BufferAttribute(markPositions, 3));
  markGeo.setAttribute('color', new THREE.BufferAttribute(markColors, 3));

  const markMat = new THREE.MeshBasicMaterial({
    color: 0x0b0d11,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    side: THREE.DoubleSide,
  });
  const markMesh = new THREE.Mesh(markGeo, markMat);
  markMesh.frustumCulled = false;
  scene.add(markMesh);

  let markCursor = 0;

  // Hide all marks initially
  for (let i = 0; i < markPositions.length; i += 3) {
    markPositions[i + 1] = -9999;
  }

  function emitSkidSegment(p0, p1, rightVec, upVec, width = 0.36) {
    const hw = width * 0.5;
    const hOff = 0.045;

    const l0x = p0.x - rightVec.x * hw + upVec.x * hOff;
    const l0y = p0.y - rightVec.y * hw + upVec.y * hOff;
    const l0z = p0.z - rightVec.z * hw + upVec.z * hOff;

    const r0x = p0.x + rightVec.x * hw + upVec.x * hOff;
    const r0y = p0.y + rightVec.y * hw + upVec.y * hOff;
    const r0z = p0.z + rightVec.z * hw + upVec.z * hOff;

    const l1x = p1.x - rightVec.x * hw + upVec.x * hOff;
    const l1y = p1.y - rightVec.y * hw + upVec.y * hOff;
    const l1z = p1.z - rightVec.z * hw + upVec.z * hOff;

    const r1x = p1.x + rightVec.x * hw + upVec.x * hOff;
    const r1y = p1.y + rightVec.y * hw + upVec.y * hOff;
    const r1z = p1.z + rightVec.z * hw + upVec.z * hOff;

    const idx = markCursor % MAX_MARKS;
    markCursor++;
    const base = idx * 18;

    // Triangle 1: l0, r0, l1
    markPositions[base + 0] = l0x;
    markPositions[base + 1] = l0y;
    markPositions[base + 2] = l0z;
    markPositions[base + 3] = r0x;
    markPositions[base + 4] = r0y;
    markPositions[base + 5] = r0z;
    markPositions[base + 6] = l1x;
    markPositions[base + 7] = l1y;
    markPositions[base + 8] = l1z;

    // Triangle 2: r0, r1, l1
    markPositions[base + 9] = r0x;
    markPositions[base + 10] = r0y;
    markPositions[base + 11] = r0z;
    markPositions[base + 12] = r1x;
    markPositions[base + 13] = r1y;
    markPositions[base + 14] = r1z;
    markPositions[base + 15] = l1x;
    markPositions[base + 16] = l1y;
    markPositions[base + 17] = l1z;

    markGeo.attributes.position.needsUpdate = true;
  }

  function clearSkids() {
    for (let i = 0; i < markPositions.length; i += 3) {
      markPositions[i + 1] = -9999;
    }
    markGeo.attributes.position.needsUpdate = true;
  }

  function update(dt) {
    for (let i = 0; i < MAX_SPARKS; i++) {
      const p = sparkData[i];
      if (!p.alive) {
        sparkPositions[i * 3 + 1] = -9999;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        sparkPositions[i * 3 + 1] = -9999;
        continue;
      }
      p.vy -= 21 * dt;
      sparkPositions[i * 3] += p.vx * dt;
      sparkPositions[i * 3 + 1] += p.vy * dt;
      sparkPositions[i * 3 + 2] += p.vz * dt;
      const fade = p.life / p.maxLife;
      sparkColors[i * 3] = Math.min(1.6, 1.5 * fade + 0.3);
      sparkColors[i * 3 + 1] *= 0.96;
      sparkColors[i * 3 + 2] *= 0.9;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = smokeData[i];
      if (!p.alive) {
        smokePositions[i * 3 + 1] = -9999;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        smokePositions[i * 3 + 1] = -9999;
        continue;
      }
      smokePositions[i * 3] += p.vx * dt;
      smokePositions[i * 3 + 1] += p.vy * dt;
      smokePositions[i * 3 + 2] += p.vz * dt;
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.color.needsUpdate = true;
  }

  return { emitSparks, emitSmoke, emitSkidSegment, clearSkids, update };
}
