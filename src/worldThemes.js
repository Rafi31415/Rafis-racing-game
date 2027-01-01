import * as THREE from 'three';
import {
  createRoadPBR,
  createCurbPBR,
  createDirtPBR,
  createWallPBR,
  createConcretePBR,
  createMetalPBR,
  createContainerPBR,
  createSkyscraperPBR,
  createWoodPBR,
  createFoliagePBR,
  createTerrainMicroPBR,
  applyMacroBreakup,
  createBannerTexture,
  createCheckeredLineTexture,
  createChevronTexture,
} from './textures.js';
import {
  createHumanCrowd,
  buildDetailedMountains,
  buildTracksideFlags,
  buildCoastalBoulders,
  buildHarbourCranes,
} from './scenery.js';
import { applyPlanarReflectionToRoad } from './roadReflection.js';
import { createLampLightConeMaterial, createLampLightPool, buildSunRayShafts } from './atmosphere.js';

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
      p.x + p.rx * dOffset - p.ux * 0.6,
      p.y + p.ry * dOffset - p.uy * 0.6,
      p.z + p.rz * dOffset - p.uz * 0.6,
      p.x + p.rx * dOffset + p.ux * height,
      p.y + p.ry * dOffset + p.uy * height,
      p.z + p.rz * dOffset + p.uz * height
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

function addSharedTrackAndGantry(root, track, opts = {}) {
  const hw = track.roadHalfWidth;
  const cw = track.curbWidth;
  const wo = track.wallOffset;

  const roadPBR = createRoadPBR();
  const roadMat = applyPlanarReflectionToRoad(
    new THREE.MeshStandardMaterial({
      map: roadPBR.map,
      roughnessMap: roadPBR.roughnessMap,
      normalMap: roadPBR.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 1.0,
      metalness: opts.roadMetalness ?? 0.14,
      color: opts.roadTint ?? 0xffffff,
      envMapIntensity: opts.roadEnv ?? 1.75,
      polygonOffset: true,
      polygonOffsetFactor: 1,
    }),
    {
      scaleA: 0.019,
      scaleB: 0.0067,
      colorStrength: 0.14,
      roughnessStrength: 0.22,
      reflectionIntensity: 0.96,
      rainIntensity: opts.rainIntensity ?? 0.0,
    }
  );
  const roadMesh = new THREE.Mesh(
    buildRibbonGeometry(track, -hw, hw, 0, 0, 1, 18),
    roadMat
  );
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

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
  root.add(curbL);
  const curbR = new THREE.Mesh(buildRibbonGeometry(track, hw, hw + cw, 0.01, 0.03, 1, 3.6), curbMat);
  curbR.receiveShadow = true;
  root.add(curbR);

  const dirtPBR = createDirtPBR();
  const dirtMat = new THREE.MeshStandardMaterial({
    map: dirtPBR.map,
    roughnessMap: dirtPBR.roughnessMap,
    normalMap: dirtPBR.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: opts.shoulderTint ?? 0xffffff,
    roughness: 1.0,
  });
  root.add(new THREE.Mesh(buildRibbonGeometry(track, -wo - 0.15, -hw - cw, -0.02, 0.02, 1, 16), dirtMat));
  root.add(new THREE.Mesh(buildRibbonGeometry(track, hw + cw, wo + 0.15, 0.02, -0.02, 1, 16), dirtMat));

  const wallPBR = createWallPBR();
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallPBR.map,
    roughnessMap: wallPBR.roughnessMap,
    normalMap: wallPBR.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    color: opts.wallTint ?? 0xffffff,
    roughness: 1.0,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const wallL = new THREE.Mesh(buildWallGeometry(track, -wo, 1.5, -1, 14), wallMat);
  wallL.castShadow = true;
  wallL.receiveShadow = true;
  root.add(wallL);
  const wallR = new THREE.Mesh(buildWallGeometry(track, wo, 1.5, 1, 14), wallMat);
  wallR.castShadow = true;
  wallR.receiveShadow = true;
  root.add(wallR);

  // Start/finish checkered line + gantry
  const sf = track.sample(0);
  const sfGroup = new THREE.Group();
  sfGroup.position.set(sf.x, sf.y, sf.z);
  sfGroup.setRotationFromMatrix(makeFrameMatrix(sf));
  root.add(sfGroup);

  const checkeredLine = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 2, 3.2),
    new THREE.MeshStandardMaterial({
      map: createCheckeredLineTexture(),
      roughnessMap: roadPBR.roughnessMap,
      normalMap: roadPBR.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  checkeredLine.rotation.x = -Math.PI / 2;
  checkeredLine.position.y = 0.035;
  sfGroup.add(checkeredLine);

  const gantryMetal = createMetalPBR(2, 4);
  const pillarMat = new THREE.MeshStandardMaterial({
    map: gantryMetal.map,
    roughnessMap: gantryMetal.roughnessMap,
    normalMap: gantryMetal.normalMap,
    color: 0x202836,
    roughness: 0.62,
    metalness: 0.75,
  });
  const pillarGeo = new THREE.BoxGeometry(1.0, 9.6, 1.0);
  const pL = new THREE.Mesh(pillarGeo, pillarMat);
  pL.position.set(-hw - 1.7, 4.8, 0);
  sfGroup.add(pL);
  const pR = new THREE.Mesh(pillarGeo, pillarMat);
  pR.position.set(hw + 1.7, 4.8, 0);
  sfGroup.add(pR);

  const bar = new THREE.Mesh(
    new THREE.BoxGeometry((hw + 2.4) * 2, 3.0, 1.2),
    new THREE.MeshStandardMaterial({
      map: gantryMetal.map,
      roughnessMap: gantryMetal.roughnessMap,
      normalMap: gantryMetal.normalMap,
      color: 0x131c2c,
      roughness: 0.58,
      metalness: 0.65,
    })
  );
  bar.position.set(0, 8.6, 0);
  sfGroup.add(bar);

  const bannerSubtitle = opts.bannerSubtitle || `${(track.name || 'CIRCUIT').toUpperCase()} CIRCUIT`;
  const bannerMat = new THREE.MeshBasicMaterial({ map: createBannerTexture(bannerSubtitle) });
  const bFront = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.8, 2.55), bannerMat);
  bFront.position.set(0, 8.6, 0.62);
  sfGroup.add(bFront);
  const bBack = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.8, 2.55), bannerMat);
  bBack.position.set(0, 8.6, -0.62);
  bBack.rotation.y = Math.PI;
  sfGroup.add(bBack);

  if (opts.neonTrim) {
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry((hw + 2.5) * 2, 0.25, 1.35),
      new THREE.MeshBasicMaterial({ color: opts.neonTrim })
    );
    trim.position.set(0, 7.05, 0);
    sfGroup.add(trim);
  }

  // Chevrons on tighter bends
  const chevronMat = new THREE.MeshBasicMaterial({ map: createChevronTexture(), side: THREE.DoubleSide });
  const chevronGeo = new THREE.PlaneGeometry(2.8, 1.4);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
  const postGeo = new THREE.BoxGeometry(0.14, 1.8, 0.14);

  for (let i = 0; i < track.samples.length; i += 9) {
    const p = track.samples[i];
    if (Math.abs(p.curvature) < 0.0042) continue;
    const outSide = p.curvature > 0 ? -1 : 1;
    const sg = new THREE.Group();
    sg.position.set(
      p.x + p.rx * outSide * (wo + 0.6),
      p.y + p.ry * outSide * (wo + 0.6) + 1.35,
      p.z + p.rz * outSide * (wo + 0.6)
    );
    sg.setRotationFromMatrix(makeFrameMatrix(p));
    const board = new THREE.Mesh(chevronGeo, chevronMat);
    board.position.y = 0.8;
    if (p.curvature < 0) board.scale.x = -1;
    sg.add(board);
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.y = -0.1;
    sg.add(post);
    root.add(sg);
  }

  return { roadMesh };
}

function createBuildingWindowTexture(accent = '#38e8ff') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e1624';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 10; y < 246; y += 14) {
    for (let x = 8; x < 120; x += 14) {
      const lit = Math.random();
      if (lit > 0.62) {
        ctx.fillStyle = lit > 0.9 ? accent : lit > 0.78 ? '#ffd580' : '#d8eeff';
        ctx.fillRect(x, y, 8, 8);
      } else {
        ctx.fillStyle = '#182438';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNightHDRI(renderer, moonDir) {
  const W = 512;
  const H = 256;
  const data = new Float32Array(W * H * 4);

  const cZenith = new THREE.Color(0x030712).convertSRGBToLinear();
  const cUpper = new THREE.Color(0x0a132b).convertSRGBToLinear();
  const cMidSky = new THREE.Color(0x162447).convertSRGBToLinear();
  const cHorizonCyan = new THREE.Color(0x183c5e).convertSRGBToLinear();
  const cHorizonMag = new THREE.Color(0x3a1c4f).convertSRGBToLinear();
  const cMoonGlow = new THREE.Color(0x88b8ff).convertSRGBToLinear();
  const cMoonCore = new THREE.Color(0xeaf4ff).convertSRGBToLinear();
  const cWaterTop = new THREE.Color(0x0c1f33).convertSRGBToLinear();
  const cWaterDeep = new THREE.Color(0x02060d).convertSRGBToLinear();

  const dir = new THREE.Vector3();
  const col = new THREE.Color();
  const hCol = new THREE.Color();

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
      const cityMix = 0.5 + 0.5 * Math.sin(phi * 2.0 + 0.6);
      hCol.copy(cHorizonCyan).lerp(cHorizonMag, cityMix);

      if (elev >= 0) {
        if (elev < 0.14) {
          col.copy(hCol).lerp(cMidSky, elev / 0.14);
        } else if (elev < 0.42) {
          col.copy(cMidSky).lerp(cUpper, (elev - 0.14) / 0.28);
        } else {
          col.copy(cUpper).lerp(cZenith, Math.min(1, (elev - 0.42) / 0.58));
        }
        // Subtle crisp stars high overhead
        if (elev > 0.18) {
          const starHash = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
          const frac = starHash - Math.floor(starHash);
          if (frac > 0.9965) {
            const sb = (frac - 0.9965) / 0.0035 * 1.4;
            col.r += sb * 0.85;
            col.g += sb * 0.92;
            col.b += sb;
          }
        }
      } else {
        const d = Math.min(1, -elev);
        col.copy(cWaterTop).lerp(cWaterDeep, Math.pow(d, 0.55));
        col.multiplyScalar(0.65);
      }

      const moonDot = Math.max(0, dir.dot(moonDir));
      const halo = Math.pow(moonDot, 22.0) * 0.28;
      const tight = Math.pow(moonDot, 160.0) * 0.85;
      const disc = Math.pow(moonDot, 2600.0) * 7.5;
      col.r += cMoonGlow.r * halo + cMoonCore.r * (tight + disc);
      col.g += cMoonGlow.g * halo + cMoonCore.g * (tight + disc);
      col.b += cMoonGlow.b * halo + cMoonCore.b * (tight + disc);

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

  return { hdriTex, envMap, lightColor: 0xa8ccff };
}

export function buildHarbourNightWorld(scene, track, renderer) {
  const root = new THREE.Group();
  scene.add(root);

  const groundY = track.bounds.minY - 3.5;
  const seaLevel = groundY - 2.0;
  const cx = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const cz = (track.bounds.minZ + track.bounds.maxZ) * 0.5;

  // Dedicated midnight neon city HDRI (deep indigo zenith, cyan/magenta city glow, cool moonlight)
  const sunDir = new THREE.Vector3(-0.62, 0.36, -0.7).normalize();
  let moonLightColor = 0xa8ccff;
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    const hdri = createNightHDRI(renderer, sunDir);
    scene.background = hdri.hdriTex;
    scene.environment = hdri.envMap;
    moonLightColor = hdri.lightColor;
  } else {
    scene.background = new THREE.Color(0x0a132b);
  }
  scene.fog = new THREE.Fog(0x0b162a, 42, 680);

  const sunLight = new THREE.DirectionalLight(moonLightColor, 1.15);
  sunLight.position.copy(sunDir).multiplyScalar(280);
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
  root.add(sunLight);
  root.add(sunLight.target);

  // Glowing full moon
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(42, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff5db, fog: false })
  );
  moon.position.copy(sunDir).multiplyScalar(1700);
  root.add(moon);

  // Shimmering dark harbour water
  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: sunDir.clone() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 0.03 + uTime * 1.4) * 0.35 + cos(wp.z * 0.04 - uTime * 1.1) * 0.25;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uMoonDir;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = vWorldPos.xz;
        float n = sin(p.x * 0.2 + uTime * 2.0) * cos(p.y * 0.23 - uTime * 1.7);
        vec3 N = normalize(vec3(n * 0.14, 1.0, -n * 0.12));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 H = normalize(normalize(uMoonDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 140.0);
        float cityGlow = 0.08 + 0.06 * sin(p.x * 0.015 + p.y * 0.02);
        vec3 col = vec3(0.03, 0.09, 0.17) + vec3(0.04, 0.24, 0.36) * cityGlow + vec3(0.85, 0.92, 1.0) * spec * 1.8;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200, 80, 80).rotateX(-Math.PI / 2), waterMat);
  water.position.y = seaLevel;
  root.add(water);

  // Dark concrete pier slab under the harbour circuit (real-world tiled concrete PBR)
  const deckConcPBR = createConcretePBR(64, 68);
  const deckMat = applyMacroBreakup(
    new THREE.MeshStandardMaterial({
      map: deckConcPBR.map,
      roughnessMap: deckConcPBR.roughnessMap,
      normalMap: deckConcPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0x354052,
      roughness: 1.0,
      metalness: 0.08,
    }),
    { scaleA: 0.023, scaleB: 0.0071, colorStrength: 0.20, roughnessStrength: 0.24 }
  );
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1050, 4.0, 1100), deckMat);
  slab.position.set(cx, groundY - 2.0, cz);
  slab.receiveShadow = true;
  root.add(slab);

  const { roadMesh } = addSharedTrackAndGantry(root, track, {
    roadRoughness: 0.52,
    roadMetalness: 0.08,
    roadTint: 0xc8d2df,
    roadEnv: 0.9,
    shoulderTint: 0x707b8a,
    wallTint: 0xd0d9e4,
    neonTrim: 0x38e8ff,
  });

  // Glowing street lamps lining both sides of the circuit
  const poleMetal = createMetalPBR(1, 6);
  const poleMat = new THREE.MeshStandardMaterial({
    map: poleMetal.map,
    roughnessMap: poleMetal.roughnessMap,
    normalMap: poleMetal.normalMap,
    color: 0x475569,
    roughness: 0.65,
    metalness: 0.72,
  });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xffd27a,
    emissiveIntensity: 5.0,
    roughness: 0.2,
  });
  const cyanBulbMat = new THREE.MeshStandardMaterial({
    color: 0xb8f4ff,
    emissive: 0x38e8ff,
    emissiveIntensity: 4.8,
    roughness: 0.2,
  });
  const warmConeMat = createLampLightConeMaterial(0xffd288, 0.44);
  const cyanConeMat = createLampLightConeMaterial(0x38e8ff, 0.42);
  const nightConeGeo = new THREE.ConeGeometry(4.4, 9.0, 18, 1, true);
  const harbourLampPositions = [];
  for (let i = 0; i < track.samples.length; i += 24) {
    const p = track.samples[i];
    const side = (i / 24) % 2 === 0 ? 1 : -1;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9.0, 6), poleMat);
    const px = p.x + p.rx * side * (track.wallOffset + 1.8);
    const pz = p.z + p.rz * side * (track.wallOffset + 1.8);
    pole.position.set(px, p.y + 4.5, pz);
    pole.castShadow = true;
    pole.receiveShadow = true;
    root.add(pole);

    const isCyan = (i / 24) % 3 === 0;
    const bulbX = px - p.rx * side * 1.4;
    const bulbZ = pz - p.rz * side * 1.4;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 8, 8),
      isCyan ? cyanBulbMat : lampBulbMat
    );
    bulb.position.set(bulbX, p.y + 9.0, bulbZ);
    bulb.castShadow = true;
    root.add(bulb);

    // Soft volumetric light cone under each night street lamp
    const cone = new THREE.Mesh(nightConeGeo, isCyan ? cyanConeMat : warmConeMat);
    cone.position.set(bulbX, p.y + 4.5, bulbZ);
    root.add(cone);

    harbourLampPositions.push({
      x: bulbX,
      y: p.y + 8.3,
      z: bulbZ,
      groundX: bulbX,
      groundY: p.y + 0.08,
      groundZ: bulbZ,
      normal: new THREE.Vector3(p.ux, p.uy, p.uz).normalize(),
      color: isCyan ? 0x38e8ff : 0xffd27a,
    });
  }

  const harbourLampPool = createLampLightPool(root, harbourLampPositions, {
    isNight: true,
    poolCount: 8,
    dayIntensity: 22,
    nightIntensity: 78,
    distance: 44,
    poolRadius: 9.0,
    dayGroundOpacity: 0.28,
    nightGroundOpacity: 0.64,
  });

  // Illuminated harbour city skyscrapers (glass + concrete mullion PBR) & corrugated steel containers
  const skyPBRa = createSkyscraperPBR('#38e8ff');
  const skyPBRb = createSkyscraperPBR('#ff4d8d');
  const bMatA = new THREE.MeshStandardMaterial({
    map: skyPBRa.map,
    emissiveMap: skyPBRa.emissiveMap,
    roughnessMap: skyPBRa.roughnessMap,
    normalMap: skyPBRa.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    emissive: 0xffffff,
    emissiveIntensity: 0.82,
    roughness: 1.0,
    metalness: 0.25,
  });
  const bMatB = new THREE.MeshStandardMaterial({
    map: skyPBRb.map,
    emissiveMap: skyPBRb.emissiveMap,
    roughnessMap: skyPBRb.roughnessMap,
    normalMap: skyPBRb.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    emissive: 0xffffff,
    emissiveIntensity: 0.82,
    roughness: 1.0,
    metalness: 0.25,
  });
  const contColors = [0xd93829, 0x0284c7, 0xd97706, 0x0f8a5f];
  const contMats = contColors.map((hex) => {
    const p = createContainerPBR(hex);
    return new THREE.MeshStandardMaterial({
      map: p.map,
      roughnessMap: p.roughnessMap,
      normalMap: p.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.9,
      metalness: 0.35,
    });
  });

  for (let i = 0; i < 48; i++) {
    const ang = (i / 48) * Math.PI * 2 + Math.random() * 0.1;
    const rad = 260 + Math.random() * 240;
    const bx = cx + Math.cos(ang) * rad;
    const bz = cz + Math.sin(ang) * rad;

    let near = false;
    for (let k = 0; k < track.samples.length; k += 16) {
      const s = track.samples[k];
      if (Math.hypot(bx - s.x, bz - s.z) < 52) {
        near = true;
        break;
      }
    }
    if (near) continue;

    if (i % 4 === 0) {
      // Stacked colourful harbour corrugated shipping containers
      const cMesh = new THREE.Mesh(
        new THREE.BoxGeometry(16, 6.5 + (i % 3) * 3, 6.5),
        contMats[i % contMats.length]
      );
      cMesh.position.set(bx, groundY + 3.2, bz);
      cMesh.rotation.y = Math.random() * Math.PI;
      root.add(cMesh);
    } else {
      const w = 22 + Math.random() * 20;
      const d = 22 + Math.random() * 20;
      const h = 45 + Math.random() * 115;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), i % 2 === 0 ? bMatA : bMatB);
      tower.position.set(bx, groundY + h * 0.5 - 2, bz);
      root.add(tower);
    }
  }

  // Distant coastal mountains framing the Harbour skyline, port cranes, and fluttering neon flags
  root.add(
    buildDetailedMountains(cx, cz, groundY - 6, {
      count: 10,
      minDist: 640,
      maxDist: 920,
      minHeight: 110,
      maxHeight: 220,
      baseColor: 0x1b2638,
      midColor: 0x26344a,
      rockColor: 0x1f2937,
      peakColor: 0x4b5e78,
      seed: 3309,
    })
  );
  root.add(buildHarbourCranes(cx, cz, groundY, track));
  const harbourFlags = buildTracksideFlags(track, track.wallOffset, [0x38e8ff, 0xff4d8d, 0xf8fafc, 0xffd166]);
  root.add(harbourFlags.group);

  function setLampNightMode(isNight) {
    warmConeMat.uniforms.uIntensity.value = isNight ? 0.48 : 0.24;
    cyanConeMat.uniforms.uIntensity.value = isNight ? 0.44 : 0.22;
    lampBulbMat.emissiveIntensity = isNight ? 5.8 : 3.6;
    cyanBulbMat.emissiveIntensity = isNight ? 5.4 : 3.4;
    harbourLampPool.setNightMode(isNight);
  }

  function updateWorld(time, camPos) {
    waterMat.uniforms.uTime.value = time;
    harbourFlags.update(time);
    harbourLampPool.update(camPos);
  }

  return { sunLight, sunDir, updateWorld, setLampNightMode, root, roadMesh };
}

function createMonsoonHDRI(renderer, sunDir) {
  const W = 512;
  const H = 256;
  const data = new Float32Array(W * H * 4);

  const cZenith = new THREE.Color(0x23303b).convertSRGBToLinear();
  const cCloudDark = new THREE.Color(0x3a4a55).convertSRGBToLinear();
  const cCloudMid = new THREE.Color(0x556873).convertSRGBToLinear();
  const cHorizon = new THREE.Color(0x7c9296).convertSRGBToLinear();
  const cSunBreak = new THREE.Color(0xd2e4ec).convertSRGBToLinear();
  const cHillsBounce = new THREE.Color(0x243b2c).convertSRGBToLinear();
  const cGroundDeep = new THREE.Color(0x132018).convertSRGBToLinear();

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
        // Organic rolling storm cloud bands
        const cloud =
          Math.sin(phi * 5.0 + elev * 10.0) * 0.35 +
          Math.cos(phi * 9.0 - elev * 14.0) * 0.2 +
          0.5;
        if (elev < 0.16) {
          col.copy(cHorizon).lerp(cCloudMid, elev / 0.16);
        } else if (elev < 0.5) {
          col.copy(cCloudMid).lerp(cCloudDark, (elev - 0.16) / 0.34);
        } else {
          col.copy(cCloudDark).lerp(cZenith, Math.min(1, (elev - 0.5) / 0.5));
        }
        col.multiplyScalar(0.86 + cloud * 0.26);
      } else {
        const d = Math.min(1, -elev);
        col.copy(cHillsBounce).lerp(cGroundDeep, Math.pow(d, 0.55));
        col.multiplyScalar(0.62);
      }

      // Soft diffused pale overcast sun breakthrough (no harsh orange sunset)
      const sunDot = Math.max(0, dir.dot(sunDir));
      const softHalo = Math.pow(sunDot, 5.0) * 0.35;
      const tightHalo = Math.pow(sunDot, 36.0) * 0.55;
      col.r += cSunBreak.r * (softHalo + tightHalo);
      col.g += cSunBreak.g * (softHalo + tightHalo);
      col.b += cSunBreak.b * (softHalo + tightHalo);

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

  return { hdriTex, envMap, lightColor: 0xc8dde6 };
}

export function buildRainyHillsWorld(scene, track, renderer) {
  const root = new THREE.Group();
  scene.add(root);

  const groundY = track.bounds.minY - 7.0;
  const cx = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const cz = (track.bounds.minZ + track.bounds.maxZ) * 0.5;

  // Dedicated overcast monsoon rainstorm HDRI (moody slate sky, diffused cool light, misty sage haze)
  const sunDir = new THREE.Vector3(-0.35, 0.72, -0.58).normalize();
  let overcastColor = 0xc8dde6;
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    const hdri = createMonsoonHDRI(renderer, sunDir);
    scene.background = hdri.hdriTex;
    scene.environment = hdri.envMap;
    overcastColor = hdri.lightColor;
  } else {
    scene.background = new THREE.Color(0x556873);
  }
  // Misty rain fog matched to the overcast horizon, keeping the car area clear
  scene.fog = new THREE.Fog(0x6c8085, 34, 460);

  const sunLight = new THREE.DirectionalLight(overcastColor, 1.35);
  sunLight.position.copy(sunDir).multiplyScalar(280);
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
  root.add(sunLight);
  root.add(sunLight.target);

  // Rolling lush emerald wet mountain terrain (high-res with wide cleared apron under road)
  const terrainGeo = new THREE.PlaneGeometry(1800, 1800, 160, 160).rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    let minD = Infinity;
    let trackY = groundY;
    for (let k = 0; k < track.samples.length; k += 3) {
      const s = track.samples[k];
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < minD) {
        minD = d;
        trackY = s.y;
      }
    }
    const wave =
      Math.sin(x * 0.0085) * Math.cos(z * 0.008) * 34 +
      Math.sin((x + z) * 0.017) * 14;
    const clear = THREE.MathUtils.smoothstep(minD, track.wallOffset + 18, track.wallOffset + 90);
    const hillY = groundY + Math.max(0, wave + 12);
    const y = THREE.MathUtils.lerp(trackY - 3.6, Math.min(hillY, trackY - 3.6 + clear * 65), clear);
    pos.setXYZ(i, x, y, z);
  }
  terrainGeo.computeVertexNormals();
  const hillsMicro = createTerrainMicroPBR(110, 110);
  const terrain = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      color: 0x336b3b,
      roughnessMap: hillsMicro.roughnessMap,
      normalMap: hillsMicro.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0,
    })
  );
  terrain.receiveShadow = true;
  root.add(terrain);

  const { roadMesh } = addSharedTrackAndGantry(root, track, {
    roadRoughness: 0.56,
    roadMetalness: 0.06,
    roadTint: 0xc2ccd6,
    roadEnv: 0.8,
    shoulderTint: 0x8f836c,
    wallTint: 0xd0d8e0,
    rainIntensity: 1.0,
  });

  // Dense misty hillside pine trees with bark & foliage PBR
  const pineTrunkPBR = createWoodPBR(0x3b2c20, 1, 3);
  const pineLeafPBR = createFoliagePBR(0x1e4d2b);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: pineTrunkPBR.map,
    roughnessMap: pineTrunkPBR.roughnessMap,
    normalMap: pineTrunkPBR.normalMap,
    roughness: 1.0,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    map: pineLeafPBR.map,
    roughnessMap: pineLeafPBR.roughnessMap,
    normalMap: pineLeafPBR.normalMap,
    roughness: 0.9,
  });
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.48, 5.5, 6);
  const coneGeo = new THREE.ConeGeometry(3.6, 11.5, 7);

  let trees = 0;
  for (let a = 0; a < 900 && trees < 190; a++) {
    const tx = cx + (Math.random() - 0.5) * 1050;
    const tz = cz + (Math.random() - 0.5) * 1050;
    let minD = Infinity;
    for (let k = 0; k < track.samples.length; k += 12) {
      const s = track.samples[k];
      const d = Math.hypot(tx - s.x, tz - s.z);
      if (d < minD) minD = d;
    }
    if (minD < track.wallOffset + 22) continue;

    const tg = new THREE.Group();
    const tMesh = new THREE.Mesh(trunkGeo, trunkMat);
    tMesh.position.y = 2.75;
    tg.add(tMesh);
    const cMesh = new THREE.Mesh(coneGeo, leafMat);
    cMesh.position.y = 8.5;
    tg.add(cMesh);
    const sc = 0.85 + Math.random() * 0.7;
    tg.scale.setScalar(sc);
    tg.position.set(tx, groundY + 1.5, tz);
    root.add(tg);
    trees++;
  }

  // --- Realistic multi-layer monsoon rain (soft feathered camera-facing raindrop ribbons, NO 1px wire lines!) ---
  const _rainQuadGeo = new THREE.PlaneGeometry(1, 1);

  function createRainLayer(count, spread, height, widthMin, widthMax, lenMin, lenMax, spdMin, spdMax, baseOpacity, tintHex) {
    const offsets = new Float32Array(count * 3);
    const params = new Float32Array(count * 4); // [width, length, speed, alpha]
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      offsets[i * 3 + 0] = (Math.random() - 0.5) * spread;
      offsets[i * 3 + 1] = Math.random() * height;
      offsets[i * 3 + 2] = (Math.random() - 0.5) * spread;
      params[i * 4 + 0] = widthMin + Math.random() * (widthMax - widthMin);
      params[i * 4 + 1] = lenMin + Math.random() * (lenMax - lenMin);
      params[i * 4 + 2] = spdMin + Math.random() * (spdMax - spdMin);
      params[i * 4 + 3] = 0.35 + Math.random() * 0.65;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.InstancedBufferGeometry();
    geo.index = _rainQuadGeo.index;
    geo.attributes.position = _rainQuadGeo.attributes.position;
    geo.attributes.uv = _rainQuadGeo.attributes.uv;
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(params, 4));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    geo.instanceCount = count;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2(-0.14, 0.08) },
        uSpread: { value: spread },
        uHeight: { value: height },
        uColor: { value: new THREE.Color(tintHex) },
        uOpacity: { value: baseOpacity },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCamPos;
        uniform vec2 uWind;
        uniform float uSpread;
        uniform float uHeight;
        attribute vec3 aOffset;
        attribute vec4 aParam; // x=width, y=length, z=speed, w=alpha
        attribute float aPhase;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vDist;

        void main() {
          vUv = uv;
          vAlpha = aParam.w;

          float w = aParam.x;
          float h = aParam.y;
          float spd = aParam.z;

          // Seamless wrapping rain volume centered on the camera
          float halfS = uSpread * 0.5;
          vec3 rel;
          rel.x = mod(aOffset.x + sin(uTime * 0.45 + aPhase) * 0.8 + halfS, uSpread) - halfS;
          rel.z = mod(aOffset.z + cos(uTime * 0.35 + aPhase) * 0.6 + halfS, uSpread) - halfS;
          rel.y = mod(aOffset.y - uTime * spd, uHeight) - uHeight * 0.24;

          vec3 center = uCamPos + rel;
          // Velocity fall direction with subtle wind slant
          vec3 fallDir = normalize(vec3(uWind.x, -1.0, uWind.y));
          // Billboard horizontally around fall vector so streaks never vanish edge-on
          vec3 toCam = normalize(uCamPos - center);
          vec3 right = normalize(cross(fallDir, toCam));
          if (length(right) < 0.001) right = vec3(1.0, 0.0, 0.0);

          vec3 worldPos = center + right * (position.x * w) + fallDir * (-position.y * h);
          vec4 mv = viewMatrix * vec4(worldPos, 1.0);
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vDist;

        void main() {
          // Soft Gaussian horizontal profile so raindrops NEVER look like harsh 1px wireframe lines
          float x = (vUv.x - 0.5) * 2.0;
          float across = exp(-x * x * 5.2);

          // Elongated teardrop profile: feathery top tail (vUv.y=1), brighter rounded droplet tip (vUv.y=0)
          float y = vUv.y;
          float along = smoothstep(1.0, 0.14, y) * smoothstep(0.0, 0.16, y);
          float headGlow = exp(-pow((y - 0.14) * 5.5, 2.0)) * 0.55;

          float nearFade = smoothstep(1.6, 5.5, vDist);
          float farFade = 1.0 - smoothstep(26.0, 98.0, vDist);
          float a = uOpacity * vAlpha * across * (along * 0.85 + headGlow) * nearFade * farFade;
          if (a < 0.008) discard;
          gl_FragColor = vec4(uColor * (0.95 + headGlow * 0.5), a);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    root.add(mesh);
    return mat;
  }

  const rainNearMat = createRainLayer(1400, 56, 30, 0.022, 0.048, 1.3, 2.8, 42, 60, 0.44, 0xdcf0fa);
  const rainFarMat = createRainLayer(1100, 128, 52, 0.045, 0.09, 2.2, 4.4, 36, 52, 0.24, 0xaecad8);

  // Subtle low wet ground mist cards hovering just above the rain-soaked track
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 64;
  mistCanvas.height = 64;
  const mCtx = mistCanvas.getContext('2d');
  const mg = mCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  mg.addColorStop(0, 'rgba(205, 224, 232, 0.22)');
  mg.addColorStop(0.55, 'rgba(175, 198, 208, 0.08)');
  mg.addColorStop(1, 'rgba(155, 180, 190, 0)');
  mCtx.fillStyle = mg;
  mCtx.fillRect(0, 0, 64, 64);
  const mistTex = new THREE.CanvasTexture(mistCanvas);
  const MIST_COUNT = 26;
  const mistSprites = [];
  const mistMat = new THREE.SpriteMaterial({
    map: mistTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.28,
  });
  for (let i = 0; i < MIST_COUNT; i++) {
    const sp = new THREE.Sprite(mistMat);
    const s = (i / MIST_COUNT) * track.length;
    const d = (Math.random() - 0.5) * (track.roadHalfWidth * 2.2);
    const wp = track.trackToWorld(s, d, 1.4 + Math.random() * 1.8);
    sp.position.set(wp.x, wp.y, wp.z);
    sp.scale.set(16 + Math.random() * 14, 5.5 + Math.random() * 4.0, 1);
    root.add(sp);
    mistSprites.push({ sp, s, d, baseScaleX: sp.scale.x, baseScaleY: sp.scale.y, phase: Math.random() * Math.PI * 2 });
  }

  // Dramatic misty craggy mountain peaks, boulders, fluttering flags, and cheering spectators
  root.add(
    buildDetailedMountains(cx, cz, groundY - 4, {
      count: 16,
      minDist: 440,
      maxDist: 760,
      minHeight: 120,
      maxHeight: 260,
      baseColor: 0x24472c,
      midColor: 0x3b4d44,
      rockColor: 0x4b5258,
      peakColor: 0x8ea0a6,
      seed: 7711,
    })
  );
  const hillsFlags = buildTracksideFlags(track, track.wallOffset, [0xf4c452, 0x0f8a5f, 0xf8fafc, 0x38bdf8]);
  root.add(hillsFlags.group);

  // Cheering human spectators gathered along the start/finish viewing terrace
  const sfH = track.sample(0);
  const hSpecs = [];
  for (let i = 0; i < 64; i++) {
    const along = (i - 32) * 1.45;
    const sideDist = track.wallOffset + 3.2 + (i % 2) * 1.25;
    const px = sfH.x + sfH.tx * along + sfH.rx * sideDist;
    const pz = sfH.z + sfH.tz * along + sfH.rz * sideDist;
    const py = sfH.y + 0.05;
    hSpecs.push({ x: px, y: py, z: pz, rotY: Math.atan2(-sfH.rx, -sfH.rz) });
  }
  const hillsCrowd = createHumanCrowd(hSpecs, { seed: 606 });
  root.add(hillsCrowd.group);

  // Trackside street lamps for Monsoon Green Hills so all 4 tracks have lit lampposts
  const hillPoleMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.55, metalness: 0.78 });
  const hillBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c8,
    emissive: 0xffc66d,
    emissiveIntensity: 5.0,
    roughness: 0.18,
  });
  const hillConeMat = createLampLightConeMaterial(0xffcf82, 0.34);
  const hillPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.6, 6);
  const hillArmGeo = new THREE.BoxGeometry(2.4, 0.16, 0.22);
  const hillBulbGeo = new THREE.BoxGeometry(0.95, 0.18, 0.4);
  const hillConeGeo = new THREE.ConeGeometry(4.4, 8.6, 16, 1, true);
  const hillsLampPositions = [];
  for (let i = 0; i < track.samples.length; i += 32) {
    const p = track.samples[i];
    const frameQ = new THREE.Quaternion().setFromRotationMatrix(makeFrameMatrix(p));
    for (const side of [-1, 1]) {
      const basePos = new THREE.Vector3(
        p.x + p.rx * side * (track.wallOffset + 0.8),
        p.y + p.ry * side * (track.wallOffset + 0.8),
        p.z + p.rz * side * (track.wallOffset + 0.8)
      );
      const grp = new THREE.Group();
      grp.position.copy(basePos);
      grp.quaternion.copy(frameQ);

      const pole = new THREE.Mesh(hillPoleGeo, hillPoleMat);
      pole.position.y = 4.3;
      pole.castShadow = true;
      grp.add(pole);

      const arm = new THREE.Mesh(hillArmGeo, hillPoleMat);
      arm.position.set(-side * 1.15, 8.5, 0);
      grp.add(arm);

      const bulb = new THREE.Mesh(hillBulbGeo, hillBulbMat);
      bulb.position.set(-side * 2.1, 8.38, 0);
      grp.add(bulb);

      const cone = new THREE.Mesh(hillConeGeo, hillConeMat);
      cone.position.set(-side * 2.1, 4.15, 0);
      grp.add(cone);

      root.add(grp);

      const headOffset = side * (track.wallOffset - 1.3);
      hillsLampPositions.push({
        x: p.x + p.rx * headOffset + p.ux * 7.8,
        y: p.y + p.ry * headOffset + p.uy * 7.8,
        z: p.z + p.rz * headOffset + p.uz * 7.8,
        groundX: p.x + p.rx * headOffset,
        groundY: p.y + p.ry * headOffset + 0.08,
        groundZ: p.z + p.rz * headOffset,
        normal: new THREE.Vector3(p.ux, p.uy, p.uz).normalize(),
        color: 0xffcf82,
      });
    }
  }
  const hillsLampPool = createLampLightPool(root, hillsLampPositions, {
    isNight: false,
    poolCount: 8,
    dayIntensity: 24,
    nightIntensity: 78,
    distance: 42,
    poolRadius: 8.5,
    dayGroundOpacity: 0.28,
    nightGroundOpacity: 0.62,
  });

  function setLampNightMode(isNight) {
    hillConeMat.uniforms.uIntensity.value = isNight ? 0.48 : 0.3;
    hillBulbMat.emissiveIntensity = isNight ? 6.0 : 4.2;
    hillsLampPool.setNightMode(isNight);
  }

  function updateWorld(time, camPos) {
    hillsFlags.update(time);
    hillsCrowd.update(time);
    hillsLampPool.update(camPos);

    const ox = camPos ? camPos.x : cx;
    const oy = camPos ? camPos.y : 10;
    const oz = camPos ? camPos.z : cz;

    // Gusting monsoon crosswind slant driving both GPU raindrop ribbon layers
    const windX = -0.14 - Math.sin(time * 0.72) * 0.06;
    const windZ = 0.09 + Math.cos(time * 0.55) * 0.04;

    rainNearMat.uniforms.uTime.value = time;
    rainNearMat.uniforms.uCamPos.value.set(ox, oy, oz);
    rainNearMat.uniforms.uWind.value.set(windX, windZ);

    rainFarMat.uniforms.uTime.value = time;
    rainFarMat.uniforms.uCamPos.value.set(ox, oy, oz);
    rainFarMat.uniforms.uWind.value.set(windX * 1.15, windZ * 1.15);

    // Gentle drift on low humid track mist
    for (let i = 0; i < MIST_COUNT; i++) {
      const m = mistSprites[i];
      const breathe = 1.0 + Math.sin(time * 0.45 + m.phase) * 0.14;
      m.sp.scale.set(m.baseScaleX * breathe, m.baseScaleY, 1);
    }
  }

  return { sunLight, sunDir, updateWorld, setLampNightMode, root, roadMesh };
}
