import * as THREE from 'three';
import { getMacroBreakupTexture } from './textures.js';

/**
 * Injects BOTH anti-tiling macro breakup AND a half-resolution planar reflection
 * directly into the road's MeshStandardMaterial shader.
 *
 * - Reflects cars, tail lights, street lamps, towers & sky from the half-res render target.
 * - Uses the road's roughnessMap (after macro breakup) to completely hide reflections on dry asphalt.
 * - Breaks up the reflection with the road's normalMap so it looks wet, not like a sterile mirror.
 * - Stretches reflections toward the camera with an anisotropic multi-tap blur scaled by grazing angle.
 */
export function applyPlanarReflectionToRoad(material, opts = {}) {
  const macroTex = getMacroBreakupTexture();
  const scaleA = opts.scaleA ?? 0.019;
  const scaleB = opts.scaleB ?? 0.0067;
  const colorStrength = opts.colorStrength ?? 0.14;
  const roughStrength = opts.roughnessStrength ?? 0.22;

  const reflUniforms = {
    uReflMap: { value: null },
    uReflMatrix: { value: new THREE.Matrix4() },
    uReflEnabled: { value: 0.0 },
    uReflIntensity: { value: opts.reflectionIntensity ?? 0.92 },
    uTime: { value: 0.0 },
    uRainIntensity: { value: opts.rainIntensity ?? 0.0 },
  };
  material.userData.reflUniforms = reflUniforms;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMacroTex = { value: macroTex };
    shader.uniforms.uMacroScaleA = { value: scaleA };
    shader.uniforms.uMacroScaleB = { value: scaleB };
    shader.uniforms.uMacroColorStr = { value: colorStrength };
    shader.uniforms.uMacroRoughStr = { value: roughStrength };
    shader.uniforms.uReflMap = reflUniforms.uReflMap;
    shader.uniforms.uReflMatrix = reflUniforms.uReflMatrix;
    shader.uniforms.uReflEnabled = reflUniforms.uReflEnabled;
    shader.uniforms.uReflIntensity = reflUniforms.uReflIntensity;
    shader.uniforms.uTime = reflUniforms.uTime;
    shader.uniforms.uRainIntensity = reflUniforms.uRainIntensity;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mat4 uReflMatrix;
        varying vec3 vMacroWorldPos;
        varying vec4 vReflCoord;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _roadWorldPos = modelMatrix * vec4(transformed, 1.0);
        vMacroWorldPos = _roadWorldPos.xyz;
        vReflCoord = uReflMatrix * _roadWorldPos;`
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
        uniform sampler2D uReflMap;
        uniform float uReflEnabled;
        uniform float uReflIntensity;
        uniform float uTime;
        uniform float uRainIntensity;
        varying vec3 vMacroWorldPos;
        varying vec4 vReflCoord;

        vec2 _rainHash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453);
        }

        // Animated shader circle ripples breaking up wet puddles on rainy tracks
        vec3 _rainRippleLayer(vec2 worldXZ, float scale, float speed, float t) {
          vec2 p = worldXZ * scale;
          vec2 cell = floor(p);
          vec2 f = fract(p) - 0.5;
          vec2 h = _rainHash22(cell);
          vec2 center = (h - 0.5) * 0.45;
          vec2 dVec = f - center;
          float d = length(dVec);
          float life = fract(t * speed + h.x * 7.13 + h.y * 3.71);
          float radius = life * 0.58;
          float ring = d - radius;
          float fade = (1.0 - life) * (1.0 - smoothstep(0.0, 0.11, abs(ring))) * smoothstep(0.0, 0.08, life);
          float wave = sin(ring * 52.0) * fade;
          vec2 n = (d > 0.001 ? dVec / d : vec2(0.0)) * wave;
          float crest = max(0.0, cos(ring * 52.0)) * fade;
          return vec3(n, crest);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 mUvA = vMacroWorldPos.xz * uMacroScaleA;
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
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uReflEnabled > 0.5 && vReflCoord.w > 0.001) {
          // Roughness mask: strictly 0 on dry rough asphalt (0.55+), smooth ramp into glossy puddles (0.04-0.12)
          float wetMask = 1.0 - smoothstep(0.10, 0.54, roughnessFactor);
          if (wetMask > 0.01) {
            vec2 rUv = vReflCoord.xy / vReflCoord.w;
            vec3 rip = vec3(0.0);
            if (uRainIntensity > 0.01) {
              vec3 r1 = _rainRippleLayer(vMacroWorldPos.xz, 1.35, 1.35, uTime);
              vec3 r2 = _rainRippleLayer(vMacroWorldPos.xz + vec2(3.7, 5.1), 2.15, 1.75, uTime * 1.12);
              rip = (r1 * 0.65 + r2 * 0.55) * uRainIntensity;
            }
            // Break up reflection using the road's perturbed normal map + shader circle ripples
            vec2 nDistort = (normal.xy * 0.032) * (0.45 + roughnessFactor * 1.4) + rip.xy * 0.018 * wetMask;
            // Add subtle grazing-angle multiplier to stretch reflections toward the camera
            vec3 viewDir = normalize(vViewPosition);
            float ndotv = clamp(abs(dot(normal, viewDir)), 0.0, 1.0);
            float grazing = pow(1.0 - ndotv, 1.35);
            float stretch = mix(0.012, 0.068, grazing) * (0.5 + roughnessFactor * 0.8);

            // Anisotropic 5-tap camera-ward streak blur for lamps, tail lights, towers & cars
            vec2 baseUv = clamp(rUv + nDistort, 0.003, 0.997);
            vec3 reflCol = texture2D(uReflMap, baseUv).rgb * 0.30;
            reflCol += texture2D(uReflMap, clamp(baseUv + vec2(0.0, -stretch * 0.55), 0.003, 0.997)).rgb * 0.22;
            reflCol += texture2D(uReflMap, clamp(baseUv + vec2(0.0, -stretch * 1.25), 0.003, 0.997)).rgb * 0.16;
            reflCol += texture2D(uReflMap, clamp(baseUv + vec2(0.0,  stretch * 0.45), 0.003, 0.997)).rgb * 0.20;
            reflCol += texture2D(uReflMap, clamp(baseUv + vec2(0.0,  stretch * 1.05), 0.003, 0.997)).rgb * 0.12;

            // Subtle sky-lit specular glint on shader ripple crests
            reflCol += vec3(0.75, 0.86, 0.94) * rip.z * 0.22 * wetMask;

            // Physical Fresnel keeps looking-straight-down subtle and ahead-of-car bright & glossy
            float fresnel = 0.22 + 0.78 * pow(1.0 - ndotv, 2.6);
            float mixAmt = clamp(wetMask * fresnel * uReflIntensity, 0.0, 0.88);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, reflCol, mixAmt);
          }
        }
        #include <dithering_fragment>`
      );
  };

  material.customProgramCacheKey = () =>
    `road_planar_refl_v3_${scaleA}_${scaleB}_${colorStrength}_${roughStrength}`;
  material.needsUpdate = true;
  return material;
}

/**
 * Half-resolution planar reflection renderer that mirrors the camera across
 * the track surface plane directly beneath the player car.
 */
export function createRoadPlanarReflector(renderer) {
  const getSize = () => {
    const s = new THREE.Vector2();
    renderer.getSize(s);
    return {
      w: Math.max(128, Math.floor(s.x * 0.5)),
      h: Math.max(128, Math.floor(s.y * 0.5)),
    };
  };
  const initSize = getSize();
  const renderTarget = new THREE.WebGLRenderTarget(initSize.w, initSize.h, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const virtualCamera = new THREE.PerspectiveCamera();
  const reflectorPlane = new THREE.Plane();
  const normal = new THREE.Vector3();
  const reflectorWorldPosition = new THREE.Vector3();
  const cameraWorldPosition = new THREE.Vector3();
  const rotationMatrix = new THREE.Matrix4();
  const lookAtPosition = new THREE.Vector3(0, 0, -1);
  const view = new THREE.Vector3();
  const target = new THREE.Vector3();
  const clipPlane = new THREE.Vector4();
  const q = new THREE.Vector4();
  const textureMatrix = new THREE.Matrix4();

  function resize() {
    const { w, h } = getSize();
    if (renderTarget.width !== w || renderTarget.height !== h) {
      renderTarget.setSize(w, h);
    }
  }

  function update(scene, camera, roadMesh, planePoint, planeNormal, enabled = true) {
    const uniforms = roadMesh?.material?.userData?.reflUniforms;
    if (!uniforms) return;
    if (uniforms.uTime) uniforms.uTime.value = performance.now() * 0.001;
    if (!enabled || !roadMesh) {
      uniforms.uReflEnabled.value = 0.0;
      return;
    }

    resize();

    // Align reflection plane cleanly to the road directly under the player car
    normal.copy(planeNormal).normalize();
    reflectorWorldPosition.copy(planePoint);
    cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);

    // Skip if camera somehow dips beneath the road plane
    view.subVectors(reflectorWorldPosition, cameraWorldPosition);
    if (view.dot(normal) > 0) {
      uniforms.uReflEnabled.value = 0.0;
      return;
    }

    // Reflect camera position across the road plane
    view.reflect(normal).negate().add(reflectorWorldPosition);

    rotationMatrix.extractRotation(camera.matrixWorld);
    lookAtPosition.set(0, 0, -1).applyMatrix4(rotationMatrix).add(cameraWorldPosition);
    target.subVectors(reflectorWorldPosition, lookAtPosition);
    target.reflect(normal).negate().add(reflectorWorldPosition);

    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = camera.far;
    virtualCamera.near = camera.near;
    virtualCamera.fov = camera.fov;
    virtualCamera.aspect = camera.aspect;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    // Build projective bias matrix mapping road world position -> half-res reflection UV
    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);

    // Oblique near-plane clipping slightly above road prevents underwater terrain bleeding
    reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPosition);
    reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(
      reflectorPlane.normal.x,
      reflectorPlane.normal.y,
      reflectorPlane.normal.z,
      reflectorPlane.constant - 0.02
    );
    const pm = virtualCamera.projectionMatrix;
    q.x = (Math.sign(clipPlane.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clipPlane.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    pm.elements[2] = clipPlane.x;
    pm.elements[6] = clipPlane.y;
    pm.elements[10] = clipPlane.z + 1.0;
    pm.elements[14] = clipPlane.w;

    // Render scene into half-res target (hide road itself & skip redundant shadow map rebuild)
    const prevTarget = renderer.getRenderTarget();
    const prevAutoShadow = renderer.shadowMap.autoUpdate;
    const prevXr = renderer.xr.enabled;
    const prevRoadVis = roadMesh.visible;

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    roadMesh.visible = false;

    renderer.setRenderTarget(renderTarget);
    renderer.clear();
    renderer.render(scene, virtualCamera);

    roadMesh.visible = prevRoadVis;
    renderer.shadowMap.autoUpdate = prevAutoShadow;
    renderer.xr.enabled = prevXr;
    renderer.setRenderTarget(prevTarget);

    uniforms.uReflMap.value = renderTarget.texture;
    uniforms.uReflMatrix.value.copy(textureMatrix);
    uniforms.uReflEnabled.value = 1.0;
  }

  function dispose() {
    renderTarget.dispose();
  }

  return { update, resize, dispose, renderTarget };
}
