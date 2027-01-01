import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Fast seeded PRNG for crisp, repeatable procedural PBR noise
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

// Generate a seamless tangent-space normal map from a Float32Array height field [0..1]
function buildNormalCanvas(heights, size, strength = 2.0) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = heights[y * size + ((x - 1) & mask)];
      const hR = heights[y * size + ((x + 1) & mask)];
      const hD = heights[((y + 1) & mask) * size + x];
      const hU = heights[((y - 1) & mask) * size + x];
      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Carve organic branching hairline cracks directly into a seamless height field
function carveCracks(heights, size, rand, crackCount = 6, maxSteps = 120, depth = 0.34) {
  const mask = size - 1;
  for (let c = 0; c < crackCount; c++) {
    let x = rand() * size;
    let y = rand() * size;
    let angle = rand() * Math.PI * 2;
    const steps = Math.floor(maxSteps * (0.45 + rand() * 0.65));
    for (let s = 0; s < steps; s++) {
      angle += (rand() - 0.5) * 0.62;
      x += Math.cos(angle) * 1.15;
      y += Math.sin(angle) * 1.15;
      const ix = ((Math.floor(x) % size) + size) & mask;
      const iy = ((Math.floor(y) % size) + size) & mask;
      const fade = Math.sin((s / steps) * Math.PI);
      const carve = depth * (0.45 + 0.55 * fade);
      const idx = iy * size + ix;
      heights[idx] = Math.max(0, heights[idx] - carve);
      // Slight softer shoulder on adjacent pixels for crisp lighting catch
      heights[iy * size + ((ix + 1) & mask)] = Math.max(0, heights[iy * size + ((ix + 1) & mask)] - carve * 0.45);
      heights[((iy + 1) & mask) * size + ix] = Math.max(0, heights[((iy + 1) & mask) * size + ix] - carve * 0.45);

      // Occasional subtle fork
      if (s > 12 && s < steps - 14 && rand() > 0.965) {
        let bx = x;
        let by = y;
        let bAngle = angle + (rand() > 0.5 ? 0.65 : -0.65);
        for (let bs = 0; bs < 26; bs++) {
          bAngle += (rand() - 0.5) * 0.5;
          bx += Math.cos(bAngle) * 1.05;
          by += Math.sin(bAngle) * 1.05;
          const bix = ((Math.floor(bx) % size) + size) & mask;
          const biy = ((Math.floor(by) % size) + size) & mask;
          heights[biy * size + bix] = Math.max(0, heights[biy * size + bix] - carve * 0.6 * (1 - bs / 26));
        }
      }
    }
  }
}

// --- Large-scale seamless macro breakup texture to eliminate visible tiling ---
let _cachedMacroTex = null;
export function getMacroBreakupTexture() {
  if (_cachedMacroTex) return _cachedMacroTex;
  const rand = mulberry32(90210);
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);

  // Layered soft organic blotches (weathered asphalt patches, damp zones, oil/tire variation)
  for (let i = 0; i < 190; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 24 + rand() * 88;
    const bright = rand() > 0.5;
    const alpha = 0.05 + rand() * 0.14;
    const drawAt = (ox, oy) => {
      const g = ctx.createRadialGradient(ox, oy, r * 0.08, ox, oy, r);
      g.addColorStop(0, bright ? `rgba(235,235,235,${alpha})` : `rgba(22,22,22,${alpha})`);
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    // Wrap seamlessly across edges
    drawAt(x, y);
    if (x < r) drawAt(x + S, y);
    if (x > S - r) drawAt(x - S, y);
    if (y < r) drawAt(x, y + S);
    if (y > S - r) drawAt(x, y - S);
  }

  _cachedMacroTex = finalizeTexture(c, 1, 1, false);
  return _cachedMacroTex;
}

/**
 * Injects a second, larger world-space pattern into a MeshStandardMaterial so no
 * repeating tile grid is ever visible from the driving camera.
 */
export function applyMacroBreakup(material, opts = {}) {
  const macroTex = getMacroBreakupTexture();
  const scaleA = opts.scaleA ?? 0.019;
  const scaleB = opts.scaleB ?? 0.0067;
  const colorStrength = opts.colorStrength ?? 0.16;
  const roughStrength = opts.roughnessStrength ?? 0.24;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMacroTex = { value: macroTex };
    shader.uniforms.uMacroScaleA = { value: scaleA };
    shader.uniforms.uMacroScaleB = { value: scaleB };
    shader.uniforms.uMacroColorStr = { value: colorStrength };
    shader.uniforms.uMacroRoughStr = { value: roughStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vMacroWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvMacroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uMacroTex;
        uniform float uMacroScaleA;
        uniform float uMacroScaleB;
        uniform float uMacroColorStr;
        uniform float uMacroRoughStr;
        varying vec3 vMacroWorldPos;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 mUvA = vMacroWorldPos.xz * uMacroScaleA;
        // Rotated prime-ratio second octave breaks up any directional repeat
        mat2 mRot = mat2(0.80, -0.60, 0.60, 0.80);
        vec2 mUvB = (mRot * vMacroWorldPos.xz) * uMacroScaleB;
        float macroA = texture2D(uMacroTex, mUvA).r;
        float macroB = texture2D(uMacroTex, mUvB).r;
        float macroNoise = (macroA * 0.58 + macroB * 0.42) - 0.5;
        diffuseColor.rgb *= (1.0 + macroNoise * uMacroColorStr);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + macroNoise * uMacroRoughStr, 0.04, 0.98);`
      );
  };
  material.customProgramCacheKey = () =>
    `macro_${scaleA}_${scaleB}_${colorStrength}_${roughStrength}`;
  material.needsUpdate = true;
  return material;
}

// --- Real-world scaled Road Asphalt PBR (just-rained wet/dry puddles) ---
// Road tile is ~14m wide x 18m long.
// Colour map (1x1) carries lighter dry asphalt, darker wet/puddle patches, tire tracks & lane lines.
// Roughness map (1x1) directly encodes puddles (dark/glossy 0.04-0.11), damp halos, and dry rough asphalt (0.82-0.96),
// concentrated along road edges (gutters) and wheel tracks.
// Micro-normal map tiles 10x13 so aggregate stones stay ~3-6mm wide.
let _cachedRoadPBR = null;
export function createRoadPBR() {
  if (_cachedRoadPBR) return _cachedRoadPBR;
  const rand = mulberry32(4109);

  // Seamless periodic multi-octave organic noise for uneven puddle edges & varied patch sizes
  const fbmPeriodic = (u, v) => {
    const TAU = Math.PI * 2;
    const warpX = 0.07 * Math.sin(v * TAU * 2 + 0.8) + 0.035 * Math.cos(u * TAU * 3 - v * TAU * 2 + 1.9);
    const warpY = 0.06 * Math.cos(u * TAU * 2 - 0.5) + 0.03 * Math.sin(v * TAU * 4 + u * TAU * 2 + 0.4);
    const uu = u + warpX;
    const vv = v + warpY;
    let n = 0;
    n += 0.34 * Math.sin(uu * TAU * 1 + 0.6) * Math.cos(vv * TAU * 1 - 0.4);
    n += 0.25 * Math.sin(uu * TAU * 2 - vv * TAU * 1 + 1.7);
    n += 0.19 * Math.cos(uu * TAU * 3 + vv * TAU * 2 - 0.9);
    n += 0.13 * Math.sin(uu * TAU * 5 - vv * TAU * 4 + 2.3);
    n += 0.09 * Math.cos(uu * TAU * 8 + vv * TAU * 6 + 0.3);
    n += 0.06 * Math.sin(uu * TAU * 13 - vv * TAU * 9 - 1.2);
    return n * 0.5 + 0.5; // roughly [0..1]
  };

  // Spatial bias across road width u [0..1]: more water near edges (gutters) and in wheel tracks
  const roadWetnessBias = (u) => {
    const edgeDist = Math.min(u, 1 - u);
    const edgePool = Math.pow(Math.max(0, 1 - edgeDist / 0.18), 1.65) * 0.52;
    // Four wheel-track ruts matching left/right lane tyre lines
    const gauss = (x, mu, sig) => Math.exp(-((x - mu) * (x - mu)) / (2 * sig * sig));
    const tracks =
      gauss(u, 0.22, 0.048) * 0.36 +
      gauss(u, 0.34, 0.048) * 0.34 +
      gauss(u, 0.66, 0.048) * 0.34 +
      gauss(u, 0.78, 0.048) * 0.36;
    return edgePool + tracks - 0.16;
  };

  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  // Lighter dry asphalt base so dark glossy puddles pop clearly against rough dry pavement
  ctx.fillStyle = '#474e58';
  ctx.fillRect(0, 0, S, S);

  // Build organic wetness mask canvas first (different sizes, soft feathered uneven edges)
  const wc = makeCanvas(S, S);
  const wctx = wc.getContext('2d');
  const wImg = wctx.createImageData(S, S);
  const wd = wImg.data;
  const wetField = new Float32Array(S * S);

  // Pre-seed varied soft organic puddles biased toward edges & wheel tracks
  const puddleStamps = [];
  for (let i = 0; i < 42; i++) {
    const zone = i % 3;
    let px;
    if (zone === 0) px = rand() < 0.5 ? 0.06 + rand() * 0.14 : 0.8 + rand() * 0.14; // edges
    else if (zone === 1) px = [0.22, 0.34, 0.66, 0.78][Math.floor(rand() * 4)] + (rand() - 0.5) * 0.07; // wheel tracks
    else px = 0.18 + rand() * 0.64; // occasional mid-lane patch
    puddleStamps.push({
      u: px,
      v: rand(),
      ru: 0.025 + rand() * 0.085,
      rv: 0.055 + rand() * 0.19,
      strength: 0.32 + rand() * 0.58,
    });
  }

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const bias = roadWetnessBias(u);
      const n = fbmPeriodic(u, v);
      let w = n * 0.92 + bias;

      // Blend varied organic elongated puddle stamps (periodic in v so road loops seamlessly)
      for (let k = 0; k < puddleStamps.length; k++) {
        const st = puddleStamps[k];
        const du = (u - st.u) / st.ru;
        let dv = v - st.v;
        if (dv > 0.5) dv -= 1;
        if (dv < -0.5) dv += 1;
        dv /= st.rv;
        const d2 = du * du + dv * dv;
        if (d2 < 1.0) {
          const edgeNoise = (n - 0.5) * 0.45;
          const fall = Math.max(0, 1 - Math.sqrt(d2) + edgeNoise);
          w = Math.max(w, fall * st.strength + 0.36);
        }
      }

      // Smoothstep curves produce soft, uneven damp halos transitioning into glossy standing puddles
      const damp = Math.max(0, Math.min(1, (w - 0.38) / 0.34));
      const smoothDamp = damp * damp * (3 - 2 * damp);
      const idx = y * S + x;
      wetField[idx] = smoothDamp;

      // Roughness map: dry asphalt bright/rough (0.82-0.96), puddles dark/smooth/glossy (0.04-0.11)
      const grain = (rand() - 0.5) * 0.08;
      const dryRough = 0.86 + grain;
      const wetRough = 0.055 + Math.abs(grain) * 0.35;
      const rVal = dryRough + (wetRough - dryRough) * smoothDamp;
      const byte = Math.max(10, Math.min(248, Math.round(rVal * 255)));
      const p4 = idx * 4;
      wd[p4] = byte;
      wd[p4 + 1] = byte;
      wd[p4 + 2] = byte;
      wd[p4 + 3] = 255;
    }
  }
  wctx.putImageData(wImg, 0, 0);

  // Fine mineral aggregate colour grain darkened realistically wherever wet/puddled
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < S * S; i++) {
    const p4 = i * 4;
    const n = (rand() - 0.5) * 28;
    const speck = rand() > 0.95 ? 24 : 0;
    const wet = wetField[i];
    // Dry asphalt stays lighter grey; puddles soak dark and rich
    const darken = 1.0 - wet * 0.54;
    d[p4] = Math.max(0, Math.min(255, (72 + n + speck) * darken));
    d[p4 + 1] = Math.max(0, Math.min(255, (78 + n + speck) * darken));
    d[p4 + 2] = Math.max(0, Math.min(255, (88 + n + speck) * darken));
    d[p4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Subtle laid-rubber darkening in lanes
  const gLeft = ctx.createLinearGradient(170, 0, 430, 0);
  gLeft.addColorStop(0, 'rgba(10,12,16,0)');
  gLeft.addColorStop(0.5, 'rgba(10,12,16,0.28)');
  gLeft.addColorStop(1, 'rgba(10,12,16,0)');
  ctx.fillStyle = gLeft;
  ctx.fillRect(170, 0, 260, S);

  const gRight = ctx.createLinearGradient(594, 0, 854, 0);
  gRight.addColorStop(0, 'rgba(10,12,16,0)');
  gRight.addColorStop(0.5, 'rgba(10,12,16,0.28)');
  gRight.addColorStop(1, 'rgba(10,12,16,0)');
  ctx.fillStyle = gRight;
  ctx.fillRect(594, 0, 260, S);

  // Subtle edge dust
  const sandL = ctx.createLinearGradient(0, 0, 108, 0);
  sandL.addColorStop(0, 'rgba(196,170,128,0.16)');
  sandL.addColorStop(1, 'rgba(196,170,128,0)');
  ctx.fillStyle = sandL;
  ctx.fillRect(0, 0, 108, S);

  const sandR = ctx.createLinearGradient(S - 108, 0, S, 0);
  sandR.addColorStop(0, 'rgba(196,170,128,0)');
  sandR.addColorStop(1, 'rgba(196,170,128,0.16)');
  ctx.fillStyle = sandR;
  ctx.fillRect(S - 108, 0, 108, S);

  // Crisp white edge lines (calibrated so sunlight never triggers HDR bloom)
  ctx.fillStyle = '#cdd6e0';
  ctx.fillRect(28, 0, 24, S);
  ctx.fillRect(S - 52, 0, 24, S);

  // Dashed warm gold center line
  ctx.fillStyle = '#f2c450';
  ctx.fillRect(500, 52, 24, 324);
  ctx.fillRect(500, 564, 24, 324);

  // Seamless high-frequency micro-aggregate + hairline cracks & subtle tar seams
  const M = 512;
  const hField = new Float32Array(M * M);
  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const i = y * M + x;
      const chip = rand();
      const med =
        Math.sin((x / M) * Math.PI * 8) * 0.04 +
        Math.cos((y / M) * Math.PI * 8) * 0.04;
      hField[i] = Math.max(0, Math.min(1, 0.25 + chip * 0.56 + (rand() > 0.94 ? 0.19 : 0.0) + med));
    }
  }
  carveCracks(hField, M, rand, 6, 130, 0.34);

  // Natural rough asphalt normal strength (not exaggerated)
  const nc = buildNormalCanvas(hField, M, 1.65);

  _cachedRoadPBR = {
    map: finalizeTexture(c, 1, 1, true),
    roughnessMap: finalizeTexture(wc, 1, 1, false),
    normalMap: finalizeTexture(nc, 10, 13, false),
  };
  return _cachedRoadPBR;
}

export function createRoadTexture() {
  return createRoadPBR().map;
}

// --- Real-world Concrete PBR (barriers, pier deck, grandstands, pillars) ---
let _cachedConcreteBase = null;
function getConcreteBase() {
  if (_cachedConcreteBase) return _cachedConcreteBase;
  const rand = mulberry32(7731);
  const M = 512;
  const cc = makeCanvas(M, M);
  const cctx = cc.getContext('2d');
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const cImg = cctx.createImageData(M, M);
  const rImg = rctx.createImageData(M, M);
  const hField = new Float32Array(M * M);

  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const i = y * M + x;
      const grain = (rand() - 0.5) * 0.20;
      const pit = rand() > 0.985 ? -0.32 : 0;
      const wave =
        Math.sin((x / M) * Math.PI * 6) * 0.05 +
        Math.cos((y / M) * Math.PI * 6) * 0.05;
      const seam = x % 256 < 3 || y % 256 < 3 ? -0.38 : 0;
      hField[i] = Math.max(0, Math.min(1, 0.56 + grain + pit + wave + seam));
    }
  }
  carveCracks(hField, M, rand, 8, 110, 0.30);

  for (let i = 0; i < M * M; i++) {
    const h = hField[i];
    const idx = i * 4;
    const col = Math.round(186 + (h - 0.55) * 98);
    cImg.data[idx] = Math.max(0, Math.min(255, col));
    cImg.data[idx + 1] = Math.max(0, Math.min(255, col + 2));
    cImg.data[idx + 2] = Math.max(0, Math.min(255, col + 5));
    cImg.data[idx + 3] = 255;

    const rVal = Math.round((0.70 + (1 - h) * 0.28) * 255);
    rImg.data[idx] = rVal;
    rImg.data[idx + 1] = rVal;
    rImg.data[idx + 2] = rVal;
    rImg.data[idx + 3] = 255;
  }
  cctx.putImageData(cImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  const nc = buildNormalCanvas(hField, M, 1.9);
  _cachedConcreteBase = { cc, rc, nc };
  return _cachedConcreteBase;
}

export function createConcretePBR(repeatX = 1, repeatY = 1) {
  const { cc, rc, nc } = getConcreteBase();
  return {
    map: finalizeTexture(cc, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(rc, repeatX, repeatY, false),
    normalMap: finalizeTexture(nc, repeatX, repeatY, false),
  };
}

// --- Painted Coastal Barrier Wall PBR ---
export function createWallPBR() {
  const rand = mulberry32(9901);
  const W = 512;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');

  for (let x = 0; x < W; x += 128) {
    ctx.fillStyle = (x / 128) % 2 === 0 ? '#0d9488' : '#f1f5f9';
    ctx.fillRect(x, 0, 128, H);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(x, 0, 4, H);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(0, 0, W, 10);
  const grd = ctx.createLinearGradient(0, 74, 0, H);
  grd.addColorStop(0, 'rgba(30, 41, 59, 0)');
  grd.addColorStop(1, 'rgba(15, 23, 42, 0.32)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 74, W, 54);

  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const g = (rand() - 0.5) * 14;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + g));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + g));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + g));
  }
  ctx.putImageData(img, 0, 0);

  const { rc, nc } = getConcreteBase();
  return {
    map: finalizeTexture(c, 1, 1, true),
    roughnessMap: finalizeTexture(rc, 6, 1.5, false),
    normalMap: finalizeTexture(nc, 6, 1.5, false),
  };
}

export function createWallTexture() {
  return createWallPBR().map;
}

// --- Curb PBR ---
export function createCurbPBR() {
  const rand = mulberry32(2203);
  const c = makeCanvas(128, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d93829';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#f7f8fa';
  ctx.fillRect(0, 128, 128, 128);
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.09)';
    ctx.fillRect(rand() * 128, rand() * 256, 2, 2);
  }
  const { rc, nc } = getConcreteBase();
  return {
    map: finalizeTexture(c, 1, 1, true),
    roughnessMap: finalizeTexture(rc, 2, 4, false),
    normalMap: finalizeTexture(nc, 2, 4, false),
  };
}

export function createCurbTexture() {
  return createCurbPBR().map;
}

// --- Dirt / Sand-Gravel Runoff PBR ---
export function createDirtPBR() {
  const rand = mulberry32(5519);
  const M = 512;
  const c = makeCanvas(M, M);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c49b6c';
  ctx.fillRect(0, 0, M, M);

  for (let i = 0; i < 240; i++) {
    const x = rand() * M;
    const y = rand() * M;
    const r = 8 + rand() * 30;
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(155, 112, 70, 0.25)' : 'rgba(232, 202, 158, 0.28)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const hField = new Float32Array(M * M);
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const rImg = rctx.createImageData(M, M);
  const cImg = ctx.getImageData(0, 0, M, M);

  for (let i = 0; i < M * M; i++) {
    const g = rand();
    hField[i] = g;
    const d = (g - 0.5) * 32;
    const idx = i * 4;
    cImg.data[idx] = Math.max(0, Math.min(255, cImg.data[idx] + d));
    cImg.data[idx + 1] = Math.max(0, Math.min(255, cImg.data[idx + 1] + d * 0.9));
    cImg.data[idx + 2] = Math.max(0, Math.min(255, cImg.data[idx + 2] + d * 0.8));

    const rVal = Math.round((0.84 + g * 0.16) * 255);
    rImg.data[idx] = rVal;
    rImg.data[idx + 1] = rVal;
    rImg.data[idx + 2] = rVal;
    rImg.data[idx + 3] = 255;
  }
  ctx.putImageData(cImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  const nc = buildNormalCanvas(hField, M, 2.4);

  return {
    map: finalizeTexture(c, 1, 1, true),
    roughnessMap: finalizeTexture(rc, 6, 8, false),
    normalMap: finalizeTexture(nc, 6, 8, false),
  };
}

export function createDirtTexture() {
  return createDirtPBR().map;
}

// --- Micro-detail Terrain Normal & Roughness (tiled at real-world scale over huge terrain) ---
export function createTerrainMicroPBR(repeatX = 90, repeatY = 90) {
  const rand = mulberry32(3141);
  const M = 256;
  const hField = new Float32Array(M * M);
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const rImg = rctx.createImageData(M, M);

  for (let i = 0; i < M * M; i++) {
    const h = rand();
    hField[i] = h;
    const rVal = Math.round((0.82 + h * 0.18) * 255);
    const idx = i * 4;
    rImg.data[idx] = rVal;
    rImg.data[idx + 1] = rVal;
    rImg.data[idx + 2] = rVal;
    rImg.data[idx + 3] = 255;
  }
  rctx.putImageData(rImg, 0, 0);
  const nc = buildNormalCanvas(hField, M, 1.5);
  return {
    roughnessMap: finalizeTexture(rc, repeatX, repeatY, false),
    normalMap: finalizeTexture(nc, repeatX, repeatY, false),
  };
}

// --- Brushed / Structural Metal PBR (pillars, trusses, lamp poles) ---
let _cachedMetalBase = null;
export function createMetalPBR(repeatX = 2, repeatY = 2) {
  if (!_cachedMetalBase) {
    const rand = mulberry32(6007);
    const M = 256;
    const cc = makeCanvas(M, M);
    const cctx = cc.getContext('2d');
    const rc = makeCanvas(M, M);
    const rctx = rc.getContext('2d');
    const hField = new Float32Array(M * M);
    const cImg = cctx.createImageData(M, M);
    const rImg = rctx.createImageData(M, M);

    for (let y = 0; y < M; y++) {
      const streak = (rand() - 0.5) * 0.14;
      for (let x = 0; x < M; x++) {
        const i = y * M + x;
        const h = Math.max(0, Math.min(1, 0.5 + streak + (rand() - 0.5) * 0.08));
        hField[i] = h;
        const idx = i * 4;
        const c = Math.round(165 + (h - 0.5) * 70);
        cImg.data[idx] = c;
        cImg.data[idx + 1] = c + 4;
        cImg.data[idx + 2] = c + 10;
        cImg.data[idx + 3] = 255;
        const r = Math.round((0.28 + (1 - h) * 0.28) * 255);
        rImg.data[idx] = r;
        rImg.data[idx + 1] = r;
        rImg.data[idx + 2] = r;
        rImg.data[idx + 3] = 255;
      }
    }
    cctx.putImageData(cImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);
    _cachedMetalBase = { cc, rc, nc: buildNormalCanvas(hField, M, 1.4) };
  }
  return {
    map: finalizeTexture(_cachedMetalBase.cc, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(_cachedMetalBase.rc, repeatX, repeatY, false),
    normalMap: finalizeTexture(_cachedMetalBase.nc, repeatX, repeatY, false),
  };
}

// --- Corrugated Shipping Container Steel PBR ---
export function createContainerPBR(hexColor = 0x0284c7) {
  const M = 256;
  const cc = makeCanvas(M, M);
  const cctx = cc.getContext('2d');
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const hField = new Float32Array(M * M);
  const col = new THREE.Color(hexColor);
  const rBase = col.r * 255;
  const gBase = col.g * 255;
  const bBase = col.b * 255;
  const cImg = cctx.createImageData(M, M);
  const rImg = rctx.createImageData(M, M);

  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const i = y * M + x;
      const rib = Math.sin((x / M) * Math.PI * 24) * 0.5 + 0.5;
      hField[i] = rib;
      const idx = i * 4;
      const shade = 0.84 + rib * 0.24;
      cImg.data[idx] = Math.min(255, Math.round(rBase * shade));
      cImg.data[idx + 1] = Math.min(255, Math.round(gBase * shade));
      cImg.data[idx + 2] = Math.min(255, Math.round(bBase * shade));
      cImg.data[idx + 3] = 255;
      const rv = Math.round((0.46 + (1 - rib) * 0.24) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cctx.putImageData(cImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  const nc = buildNormalCanvas(hField, M, 3.2);
  return {
    map: finalizeTexture(cc, 2, 1, true),
    roughnessMap: finalizeTexture(rc, 2, 1, false),
    normalMap: finalizeTexture(nc, 2, 1, false),
  };
}

// --- Coastal Village / Plaster Building Wall PBR ---
export function createPlasterWallPBR(baseHex = 0xf4eadc) {
  const rand = mulberry32(baseHex & 0xffff);
  const M = 256;
  const cc = makeCanvas(M, M);
  const cctx = cc.getContext('2d');
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const hField = new Float32Array(M * M);
  const col = new THREE.Color(baseHex);
  const r0 = col.r * 255;
  const g0 = col.g * 255;
  const b0 = col.b * 255;
  const cImg = cctx.createImageData(M, M);
  const rImg = rctx.createImageData(M, M);

  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const i = y * M + x;
      const n = (rand() - 0.5) * 0.22;
      const course = y % 32 === 0 ? -0.22 : 0;
      const h = Math.max(0, Math.min(1, 0.55 + n + course));
      hField[i] = h;
      const idx = i * 4;
      const s = 0.9 + (h - 0.5) * 0.26;
      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(r0 * s)));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g0 * s)));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b0 * s)));
      cImg.data[idx + 3] = 255;
      const rv = Math.round((0.78 + (1 - h) * 0.2) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cctx.putImageData(cImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return {
    map: finalizeTexture(cc, 2, 2, true),
    roughnessMap: finalizeTexture(rc, 2, 2, false),
    normalMap: finalizeTexture(buildNormalCanvas(hField, M, 2.0), 2, 2, false),
  };
}

// --- Harbour Skyscraper Glass + Concrete Mullion PBR ---
export function createSkyscraperPBR(accentHex = '#38e8ff') {
  const rand = mulberry32(accentHex.charCodeAt(1) * 977 + 13);
  const M = 256;
  const cc = makeCanvas(M, M);
  const cctx = cc.getContext('2d');
  const ec = makeCanvas(M, M);
  const ectx = ec.getContext('2d');
  const rc = makeCanvas(M, M);
  const rctx = rc.getContext('2d');
  const hField = new Float32Array(M * M);

  // Dark architectural concrete frame
  cctx.fillStyle = '#182230';
  cctx.fillRect(0, 0, M, M);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, M, M);
  rctx.fillStyle = '#d8d8d8'; // matte concrete mullions (~0.85)
  rctx.fillRect(0, 0, M, M);
  hField.fill(0.85);

  const cols = 8;
  const rows = 12;
  const cellW = M / cols;
  const cellH = M / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = rand();
      const x = c * cellW + 4;
      const y = r * cellH + 3;
      const w = cellW - 8;
      const h = cellH - 6;

      // Recessed smooth window glass
      rctx.fillStyle = '#222222'; // glossy glass (~0.13)
      rctx.fillRect(x, y, w, h);

      if (lit > 0.34) {
        const winColor = lit > 0.8 ? accentHex : lit > 0.56 ? '#ffe4a8' : '#7dd3fc';
        cctx.fillStyle = winColor;
        cctx.fillRect(x, y, w, h);
        ectx.fillStyle = winColor;
        ectx.fillRect(x, y, w, h);
      } else {
        cctx.fillStyle = '#0d1522';
        cctx.fillRect(x, y, w, h);
      }

      for (let py = Math.floor(y); py < Math.floor(y + h); py++) {
        for (let px = Math.floor(x); px < Math.floor(x + w); px++) {
          hField[py * M + px] = 0.25;
        }
      }
    }
  }

  return {
    map: finalizeTexture(cc, 2, 4, true),
    emissiveMap: finalizeTexture(ec, 2, 4, true),
    roughnessMap: finalizeTexture(rc, 2, 4, false),
    normalMap: finalizeTexture(buildNormalCanvas(hField, M, 2.8), 2, 4, false),
  };
}

// --- Bark / Wood PBR (palm trunks, pine trunks, boat hulls, basket) ---
let _cachedWoodBase = null;
export function createWoodPBR(baseHex = 0x7a5739, repeatX = 1, repeatY = 3) {
  if (!_cachedWoodBase) {
    const rand = mulberry32(8191);
    const M = 256;
    const rc = makeCanvas(M, M);
    const rctx = rc.getContext('2d');
    const hField = new Float32Array(M * M);
    const rImg = rctx.createImageData(M, M);
    for (let y = 0; y < M; y++) {
      for (let x = 0; x < M; x++) {
        const i = y * M + x;
        const ring = Math.sin((y / M) * Math.PI * 18) * 0.28 + 0.5;
        const fiber = (rand() - 0.5) * 0.22;
        const h = Math.max(0, Math.min(1, ring + fiber));
        hField[i] = h;
        const idx = i * 4;
        const rv = Math.round((0.82 + (1 - h) * 0.18) * 255);
        rImg.data[idx] = rv;
        rImg.data[idx + 1] = rv;
        rImg.data[idx + 2] = rv;
        rImg.data[idx + 3] = 255;
      }
    }
    rctx.putImageData(rImg, 0, 0);
    _cachedWoodBase = { rc, nc: buildNormalCanvas(hField, M, 2.4) };
  }
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const col = new THREE.Color(baseHex);
  ctx.fillStyle = `#${col.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(0, y, 128, 2);
  }
  return {
    map: finalizeTexture(c, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(_cachedWoodBase.rc, repeatX, repeatY, false),
    normalMap: finalizeTexture(_cachedWoodBase.nc, repeatX, repeatY, false),
  };
}

// --- Foliage PBR (palm fronds, pine needles, shrubs) ---
let _cachedFoliageBase = null;
export function createFoliagePBR(baseHex = 0x2f7d32) {
  if (!_cachedFoliageBase) {
    const rand = mulberry32(4321);
    const M = 128;
    const rc = makeCanvas(M, M);
    const rctx = rc.getContext('2d');
    const hField = new Float32Array(M * M);
    const rImg = rctx.createImageData(M, M);
    for (let y = 0; y < M; y++) {
      for (let x = 0; x < M; x++) {
        const i = y * M + x;
        const vein = Math.sin((x / M) * Math.PI * 16) * 0.25 + 0.5;
        const h = Math.max(0, Math.min(1, vein + (rand() - 0.5) * 0.2));
        hField[i] = h;
        const idx = i * 4;
        const rv = Math.round((0.68 + (1 - h) * 0.24) * 255);
        rImg.data[idx] = rv;
        rImg.data[idx + 1] = rv;
        rImg.data[idx + 2] = rv;
        rImg.data[idx + 3] = 255;
      }
    }
    rctx.putImageData(rImg, 0, 0);
    _cachedFoliageBase = { rc, nc: buildNormalCanvas(hField, M, 1.8) };
  }
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const col = new THREE.Color(baseHex);
  ctx.fillStyle = `#${col.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);
  return {
    map: finalizeTexture(c, 1, 1, true),
    roughnessMap: finalizeTexture(_cachedFoliageBase.rc, 2, 2, false),
    normalMap: finalizeTexture(_cachedFoliageBase.nc, 2, 2, false),
  };
}

// --- Existing utility textures kept intact ---
export function createSandTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e6c999';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 16) {
    ctx.fillStyle = 'rgba(196, 156, 102, 0.16)';
    ctx.fillRect(0, y, 512, 5);
  }
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle =
      Math.random() > 0.45 ? 'rgba(255, 244, 218, 0.42)' : 'rgba(182, 144, 96, 0.32)';
    ctx.fillRect(x, y, 2, 2);
  }
  return finalizeTexture(c, 14, 14);
}

export function createGrassTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#538042';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(64, 112, 48, 0.32)' : 'rgba(128, 168, 76, 0.25)';
    ctx.beginPath();
    ctx.arc(Math.random() * 512, Math.random() * 512, 12 + Math.random() * 34, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 16000; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(54, 92, 40, 0.42)' : 'rgba(148, 184, 92, 0.35)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 3);
  }
  return finalizeTexture(c, 18, 18);
}

export function createBannerTexture(subtitle = "COX'S BAZAR ISLAND CIRCUIT") {
  const c = makeCanvas(1024, 192);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 192);

  const sq = 24;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(col * sq, row * sq, sq, sq);
      ctx.fillRect(1024 - (col + 1) * sq, row * sq, sq, sq);
    }
  }

  ctx.fillStyle = '#ffb703';
  ctx.fillRect(130, 16, 764, 8);
  ctx.fillRect(130, 168, 764, 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 54px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RAFIS RACING GAME', 512, 86);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(subtitle, 512, 138);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createCheckeredLineTexture() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  const cols = 16;
  const rows = 4;
  const cw = c.width / cols;
  const ch = c.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#161b24';
      ctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createChevronTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.moveTo(45, 0);
  ctx.lineTo(135, 0);
  ctx.lineTo(205, 64);
  ctx.lineTo(135, 128);
  ctx.lineTo(45, 128);
  ctx.lineTo(115, 64);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCloudTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  const puffs = [
    [68, 76, 42, 0.55],
    [108, 56, 50, 0.72],
    [152, 62, 46, 0.68],
    [192, 78, 38, 0.5],
    [126, 78, 54, 0.6],
  ];
  for (const [x, y, r, alpha] of puffs) {
    const g = ctx.createRadialGradient(x, y - r * 0.18, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(255, 240, 218, ${alpha})`);
    g.addColorStop(0.55, `rgba(255, 224, 192, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(255, 210, 178, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
