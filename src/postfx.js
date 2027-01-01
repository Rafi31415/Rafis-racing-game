import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Real camera-velocity + speed-based motion blur pass (NO depth-texture feedback loop).
 * - Uses projected camera motion vectors + vertical/edge depth weighting so the close
 *   road, railings, and spinning wheels blur more as speed increases while the sky stays crisp.
 * - Masks the player car body silhouette so it stays razor-sharp.
 * - Respects the Settings -> Motion blur on/off toggle.
 */
const MotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCamVel: { value: new THREE.Vector2(0.0, 0.0) },
    uStrength: { value: 0.0 },
    uBoost: { value: 0.0 },
    uBlurEnabled: { value: 1.0 },
    uCarScreenCenter: { value: new THREE.Vector2(0.5, 0.34) },
    uCarMaskRadii: { value: new THREE.Vector2(0.14, 0.16) },
    uWheelScreenL: { value: new THREE.Vector2(0.41, 0.25) },
    uWheelScreenR: { value: new THREE.Vector2(0.59, 0.25) },
    uSpeedRatio: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCamVel;
    uniform float uStrength;
    uniform float uBoost;
    uniform float uBlurEnabled;
    uniform vec2 uCarScreenCenter;
    uniform vec2 uCarMaskRadii;
    uniform vec2 uWheelScreenL;
    uniform vec2 uWheelScreenR;
    uniform float uSpeedRatio;
    varying vec2 vUv;

    void main() {
      vec4 baseCol = texture2D(tDiffuse, vUv);
      vec2 center = vec2(0.5, 0.5);
      vec2 fromCenter = vUv - center;
      float edgeDist = length(fromCenter);

      if (uBlurEnabled < 0.5 || (uStrength < 0.002 && uSpeedRatio < 0.08)) {
        gl_FragColor = baseCol;
        return;
      }

      // Keep upper sky mostly crisp; lower road & side railings blur much more with speed
      float roadWeight = smoothstep(0.68, 0.18, vUv.y);
      float edgeMask = smoothstep(0.16, 0.72, edgeDist);

      // Combine real camera turn/pitch velocity with radial rushing speed blur
      vec2 vel = uCamVel * (0.45 + 0.55 * roadWeight) * uStrength;
      vel += fromCenter * (uStrength * (edgeMask * 0.024 + roadWeight * 0.016));

      float vLen = length(vel);
      if (vLen > 0.030) vel *= 0.030 / vLen;

      // Keep player car body razor-sharp while allowing surrounding road & spinning wheels to blur
      vec2 carDelta = (vUv - uCarScreenCenter) / max(uCarMaskRadii, vec2(0.05));
      float carBodyMask = 1.0 - smoothstep(0.55, 1.08, length(carDelta));

      float wL = 1.0 - smoothstep(0.025, 0.075, length(vUv - uWheelScreenL));
      float wR = 1.0 - smoothstep(0.025, 0.075, length(vUv - uWheelScreenR));
      float wheelMask = clamp(wL + wR, 0.0, 1.0) * smoothstep(0.15, 0.85, uSpeedRatio);

      float keepSharp = clamp(carBodyMask * (1.0 - wheelMask * 0.82), 0.0, 1.0);
      vel *= (1.0 - keepSharp);

      // Extra vertical tangential smear right over spinning tyres at speed
      if (wheelMask > 0.01) {
        vel.y += (vUv.y - uCarScreenCenter.y) * wheelMask * 0.055 * uSpeedRatio;
      }

      if (length(vel) < 0.0004) {
        gl_FragColor = baseCol;
        return;
      }

      // 7-tap centered velocity accumulation
      vec4 accum = baseCol * 0.24;
      accum += texture2D(tDiffuse, clamp(vUv - vel * 0.35, 0.001, 0.999)) * 0.17;
      accum += texture2D(tDiffuse, clamp(vUv - vel * 0.72, 0.001, 0.999)) * 0.13;
      accum += texture2D(tDiffuse, clamp(vUv - vel * 1.15, 0.001, 0.999)) * 0.08;
      accum += texture2D(tDiffuse, clamp(vUv + vel * 0.35, 0.001, 0.999)) * 0.17;
      accum += texture2D(tDiffuse, clamp(vUv + vel * 0.72, 0.001, 0.999)) * 0.13;
      accum += texture2D(tDiffuse, clamp(vUv + vel * 1.15, 0.001, 0.999)) * 0.08;

      if (uBoost > 0.01) {
        vec2 chroma = fromCenter * uBoost * edgeMask * 0.0045;
        accum.r = mix(accum.r, texture2D(tDiffuse, clamp(vUv + chroma, 0.001, 0.999)).r, 0.45);
        accum.b = mix(accum.b, texture2D(tDiffuse, clamp(vUv - chroma, 0.001, 0.999)).b, 0.45);
        accum.rgb += vec3(0.015, 0.08, 0.18) * (edgeMask * uBoost * 0.22);
      }

      float vig = 1.0 - edgeMask * uStrength * 0.14;
      gl_FragColor = vec4(accum.rgb * vig, 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera) {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  let quality = 'high'; // 'low' | 'medium' | 'high'
  let motionBlurEnabled = true;

  // Clean linear-HDR render target (no shared DepthTexture -> zero WebGL feedback loop!)
  const hdrRT = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
  });
  const composer = new EffectComposer(renderer, hdrRT);
  composer.addPass(new RenderPass(scene, camera));

  // Selective HDR bloom: threshold 3.2 restricts glow strictly to headlights & street lamps.
  // White road lines, car paint, sky, tail lights & UI never cross 3.2 in linear HDR.
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.28,
    0.82,
    3.2
  );
  composer.addPass(bloomPass);

  const blurPass = new ShaderPass(MotionBlurShader);
  composer.addPass(blurPass);

  composer.addPass(new OutputPass());

  const _prevViewProj = new THREE.Matrix4();
  const _currViewProj = new THREE.Matrix4();
  const _camForward = new THREE.Vector3();
  const _sampleWorld = new THREE.Vector3();
  const _currUv = new THREE.Vector2();
  const _prevUv = new THREE.Vector2();
  let _hasPrev = false;
  const _tmpV = new THREE.Vector3();

  function setQuality(q) {
    quality = q === 'low' || q === 'medium' || q === 'high' ? q : 'high';
    if (quality === 'high') {
      bloomPass.enabled = true;
      blurPass.enabled = motionBlurEnabled;
      renderer.shadowMap.enabled = true;
    } else if (quality === 'medium') {
      bloomPass.enabled = true;
      blurPass.enabled = motionBlurEnabled;
      renderer.shadowMap.enabled = true;
    } else {
      bloomPass.enabled = false;
      blurPass.enabled = false;
      renderer.shadowMap.enabled = false;
    }
    resize(window.innerWidth, window.innerHeight);
  }

  function setMotionBlur(enabled) {
    motionBlurEnabled = Boolean(enabled);
    blurPass.uniforms.uBlurEnabled.value = motionBlurEnabled ? 1.0 : 0.0;
    blurPass.enabled = quality !== 'low' && motionBlurEnabled;
  }

  function resize(w, h) {
    const sw = Math.max(1, w);
    const sh = Math.max(1, h);
    // Half-res bloom cuts GPU fillrate 4x with identical soft glow
    const scale = quality === 'medium' ? 0.4 : 0.5;
    composer.setSize(sw, sh);
    composer.setPixelRatio(renderer.getPixelRatio());
    bloomPass.resolution.set(Math.max(1, Math.floor(sw * scale)), Math.max(1, Math.floor(sh * scale)));
    _hasPrev = false;
  }

  function projectToUv(worldVec, outVec2) {
    _tmpV.copy(worldVec).project(camera);
    outVec2.set(_tmpV.x * 0.5 + 0.5, _tmpV.y * 0.5 + 0.5);
  }

  const _tmpBody = new THREE.Vector3();
  const _tmpWL = new THREE.Vector3();
  const _tmpWR = new THREE.Vector3();
  const _tmpVel = new THREE.Vector2();

  function render(speedRatio, boosting, playerRoot = null) {
    if (quality === 'low') {
      renderer.render(scene, camera);
      _hasPrev = false;
      return;
    }

    camera.updateMatrixWorld();
    _currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // Real camera frame-to-frame motion vector from a reference point 22m ahead of the camera
    camera.getWorldDirection(_camForward);
    _sampleWorld.copy(camera.position).addScaledVector(_camForward, 22.0);
    _tmpV.copy(_sampleWorld).applyMatrix4(_currViewProj);
    _currUv.set(_tmpV.x * 0.5 + 0.5, _tmpV.y * 0.5 + 0.5);

    if (!_hasPrev) {
      _prevViewProj.copy(_currViewProj);
      _prevUv.copy(_currUv);
      _hasPrev = true;
    } else {
      _tmpV.copy(_sampleWorld).applyMatrix4(_prevViewProj);
      _prevUv.set(_tmpV.x * 0.5 + 0.5, _tmpV.y * 0.5 + 0.5);
    }

    const dx = THREE.MathUtils.clamp((_currUv.x - _prevUv.x) * 0.85, -0.025, 0.025);
    const dy = THREE.MathUtils.clamp((_currUv.y - _prevUv.y) * 0.85, -0.025, 0.025);
    _tmpVel.set(dx, dy);
    blurPass.uniforms.uCamVel.value.lerp(_tmpVel, 0.35);
    blurPass.uniforms.uSpeedRatio.value = Math.max(0, Math.min(1.4, speedRatio));

    if (playerRoot) {
      _tmpBody.set(0, 0.72, 0).applyMatrix4(playerRoot.matrixWorld);
      _tmpWL.set(-1.06, 0.4, 1.28).applyMatrix4(playerRoot.matrixWorld);
      _tmpWR.set(1.06, 0.4, 1.28).applyMatrix4(playerRoot.matrixWorld);
      projectToUv(_tmpBody, blurPass.uniforms.uCarScreenCenter.value);
      projectToUv(_tmpWL, blurPass.uniforms.uWheelScreenL.value);
      projectToUv(_tmpWR, blurPass.uniforms.uWheelScreenR.value);
    }

    const blurBase = Math.max(0, (speedRatio - 0.12) / 0.9);
    const targetBlur = motionBlurEnabled
      ? Math.min(1.0, blurBase * (quality === 'medium' ? 0.55 : 0.85) + (boosting ? 0.35 : 0))
      : 0.0;
    blurPass.uniforms.uStrength.value += (targetBlur - blurPass.uniforms.uStrength.value) * 0.16;
    const targetBoost = boosting ? 1.0 : 0.0;
    blurPass.uniforms.uBoost.value += (targetBoost - blurPass.uniforms.uBoost.value) * 0.14;

    const baseBloom = quality === 'medium' ? 0.16 : 0.22;
    bloomPass.strength = boosting ? baseBloom + 0.08 : baseBloom;

    composer.render();

    _prevViewProj.copy(_currViewProj);
  }

  return { resize, render, setQuality, setMotionBlur };
}
