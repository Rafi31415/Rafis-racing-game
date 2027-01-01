import * as THREE from 'three';

/**
 * Creates a soft volumetric light-cone shader material for street lamps.
 * - Brightest beneath the fixture, fades smoothly to zero near the road.
 * - Soft view-angle (Fresnel) edge fade so cones never show hard geometry edges.
 * - Additive blending for warm atmospheric haze scatter.
 */
export function createLampLightConeMaterial(colorHex = 0xffcb7a, intensity = 0.34) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;

      void main() {
        // vUv.y = 1.0 at lamp head (top), 0.0 at ground (bottom)
        float verticalFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float topGlow = pow(vUv.y, 1.15);
        // Soft silhouette edge fade using view dot normal
        float rim = abs(dot(normalize(vNormalW), normalize(vViewDirW)));
        float softEdge = pow(rim, 1.35);
        float alpha = verticalFade * (0.32 + 0.68 * topGlow) * softEdge * uIntensity;
        // Three.js AdditiveBlending already multiplies RGB by SRC_ALPHA, so output un-premultiplied uColor
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createGroundLightPoolTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 240, 200, 0.52)');
  g.addColorStop(0.68, 'rgba(255, 210, 140, 0.16)');
  g.addColorStop(1.0, 'rgba(255, 190, 110, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dynamic pool of real THREE.PointLights that follow the nearest street lamps around the camera/car,
 * paired with soft additive road glow discs under every lamp so the whole track visibly lights up.
 */
export function createLampLightPool(parent, lamps, opts = {}) {
  const poolCount = Math.min(opts.poolCount ?? 8, Math.max(0, lamps.length));
  const dayIntensity = opts.dayIntensity ?? 18;
  const nightIntensity = opts.nightIntensity ?? 68;
  const distance = opts.distance ?? 42;
  const decay = opts.decay ?? 1.55;
  const dayGroundOpacity = opts.dayGroundOpacity ?? 0.24;
  const nightGroundOpacity = opts.nightGroundOpacity ?? 0.58;
  let isNight = Boolean(opts.isNight);

  const lights = [];
  for (let i = 0; i < poolCount; i++) {
    const l = new THREE.PointLight(0xffcb7a, isNight ? nightIntensity : dayIntensity, distance, decay);
    l.castShadow = false;
    parent.add(l);
    lights.push(l);
  }

  // Ground light pools directly under every lamppost head
  let groundMesh = null;
  let groundMat = null;
  if (lamps.length > 0) {
    const poolGeo = new THREE.PlaneGeometry(opts.poolRadius ? opts.poolRadius * 2 : 16, opts.poolRadius ? opts.poolRadius * 2 : 16);
    poolGeo.rotateX(-Math.PI / 2);
    groundMat = new THREE.MeshBasicMaterial({
      map: createGroundLightPoolTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: isNight ? nightGroundOpacity : dayGroundOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    groundMesh = new THREE.InstancedMesh(poolGeo, groundMat, lamps.length);
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      dummy.position.set(lamp.groundX ?? lamp.x, lamp.groundY ?? (lamp.y - 7.0), lamp.groundZ ?? lamp.z);
      if (lamp.normal) {
        const up = new THREE.Vector3(0, 1, 0);
        dummy.quaternion.setFromUnitVectors(up, lamp.normal);
      } else {
        dummy.quaternion.identity();
      }
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      groundMesh.setMatrixAt(i, dummy.matrix);
      tmpCol.setHex(lamp.color ?? 0xffcb7a);
      groundMesh.setColorAt(i, tmpCol);
    }
    groundMesh.instanceMatrix.needsUpdate = true;
    if (groundMesh.instanceColor) groundMesh.instanceColor.needsUpdate = true;
    groundMesh.renderOrder = 1;
    parent.add(groundMesh);
  }

  // Scratch index list to pick the nearest poolCount lamps with zero allocations per frame
  const ranked = lamps.map((_, i) => ({ idx: i, distSq: Infinity }));

  function update(targetPos, nightOverride) {
    if (typeof nightOverride === 'boolean' && nightOverride !== isNight) {
      isNight = nightOverride;
      if (groundMat) groundMat.opacity = isNight ? nightGroundOpacity : dayGroundOpacity;
    }
    if (!targetPos || lights.length === 0) return;

    const tx = targetPos.x;
    const ty = targetPos.y;
    const tz = targetPos.z;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const dx = l.x - tx;
      const dy = l.y - ty;
      const dz = l.z - tz;
      ranked[i].idx = i;
      ranked[i].distSq = dx * dx + dy * dy + dz * dz;
    }
    ranked.sort((a, b) => a.distSq - b.distSq);

    const activeInt = isNight ? nightIntensity : dayIntensity;
    for (let i = 0; i < lights.length; i++) {
      const src = lamps[ranked[i].idx];
      const light = lights[i];
      light.position.set(src.x, src.y, src.z);
      light.color.setHex(src.color ?? 0xffcb7a);
      light.intensity = activeInt * (src.intensityScale ?? 1.0);
    }
  }

  function setNightMode(night) {
    isNight = Boolean(night);
    if (groundMat) groundMat.opacity = isNight ? nightGroundOpacity : dayGroundOpacity;
    const activeInt = isNight ? nightIntensity : dayIntensity;
    for (let i = 0; i < lights.length; i++) {
      const src = lamps[ranked[i]?.idx ?? i];
      lights[i].intensity = activeInt * (src?.intensityScale ?? 1.0);
    }
  }

  return { lights, groundMesh, update, setNightMode };
}

/**
 * Creates a soft volumetric sun-ray (crepuscular god-ray) sheet shader material.
 * - Soft feathered sides + longitudinal fade + subtle drifting dust striations.
 * - Clears automatically near the camera so the player car area stays crisp.
 */
function createSunRayMaterial(colorHex = 0xffd49e, intensity = 0.11) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vCamDist;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vCamDist = length(cameraPosition - worldPos.xyz);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying float vCamDist;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;

      void main() {
        // Feathered edges along both beam width (x) and length (y)
        float edgeX = sin(vUv.x * 3.14159265);
        edgeX = pow(max(0.0, edgeX), 1.75);
        float fadeY = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        // Subtle multi-frequency shafts simulating shadows from cables & gantry bars
        float streak = 0.65 + 0.35 * sin(vUv.x * 26.0 + uTime * 0.25) * cos(vUv.x * 11.0 - uTime * 0.18);
        // Hide sheet edge-on so rays never pop abruptly
        float viewFade = smoothstep(0.05, 0.42, abs(dot(normalize(vNormalW), normalize(vViewDirW))));
        // Keep the area right around the player car clear
        float playerClear = smoothstep(18.0, 56.0, vCamDist);
        float alpha = edgeX * fadeY * streak * viewFade * playerClear * uIntensity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Builds angled volumetric sun-ray shafts streaming from sunDir through the
 * start/finish gantry tower and alternating trackside lamp/cable spans.
 */
export function buildSunRayShafts(track, sunDir, opts = {}) {
  const group = new THREE.Group();
  const rayMat = createSunRayMaterial(opts.color ?? 0xffd39b, opts.intensity ?? 0.115);
  const rayDir = sunDir.clone().normalize().negate(); // direction light travels downward

  const addShaft = (origin, width, length) => {
    const geo = new THREE.PlaneGeometry(width, length);
    const mesh = new THREE.Mesh(geo, rayMat);
    // Align beam axis (-Y) along rayDir
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), rayDir);
    mesh.quaternion.copy(q);
    mesh.position.copy(origin).addScaledVector(rayDir, length * 0.5);
    mesh.renderOrder = 2;
    group.add(mesh);

    // Crossed second sheet so shaft reads volumetrically from multiple driving angles
    const meshB = new THREE.Mesh(geo, rayMat);
    const qSpin = new THREE.Quaternion().setFromAxisAngle(rayDir, Math.PI * 0.38);
    meshB.quaternion.copy(qSpin).multiply(q);
    meshB.position.copy(mesh.position);
    meshB.renderOrder = 2;
    group.add(meshB);
  };

  // Hero shafts pouring through the start/finish gantry tower & bridge span
  const sf = track.sample(0);
  const sfCenter = new THREE.Vector3(sf.x, sf.y + 10.5, sf.z);
  addShaft(sfCenter.clone().addScaledVector(new THREE.Vector3(sf.rx, sf.ry, sf.rz), -5.0), 11.0, 56.0);
  addShaft(sfCenter.clone().addScaledVector(new THREE.Vector3(sf.rx, sf.ry, sf.rz), 5.0), 10.0, 52.0);

  // Subtle sun shafts slanting through trackside lamp posts & catenary cable spans
  const step = opts.sampleStep ?? 56;
  for (let i = step; i < track.samples.length; i += step) {
    const p = track.samples[i];
    const side = (i / step) % 2 === 0 ? -1 : 1;
    const origin = new THREE.Vector3(
      p.x + p.rx * side * (track.wallOffset + 1.2) + p.ux * 9.5,
      p.y + p.ry * side * (track.wallOffset + 1.2) + p.uy * 9.5,
      p.z + p.rz * side * (track.wallOffset + 1.2) + p.uz * 9.5
    );
    addShaft(origin, 7.5, 44.0);
  }

  return {
    group,
    update(time) {
      rayMat.uniforms.uTime.value = time;
    },
  };
}
