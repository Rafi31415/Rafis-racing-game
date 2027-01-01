import * as THREE from 'three';
import {
  createRoadPBR,
  createCurbPBR,
  createConcretePBR,
  createMetalPBR,
  createBannerTexture,
  createCheckeredLineTexture,
} from './textures.js';
import { applyPlanarReflectionToRoad } from './roadReflection.js';
import { createLampLightConeMaterial, createLampLightPool } from './atmosphere.js';

function makeFrameMatrix(frame) {
  const m = new THREE.Matrix4();
  m.makeBasis(
    new THREE.Vector3(frame.rx, frame.ry, frame.rz),
    new THREE.Vector3(frame.ux, frame.uy, frame.uz),
    new THREE.Vector3(-frame.tx, -frame.ty, -frame.tz)
  );
  return m;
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
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a vertical wall/skirt ribbon strictly from bottomH -> topH
 * so normals are always consistent regardless of height sign.
 */
function buildWallBandGeometry(track, dOffset, bottomH, topH, side, vLenPerTile) {
  const lo = Math.min(bottomH, topH);
  const hi = Math.max(bottomH, topH);
  const samples = track.samples;
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const uCoord = (i * track.ds) / vLenPerTile;
    positions.push(
      p.x + p.rx * dOffset + p.ux * lo,
      p.y + p.ry * dOffset + p.uy * lo,
      p.z + p.rz * dOffset + p.uz * lo,
      p.x + p.rx * dOffset + p.ux * hi,
      p.y + p.ry * dOffset + p.uy * hi,
      p.z + p.rz * dOffset + p.uz * hi
    );
    uvs.push(uCoord, 0, uCoord, 1);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    if (side === 1) indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBridgeHDRI(renderer, lightDir, isNight) {
  const W = 512;
  const H = 256;
  const data = new Float32Array(W * H * 4);

  const cZenith = new THREE.Color(isNight ? 0x050916 : 0x2e2a54).convertSRGBToLinear();
  const cUpper = new THREE.Color(isNight ? 0x0b1630 : 0x7c5068).convertSRGBToLinear();
  const cMidSky = new THREE.Color(isNight ? 0x162646 : 0xd97d48).convertSRGBToLinear();
  const cHorizon = new THREE.Color(isNight ? 0x24385c : 0xffbd6b).convertSRGBToLinear();
  const cGlow = new THREE.Color(isNight ? 0x6ea0e0 : 0xffa042).convertSRGBToLinear();
  const cCore = new THREE.Color(isNight ? 0xeaf2ff : 0xffe6b0).convertSRGBToLinear();
  const cSeaTop = new THREE.Color(isNight ? 0x142640 : 0x9b6646).convertSRGBToLinear();
  const cSeaDeep = new THREE.Color(isNight ? 0x040914 : 0x102235).convertSRGBToLinear();

  const dir = new THREE.Vector3();
  const col = new THREE.Color();

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const theta = (1.0 - v) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const phi = (u - 0.5) * Math.PI * 2.0;

      dir.set(-sinT * Math.sin(phi), cosT, -sinT * Math.cos(phi)).normalize();
      const elev = dir.y;

      if (elev >= 0) {
        if (elev < 0.14) {
          col.copy(cHorizon).lerp(cMidSky, elev / 0.14);
        } else if (elev < 0.42) {
          col.copy(cMidSky).lerp(cUpper, (elev - 0.14) / 0.28);
        } else {
          col.copy(cUpper).lerp(cZenith, Math.min(1, (elev - 0.42) / 0.58));
        }
        const hBoost = isNight
          ? 1.0 + Math.pow(1.0 - Math.min(1, elev), 3.0) * 0.45
          : 1.0 + Math.pow(1.0 - Math.min(1, elev), 3.6) * 0.95;
        col.multiplyScalar(hBoost * (isNight ? 0.78 : 0.92));
      } else {
        const d = Math.min(1, -elev);
        col.copy(cSeaTop).lerp(cSeaDeep, Math.pow(d, 0.5));
        col.multiplyScalar(isNight ? 0.42 : 0.55);
      }

      const dot = Math.max(0, dir.dot(lightDir));
      const haloWide = Math.pow(dot, isNight ? 10.0 : 7.0) * (isNight ? 0.35 : 0.58);
      const haloTight = Math.pow(dot, isNight ? 110.0 : 84.0) * (isNight ? 0.9 : 1.35);
      const disc = Math.pow(dot, isNight ? 1800.0 : 2000.0) * (isNight ? 10.5 : 16.0);
      col.r += cGlow.r * haloWide + cCore.r * (haloTight + disc);
      col.g += cGlow.g * haloWide + cCore.g * (haloTight + disc);
      col.b += cGlow.b * haloWide + cCore.b * (haloTight + disc);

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

  return {
    hdriTex,
    envMap,
    lightColor: isNight ? 0x9ec0f0 : 0xffc682,
  };
}

function createMoonTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');

  // Outer soft lunar glow
  const halo = ctx.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.5);
  halo.addColorStop(0, 'rgba(235, 244, 255, 0.92)');
  halo.addColorStop(0.45, 'rgba(180, 212, 255, 0.35)');
  halo.addColorStop(1, 'rgba(130, 175, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, S, S);

  // Crisp luminous chaand (moon) disc
  ctx.save();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.26, 0, Math.PI * 2);
  ctx.clip();

  const disc = ctx.createRadialGradient(S * 0.44, S * 0.42, 6, S / 2, S / 2, S * 0.28);
  disc.addColorStop(0, '#ffffff');
  disc.addColorStop(0.7, '#eef3fb');
  disc.addColorStop(1, '#c9d7ee');
  ctx.fillStyle = disc;
  ctx.fillRect(0, 0, S, S);

  // Subtle realistic lunar maria craters
  ctx.fillStyle = 'rgba(145, 160, 185, 0.26)';
  const craters = [
    [0.42, 0.45, 0.08],
    [0.57, 0.38, 0.06],
    [0.52, 0.58, 0.07],
    [0.37, 0.58, 0.04],
    [0.61, 0.54, 0.05],
    [0.48, 0.34, 0.045],
  ];
  for (const [cx, cy, cr] of craters) {
    ctx.beginPath();
    ctx.arc(cx * S, cy * S, cr * S, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStraightCylinder(p0, p1, radius, material) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 6, 1, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(p0).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function buildCityWindowsTexture(seed = 42) {
  const W = 256;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0a0e18';
  ctx.fillRect(0, 0, W, H);

  let rng = seed * 1664525 + 1013904223;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  const cols = 12;
  const rows = 36;
  const padX = 5;
  const padY = 4;
  const cellW = W / cols;
  const cellH = H / rows;

  for (let r = 1; r < rows - 1; r++) {
    const floorLit = 0.28 + rand() * 0.45;
    for (let col = 1; col < cols - 1; col++) {
      if (rand() > floorLit) continue;
      const warm = rand();
      ctx.fillStyle =
        warm > 0.7
          ? 'rgba(255, 228, 155, 0.98)'
          : warm > 0.34
            ? 'rgba(255, 186, 92, 0.92)'
            : 'rgba(155, 212, 255, 0.88)';
      ctx.fillRect(col * cellW + padX * 0.5, r * cellH + padY * 0.5, cellW - padX, cellH - padY);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildStars(count = 700) {
  const positions = new Float32Array(count * 3);
  let rng = 123456;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = 0.14 + rand() * 1.15; // above horizon
    const r = 1250;
    positions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    positions[i * 3 + 1] = Math.sin(phi) * r + 40;
    positions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xeaf2ff,
    size: 4.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    fog: false,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

export function buildSunsetBridgeWorld(scene, track, renderer, initialNightMode = false) {
  const root = new THREE.Group();
  scene.add(root);

  const seaLevel = 0.0;
  const cx = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const cz = (track.bounds.minZ + track.bounds.maxZ) * 0.5;

  const sunsetDir = new THREE.Vector3(-0.14, 0.17, -0.975).normalize();
  const moonDir = new THREE.Vector3(0.24, 0.34, -0.91).normalize();
  const sunDir = sunsetDir.clone();

  // Pre-build both Sunset and Night HDRIs so toggling is instantaneous!
  let sunsetHDRI = null;
  let nightHDRI = null;
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    sunsetHDRI = createBridgeHDRI(renderer, sunsetDir, false);
    nightHDRI = createBridgeHDRI(renderer, moonDir, true);
  }

  // Primary directional light (same 2048×2048 shadow configuration as other tracks)
  const sunLight = new THREE.DirectionalLight(0xffc682, 2.35);
  sunLight.position.copy(sunsetDir).multiplyScalar(320);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 560;
  const dCam = 72;
  sunLight.shadow.camera.left = -dCam;
  sunLight.shadow.camera.right = dCam;
  sunLight.shadow.camera.top = dCam;
  sunLight.shadow.camera.bottom = -dCam;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.03;
  root.add(sunLight);

  const hemi = new THREE.HemisphereLight(0xffb878, 0x1c2c42, 0.55);
  root.add(hemi);

  // --- VISIBLE CHAAND (FULL MOON) + NIGHT STARS ---
  const moonTex = createMoonTexture();
  const moonSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: moonTex,
      transparent: true,
      fog: false,
      depthWrite: false,
    })
  );
  moonSprite.position.set(moonDir.x * 980, moonDir.y * 980 + 20, moonDir.z * 980);
  moonSprite.scale.set(210, 210, 1);
  root.add(moonSprite);

  const starField = buildStars(700);
  root.add(starField);

  // --- WET MIRROR BRIDGE ROAD ---
  const hw = track.roadHalfWidth;
  const cw = track.curbWidth;
  const wo = track.wallOffset;

  const roadPBR = createRoadPBR();
  const roadMat = applyPlanarReflectionToRoad(
    new THREE.MeshStandardMaterial({
      map: roadPBR.map,
      roughnessMap: roadPBR.roughnessMap,
      normalMap: roadPBR.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.65,
      metalness: 0.28,
      color: 0xd8d2cb,
      envMapIntensity: 2.15,
      polygonOffset: true,
      polygonOffsetFactor: 1,
    }),
    {
      scaleA: 0.019,
      scaleB: 0.0067,
      colorStrength: 0.1,
      roughnessStrength: 0.1,
      reflectionIntensity: 1.25,
      rainIntensity: 0.08,
    }
  );
  const roadMesh = new THREE.Mesh(buildRibbonGeometry(track, -hw, hw, 0, 0, 1, 18), roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  const curbPBR = createCurbPBR();
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbPBR.map,
    roughnessMap: curbPBR.roughnessMap,
    normalMap: curbPBR.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const curbL = new THREE.Mesh(buildRibbonGeometry(track, -hw - cw, -hw, 0.04, 0.01, 1, 3.6), curbMat);
  curbL.receiveShadow = true;
  root.add(curbL);
  const curbR = new THREE.Mesh(buildRibbonGeometry(track, hw, hw + cw, 0.01, 0.04, 1, 3.6), curbMat);
  curbR.receiveShadow = true;
  root.add(curbR);

  // Solid asphalt shoulders connecting curbs cleanly to the outer bridge parapets (DoubleSide, zero gaps)
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0x262c38,
    roughness: 0.72,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  const shL = new THREE.Mesh(buildRibbonGeometry(track, -wo - 0.1, -hw - cw, 0.02, 0.04, 1, 14), shoulderMat);
  shL.receiveShadow = true;
  root.add(shL);
  const shR = new THREE.Mesh(buildRibbonGeometry(track, hw + cw, wo + 0.1, 0.04, 0.02, 1, 14), shoulderMat);
  shR.receiveShadow = true;
  root.add(shR);

  // --- VISIBLE SOLID BRIDGE BORDERS & BOX-GIRDER DECK (DoubleSide — NEVER invisible!) ---
  const concretePBR = createConcretePBR();
  const deckMat = new THREE.MeshStandardMaterial({
    map: concretePBR.map,
    normalMap: concretePBR.normalMap,
    color: 0x353c48,
    roughness: 0.75,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });

  // Properly ordered bottom->top vertical deck skirts (-2.6 to 0.02)
  const deckSideL = new THREE.Mesh(buildWallBandGeometry(track, -wo - 0.65, -2.6, 0.02, -1, 12), deckMat);
  const deckSideR = new THREE.Mesh(buildWallBandGeometry(track, wo + 0.65, -2.6, 0.02, 1, 12), deckMat);
  root.add(deckSideL, deckSideR);

  const deckUnder = new THREE.Mesh(buildRibbonGeometry(track, -wo - 0.65, wo + 0.65, -2.6, -2.6, 1, 18), deckMat);
  root.add(deckUnder);

  // Solid visible concrete-and-steel safety parapet walls on BOTH sides (inner + outer faces + top cap)
  const barrierMat = new THREE.MeshStandardMaterial({
    map: concretePBR.map,
    color: 0x5c6675,
    roughness: 0.55,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const wallL = new THREE.Mesh(buildWallBandGeometry(track, -wo, -0.2, 1.48, -1, 8), barrierMat);
  const wallR = new THREE.Mesh(buildWallBandGeometry(track, wo, -0.2, 1.48, 1, 8), barrierMat);
  wallL.castShadow = true;
  wallR.castShadow = true;
  wallL.receiveShadow = true;
  wallR.receiveShadow = true;
  root.add(wallL, wallR);

  // Outer parapet face for thickness (0.65m thick barrier wall around the entire bridge!)
  const wallOuterL = new THREE.Mesh(buildWallBandGeometry(track, -wo - 0.65, -0.2, 1.48, 1, 8), barrierMat);
  const wallOuterR = new THREE.Mesh(buildWallBandGeometry(track, wo + 0.65, -0.2, 1.48, -1, 8), barrierMat);
  root.add(wallOuterL, wallOuterR);

  // Wide metallic top cap sealing both border walls cleanly
  const railCapMat = new THREE.MeshStandardMaterial({
    color: 0x8d97a8,
    roughness: 0.3,
    metalness: 0.85,
    side: THREE.DoubleSide,
  });
  root.add(new THREE.Mesh(buildRibbonGeometry(track, -wo - 0.72, -wo + 0.08, 1.5, 1.5, 1, 10), railCapMat));
  root.add(new THREE.Mesh(buildRibbonGeometry(track, wo - 0.08, wo + 0.72, 1.5, 1.5, 1, 10), railCapMat));

  // Continuous reflective amber/white safety guide strip along the inside of both borders
  const borderGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd27d,
    emissive: 0xffaa33,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    side: THREE.DoubleSide,
  });
  root.add(new THREE.Mesh(buildWallBandGeometry(track, -wo + 0.05, 0.88, 1.06, -1, 6), borderGlowMat));
  root.add(new THREE.Mesh(buildWallBandGeometry(track, wo - 0.05, 0.88, 1.06, 1, 6), borderGlowMat));

  // Metal material for gantry & poles
  const metalPBR = createMetalPBR();
  const darkSteelMat = new THREE.MeshStandardMaterial({
    map: metalPBR.map,
    color: 0x1e2430,
    roughness: 0.36,
    metalness: 0.82,
    envMapIntensity: 0.9,
  });

  // Start / finish checkered line & overhead gantry
  const sf = track.sample(0);
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 2, 2.4),
    new THREE.MeshBasicMaterial({
      map: createCheckeredLineTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
  );
  startLine.position.set(sf.x + sf.ux * 0.04, sf.y + sf.uy * 0.04, sf.z + sf.uz * 0.04);
  startLine.quaternion.setFromRotationMatrix(makeFrameMatrix(sf));
  startLine.rotateX(-Math.PI / 2);
  root.add(startLine);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(sf.x, sf.y, sf.z);
  gantryGroup.quaternion.setFromRotationMatrix(makeFrameMatrix(sf));
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 10.5, 0.9), darkSteelMat);
    leg.position.set(side * (wo + 0.3), 5.25, 0);
    leg.castShadow = true;
    gantryGroup.add(leg);
  }
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(wo * 2 + 1.4, 2.2, 0.65),
    new THREE.MeshStandardMaterial({
      map: createBannerTexture('GOLDEN BAY BRIDGE'),
      roughness: 0.45,
      metalness: 0.25,
    })
  );
  banner.position.set(0, 9.8, 0);
  banner.castShadow = true;
  gantryGroup.add(banner);
  root.add(gantryGroup);

  // --- SUPPORT PIERS DROPPING INTO THE OPEN SEA ---
  const pierGeo = new THREE.CylinderGeometry(1.8, 2.6, 1.0, 10);
  const pierCount = Math.floor(track.length / 82);
  for (let i = 0; i < pierCount; i++) {
    const s = (i + 0.5) * (track.length / pierCount);
    const p = track.sample(s);
    const pierH = Math.max(4, p.y - seaLevel + 3);
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(pierGeo, deckMat);
      pier.scale.set(1, pierH, 1);
      pier.position.set(
        p.x + p.rx * side * (wo * 0.62),
        p.y - 2.2 - pierH * 0.5,
        p.z + p.rz * side * (wo * 0.62)
      );
      root.add(pier);
    }
  }

  // --- FOUR TALL, DARK CABLE-STAYED TOWERS + STRAIGHT STEEL STAY CABLES ---
  const towerDarkMat = new THREE.MeshStandardMaterial({
    color: 0x181d26,
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 0.9,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x2c3442,
    roughness: 0.32,
    metalness: 0.88,
    envMapIntensity: 1.05,
  });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });

  const towerDistances = [115, 255, 395, 535];
  for (const ts of towerDistances) {
    const p = track.sample(ts);
    const frameMat = makeFrameMatrix(p);
    const towerGroup = new THREE.Group();
    towerGroup.position.set(p.x, p.y, p.z);
    towerGroup.quaternion.setFromRotationMatrix(frameMat);

    const towerHeight = 76;
    const baseHalfX = wo + 1.9;
    const topHalfX = wo - 1.2;

    for (const side of [-1, 1]) {
      const bot = new THREE.Vector3(side * baseHalfX, -2.5, 0);
      const top = new THREE.Vector3(side * topHalfX, towerHeight, 0);
      const dir = new THREE.Vector3().subVectors(top, bot);
      const len = dir.length();

      const leg = new THREE.Mesh(new THREE.BoxGeometry(3.2, len, 4.4), towerDarkMat);
      leg.position.copy(bot).addScaledVector(dir, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      leg.castShadow = true;
      leg.receiveShadow = true;
      towerGroup.add(leg);

      const foundH = Math.max(6, p.y - seaLevel + 5);
      const found = new THREE.Mesh(new THREE.BoxGeometry(5.6, foundH, 8.2), deckMat);
      found.position.set(side * baseHalfX, -2.2 - foundH * 0.5, 0);
      towerGroup.add(found);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), beaconMat);
      beacon.position.set(side * topHalfX, towerHeight + 0.9, 0);
      towerGroup.add(beacon);
    }

    for (const beamY of [20, 44, 65]) {
      const t = (beamY + 2.5) / (towerHeight + 2.5);
      const spanX = THREE.MathUtils.lerp(baseHalfX, topHalfX, t) * 2.0 + 1.6;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(spanX, 3.0, 3.6), towerDarkMat);
      beam.position.set(0, beamY, 0);
      beam.castShadow = true;
      towerGroup.add(beam);
    }

    root.add(towerGroup);

    // Build straight stay cables directly in WORLD space anchored to the real curved
    // track border walls so NO cable can ever cut across the road or float off-deck!
    const numCablesPerDir = 9;
    const pRight = new THREE.Vector3(p.rx, p.ry, p.rz);
    const pUp = new THREE.Vector3(p.ux, p.uy, p.uz);
    const towerOrigin = new THREE.Vector3(p.x, p.y, p.z);

    for (const side of [-1, 1]) {
      for (const dirSign of [-1, 1]) {
        for (let k = 0; k < numCablesPerDir; k++) {
          const frac = k / (numCablesPerDir - 1);
          const anchorY = 42 + frac * 31;
          const tLeg = (anchorY + 2.5) / (towerHeight + 2.5);
          const anchorX = side * THREE.MathUtils.lerp(baseHalfX, topHalfX, tLeg);
          const distAlongTrack = dirSign * (14 + frac * 54);
          const sDeck = (ts + distAlongTrack + track.length) % track.length;
          const pBotSample = track.sample(sDeck);

          const worldTop = towerOrigin
            .clone()
            .addScaledVector(pRight, anchorX)
            .addScaledVector(pUp, anchorY);
          const worldBot = new THREE.Vector3(
            pBotSample.x + pBotSample.rx * side * (wo + 0.35) + pBotSample.ux * 1.48,
            pBotSample.y + pBotSample.ry * side * (wo + 0.35) + pBotSample.uy * 1.48,
            pBotSample.z + pBotSample.rz * side * (wo + 0.35) + pBotSample.uz * 1.48
          );
          root.add(createStraightCylinder(worldTop, worldBot, 0.11, cableMat));
        }
      }
    }
  }

  // --- STREET LAMPS ON BOTH SIDES ---
  const lampSpacing = 28;
  const lampCount = Math.floor(track.length / lampSpacing);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x222834, roughness: 0.35, metalness: 0.88 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe8b8,
    emissive: 0xffb84d,
    emissiveIntensity: 3.4,
    roughness: 0.12,
  });
  const coneMat = createLampLightConeMaterial(0xffc970, initialNightMode ? 0.46 : 0.24);

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8);
  const armGeo = new THREE.BoxGeometry(2.5, 0.16, 0.22);
  const bulbGeo = new THREE.BoxGeometry(1.05, 0.16, 0.42);
  const coneGeo = new THREE.ConeGeometry(5.0, 8.2, 16, 1, true);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampCount * 2);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampCount * 2);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampCount * 2);
  const coneInst = new THREE.InstancedMesh(coneGeo, coneMat, lampCount * 2);
  const dummy = new THREE.Object3D();
  const lampPositions = [];

  let lIdx = 0;
  for (let i = 0; i < lampCount; i++) {
    const s = i * lampSpacing;
    const p = track.sample(s);
    const frameQ = new THREE.Quaternion().setFromRotationMatrix(makeFrameMatrix(p));

    for (const side of [-1, 1]) {
      const basePos = new THREE.Vector3(
        p.x + p.rx * side * (wo + 0.32),
        p.y + p.uy * 1.48,
        p.z + p.rz * side * (wo + 0.32)
      );

      dummy.position.copy(basePos).addScaledVector(new THREE.Vector3(p.ux, p.uy, p.uz), 3.6);
      dummy.quaternion.copy(frameQ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(lIdx, dummy.matrix);

      const armPos = basePos
        .clone()
        .addScaledVector(new THREE.Vector3(p.ux, p.uy, p.uz), 7.35)
        .addScaledVector(new THREE.Vector3(p.rx, p.ry, p.rz), -side * 1.15);
      dummy.position.copy(armPos);
      dummy.quaternion.copy(frameQ);
      dummy.updateMatrix();
      armInst.setMatrixAt(lIdx, dummy.matrix);

      const headPos = armPos.clone().addScaledVector(new THREE.Vector3(p.rx, p.ry, p.rz), -side * 0.95);
      dummy.position.copy(headPos).addScaledVector(new THREE.Vector3(p.ux, p.uy, p.uz), -0.1);
      dummy.quaternion.copy(frameQ);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(lIdx, dummy.matrix);

      dummy.position.copy(headPos).addScaledVector(new THREE.Vector3(p.ux, p.uy, p.uz), -4.0);
      dummy.quaternion.copy(frameQ);
      dummy.updateMatrix();
      coneInst.setMatrixAt(lIdx, dummy.matrix);

      const groundPos = new THREE.Vector3(
        p.x + p.rx * side * (wo - 1.78),
        p.y + 0.08,
        p.z + p.rz * side * (wo - 1.78)
      );
      lampPositions.push({
        x: headPos.x,
        y: headPos.y - 0.5,
        z: headPos.z,
        groundX: groundPos.x,
        groundY: groundPos.y,
        groundZ: groundPos.z,
        normal: new THREE.Vector3(p.ux, p.uy, p.uz).normalize(),
        color: 0xffc86b,
      });

      lIdx++;
    }
  }
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  coneInst.instanceMatrix.needsUpdate = true;
  root.add(poleInst, armInst, bulbInst, coneInst);

  const lampPool = createLampLightPool(root, lampPositions, {
    isNight: initialNightMode,
    poolCount: 8,
    dayIntensity: 20,
    nightIntensity: 75,
    distance: 42,
    poolRadius: 8.5,
    dayGroundOpacity: 0.24,
    nightGroundOpacity: 0.62,
  });

  // --- OPEN SEA BELOW ---
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunsetDir.clone() },
      uDeepColor: { value: new THREE.Color(0x0c2135) },
      uHorizonColor: { value: new THREE.Color(0xd89258) },
      uSunColor: { value: new THREE.Color(0xffd28e) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldPos;

      float wave(vec2 p, float t) {
        return sin(p.x * 0.08 + t * 1.1) * 0.35
             + cos(p.y * 0.11 - t * 0.85) * 0.3
             + sin((p.x + p.y) * 0.05 + t * 0.7) * 0.25;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float e = 0.8;
        float hL = wave(p - vec2(e, 0.0), uTime);
        float hR = wave(p + vec2(e, 0.0), uTime);
        float hD = wave(p - vec2(0.0, e), uTime);
        float hU = wave(p + vec2(0.0, e), uTime);
        vec3 N = normalize(vec3((hL - hR) * 0.18, 1.0, (hD - hU) * 0.18));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
        vec3 R = reflect(-V, N);

        float spec = pow(max(0.0, dot(R, normalize(uSunDir))), 120.0);
        float glitter = pow(max(0.0, dot(R, normalize(uSunDir))), 22.0) * 0.25;
        float distFade = smoothstep(140.0, 950.0, length(p));

        vec3 col = mix(uDeepColor, uHorizonColor, clamp(fresnel * 0.9 + distFade * 0.65, 0.0, 1.0));
        col += uSunColor * (spec * 1.9 + glitter);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400), seaMat);
  seaMesh.rotation.x = -Math.PI / 2;
  seaMesh.position.set(cx, seaLevel, cz);
  root.add(seaMesh);

  // --- CITY SKYLINE WITH LIT WINDOWS ---
  const cityGroup = new THREE.Group();
  const winTexA = buildCityWindowsTexture(11);
  const winTexB = buildCityWindowsTexture(29);
  const towerMats = [
    new THREE.MeshStandardMaterial({
      color: 0x222634,
      map: winTexA,
      emissive: 0xffc675,
      emissiveMap: winTexA,
      emissiveIntensity: 1.05,
      roughness: 0.52,
      metalness: 0.4,
    }),
    new THREE.MeshStandardMaterial({
      color: 0x1a1e2b,
      map: winTexB,
      emissive: 0xffad55,
      emissiveMap: winTexB,
      emissiveIntensity: 1.15,
      roughness: 0.48,
      metalness: 0.45,
    }),
  ];

  const bCount = 46;
  let rng = 9001;
  const nextRand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  for (let i = 0; i < bCount; i++) {
    const t = (i / (bCount - 1)) * 2 - 1;
    const bx = t * 480 + (nextRand() - 0.5) * 20;
    const bz = -560 - Math.abs(t) * 140 - nextRand() * 140;
    const bw = 20 + nextRand() * 26;
    const bd = 18 + nextRand() * 24;
    const centerBoost = Math.max(0, 1 - Math.abs(t) * 1.15);
    const bh = 42 + centerBoost * 115 + nextRand() * 82;

    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), towerMats[i % towerMats.length]);
    bMesh.position.set(bx, seaLevel + bh * 0.5 - 2, bz);
    cityGroup.add(bMesh);

    if (nextRand() > 0.65 && bh > 90) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.1, 22, 6), towerDarkMat);
      spire.position.set(bx, seaLevel + bh + 9, bz);
      cityGroup.add(spire);
      const bcn = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 8), beaconMat);
      bcn.position.set(bx, seaLevel + bh + 20, bz);
      cityGroup.add(bcn);
    }
  }
  root.add(cityGroup);

  let isNightMode = false;

  function setNightMode(night) {
    isNightMode = Boolean(night);
    const activeDir = isNightMode ? moonDir : sunsetDir;
    sunDir.copy(activeDir);
    sunLight.position.copy(activeDir).multiplyScalar(320);

    if (isNightMode) {
      if (nightHDRI && renderer) {
        renderer.toneMappingExposure = 0.96;
        scene.background = nightHDRI.hdriTex;
        scene.environment = nightHDRI.envMap;
        sunLight.color.setHex(nightHDRI.lightColor);
      } else {
        scene.background = new THREE.Color(0x0b1428);
        sunLight.color.setHex(0x9ec0f0);
      }
      sunLight.intensity = 1.45;
      hemi.color.setHex(0x557ab0);
      hemi.groundColor.setHex(0x0a1322);
      hemi.intensity = 0.42;
      scene.fog = new THREE.Fog(0x101c34, 48, 560);

      moonSprite.visible = true;
      starField.visible = true;

      bulbMat.emissiveIntensity = 4.6;
      if (coneMat.uniforms?.uIntensity) coneMat.uniforms.uIntensity.value = 0.48;
      borderGlowMat.emissiveIntensity = 1.5;
      lampPool.setNightMode(true);

      towerMats[0].emissiveIntensity = 1.85;
      towerMats[1].emissiveIntensity = 2.0;

      seaMat.uniforms.uSunDir.value.copy(moonDir);
      seaMat.uniforms.uDeepColor.value.setHex(0x050c1a);
      seaMat.uniforms.uHorizonColor.value.setHex(0x213558);
      seaMat.uniforms.uSunColor.value.setHex(0xddeaff);

      if (roadMat.userData?.reflUniforms?.uReflIntensity) {
        roadMat.userData.reflUniforms.uReflIntensity.value = 1.38;
      }
    } else {
      if (sunsetHDRI && renderer) {
        renderer.toneMappingExposure = 1.04;
        scene.background = sunsetHDRI.hdriTex;
        scene.environment = sunsetHDRI.envMap;
        sunLight.color.setHex(sunsetHDRI.lightColor);
      } else {
        scene.background = new THREE.Color(0xc9824e);
        sunLight.color.setHex(0xffc682);
      }
      sunLight.intensity = 2.35;
      hemi.color.setHex(0xffb878);
      hemi.groundColor.setHex(0x1c2c42);
      hemi.intensity = 0.55;
      scene.fog = new THREE.Fog(0xd4955c, 48, 560);

      moonSprite.visible = false;
      starField.visible = false;

      bulbMat.emissiveIntensity = 3.2;
      if (coneMat.uniforms?.uIntensity) coneMat.uniforms.uIntensity.value = 0.24;
      borderGlowMat.emissiveIntensity = 0.72;
      lampPool.setNightMode(false);

      towerMats[0].emissiveIntensity = 0.95;
      towerMats[1].emissiveIntensity = 1.05;

      seaMat.uniforms.uSunDir.value.copy(sunsetDir);
      seaMat.uniforms.uDeepColor.value.setHex(0x0c2135);
      seaMat.uniforms.uHorizonColor.value.setHex(0xd89258);
      seaMat.uniforms.uSunColor.value.setHex(0xffd28e);

      if (roadMat.userData?.reflUniforms?.uReflIntensity) {
        roadMat.userData.reflUniforms.uReflIntensity.value = 1.18;
      }
    }
  }

  setNightMode(initialNightMode);

  function updateWorld(time, camPos) {
    seaMat.uniforms.uTime.value = time;
    const pulse = 0.55 + 0.45 * Math.sin(time * 2.8);
    beaconMat.color.setRGB(1.0, 0.14 * pulse, 0.12 * pulse);
    lampPool.update(camPos, isNightMode);
  }

  return {
    sunLight,
    sunDir,
    updateWorld,
    setNightMode,
    setLampNightMode: (n) => lampPool.setNightMode(n),
    getNightMode: () => isNightMode,
    root,
    roadMesh,
  };
}
