import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const CAR_MODEL_URL = `${import.meta.env.BASE_URL || './'}models/CarConcept.glb`;

const gltfLoader = new GLTFLoader();
let cachedModel = null;
let loadError = null;
let loadStarted = false;
const pendingCallbacks = [];

function ensureModelLoaded(onReady) {
  if (cachedModel) {
    onReady(cachedModel);
    return;
  }
  pendingCallbacks.push(onReady);
  if (loadStarted) return;
  loadStarted = true;

  gltfLoader.load(
    CAR_MODEL_URL,
    (gltf) => {
      cachedModel = gltf.scene;
      while (pendingCallbacks.length > 0) {
        const cb = pendingCallbacks.shift();
        try {
          cb(cachedModel);
        } catch (err) {
          console.error('Error initializing CarConcept instance:', err);
        }
      }
    },
    undefined,
    (err) => {
      loadError = err;
      console.error('Failed to load CarConcept.glb:', err);
      pendingCallbacks.length = 0;
    }
  );
}

function createContactShadowTexture(planeW = 3.4, planeL = 6.2, wheelZFront = -1.48, wheelZRear = 1.32) {
  const W = 256;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W * 0.5, H * 0.5);
  ctx.scale(1.0, 1.85);
  const bodyGrad = ctx.createRadialGradient(0, 0, 26, 0, 0, 112);
  bodyGrad.addColorStop(0, 'rgba(0,0,0,0.88)');
  bodyGrad.addColorStop(0.55, 'rgba(0,0,0,0.58)');
  bodyGrad.addColorStop(0.82, 'rgba(0,0,0,0.22)');
  bodyGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const wheels = [
    { x: -1.0, z: wheelZFront, rx: 0.36, rz: 0.58 },
    { x: 1.0, z: wheelZFront, rx: 0.36, rz: 0.58 },
    { x: -1.0, z: wheelZRear, rx: 0.38, rz: 0.62 },
    { x: 1.0, z: wheelZRear, rx: 0.38, rz: 0.62 },
  ];
  for (const w of wheels) {
    const px = (w.x / planeW + 0.5) * W;
    const py = (w.z / planeL + 0.5) * H;
    const prx = (w.rx / planeW) * W;
    const pry = (w.rz / planeL) * H;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(prx, pry);
    const g = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1.0);
    g.addColorStop(0, 'rgba(0,0,0,0.98)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.86)');
    g.addColorStop(0.78, 'rgba(0,0,0,0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return new THREE.CanvasTexture(c);
}

function drawPlateCanvas(canvas, text) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');

  // Clean off-white plate surface matching reference
  ctx.fillStyle = '#ece9e4';
  ctx.fillRect(0, 0, W, H);

  // Subtle recessed edge shading
  ctx.strokeStyle = 'rgba(20, 20, 24, 0.22)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, W - 8, H - 8);

  const label = (text || 'MARIGOLD').toString().trim().toUpperCase().slice(0, 10) || 'MARIGOLD';
  ctx.fillStyle = '#18181b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Fit bold condensed uppercase text cleanly inside the plate width
  let fontSize = 98;
  ctx.font = `900 ${fontSize}px "Arial Narrow", "Impact", "Segoe UI", sans-serif`;
  const maxTextW = W * 0.86;
  while (fontSize > 42 && ctx.measureText(label).width > maxTextW) {
    fontSize -= 4;
    ctx.font = `900 ${fontSize}px "Arial Narrow", "Impact", "Segoe UI", sans-serif`;
  }
  ctx.fillText(label, W / 2, H / 2 + 4);
}

function createPlateTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  drawPlateCanvas(canvas, text);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { canvas, tex };
}

function buildAirfoilWingGeometry(span = 2.08, chord = 0.26) {
  const s = new THREE.Shape();
  s.moveTo(-chord, 0.04);
  s.quadraticCurveTo(0.0, 0.095, chord * 0.92, 0.005);
  s.quadraticCurveTo(0.0, -0.02, -chord, 0.04);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 4,
    curveSegments: 18,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the custom rear kit (GT wing, twin white racing stripes, full-width LED
 * taillight bar, customizable number plate, and twin chrome jet exhaust nozzles
 * with aligned blue boost flames).
 */
function buildRearKit({
  isGhost,
  rearZ,
  plateY,
  plateZ,
  plateW,
  plateH,
  plateText,
  jetY,
  jetZ,
  jetSpread,
}) {
  const kitGroup = new THREE.Group();
  const wingGroup = new THREE.Group();
  kitGroup.add(wingGroup);

  const ghostOpts = isGhost
    ? { transparent: true, opacity: 0.36, depthWrite: false }
    : {};

  // Matte-black GT wing & struts
  const blackAeroMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x38e8ff : 0x151518,
    roughness: 0.42,
    metalness: 0.18,
    ...ghostOpts,
  });

  // Main rear wing airfoil
  const wingTopY = 1.36;
  const wingZ = rearZ - 0.02;
  const mainWing = new THREE.Mesh(buildAirfoilWingGeometry(2.14, 0.28), blackAeroMat);
  mainWing.position.set(0, wingTopY, wingZ);
  mainWing.rotation.x = 0.08;
  mainWing.castShadow = !isGhost;
  mainWing.receiveShadow = !isGhost;
  wingGroup.add(mainWing);

  // Thick angled twin wing struts anchored into the rear deck
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.54, 0.22), blackAeroMat);
    strut.position.set(side * 0.48, wingTopY - 0.26, wingZ + 0.02);
    strut.rotation.x = -0.22;
    strut.castShadow = !isGhost;
    wingGroup.add(strut);

    // Tall sharp black endplates
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.34, 0.62), blackAeroMat);
    endplate.position.set(side * 1.09, wingTopY + 0.02, wingZ + 0.04);
    endplate.castShadow = !isGhost;
    wingGroup.add(endplate);
  }

  // Twin white racing stripes across the rear deck above the taillight bar
  const stripeMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x38e8ff : 0xf4f4f6,
    roughness: 0.22,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ...ghostOpts,
  });
  for (const sx of [-0.19, 0.19]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.56), stripeMat);
    stripe.position.set(sx, 0.99, rearZ - 0.24);
    stripe.rotation.x = 0.36;
    kitGroup.add(stripe);
  }

  // Full-width glowing red LED taillight bar
  const tailBarMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x38e8ff : 0xff1e2e,
    emissive: isGhost ? 0x0ea5e9 : 0xff0f22,
    emissiveIntensity: 2.0,
    roughness: 0.12,
    ...ghostOpts,
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.052, 0.06), tailBarMat);
  tailBar.position.set(0, plateY + plateH * 0.5 + 0.17, rearZ - 0.01);
  kitGroup.add(tailBar);

  // Subtle wrap-around corner taper on taillight bar
  for (const side of [-1, 1]) {
    const sideBar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.044, 0.055), tailBarMat);
    sideBar.position.set(side * 0.94, plateY + plateH * 0.5 + 0.175, rearZ - 0.055);
    sideBar.rotation.y = side * -0.34;
    kitGroup.add(sideBar);
  }

  // Custom editable license / number plate
  const plateObj = createPlateTexture(plateText);
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateObj.tex,
    roughness: 0.38,
    metalness: 0.05,
    ...ghostOpts,
  });
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.max(plateW, 0.52), Math.max(plateH, 0.17)),
    plateMat
  );
  plateMesh.position.set(0, plateY, plateZ);
  kitGroup.add(plateMesh);

  // Twin large chrome/titanium circular jet exhaust nozzles
  const chromeMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x38e8ff : 0xdde3ec,
    roughness: 0.16,
    metalness: 0.95,
    envMapIntensity: 1.0,
    ...ghostOpts,
  });
  const innerNozzleMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x0ea5e9 : 0x0a0d12,
    roughness: 0.55,
    metalness: 0.8,
    ...ghostOpts,
  });
  const jetCoreMat = new THREE.MeshStandardMaterial({
    color: 0x38e8ff,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.2,
    roughness: 0.15,
    ...ghostOpts,
  });

  const jetCores = [];
  const nozzleLength = 0.34;
  const nozzleOuterR = 0.132;
  const nozzleInnerR = 0.095;

  for (const jx of [-jetSpread, jetSpread]) {
    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(jx, jetY, jetZ);

    // Thick shiny hollow-look barrel projecting clearly out of the rear bumper
    const outerBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(nozzleOuterR, nozzleOuterR + 0.012, nozzleLength, 32, 1, true),
      chromeMat
    );
    outerBarrel.rotation.x = Math.PI / 2;
    outerBarrel.material.side = THREE.DoubleSide;
    outerBarrel.castShadow = !isGhost;
    nozzleGroup.add(outerBarrel);

    // Rolled chrome lip ring at nozzle mouth
    const lipRing = new THREE.Mesh(new THREE.TorusGeometry(nozzleOuterR - 0.016, 0.022, 14, 32), chromeMat);
    lipRing.position.z = nozzleLength * 0.5;
    nozzleGroup.add(lipRing);

    // Deep dark recessed inner bore
    const innerBore = new THREE.Mesh(
      new THREE.CylinderGeometry(nozzleInnerR, nozzleInnerR, nozzleLength - 0.02, 24),
      innerNozzleMat
    );
    innerBore.rotation.x = Math.PI / 2;
    innerBore.position.z = -0.01;
    nozzleGroup.add(innerBore);

    // Glowing cyan inner thruster ring (lights up brighter on boost)
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(nozzleInnerR * 0.88, 0.014, 10, 24), jetCoreMat);
    glowRing.position.z = nozzleLength * 0.44;
    nozzleGroup.add(glowRing);
    jetCores.push(glowRing);

    kitGroup.add(nozzleGroup);
  }

  // Twin layered electric-blue boost jet flames shooting straight out of those 2 chrome jets
  const outerFlameGeo = new THREE.ConeGeometry(0.13, 2.25, 16);
  outerFlameGeo.rotateX(Math.PI / 2);
  outerFlameGeo.translate(0, 0, 1.12);
  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x0088ff,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerFlameGeo = new THREE.ConeGeometry(0.075, 1.48, 14);
  innerFlameGeo.rotateX(Math.PI / 2);
  innerFlameGeo.translate(0, 0, 0.74);
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xc2f8ff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const flames = isGhost
    ? []
    : [-jetSpread, jetSpread].map((jx) => {
        const grp = new THREE.Group();
        // Exact mouth of each chrome jet nozzle
        grp.position.set(jx, jetY, jetZ + nozzleLength * 0.5);
        grp.add(new THREE.Mesh(outerFlameGeo, outerFlameMat));
        grp.add(new THREE.Mesh(innerFlameGeo, innerFlameMat));
        grp.visible = false;
        kitGroup.add(grp);
        return grp;
      });

  return {
    kitGroup,
    wingGroup,
    tailBarMat,
    chromeMat,
    jetCoreMat,
    flames,
    outerFlameMat,
    setPlateText(nextText) {
      drawPlateCanvas(plateObj.canvas, nextText);
      plateObj.tex.needsUpdate = true;
    },
  };
}

/**
 * Loads and configures the Khronos glTF "Car Concept" 3D model with the custom
 * rear GT wing, racing stripes, red LED taillight bar, editable number plate,
 * and twin chrome jet exhaust nozzles with aligned boost flames.
 *
 * Credits:
 * 3D car: "Car Concept" by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, licensed under CC BY 4.0
 */
export function createCarMesh(livery = {}) {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const isGhost = Boolean(livery.isGhost);
  const primaryColor = livery.colorHex ?? 0x7f0d1b;
  const basePaintColor = new THREE.Color(primaryColor);
  const scorchColor = new THREE.Color(0x1f1918);
  let currentPlateText = livery.plateText || 'MARIGOLD';

  // Ground-hugging contact shadow
  if (!isGhost) {
    const shadowW = 3.4;
    const shadowL = 6.2;
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(shadowW, shadowL),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(shadowW, shadowL, -1.48, 1.32),
        transparent: true,
        depthWrite: false,
        opacity: 0.96,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.008;
    shadowPlane.castShadow = false;
    shadowPlane.receiveShadow = false;
    shadowPlane.renderOrder = 1;
    root.add(shadowPlane);
  }

  // Per-instance references populated once the GLB finishes loading
  const frontSteerNodes = [];
  const wheelSpinGroups = [];
  const paintMaterials = [];
  const headLightMaterials = [];
  const tailLightMaterials = [];
  const envMaterials = [];
  let rearKit = null;
  let activeEnvMap = null;
  let damageLevel = 0;

  function applyPaintAndDamage() {
    const d = damageLevel;
    for (const entry of paintMaterials) {
      const m = entry.mat;
      m.color.copy(basePaintColor).lerp(scorchColor, d * 0.34);
      m.roughness = THREE.MathUtils.clamp(entry.baseRoughness + d * 0.4, 0, 1);
      if ('clearcoat' in m) {
        m.clearcoat = Math.max(0, entry.baseClearcoat - d * 0.62);
      }
      if ('clearcoatRoughness' in m) {
        m.clearcoatRoughness = THREE.MathUtils.clamp(entry.baseClearcoatRoughness + d * 0.52, 0, 1);
      }
    }

    if (rearKit && !isGhost) {
      const wingBend = Math.max(0, d - 0.12) / 0.88;
      rearKit.wingGroup.rotation.z = wingBend * 0.14;
      rearKit.wingGroup.rotation.x = wingBend * -0.08;
      rearKit.wingGroup.rotation.y = wingBend * 0.06;
      rearKit.wingGroup.position.y = -wingBend * 0.06;
    }
  }

  function applyEnvMapToList() {
    if (!activeEnvMap) return;
    for (const m of envMaterials) {
      m.envMap = activeEnvMap;
      m.needsUpdate = true;
    }
  }

  function attachClonedModel(sourceScene) {
    const model = sourceScene.clone(true);
    // In CarConcept.glb the hood faces +Z; rotate so front faces -Z (game forward)
    model.rotation.y = Math.PI;
    // Slight scale to match existing track/hitbox proportions (~4.75m length)
    const carScale = 1.04;
    model.scale.setScalar(carScale);

    const wheelNodes = {};
    const origPlateNodes = [];
    model.traverse((obj) => {
      const lowerName = (obj.name || '').toLowerCase();
      if (
        obj.name === 'WheelFrontL' ||
        obj.name === 'WheelFrontR' ||
        obj.name === 'WheelRearL' ||
        obj.name === 'WheelRearR'
      ) {
        wheelNodes[obj.name] = obj;
      } else if (lowerName.includes('license')) {
        origPlateNodes.push(obj);
      } else if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        if (mats.some((m) => (m?.name || '').toLowerCase().includes('license'))) {
          origPlateNodes.push(obj);
        }
      }
    });

    for (const [name, wheelNode] of Object.entries(wheelNodes)) {
      wheelNode.rotation.set(0, 0, 0);

      const spinGroup = new THREE.Group();
      spinGroup.name = `${name}_SpinGroup`;

      const toSpin = [];
      for (const child of wheelNode.children) {
        if (!child.name.toLowerCase().includes('brakepad')) {
          toSpin.push(child);
        }
      }
      for (const child of toSpin) {
        wheelNode.remove(child);
        spinGroup.add(child);
      }
      wheelNode.add(spinGroup);
      wheelSpinGroups.push(spinGroup);

      if (name === 'WheelFrontL' || name === 'WheelFrontR') {
        frontSteerNodes.push(wheelNode);
      }
    }

    // Clone materials per car so paint color, damage, headlights, and ghost mode are independent
    const matMap = new Map();
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = !isGhost;
      obj.receiveShadow = !isGhost;

      if (!obj.material) return;
      const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = origMats.map((orig) => {
        if (matMap.has(orig.uuid)) return matMap.get(orig.uuid);
        const m = orig.clone();
        const mName = (m.name || '').toLowerCase();

        if (isGhost) {
          m.transparent = true;
          m.opacity = 0.36;
          m.depthWrite = false;
          if (m.color) m.color.setHex(0x38e8ff);
          if (m.emissive) {
            m.emissive.setHex(0x0ea5e9);
            m.emissiveIntensity = 0.35;
          }
        } else {
          if (mName.startsWith('paint 1')) {
            m.color.copy(basePaintColor);
            paintMaterials.push({
              mat: m,
              baseRoughness: m.roughness ?? 0.28,
              baseClearcoat: m.clearcoat ?? 1.0,
              baseClearcoatRoughness: m.clearcoatRoughness ?? 0.06,
            });
            envMaterials.push(m);
          } else if (
            mName.startsWith('paint 2') ||
            mName.includes('glass') ||
            mName.includes('mirror') ||
            mName.includes('rim')
          ) {
            envMaterials.push(m);
          } else if (mName.includes('headlight')) {
            if (m.emissive) {
              m.emissive.setHex(0xbceeff);
              m.emissiveIntensity = 4.5;
            }
            headLightMaterials.push(m);
          } else if (mName.includes('brakelight')) {
            if (m.emissive) {
              m.emissive.setHex(0xff1126);
              m.emissiveIntensity = 1.4;
            }
            tailLightMaterials.push(m);
          }
        }

        matMap.set(orig.uuid, m);
        return m;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });

    // Ground the car so the bottom of the tyres touches y = 0.00 exactly
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    if (isFinite(box.min.y)) {
      model.position.y -= box.min.y;
    }
    model.updateMatrixWorld(true);

    // Measure exact rear bumper & license plate position in bodyTilt local coordinates
    let rearZ = isFinite(box.max.z) ? box.max.z - 0.14 : 2.02;
    let plateY = 0.56;
    let plateZ = rearZ + 0.025;
    let plateW = 0.54;
    let plateH = 0.18;

    if (origPlateNodes.length > 0) {
      const pBox = new THREE.Box3();
      for (const n of origPlateNodes) {
        pBox.expandByObject(n);
        // Hide original Khronos license plate mesh so our custom plate renders cleanly
        n.visible = false;
      }
      const pCenter = new THREE.Vector3();
      const pSize = new THREE.Vector3();
      pBox.getCenter(pCenter);
      pBox.getSize(pSize);
      if (isFinite(pCenter.z)) {
        plateY = pCenter.y + 0.015;
        plateZ = pBox.max.z + 0.028;
        plateW = Math.max(pSize.x * 1.25, 0.56);
        plateH = Math.max(pSize.y * 1.25, 0.18);
        rearZ = pBox.max.z;
      }
    }

    bodyTilt.add(model);

    rearKit = buildRearKit({
      isGhost,
      rearZ,
      plateY,
      plateZ,
      plateW,
      plateH,
      plateText: currentPlateText,
      jetY: Math.max(0.29, plateY - 0.16),
      jetZ: rearZ + 0.09,
      jetSpread: 0.37,
    });
    bodyTilt.add(rearKit.kitGroup);
    if (!isGhost) {
      envMaterials.push(rearKit.chromeMat);
      tailLightMaterials.push(rearKit.tailBarMat);
    }

    applyPaintAndDamage();
    applyEnvMapToList();
  }

  ensureModelLoaded(attachClonedModel);

  function setPlateText(text) {
    currentPlateText = (text || 'MARIGOLD').toString().trim().toUpperCase().slice(0, 10) || 'MARIGOLD';
    rearKit?.setPlateText(currentPlateText);
  }

  function applyDamage(level) {
    damageLevel = THREE.MathUtils.clamp(level, 0, 1);
    if (!isGhost) applyPaintAndDamage();
  }

  function resetDamage() {
    applyDamage(0);
    for (const m of headLightMaterials) {
      if (m.emissive) m.emissiveIntensity = 4.5;
    }
  }

  function getDamage() {
    return damageLevel;
  }

  function updateVisuals(car, time) {
    const steer = car.steerAngle || 0;
    for (const w of frontSteerNodes) {
      w.rotation.z = -steer;
    }

    const spin = car.wheelSpin || 0;
    for (const sg of wheelSpinGroups) {
      sg.rotation.x = spin;
    }

    const damageTilt = damageLevel > 0.25 ? (damageLevel - 0.25) * 0.045 : 0;
    const targetRoll = THREE.MathUtils.clamp((car.yawRate || 0) * 0.044, -0.088, 0.088) + damageTilt;
    const targetPitch = car.boosting ? -0.036 : 0;
    bodyTilt.rotation.z += (targetRoll - bodyTilt.rotation.z) * 0.16;
    bodyTilt.rotation.x += (targetPitch - bodyTilt.rotation.x) * 0.16;

    if (!isGhost) {
      let headIntensity = 4.5;
      if (damageLevel > 0.55) {
        const glitch = Math.sin(time * 37.0) * Math.sin(time * 13.7);
        headIntensity = glitch > 0.35 ? 1.0 : 3.8 - damageLevel * 1.4;
      }
      for (const m of headLightMaterials) {
        if (m.emissive) m.emissiveIntensity = headIntensity;
      }

      const tailIntensity = (car.speed || 0) < -0.5 ? 3.2 : car.drifting ? 2.6 : 1.9;
      for (const m of tailLightMaterials) {
        if (m.emissive) m.emissiveIntensity = tailIntensity;
      }

      if (rearKit) {
        rearKit.jetCoreMat.emissiveIntensity = car.boosting ? 2.8 : 0.9;
        rearKit.flames.forEach((grp, i) => {
          grp.visible = Boolean(car.boosting);
          if (car.boosting) {
            const flicker = 0.85 + 0.5 * Math.sin(time * (58 + i * 7)) + 0.2 * Math.random();
            grp.scale.set(1, 1, flicker);
          }
        });
        if (car.boosting) {
          rearKit.outerFlameMat.color.setHex(Math.random() > 0.25 ? 0x0088ff : 0x22d3ee);
        }
      }
    }
  }

  function setEnvMap(envMap) {
    activeEnvMap = envMap;
    applyEnvMapToList();
  }

  return {
    root,
    updateVisuals,
    setEnvMap,
    setPlateText,
    applyDamage,
    resetDamage,
    getDamage,
    isLoaded: () => Boolean(cachedModel && !loadError),
  };
}
