import * as THREE from 'three';
import {
  createRoadPBR,
  createCurbPBR,
  createDirtPBR,
  createWallPBR,
  createConcretePBR,
  createMetalPBR,
  createPlasterWallPBR,
  createWoodPBR,
  createFoliagePBR,
  createTerrainMicroPBR,
  applyMacroBreakup,
  createBannerTexture,
  createCheckeredLineTexture,
  createChevronTexture,
  createCloudTexture,
} from './textures.js';
import { buildHarbourNightWorld, buildRainyHillsWorld } from './worldThemes.js';
import { buildSunsetBridgeWorld } from './bridgeTheme.js';
import {
  createHumanCrowd,
  buildDetailedMountains,
  buildTracksideFlags,
  buildCoastalBoulders,
} from './scenery.js';
import { applyPlanarReflectionToRoad } from './roadReflection.js';
import { createLampLightConeMaterial, createLampLightPool, buildSunRayShafts } from './atmosphere.js';

/**
 * Generates a true linear-HDR equirectangular sunset environment map in code.
 * The EXACT same HDRI drives:
 *   1. scene.background (visible sky)
 *   2. scene.environment via PMREMGenerator (ambient IBL lighting + glossy reflections)
 *   3. Exact sun direction & colour matching the single DirectionalLight sun.
 */
function createSunsetHDRI(renderer, sunDir) {
  const W = 512;
  const H = 256;
  const data = new Float32Array(W * H * 4);

  // Linear-space palette for pastel golden-hour sunset (lavender zenith -> peach horizon -> warm deep ocean bounce)
  const cZenith = new THREE.Color(0x524b85).convertSRGBToLinear();
  const cUpper = new THREE.Color(0x9a7aa8).convertSRGBToLinear();
  const cMidSky = new THREE.Color(0xdc9398).convertSRGBToLinear();
  const cHorizon = new THREE.Color(0xffcfa0).convertSRGBToLinear();
  const cGlow = new THREE.Color(0xffb56b).convertSRGBToLinear();
  const cSunCore = new THREE.Color(0xffe0aa).convertSRGBToLinear();
  const cSeaTop = new THREE.Color(0x4b8e9a).convertSRGBToLinear();
  const cSeaDeep = new THREE.Color(0x0c3042).convertSRGBToLinear();

  const dir = new THREE.Vector3();
  const col = new THREE.Color();

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H; // 0 = nadir (-Y), 1 = zenith (+Y)
    const theta = (1.0 - v) * Math.PI; // 0 = +Y, PI = -Y
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const phi = (u - 0.5) * Math.PI * 2.0;

      // Match Three.js EquirectangularReflectionMapping spherical convention
      dir.set(
        -sinT * Math.sin(phi),
        cosT,
        -sinT * Math.cos(phi)
      ).normalize();

      const elev = dir.y; // [-1 .. +1]
      if (elev >= 0) {
        if (elev < 0.14) {
          col.copy(cHorizon).lerp(cMidSky, elev / 0.14);
        } else if (elev < 0.42) {
          col.copy(cMidSky).lerp(cUpper, (elev - 0.14) / 0.28);
        } else {
          col.copy(cUpper).lerp(cZenith, Math.min(1, (elev - 0.42) / 0.58));
        }
        // Subtle HDR sky radiance boost near horizon
        const hBoost = 1.0 + Math.pow(1.0 - Math.min(1, elev), 4.0) * 0.75;
        col.multiplyScalar(hBoost * 0.92);
      } else {
        const d = Math.min(1, -elev);
        col.copy(cSeaTop).lerp(cSeaDeep, Math.pow(d, 0.55));
        col.multiplyScalar(0.55);
      }

      // Soft Mie atmospheric scatter halo + blazing HDR sun disc aligned to sunDir
      const sunDot = Math.max(0, dir.dot(sunDir));
      const haloWide = Math.pow(sunDot, 10.0) * 0.45;
      const haloTight = Math.pow(sunDot, 96.0) * 1.1;
      const sunDisc = Math.pow(sunDot, 2200.0) * 14.0;
      col.r += cGlow.r * haloWide + cSunCore.r * (haloTight + sunDisc);
      col.g += cGlow.g * haloWide + cSunCore.g * (haloTight + sunDisc);
      col.b += cGlow.b * haloWide + cSunCore.b * (haloTight + sunDisc);

      const idx = (y * W + x) * 4;
      data[idx] = col.r;
      data[idx + 1] = col.g;
      data[idx + 2] = col.b;
      data[idx + 3] = 1.0;
    }
  }

  const hdriTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  hdriTex.mapping = THREE.EquirectangularReflectionMapping;
  hdriTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdriTex.magFilter = THREE.LinearFilter;
  hdriTex.minFilter = THREE.LinearFilter;
  hdriTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(hdriTex).texture;
  pmrem.dispose();

  return { hdriTex, envMap, sunColor: 0xffd19e };
}

function buildRibbonGeometry(track, dLeft, dRight, hLeft, hRight, uScale, vLenPerTile) {
  const samples = track.samples;
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const v = (i * track.ds) / vLenPerTile;

    positions.push(
      p.x + p.rx * dLeft + p.ux * hLeft,
      p.y + p.ry * dLeft + p.uy * hLeft,
      p.z + p.rz * dLeft + p.uz * hLeft,
      p.x + p.rx * dRight + p.ux * hRight,
      p.y + p.ry * dRight + p.uy * hRight,
      p.z + p.rz * dRight + p.uz * hRight
    );
    uvs.push(0, v, uScale, v);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallGeometry(track, dOffset, height, side, vLenPerTile) {
  const samples = track.samples;
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const uCoord = (i * track.ds) / vLenPerTile;

    positions.push(
      p.x + p.rx * dOffset - p.ux * 0.65,
      p.y + p.ry * dOffset - p.uy * 0.65,
      p.z + p.rz * dOffset - p.uz * 0.65,
      p.x + p.rx * dOffset + p.ux * height,
      p.y + p.ry * dOffset + p.uy * height,
      p.z + p.rz * dOffset + p.uz * height
    );
    uvs.push(uCoord, 0, uCoord, 1);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side === 1) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildEmbankmentGeometry(track, side, getTerrainY) {
  const samples = track.samples;
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const uCoord = (i * track.ds) / 14;
    const dTop = side * (track.wallOffset + 0.12);
    const dBot = side * (track.wallOffset + 14.5);

    const bx = p.x + p.rx * dBot;
    const bz = p.z + p.rz * dBot;
    const by = Math.min(p.y - 1.2, getTerrainY(bx, bz) - 0.6);

    positions.push(
      p.x + p.rx * dTop - p.ux * 0.3,
      p.y + p.ry * dTop - p.uy * 0.3,
      p.z + p.rz * dTop - p.uz * 0.3,
      bx,
      by,
      bz
    );
    uvs.push(uCoord, 0, uCoord, 1);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side === 1) indices.push(a, b, c, b, d, c);
    else indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSkyDome() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#6a6299');
  g.addColorStop(0.24, '#9a80ae');
  g.addColorStop(0.4, '#d99aa0');
  g.addColorStop(0.49, '#f2b88d');
  g.addColorStop(0.56, '#f9d89c');
  g.addColorStop(0.62, '#fff1c9');
  g.addColorStop(0.76, '#7cb1b8');
  g.addColorStop(1.0, '#164d68');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.SphereGeometry(2200, 32, 20),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
  );
}

function makeFrameMatrix(frame) {
  const m = new THREE.Matrix4();
  m.makeBasis(
    new THREE.Vector3(frame.rx, frame.ry, frame.rz),
    new THREE.Vector3(frame.ux, frame.uy, frame.uz),
    new THREE.Vector3(-frame.tx, -frame.ty, -frame.tz)
  );
  return m;
}

/**
 * Deterministic organic coastal noise for natural beach, dunes, hills & cliffs.
 */
function fbm2D(x, z) {
  return (
    Math.sin(x * 0.0085 + 0.4) * Math.cos(z * 0.0075 - 0.3) * 0.55 +
    Math.sin((x + z) * 0.017 + 1.2) * 0.28 +
    Math.cos((x - z) * 0.031 - 0.8) * 0.17
  );
}

function buildCurvedFrondGeometry() {
  const segs = 7;
  const len = 4.6;
  const positions = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * len;
    const y = Math.sin(t * Math.PI * 0.72) * 0.9 - t * t * 1.45;
    const halfW = Math.sin(t * Math.PI) * 0.58 + 0.04 * (1 - t);
    positions.push(-halfW, y - 0.06, z, 0, y + 0.08, z, halfW, y - 0.06, z);
  }
  for (let i = 0; i < segs; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
    indices.push(r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPalmTree(trunkMat, frondMat, nutMat, frondGeo) {
  const group = new THREE.Group();
  const h = 9.0 + Math.random() * 5.8;
  const leanX = (Math.random() - 0.5) * 0.44;
  const leanZ = (Math.random() - 0.5) * 0.44;

  const segs = 6;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const rBot = 0.36 - t * 0.16;
    const rTop = 0.32 - t * 0.15;
    const segH = h / segs;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, segH + 0.14, 7),
      trunkMat
    );
    seg.position.set(px + leanX * t * 0.45, py + segH * 0.5, pz + leanZ * t * 0.45);
    seg.rotation.z = -leanX * (0.28 + t * 0.5);
    seg.rotation.x = leanZ * (0.28 + t * 0.5);
    seg.castShadow = true;
    group.add(seg);
    px += leanX * segH * 0.38;
    py += segH * 0.95;
    pz += leanZ * segH * 0.38;
  }

  const crown = new THREE.Group();
  crown.position.set(px, py, pz);

  // Small coconut cluster under fronds
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), nutMat);
    nut.position.set(Math.cos(a) * 0.25, -0.22, Math.sin(a) * 0.25);
    crown.add(nut);
  }

  // 8 arched curving palm fronds
  const fronds = 8;
  for (let i = 0; i < fronds; i++) {
    const frond = new THREE.Mesh(frondGeo, frondMat);
    frond.rotation.y = (i / fronds) * Math.PI * 2 + Math.random() * 0.22;
    frond.rotation.x = -0.15 + Math.random() * 0.22;
    frond.scale.setScalar(0.85 + Math.random() * 0.32);
    frond.castShadow = true;
    crown.add(frond);
  }
  group.add(crown);
  return { group, crown, phase: Math.random() * Math.PI * 2 };
}

function createOcean(seaLevel, islandCenterX, islandCenterZ, islandRadius, sunDir) {
  const geo = new THREE.PlaneGeometry(4600, 4600, 150, 150);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xffe1a6) },
      uDeepColor: { value: new THREE.Color(0x074160) },
      uShallowColor: { value: new THREE.Color(0x18a3ab) },
      uFogColor: { value: new THREE.Color(0xf2cca0) },
      uFogDensity: { value: 0.00078 },
      uIslandCenter: { value: new THREE.Vector2(islandCenterX, islandCenterZ) },
      uIslandRadius: { value: islandRadius },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float w1 = sin(worldPos.x * 0.026 + uTime * 1.3) * 0.55;
        float w2 = cos(worldPos.z * 0.034 - uTime * 1.0) * 0.44;
        float w3 = sin((worldPos.x + worldPos.z) * 0.052 + uTime * 1.75) * 0.24;
        float h = w1 + w2 + w3;
        worldPos.y += h;
        vWaveH = h;
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec2 uIslandCenter;
      uniform float uIslandRadius;

      varying vec3 vWorldPos;
      varying float vWaveH;

      float waveNoise(vec2 p) {
        return sin(p.x * 0.14 + uTime * 1.8) * cos(p.y * 0.17 - uTime * 1.4)
             + sin((p.x - p.y) * 0.27 + uTime * 2.4) * 0.5;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float ang = atan(p.y - uIslandCenter.y, p.x - uIslandCenter.x);
        float coastWobble = sin(ang * 4.0 + 0.4) * 34.0 + cos(ang * 7.0 - 0.5) * 18.0;
        float shoreDist = length(p - uIslandCenter) - (uIslandRadius + coastWobble);

        float n1 = waveNoise(p * 0.85);
        float n2 = waveNoise(p * 1.7 + vec2(3.1, -1.7));
        vec3 N = normalize(vec3(n1 * 0.19 + n2 * 0.1, 1.0, n2 * 0.17 - n1 * 0.09));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        float shallowMask = 1.0 - smoothstep(-25.0, 260.0, shoreDist);
        vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMask * 0.78 + clamp(vWaveH * 0.2, 0.0, 0.24));
        waterCol = mix(waterCol, uFogColor * 0.94, fresnel * 0.62);

        float specTight = pow(max(dot(N, H), 0.0), 210.0);
        float specWide = pow(max(dot(N, H), 0.0), 30.0);
        vec3 sunGlitter = uSunColor * (specTight * 3.8 + specWide * 0.42);

        float foamBand = smoothstep(38.0, -8.0, shoreDist) * (0.52 + 0.48 * sin(shoreDist * 0.24 - uTime * 2.5 + n1 * 1.7));
        float foamCrest = smoothstep(0.72, 1.12, vWaveH) * 0.22;
        float foam = clamp(foamBand * 0.9 + foamCrest, 0.0, 0.95);

        vec3 color = mix(waterCol + sunGlitter, vec3(0.98, 0.96, 0.92), foam);

        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
        color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = seaLevel;
  mesh.receiveShadow = true;
  return { mesh, mat };
}

function buildGrandstand(track, sfSample) {
  const gs = new THREE.Group();
  const offsetRight = track.wallOffset + 10.5;
  gs.position.set(
    sfSample.x + sfSample.rx * offsetRight,
    sfSample.y + sfSample.ry * offsetRight - 0.55,
    sfSample.z + sfSample.rz * offsetRight
  );
  gs.setRotationFromMatrix(makeFrameMatrix(sfSample));

  const concPBR = createConcretePBR(6, 2);
  const metalPBR = createMetalPBR(3, 1);
  const concreteMat = applyMacroBreakup(
    new THREE.MeshStandardMaterial({
      map: concPBR.map,
      roughnessMap: concPBR.roughnessMap,
      normalMap: concPBR.normalMap,
      color: 0xeaf0f6,
      roughness: 1.0,
      normalScale: new THREE.Vector2(0.55, 0.55),
    }),
    { scaleA: 0.031, scaleB: 0.0093, colorStrength: 0.18, roughnessStrength: 0.22 }
  );
  const roofMat = new THREE.MeshStandardMaterial({
    map: metalPBR.map,
    roughnessMap: metalPBR.roughnessMap,
    normalMap: metalPBR.normalMap,
    color: 0x162033,
    roughness: 0.7,
    metalness: 0.65,
    envMapIntensity: 1.2,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    roughnessMap: metalPBR.roughnessMap,
    normalMap: metalPBR.normalMap,
    color: 0xf4c452,
    roughness: 0.55,
    metalness: 0.72,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    map: metalPBR.map,
    roughnessMap: metalPBR.roughnessMap,
    normalMap: metalPBR.normalMap,
    color: 0x475569,
    roughness: 0.65,
    metalness: 0.78,
  });

  const length = 78;
  const tiers = 5;

  // Solid base plinth so grandstand always sits grounded on any terrain slope
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(16.0, 8.0, length + 2), concreteMat);
  plinth.position.set(6.2, -3.5, 0);
  plinth.receiveShadow = true;
  gs.add(plinth);

  for (let i = 0; i < tiers; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.45, length), concreteMat);
    step.position.set(i * 2.25, 0.7 + i * 1.4, 0);
    step.castShadow = true;
    step.receiveShadow = true;
    gs.add(step);
  }

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 10.8, length), concreteMat);
  backWall.position.set(tiers * 2.25 + 0.4, 5.4, 0);
  backWall.castShadow = true;
  gs.add(backWall);

  for (let z = -35; z <= 35; z += 17.5) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 12.2, 8), steelMat);
    pillar.position.set(tiers * 2.25 - 0.6, 6.1, z);
    pillar.castShadow = true;
    gs.add(pillar);
  }

  const roof = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.48, length + 2.8), roofMat);
  roof.position.set(5.4, 12.0, 0);
  roof.rotation.z = 0.12;
  roof.castShadow = true;
  gs.add(roof);

  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.78, length + 2.8), trimMat);
  roofTrim.position.set(-2.2, 11.12, 0);
  gs.add(roofTrim);

  // Articulated cheering human audience (legs, torso, head, hair/cap, waving arms)
  const spectatorCount = 340;
  const specs = [];
  for (let i = 0; i < spectatorCount; i++) {
    const tier = i % tiers;
    const z = -length * 0.46 + Math.random() * (length * 0.92);
    const x = tier * 2.25 + (Math.random() - 0.5) * 0.55;
    const y = 1.42 + tier * 1.4;
    specs.push({ x, y, z, rotY: -Math.PI * 0.5 + (Math.random() - 0.5) * 0.35 });
  }
  const crowd = createHumanCrowd(specs, { seed: 101 });
  gs.add(crowd.group);

  return { group: gs, updateCrowd: crowd.update };
}

function buildVillageAndHarbor(track, getTerrainY, seaLevel, islandCenterX, islandCenterZ, islandRadius) {
  const group = new THREE.Group();
  const wallColors = [0xfff5e4, 0xfde2e4, 0xe0f2fe, 0xfef3c7, 0xdcfce7];
  const roofColors = [0xc2410c, 0x0e7490, 0x1d4ed8, 0xb45309, 0x15803d];
  const woodPBR = createWoodPBR(0x6b4423, 2, 2);
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodPBR.map,
    roughnessMap: woodPBR.roughnessMap,
    normalMap: woodPBR.normalMap,
    roughness: 1.0,
  });
  const villageWallMats = wallColors.map((hex) => {
    const p = createPlasterWallPBR(hex);
    return new THREE.MeshStandardMaterial({
      map: p.map,
      roughnessMap: p.roughnessMap,
      normalMap: p.normalMap,
      roughness: 1.0,
      normalScale: new THREE.Vector2(0.8, 0.8),
    });
  });
  const villageRoofMats = roofColors.map((hex) => {
    const p = createPlasterWallPBR(hex);
    return new THREE.MeshStandardMaterial({
      map: p.map,
      roughnessMap: p.roughnessMap,
      normalMap: p.normalMap,
      roughness: 0.9,
      normalScale: new THREE.Vector2(0.9, 0.9),
    });
  });

  // Choose scenic coastal village zone on the western shore well outside the track
  const vxBase = islandCenterX - islandRadius * 0.72;
  const vzBase = islandCenterZ + islandRadius * 0.32;

  let placed = 0;
  for (let i = 0; i < 40 && placed < 12; i++) {
    const angle = i * 0.68;
    const rad = 14 + (i % 4) * 18;
    const hx = vxBase + Math.cos(angle) * rad;
    const hz = vzBase + Math.sin(angle) * rad;

    let minDist = Infinity;
    for (let k = 0; k < track.samples.length; k += 14) {
      const s = track.samples[k];
      const d = Math.hypot(hx - s.x, hz - s.z);
      if (d < minDist) minDist = d;
    }
    if (minDist < track.wallOffset + 26) continue;

    const ty = getTerrainY(hx, hz);
    if (ty < seaLevel + 0.8) continue;

    const w = 5.6 + (placed % 3) * 2.1;
    const h = 3.2 + (placed % 2) * 1.1;
    const d = 5.0 + ((placed + 1) % 3) * 1.8;

    const house = new THREE.Group();
    house.position.set(hx, ty - 0.5, hz);
    house.rotation.y = Math.random() * Math.PI;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h + 1.0, d),
      villageWallMats[placed % villageWallMats.length]
    );
    body.position.y = (h + 1.0) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    house.add(body);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(w, d) * 0.8, 2.6, 4),
      villageRoofMats[placed % villageRoofMats.length]
    );
    roof.position.y = h + 2.2;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    house.add(roof);

    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xffd580 })
    );
    win.position.set(0, h * 0.65 + 0.5, d * 0.5 + 0.04);
    house.add(win);

    group.add(house);
    placed++;
  }

  // Wooden coastal pier extending smoothly into the turquoise surf
  const pierX = islandCenterX - islandRadius * 0.98;
  const pierZ = islandCenterZ + islandRadius * 0.25;
  const pier = new THREE.Group();
  pier.position.set(pierX, seaLevel + 1.45, pierZ);
  pier.rotation.y = -0.25;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(42, 0.35, 3.8), woodMat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  pier.add(deck);
  for (let x = -18; x <= 18; x += 6) {
    for (const z of [-1.5, 1.5]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.4, 6), woodMat);
      post.position.set(x, -1.7, z);
      pier.add(post);
    }
  }
  group.add(pier);

  const boats = [];
  const boatColors = [0xe63946, 0x0284c7, 0xf59e0b];
  for (let i = 0; i < 3; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.85, 2.1),
      new THREE.MeshStandardMaterial({ color: boatColors[i], roughness: 0.6 })
    );
    hull.position.y = 0.25;
    hull.castShadow = true;
    boat.add(hull);

    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 2.8, 8, 1, false, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.8 })
    );
    canopy.rotation.z = Math.PI / 2;
    canopy.position.set(0, 0.72, 0);
    boat.add(canopy);

    boat.position.set(pierX - 30 - i * 16, seaLevel + 0.16, pierZ - 14 + i * 20);
    boat.rotation.y = 0.35 + i * 0.45;
    group.add(boat);
    boats.push({ mesh: boat, baseY: seaLevel + 0.16, phase: i * 1.9 });
  }

  return { group, boats };
}

export function buildWorld(realScene, track, renderer, opts = {}) {
  if (track.theme === 'harbour') {
    return buildHarbourNightWorld(realScene, track, renderer, createSunsetHDRI);
  }
  if (track.theme === 'hills') {
    return buildRainyHillsWorld(realScene, track, renderer, createSunsetHDRI);
  }
  if (track.theme === 'bridge') {
    return buildSunsetBridgeWorld(realScene, track, renderer, Boolean(opts.nightMode));
  }

  const root = new THREE.Group();
  realScene.add(root);
  const scene = {
    add: (obj) => root.add(obj),
    set background(v) { realScene.background = v; },
    set fog(v) { realScene.fog = v; },
    set environment(v) { realScene.environment = v; },
  };

  const groundY = track.bounds.minY - 6.0;
  const seaLevel = groundY - 3.2;

  const islandCenterX = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const islandCenterZ = (track.bounds.minZ + track.bounds.maxZ) * 0.5;
  const spanX = track.bounds.maxX - track.bounds.minX;
  const spanZ = track.bounds.maxZ - track.bounds.minZ;
  const islandRadius = Math.max(spanX, spanZ) * 0.68 + 75;

  // Low golden-hour sun vector (exact match for HDRI sun disc, shadows & ocean glitter)
  const sunDir = new THREE.Vector3(-0.78, 0.21, -0.58).normalize();

  // Single sunset HDRI drives visible sky (background), ambient IBL light, and reflections (environment)
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    const { hdriTex, envMap, sunColor } = createSunsetHDRI(renderer, sunDir);
    scene.background = hdriTex;
    scene.environment = envMap;

    const sunLight = new THREE.DirectionalLight(sunColor, 2.4);
    sunLight.position.copy(sunDir).multiplyScalar(320);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 40;
    sunLight.shadow.camera.far = 520;
    const dCam = 68;
    sunLight.shadow.camera.left = -dCam;
    sunLight.shadow.camera.right = dCam;
    sunLight.shadow.camera.top = dCam;
    sunLight.shadow.camera.bottom = -dCam;
    sunLight.shadow.bias = -0.00035;
    sunLight.shadow.normalBias = 0.025;
    sunLight.shadow.radius = 2.5;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Thin volumetric haze matched to the sunset horizon, keeping the area around the player car clear
    scene.fog = new THREE.Fog(0xffcfa0, 48, 860);

    // Expose sunLight to closure below
    var _sunLightRef = sunLight;
  } else {
    scene.background = new THREE.Color(0xe6bca2);
    scene.fog = new THREE.Fog(0xffcfa0, 48, 860);
    var _sunLightRef = new THREE.DirectionalLight(0xffd19e, 3.0);
    _sunLightRef.position.copy(sunDir).multiplyScalar(320);
    scene.add(_sunLightRef);
    scene.add(_sunLightRef.target);
  }
  const sunLight = _sunLightRef;

  // Drifting soft golden-tinted clouds
  const cloudTex = createCloudTexture();
  const clouds = [];
  for (let i = 0; i < 24; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.72,
        fog: false,
        depthWrite: false,
      })
    );
    const angle = (i / 24) * Math.PI * 2 + Math.random() * 0.25;
    const dist = 760 + Math.random() * 680;
    sprite.position.set(
      islandCenterX + Math.cos(angle) * dist,
      165 + Math.random() * 145,
      islandCenterZ + Math.sin(angle) * dist
    );
    const s = 180 + Math.random() * 150;
    sprite.scale.set(s * 2.15, s, 1);
    scene.add(sprite);
    clouds.push({ sprite, baseAngle: angle, dist, speed: 0.0038 + Math.random() * 0.0038 });
  }

  // Track clearance lookup for sculpting organic island terrain without road clipping
  function closestTrackInfo(x, z) {
    let minDist = Infinity;
    let bestY = groundY;
    for (let k = 0; k < track.samples.length; k += 8) {
      const s = track.samples[k];
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < minDist) {
        minDist = d;
        bestY = s.y;
      }
    }
    return { dist: minDist, trackY: bestY };
  }

  // Continuous sculpted island heightfield (beach -> dunes -> hills -> coastal cliffs)
  function getTerrainY(x, z) {
    const dx = x - islandCenterX;
    const dz = z - islandCenterZ;
    const ang = Math.atan2(dz, dx);
    const coastWobble = Math.sin(ang * 4.0 + 0.4) * 34.0 + Math.cos(ang * 7.0 - 0.5) * 18.0;
    const effR = islandRadius + coastWobble;
    const r = Math.hypot(dx, dz);
    const normR = r / effR;

    // Gentle slope into ocean below seaLevel
    const edgeFalloff = THREE.MathUtils.smoothstep(normR, 0.72, 1.06);
    const baseY = THREE.MathUtils.lerp(groundY + 1.4, seaLevel - 4.5, edgeFalloff);

    // Rolling coastal hills & cliff ridges outside the track corridor
    const n = fbm2D(x, z);
    const info = closestTrackInfo(x, z);
    const hillMask = THREE.MathUtils.smoothstep(info.dist, track.wallOffset + 22, track.wallOffset + 95);
    const inlandMask = 1.0 - THREE.MathUtils.smoothstep(normR, 0.78, 1.0);
    // Higher dramatic hills & cliffs on the east/north ridge
    const ridgeBoost = Math.max(0, (dx + 80) / islandRadius) * 26.0 + Math.max(0, -dz / islandRadius) * 18.0;
    const hillH = (Math.max(0, n + 0.35) * 28.0 + ridgeBoost) * hillMask * inlandMask;

    let y = baseY + hillH;

    // Flatten/depress safely underneath the track so terrain never clips through asphalt
    if (info.dist < track.wallOffset + 24) {
      const clearMask = THREE.MathUtils.smoothstep(info.dist, track.wallOffset + 10, track.wallOffset + 24);
      const underY = Math.min(y, info.trackY - 1.15);
      y = THREE.MathUtils.lerp(underY, y, clearMask);
    }

    return y;
  }

  // Sculpted vertex-colored island mesh (replaces flat stacked cylinder discs!)
  const terrainGeo = new THREE.PlaneGeometry(islandRadius * 2.75, islandRadius * 2.75, 130, 130);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cWetSand = new THREE.Color(0x9e8159);
  const cDrySand = new THREE.Color(0xe5c896);
  const cGrass = new THREE.Color(0x4c7a3b);
  const cLushHill = new THREE.Color(0x365e32);
  const cCliffRock = new THREE.Color(0x8d7f6d);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i) + islandCenterX;
    const z = posAttr.getZ(i) + islandCenterZ;
    const y = getTerrainY(x, z);
    posAttr.setXYZ(i, x, y, z);

    const hAboveSea = y - seaLevel;
    if (hAboveSea < 0.7) {
      tmpColor.copy(cWetSand);
    } else if (hAboveSea < 3.1) {
      tmpColor.lerpColors(cWetSand, cDrySand, (hAboveSea - 0.7) / 2.4);
    } else if (hAboveSea < 6.0) {
      tmpColor.lerpColors(cDrySand, cGrass, (hAboveSea - 3.1) / 2.9);
    } else if (hAboveSea < 18.0) {
      tmpColor.lerpColors(cGrass, cLushHill, (hAboveSea - 6.0) / 12.0);
    } else {
      tmpColor.lerpColors(cLushHill, cCliffRock, Math.min(1, (hAboveSea - 18.0) / 12.0));
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  // Slightly tint steeper cliff faces rocky tan
  const normAttr = terrainGeo.attributes.normal;
  const colAttr = terrainGeo.attributes.color;
  for (let i = 0; i < posAttr.count; i++) {
    const ny = normAttr.getY(i);
    if (ny < 0.84) {
      const rockMix = Math.min(1, (0.84 - ny) * 3.8);
      colAttr.setXYZ(
        i,
        THREE.MathUtils.lerp(colAttr.getX(i), cCliffRock.r, rockMix),
        THREE.MathUtils.lerp(colAttr.getY(i), cCliffRock.g, rockMix),
        THREE.MathUtils.lerp(colAttr.getZ(i), cCliffRock.b, rockMix)
      );
    }
  }

  const terrainMicro = createTerrainMicroPBR(96, 96);
  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughnessMap: terrainMicro.roughnessMap,
      normalMap: terrainMicro.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 1.0,
      metalness: 0.0,
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Animated Bay of Bengal ocean with waves, sun glitter & shoreline foam
  const ocean = createOcean(seaLevel, islandCenterX, islandCenterZ, islandRadius, sunDir);
  scene.add(ocean.mesh);

  // Track ribbons with real-world scaled PBR colour, roughness & normal maps
  const hw = track.roadHalfWidth;
  const cw = track.curbWidth;
  const wo = track.wallOffset;

  const roadPBR = createRoadPBR();
  const roadMat = applyPlanarReflectionToRoad(
    new THREE.MeshStandardMaterial({
      map: roadPBR.map,
      roughnessMap: roadPBR.roughnessMap,
      normalMap: roadPBR.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 1.0,
      metalness: 0.14,
      envMapIntensity: 1.85,
    }),
    { scaleA: 0.019, scaleB: 0.0067, colorStrength: 0.14, roughnessStrength: 0.22, reflectionIntensity: 0.9 }
  );
  const roadMesh = new THREE.Mesh(
    buildRibbonGeometry(track, -hw, hw, 0, 0, 1, 18),
    roadMat
  );
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const curbPBR = createCurbPBR();
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbPBR.map,
    roughnessMap: curbPBR.roughnessMap,
    normalMap: curbPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
  });
  const curbL = new THREE.Mesh(buildRibbonGeometry(track, -hw - cw, -hw, 0.03, 0.01, 1, 3.6), curbMat);
  curbL.receiveShadow = true;
  scene.add(curbL);
  const curbR = new THREE.Mesh(buildRibbonGeometry(track, hw, hw + cw, 0.01, 0.03, 1, 3.6), curbMat);
  curbR.receiveShadow = true;
  scene.add(curbR);

  const dirtPBR = createDirtPBR();
  const dirtMat = new THREE.MeshStandardMaterial({
    map: dirtPBR.map,
    roughnessMap: dirtPBR.roughnessMap,
    normalMap: dirtPBR.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 1.0,
  });
  const dirtL = new THREE.Mesh(buildRibbonGeometry(track, -wo - 0.15, -hw - cw, -0.02, 0.02, 1, 16), dirtMat);
  dirtL.receiveShadow = true;
  scene.add(dirtL);
  const dirtR = new THREE.Mesh(buildRibbonGeometry(track, hw + cw, wo + 0.15, 0.02, -0.02, 1, 16), dirtMat);
  dirtR.receiveShadow = true;
  scene.add(dirtR);

  const wallPBR = createWallPBR();
  const wallMat = applyMacroBreakup(
    new THREE.MeshStandardMaterial({
      map: wallPBR.map,
      roughnessMap: wallPBR.roughnessMap,
      normalMap: wallPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 1.0,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    { scaleA: 0.037, scaleB: 0.011, colorStrength: 0.16, roughnessStrength: 0.22 }
  );
  const wallL = new THREE.Mesh(buildWallGeometry(track, -wo, 1.48, -1, 14), wallMat);
  wallL.castShadow = true;
  wallL.receiveShadow = true;
  scene.add(wallL);
  const wallR = new THREE.Mesh(buildWallGeometry(track, wo, 1.48, 1, 14), wallMat);
  wallR.castShadow = true;
  wallR.receiveShadow = true;
  scene.add(wallR);

  // Seamless embankments blending elevated banked bends into the sculpted island terrain
  const bankMat = new THREE.MeshStandardMaterial({
    color: 0x5c7349,
    roughnessMap: terrainMicro.roughnessMap,
    normalMap: terrainMicro.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
    side: THREE.DoubleSide,
  });
  scene.add(new THREE.Mesh(buildEmbankmentGeometry(track, -1, getTerrainY), bankMat));
  scene.add(new THREE.Mesh(buildEmbankmentGeometry(track, 1, getTerrainY), bankMat));

  // Start/finish checkered line + gantry
  const sf = track.sample(0);
  const sfGroup = new THREE.Group();
  sfGroup.position.set(sf.x, sf.y, sf.z);
  sfGroup.setRotationFromMatrix(makeFrameMatrix(sf));
  scene.add(sfGroup);

  const checkeredLine = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 2, 3.2),
    new THREE.MeshStandardMaterial({
      map: createCheckeredLineTexture(),
      roughnessMap: roadPBR.roughnessMap,
      normalMap: roadPBR.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  checkeredLine.rotation.x = -Math.PI / 2;
  checkeredLine.position.y = 0.035;
  checkeredLine.receiveShadow = true;
  sfGroup.add(checkeredLine);

  const gantryMetal = createMetalPBR(2, 4);
  const pillarMat = new THREE.MeshStandardMaterial({
    map: gantryMetal.map,
    roughnessMap: gantryMetal.roughnessMap,
    normalMap: gantryMetal.normalMap,
    color: 0x263245,
    roughness: 0.65,
    metalness: 0.78,
  });
  const pillarGeo = new THREE.BoxGeometry(1.0, 9.6, 1.0);
  const pillarL = new THREE.Mesh(pillarGeo, pillarMat);
  pillarL.position.set(-hw - 1.7, 4.8, 0);
  pillarL.castShadow = true;
  sfGroup.add(pillarL);
  const pillarR = new THREE.Mesh(pillarGeo, pillarMat);
  pillarR.position.set(hw + 1.7, 4.8, 0);
  pillarR.castShadow = true;
  sfGroup.add(pillarR);

  const gantryBar = new THREE.Mesh(
    new THREE.BoxGeometry((hw + 2.4) * 2, 3.0, 1.2),
    new THREE.MeshStandardMaterial({
      map: gantryMetal.map,
      roughnessMap: gantryMetal.roughnessMap,
      normalMap: gantryMetal.normalMap,
      color: 0x162033,
      roughness: 0.6,
      metalness: 0.72,
    })
  );
  gantryBar.position.set(0, 8.6, 0);
  gantryBar.castShadow = true;
  sfGroup.add(gantryBar);

  const bannerMat = new THREE.MeshStandardMaterial({
    map: createBannerTexture(),
    emissiveMap: createBannerTexture(),
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
    roughness: 0.55,
  });
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.8, 2.55), bannerMat);
  bannerFront.position.set(0, 8.6, 0.62);
  sfGroup.add(bannerFront);
  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.8, 2.55), bannerMat);
  bannerBack.position.set(0, 8.6, -0.62);
  bannerBack.rotation.y = Math.PI;
  sfGroup.add(bannerBack);

  // Crowded grandstand on start/finish straight with articulated cheering humans
  const grandstand = buildGrandstand(track, sf);
  scene.add(grandstand.group);

  // Turn chevron warning boards
  const chevronTex = createChevronTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissiveMap: chevronTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.25,
    roughness: 0.45,
    side: THREE.DoubleSide,
  });
  const chevronGeo = new THREE.PlaneGeometry(2.8, 1.4);
  const postMat = new THREE.MeshStandardMaterial({
    map: gantryMetal.map,
    roughnessMap: gantryMetal.roughnessMap,
    normalMap: gantryMetal.normalMap,
    color: 0x334155,
    roughness: 0.72,
    metalness: 0.65,
  });
  const postGeo = new THREE.BoxGeometry(0.14, 1.8, 0.14);

  for (let i = 0; i < track.samples.length; i += 9) {
    const p = track.samples[i];
    if (Math.abs(p.curvature) < 0.0042) continue;
    const outSide = p.curvature > 0 ? -1 : 1;
    const signGroup = new THREE.Group();
    signGroup.position.set(
      p.x + p.rx * outSide * (wo + 0.6),
      p.y + p.ry * outSide * (wo + 0.6) + 1.35,
      p.z + p.rz * outSide * (wo + 0.6)
    );
    signGroup.setRotationFromMatrix(makeFrameMatrix(p));
    const board = new THREE.Mesh(chevronGeo, chevronMat);
    board.position.y = 0.8;
    if (p.curvature < 0) board.scale.x = -1;
    signGroup.add(board);
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.y = -0.1;
    post.castShadow = true;
    signGroup.add(post);
    board.castShadow = true;
    scene.add(signGroup);
  }

  // Trackside steel railings, curved lamp posts & catenary overhead cables casting soft sunset shadows across the road
  const railMetalMat = new THREE.MeshStandardMaterial({
    map: gantryMetal.map,
    roughnessMap: gantryMetal.roughnessMap,
    normalMap: gantryMetal.normalMap,
    color: 0x3b495e,
    roughness: 0.48,
    metalness: 0.82,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.55,
    metalness: 0.7,
  });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xffc66d,
    emissiveIntensity: 5.2,
    roughness: 0.25,
  });

  // Continuous catch-railings perched along the top of both concrete barriers
  const railPostGeo = new THREE.BoxGeometry(0.1, 1.05, 0.1);
  const railBarGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  railBarGeo.rotateX(Math.PI / 2);
  const lampStep = 28;
  const prevLampTipL = [];
  const prevLampTipR = [];

  for (let i = 0; i < track.samples.length; i += 4) {
    const p = track.samples[i];
    const nextP = track.samples[(i + 4) % track.samples.length];
    for (const side of [-1, 1]) {
      const ox = p.rx * side * (wo + 0.04);
      const oy = p.ry * side * (wo + 0.04);
      const oz = p.rz * side * (wo + 0.04);
      const post = new THREE.Mesh(railPostGeo, railMetalMat);
      post.position.set(p.x + ox + p.ux * 1.98, p.y + oy + p.uy * 1.98, p.z + oz + p.uz * 1.98);
      post.castShadow = true;
      post.receiveShadow = true;
      scene.add(post);

      const nOx = nextP.rx * side * (wo + 0.04);
      const nOy = nextP.ry * side * (wo + 0.04);
      const nOz = nextP.rz * side * (wo + 0.04);
      const a = new THREE.Vector3(p.x + ox + p.ux * 2.42, p.y + oy + p.uy * 2.42, p.z + oz + p.uz * 2.42);
      const b = new THREE.Vector3(nextP.x + nOx + nextP.ux * 2.42, nextP.y + nOy + nextP.uy * 2.42, nextP.z + nOz + nextP.uz * 2.42);
      const segLen = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const rail = new THREE.Mesh(railBarGeo, railMetalMat);
      rail.scale.set(1, 1, segLen);
      rail.position.copy(mid);
      rail.lookAt(b);
      rail.castShadow = true;
      rail.receiveShadow = true;
      scene.add(rail);

      const aLow = new THREE.Vector3(p.x + ox + p.ux * 1.94, p.y + oy + p.uy * 1.94, p.z + oz + p.uz * 1.94);
      const bLow = new THREE.Vector3(nextP.x + nOx + nextP.ux * 1.94, nextP.y + nOy + nextP.uy * 1.94, nextP.z + nOz + nextP.uz * 1.94);
      const railLow = new THREE.Mesh(railBarGeo, railMetalMat);
      railLow.scale.set(1, 1, segLen);
      railLow.position.copy(aLow).add(bLow).multiplyScalar(0.5);
      railLow.lookAt(bLow);
      railLow.castShadow = true;
      scene.add(railLow);
    }
  }

  // Tall curved trackside street lamp posts + sagging catenary cables between consecutive poles
  const lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 9.2, 8);
  const lampArmGeo = new THREE.CylinderGeometry(0.065, 0.085, 2.8, 6);
  lampArmGeo.rotateZ(Math.PI / 2);
  const lampFixtureGeo = new THREE.BoxGeometry(0.85, 0.16, 0.42);
  const lampConeGeo = new THREE.ConeGeometry(4.2, 9.2, 18, 1, true);
  const lampConeMat = createLampLightConeMaterial(0xffc978, opts.nightMode ? 0.48 : 0.24);
  const lampPositions = [];

  for (let i = 0; i < track.samples.length; i += lampStep) {
    const p = track.samples[i];
    for (const side of [-1, 1]) {
      const baseX = p.x + p.rx * side * (wo + 0.9);
      const baseY = p.y + p.ry * side * (wo + 0.9);
      const baseZ = p.z + p.rz * side * (wo + 0.9);
      const grp = new THREE.Group();
      grp.position.set(baseX, baseY, baseZ);
      grp.setRotationFromMatrix(makeFrameMatrix(p));

      const pole = new THREE.Mesh(lampPoleGeo, railMetalMat);
      pole.position.y = 4.6;
      pole.castShadow = true;
      pole.receiveShadow = true;
      grp.add(pole);

      const arm = new THREE.Mesh(lampArmGeo, railMetalMat);
      arm.position.set(-side * 1.25, 9.15, 0);
      arm.rotation.z = side * 0.14;
      arm.castShadow = true;
      grp.add(arm);

      const head = new THREE.Mesh(lampFixtureGeo, lampHeadMat);
      head.position.set(-side * 2.45, 9.3, 0);
      head.castShadow = true;
      grp.add(head);

      // Soft volumetric light cone beneath each street lamp
      const cone = new THREE.Mesh(lampConeGeo, lampConeMat);
      cone.position.set(-side * 2.45, 4.65, 0);
      grp.add(cone);

      scene.add(grp);

      const headOffset = side * (wo - 1.55);
      lampPositions.push({
        x: p.x + p.rx * headOffset + p.ux * 8.6,
        y: p.y + p.ry * headOffset + p.uy * 8.6,
        z: p.z + p.rz * headOffset + p.uz * 8.6,
        groundX: p.x + p.rx * headOffset,
        groundY: p.y + p.ry * headOffset + 0.08,
        groundZ: p.z + p.rz * headOffset,
        normal: new THREE.Vector3(p.ux, p.uy, p.uz).normalize(),
        color: 0xffc978,
      });

      const tip = new THREE.Vector3(
        baseX + p.ux * 8.6,
        baseY + p.uy * 8.6,
        baseZ + p.uz * 8.6
      );
      const list = side < 0 ? prevLampTipL : prevLampTipR;
      list.push(tip);
    }
  }

  const lampPool = createLampLightPool(root, lampPositions, {
    isNight: Boolean(opts.nightMode),
    poolCount: 8,
    dayIntensity: 18,
    nightIntensity: 72,
    distance: 42,
    poolRadius: 8.5,
    dayGroundOpacity: 0.22,
    nightGroundOpacity: 0.58,
  });

  for (const list of [prevLampTipL, prevLampTipR]) {
    for (let k = 0; k < list.length; k++) {
      const a = list[k];
      const b = list[(k + 1) % list.length];
      if (a.distanceTo(b) > 110) continue;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y -= 1.35;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const cableGeo = new THREE.TubeGeometry(curve, 12, 0.045, 5, false);
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.castShadow = true;
      scene.add(cable);
    }
  }

  // Soft volumetric sunset rays slanting through the gantry tower & catenary cables
  const sunRays = buildSunRayShafts(track, sunDir, { color: 0xffd29b, intensity: 0.11, sampleStep: 56 });
  scene.add(sunRays.group);

  // Curved arched coconut palms grounded accurately on the sculpted island terrain
  const palmTrunkPBR = createWoodPBR(0x7a5739, 1, 5);
  const palmFrondPBR = createFoliagePBR(0x2f7d32);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: palmTrunkPBR.map,
    roughnessMap: palmTrunkPBR.roughnessMap,
    normalMap: palmTrunkPBR.normalMap,
    roughness: 1.0,
  });
  const frondMat = new THREE.MeshStandardMaterial({
    map: palmFrondPBR.map,
    roughnessMap: palmFrondPBR.roughnessMap,
    normalMap: palmFrondPBR.normalMap,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const nutMat = new THREE.MeshStandardMaterial({
    roughnessMap: palmTrunkPBR.roughnessMap,
    normalMap: palmTrunkPBR.normalMap,
    color: 0x5c3d1e,
    roughness: 0.92,
  });
  const frondGeo = buildCurvedFrondGeometry();
  const palmCrowns = [];

  let placedPalms = 0;
  for (let attempt = 0; attempt < 950 && placedPalms < 165; attempt++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * (islandRadius - 6);
    const px = islandCenterX + Math.cos(ang) * rad;
    const pz = islandCenterZ + Math.sin(ang) * rad;

    const info = closestTrackInfo(px, pz);
    if (info.dist < wo + 24) continue;
    if (Math.hypot(px - (sf.x + sf.rx * (wo + 12)), pz - (sf.z + sf.rz * (wo + 12))) < 48) continue;

    const ty = getTerrainY(px, pz);
    if (ty < seaLevel + 1.0) continue;

    const palm = buildPalmTree(trunkMat, frondMat, nutMat, frondGeo);
    palm.group.position.set(px, ty - 0.3, pz);
    palm.group.rotation.y = Math.random() * Math.PI * 2;
    scene.add(palm.group);
    palmCrowns.push(palm);
    placedPalms++;
  }

  // Coastal village, pier, and bobbing fishing boats safely outside track
  const village = buildVillageAndHarbor(track, getTerrainY, seaLevel, islandCenterX, islandCenterZ, islandRadius);
  scene.add(village.group);

  // Iconic floating red-and-cream striped hot-air balloon drifting over the coastal hills
  const balloon = new THREE.Group();
  const balCanvas = document.createElement('canvas');
  balCanvas.width = 256;
  balCanvas.height = 128;
  const bCtx = balCanvas.getContext('2d');
  for (let i = 0; i < 16; i++) {
    bCtx.fillStyle = i % 2 === 0 ? '#dc2626' : '#fef3c7';
    bCtx.fillRect(i * 16, 0, 16, 128);
  }
  const balTex = new THREE.CanvasTexture(balCanvas);
  balTex.colorSpace = THREE.SRGBColorSpace;
  const envelope = new THREE.Mesh(
    new THREE.SphereGeometry(12, 24, 18),
    new THREE.MeshStandardMaterial({ map: balTex, roughness: 0.72 })
  );
  envelope.scale.set(1, 1.18, 1);
  balloon.add(envelope);
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 2.4, 3.2),
    new THREE.MeshStandardMaterial({ color: 0x784421, roughness: 0.9 })
  );
  basket.position.y = -18.5;
  balloon.add(basket);
  const balloonBaseX = islandCenterX - 35;
  const balloonBaseZ = islandCenterZ - 110;
  const balloonBaseY = 92;
  balloon.position.set(balloonBaseX, balloonBaseY, balloonBaseZ);
  scene.add(balloon);

  // Detailed craggy sunset mountains ringing the distant coastal horizon
  const mountains = buildDetailedMountains(islandCenterX, islandCenterZ, seaLevel - 2.0, {
    count: 14,
    minDist: islandRadius * 1.15,
    maxDist: islandRadius * 1.95,
    minHeight: 85,
    maxHeight: 185,
    baseColor: 0x4b7444,
    midColor: 0x7c6852,
    rockColor: 0x5c534a,
    peakColor: 0xb8a391,
    seed: 1207,
    // Keep the western sunset ocean view open
    skipAngle: (a) => Math.cos(a) < -0.55 && Math.sin(a) > -0.35 && Math.sin(a) < 0.55,
  });
  scene.add(mountains);

  // Fluttering trackside racing pennant flags
  const trackFlags = buildTracksideFlags(track, wo, [0xe62429, 0xffd166, 0x0d9488, 0xf8fafc]);
  scene.add(trackFlags.group);

  // Weathered coastal granite boulders around embankments & hillsides
  scene.add(
    buildCoastalBoulders(track, getTerrainY, islandCenterX, islandCenterZ, {
      count: 46,
      minRad: 50,
      maxRad: islandRadius - 12,
      minY: seaLevel + 0.6,
      clearance: 14,
      color: 0x867c72,
      seed: 4412,
    })
  );

  function setLampNightMode(isNight) {
    lampConeMat.uniforms.uIntensity.value = isNight ? 0.48 : 0.24;
    lampHeadMat.emissiveIntensity = isNight ? 6.2 : 4.2;
    lampPool.setNightMode(isNight);
  }

  function updateWorld(time, camPos) {
    ocean.mat.uniforms.uTime.value = time;
    grandstand.updateCrowd(time);
    trackFlags.update(time);
    sunRays.update(time);
    lampPool.update(camPos);

    for (const b of village.boats) {
      b.mesh.position.y = b.baseY + Math.sin(time * 1.6 + b.phase) * 0.22;
      b.mesh.rotation.z = Math.sin(time * 1.2 + b.phase) * 0.045;
    }

    for (const c of clouds) {
      const a = c.baseAngle + time * c.speed;
      c.sprite.position.x = islandCenterX + Math.cos(a) * c.dist;
      c.sprite.position.z = islandCenterZ + Math.sin(a) * c.dist;
    }

    // Gentle drift & bob on the coastal hot-air balloon
    balloon.position.y = balloonBaseY + Math.sin(time * 0.6) * 4.5;
    balloon.position.x = balloonBaseX + Math.cos(time * 0.14) * 18.0;

    // Subtle sea-breeze sway in palm crowns
    for (const p of palmCrowns) {
      p.crown.rotation.z = Math.sin(time * 1.4 + p.phase) * 0.035;
    }
  }

  return { sunLight, sunDir, updateWorld, setLampNightMode, root, roadMesh };
}
