import * as THREE from 'three';
import { CARS, PAINT_OPTIONS, getCarById } from './data/cars.js';
import { TRACKS, getTrackById } from './data/tracks.js';
import { loadSave, writeSave } from './save.js';
import { createTrack } from './track.js';
import {
  createCarState,
  resetCarToGrid,
  stepCarPhysics,
  updateSlipstream,
  resolveCarCollisions,
} from './physics.js';
import { RIVALS, DIFFICULTY_PROFILES, computeAIInput } from './ai.js';
import { buildWorld } from './world.js';
import { createCarMesh } from './carMesh.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createPostFX } from './postfx.js';
import { createRoadPlanarReflector } from './roadReflection.js';

const POINTS_BY_POS = [10, 8, 6, 4, 2, 1];
const COINS_BY_POS = [250, 180, 130, 90, 60, 40];
const GHOST_SAMPLE_DT = 0.1;

// --- Load resilient browser save ---
let save = loadSave();

// --- DOM Elements ---
const app = document.getElementById('app');
const overlay = document.getElementById('overlay');
const garageOverlay = document.getElementById('garage-overlay');
const settingsOverlay = document.getElementById('settings-overlay');
const helpOverlay = document.getElementById('help-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const resultsOverlay = document.getElementById('results-overlay');
const startBtn = document.getElementById('start-btn');
const restartBtn = document.getElementById('restart-btn');
const menuBtn = document.getElementById('menu-btn');
const openGarageBtn = document.getElementById('open-garage-btn');
const closeGarageBtn = document.getElementById('close-garage-btn');
const openSettingsBtn = document.getElementById('open-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const openHelpBtn = document.getElementById('open-help-btn');
const closeHelpBtn = document.getElementById('close-help-btn');
const resumeBtn = document.getElementById('resume-btn');
const pauseRestartBtn = document.getElementById('pause-restart-btn');
const pauseSettingsBtn = document.getElementById('pause-settings-btn');
const pauseHelpBtn = document.getElementById('pause-help-btn');
const pauseMenuBtn = document.getElementById('pause-menu-btn');
const hudCamBtn = document.getElementById('hud-cam-btn');
const hudNightBtn = document.getElementById('hud-night-btn');
const menuNightBtn = document.getElementById('menu-night-btn');
const hudMuteBtn = document.getElementById('hud-mute-btn');
const hudPauseBtn = document.getElementById('hud-pause-btn');
const hudToastEl = document.getElementById('hud-toast');
const touchControlsEl = document.getElementById('touch-controls');
const touchLeftBtn = document.getElementById('touch-left');
const touchRightBtn = document.getElementById('touch-right');
const touchBrakeBtn = document.getElementById('touch-brake');
const touchDriftBtn = document.getElementById('touch-drift');
const touchBoostBtn = document.getElementById('touch-boost');
const settingAutoResEl = document.getElementById('setting-autores');
const settingMotionBlurEl = document.getElementById('setting-motionblur');
const settingSfxEl = document.getElementById('setting-sfx');
const settingSfxValEl = document.getElementById('setting-sfx-val');
const settingMusicEl = document.getElementById('setting-music');
const settingMusicValEl = document.getElementById('setting-music-val');
const resStatusEl = document.getElementById('res-status');

const menuCoinsEl = document.getElementById('menu-coins');
const menuTrophiesEl = document.getElementById('menu-trophies');
const garageCoinsEl = document.getElementById('garage-coins');
const menuCarLabel = document.getElementById('menu-car-label');
const trackPickerEl = document.getElementById('track-picker');
const garageCarsEl = document.getElementById('garage-cars');
const paintPickerEl = document.getElementById('paint-picker');
const plateInputEl = document.getElementById('plate-input');

const hudBrand = document.getElementById('hud-brand');
const posMetric = document.getElementById('pos-metric');
const posValue = document.getElementById('pos-value');
const lapValue = document.getElementById('lap-value');
const timeValue = document.getElementById('time-value');
const bestValue = document.getElementById('best-value');
const speedValue = document.getElementById('speed-value');
const gearValue = document.getElementById('gear-value');
const boostState = document.getElementById('boost-state');
const boostBar = document.getElementById('boost-bar');
const boostPct = document.getElementById('boost-pct');
const rpmBar = document.getElementById('rpm-bar');
const speedGauge = document.getElementById('speed-gauge');
const rpmArc = document.getElementById('rpm-arc');
const boostArc = document.getElementById('boost-arc');
const surfaceBadge = document.getElementById('surface-badge');
const driftBadge = document.getElementById('drift-badge');
const draftBadge = document.getElementById('draft-badge');
const rainBadge = document.getElementById('rain-badge');
const countdownEl = document.getElementById('countdown');

const resultsKicker = document.getElementById('results-kicker');
const resultsTitle = document.getElementById('results-title');
const resultsReward = document.getElementById('results-reward');
const resultsTheadRow = document.getElementById('results-thead-row');
const resultsBody = document.getElementById('results-body');
const replayOverlay = document.getElementById('replay-overlay');

const minimap = document.getElementById('minimap');
const mmCtx = minimap.getContext('2d');

function hexCss(num) {
  return '#' + (num ?? 0x0a5ea8).toString(16).padStart(6, '0');
}

// --- Game mode / selection state ---
let selectedMode = 'quick'; // 'quick' | 'championship' | 'timetrial'
let selectedTrackId = save.selectedTrackId;
let currentDifficulty = save.difficulty;
let championshipRound = 0;
let championshipPoints = {}; // { [driverId]: number }

// --- Renderer, Scene, Camera, PostFX ---
const isMobileLite =
  window.matchMedia?.('(pointer: coarse)').matches ||
  navigator.maxTouchPoints > 0 ||
  Math.min(window.innerWidth, window.innerHeight) <= 760;
const renderer = new THREE.WebGLRenderer({
  antialias: !isMobileLite,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileLite ? 1.0 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = save.settings.graphics !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 3200);
const effects = createEffects(scene);
const postfx = createPostFX(renderer, scene, camera);
const audio = createAudio();
const roadReflector = createRoadPlanarReflector(renderer);
const _reflPoint = new THREE.Vector3();
const _reflNormal = new THREE.Vector3();

// Use the properly PMREM-prefiltered scene.environment instead of a raw CubeCamera texture
// (raw un-prefiltered HalfFloat cubemaps cause extreme white specular blowout & bloom on clearcoat paint).
function updatePlayerReflections() {}

// Dynamic scene entities (rebuilt cleanly on track/car switch)
let track = null;
let world = null;
let cars = [];
let carMeshes = [];
let playerCar = null;
let ghostMesh = null;
let ghostRecording = [];
let ghostRecordAccum = 0;
let ghostPlaybackTime = 0;
let lastObservedLap = 1;

// Declared before any grid reset calls!
let lastSkidL = null;
let lastSkidR = null;
let shakeAmp = 0;
let camRoll = 0;
let camLatOffset = 0;
let cameraMode = 0; // 0: dynamic chase, 1: far chase, 2: action bumper, 3: hood cam, 4: action cam
let raceState = 'menu'; // 'menu' | 'countdown' | 'racing' | 'finished'
let countdownTimer = 0;
let lastCountdownStep = 4;
let goBannerTimer = 0;
const FIXED_DT = 1 / 120;
let accumulator = 0;
let lastFrameTime = performance.now();
let smokeTimer = 0;

// Garage live cinematic showroom state
let garageOpen = false;
let garagePreviewCarId = save.selectedCarId;
let garageOrbitTime = 0;

// Slow-motion cinematic multi-cut crash replay state
const CRASH_BUFFER_MAX = 180;
let crashHistory = [];
let crashReplayActive = false;
let crashReplayElapsed = 0;
let crashReplayDuration = 3.2;
let crashReplayStartIdx = 0;
let crashReplaySpeed = 0.28;
let crashCooldown = 0;
let crashSimTime = 0;
let crashMidX = 0;
let crashMidY = 0;
let crashMidZ = 0;
let crashAngleOffset = 0;

function getPlayerPaint(carDef) {
  return save.paints[carDef.id] ?? carDef.defaultPaint;
}

function buildRoster() {
  const carId = garageOpen ? garagePreviewCarId : save.selectedCarId;
  const carDef = getCarById(carId);
  const playerMeta = {
    id: 'player',
    name: 'RAFI (YOU)',
    isPlayer: true,
    bodyStyle: carDef.bodyStyle || 'apex',
    colorHex: getPlayerPaint(carDef),
    stripeHex: carDef.stripeHex,
    accentHex: carDef.accentHex,
    plateText: save.plateText || 'MARIGOLD',
    stats: carDef.stats,
    skillOffset: 0,
  };
  if (selectedMode === 'timetrial' || garageOpen) return [playerMeta];
  return [
    ...RIVALS.map((r) => ({ ...r, isPlayer: false, plateText: r.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'RIVAL' })),
    playerMeta,
  ];
}

function makeGhostCarMesh(carDef) {
  return createCarMesh({
    bodyStyle: carDef.bodyStyle || 'apex',
    colorHex: 0x38e8ff,
    stripeHex: 0xffffff,
    accentHex: 0x38e8ff,
    isGhost: true,
  });
}

function clearEntities() {
  for (const m of carMeshes) scene.remove(m.root);
  carMeshes = [];
  if (ghostMesh) {
    scene.remove(ghostMesh.root);
    ghostMesh = null;
  }
}

function loadTrackScene(trackId) {
  if (world?.root) {
    scene.remove(world.root);
  }
  effects.clearSkids();
  const trackDef = getTrackById(trackId);
  track = createTrack(trackDef);
  world = buildWorld(scene, track, renderer, { nightMode: Boolean(save.bridgeNightMode) });
  captureTrackDayState();
  applyGlobalNightMode(Boolean(save.bridgeNightMode));
  hudBrand.textContent = `${track.name.toUpperCase()} • ${selectedMode.toUpperCase()}`;
  rainBadge.classList.toggle('hidden', !track.rain);
  syncNightModeUI();
  camRoll = 0;
  camLatOffset = 0;
  accumulator = 0;
  lastFrameTime = performance.now();
  crashHistory = [];
  crashReplayActive = false;
  crashCooldown = 0;
  crashSimTime = 0;
  if (replayOverlay) replayOverlay.classList.add('hidden');
  rebuildCars();
}

function rebuildCars() {
  clearEntities();
  const roster = buildRoster();
  cars = roster.map((meta, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    const startS = selectedMode === 'timetrial' ? 0 : track.length - 10 - row * 9;
    const startD = selectedMode === 'timetrial' ? 0 : col === 0 ? -3.0 : 3.0;
    return createCarState(startS, startD, meta);
  });
  playerCar = cars.find((c) => c.isPlayer);
  carMeshes = roster.map((meta) => {
    const m = createCarMesh(meta);
    scene.add(m.root);
    return m;
  });

  if (selectedMode === 'timetrial') {
    ghostMesh = makeGhostCarMesh(getCarById(save.selectedCarId));
    ghostMesh.root.visible = Boolean(save.ghosts[track.id]);
    scene.add(ghostMesh.root);
  }

  placeCarsOnGrid();
  updateAllCarTransforms();
  snapCameraToCar();
}

function placeCarsOnGrid() {
  cars.forEach((car, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    const startS = selectedMode === 'timetrial' ? 0 : track.length - 10 - row * 9;
    const startD = selectedMode === 'timetrial' ? 0 : col === 0 ? -3.0 : 3.0;
    resetCarToGrid(car, startS, startD, track.length);
    car.damage = 0;
    carMeshes[idx]?.resetDamage?.();
  });
  effects.clearSkids();
  lastSkidL = null;
  lastSkidR = null;
  ghostRecording = [];
  ghostRecordAccum = 0;
  ghostPlaybackTime = 0;
  lastObservedLap = 1;
}

const TRACK_CARD_COLORS = {
  coxs_bazar: '#c8293b',
  harbour_night: '#28479c',
  monsoon_hills: '#26734d',
  sunset_bridge: '#c95c22',
};

function buildTrackOutlineSVG(controlPoints) {
  if (!controlPoints || controlPoints.length < 3) return '';
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const pt of controlPoints) {
    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[2] < minZ) minZ = pt[2];
    if (pt[2] > maxZ) maxZ = pt[2];
  }
  const pad = 16;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const scale = Math.min((120 - pad * 2) / w, (68 - pad * 2) / h);
  const ox = (120 - w * scale) * 0.5;
  const oy = (68 - h * scale) * 0.5;
  const pts = controlPoints
    .map((pt) => `${(ox + (pt[0] - minX) * scale).toFixed(1)},${(oy + (pt[2] - minZ) * scale).toFixed(1)}`)
    .join(' ');
  return `<svg class="track-outline-svg" viewBox="0 0 120 68" aria-hidden="true"><polygon points="${pts}" fill="none" stroke="#ffffff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// --- UI Rendering ---
function refreshMenuUI() {
  menuCoinsEl.textContent = `🪙 ${save.coins}`;
  garageCoinsEl.textContent = `🪙 ${save.coins}`;
  menuTrophiesEl.textContent = `🏆 ${save.championshipWins}`;
  const carDef = getCarById(save.selectedCarId);
  menuCarLabel.textContent = `${carDef.name} • ${carDef.tagline}`;
  const _menuCarName = document.getElementById('menu-car-name');
  if (_menuCarName) _menuCarName.textContent = carDef.name;

  document.querySelectorAll('.mode-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === selectedMode);
  });
  document.querySelectorAll('.diff-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.diff === currentDifficulty);
  });

  const dayBtn = document.getElementById('track-day-btn');
  const nightBtn = document.getElementById('track-night-btn');
  const isNight = Boolean(save.bridgeNightMode);
  if (dayBtn && nightBtn) {
    dayBtn.classList.toggle('active', !isNight);
    nightBtn.classList.toggle('active', isNight);
  }

  trackPickerEl.innerHTML = TRACKS.map((t) => {
    const bg = TRACK_CARD_COLORS[t.id] || '#334155';
    const outlineSvg = buildTrackOutlineSVG(t.controlPoints);
    const active = t.id === selectedTrackId;
    return `<button class="track-visual-card ${active ? 'active' : ''}" data-track="${t.id}" style="background:${bg}" type="button">
      ${outlineSvg}
      <div class="track-visual-name">${t.name}</div>
    </button>`;
  }).join('');

  trackPickerEl.querySelectorAll('.track-visual-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedTrackId = btn.dataset.track;
      save.selectedTrackId = selectedTrackId;
      writeSave(save);
      loadTrackScene(selectedTrackId);
      refreshMenuUI();
    });
  });

  startBtn.textContent = '▶ PLAY';
}

function renderGarage() {
  garageCoinsEl.textContent = `🪙 ${save.coins}`;
  garageCarsEl.innerHTML = CARS.map((car) => {
    const owned = save.unlockedCars.includes(car.id);
    const equipped = save.selectedCarId === car.id;
    const previewing = garagePreviewCarId === car.id;
    const canAfford = save.coins >= car.cost;
    const btnText = equipped ? 'EQUIPPED' : owned ? 'SELECT' : `UNLOCK (${car.cost} 🪙)`;
    return `<div class="car-card ${equipped ? 'selected' : ''} ${previewing ? 'previewing' : ''}" data-preview="${car.id}">
      <div class="car-card-head">
        <span class="car-name">${car.name}</span>
        <span class="swatch" style="background:${hexCss(save.paints[car.id] ?? car.defaultPaint)}"></span>
      </div>
      <div class="car-tag">${car.tagline}</div>
      <div class="stat-row"><span>SPD</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${car.bars.speed}%"></div></div></div>
      <div class="stat-row"><span>ACC</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${car.bars.accel}%"></div></div></div>
      <div class="stat-row"><span>GRP</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${car.bars.grip}%"></div></div></div>
      <div class="stat-row"><span>BST</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${car.bars.boost}%"></div></div></div>
      <button class="car-action-btn ${owned ? 'owned' : ''}" data-car="${car.id}" ${
      !owned && !canAfford ? 'disabled' : ''
    } type="button">${btnText}</button>
    </div>`;
  }).join('');

  // Click anywhere on a car card to preview AND select it immediately
  garageCarsEl.querySelectorAll('.car-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.car-action-btn')) return;
      const carDef = getCarById(card.dataset.preview);
      garagePreviewCarId = carDef.id;
      if (save.unlockedCars.includes(carDef.id)) {
        save.selectedCarId = carDef.id;
        writeSave(save);
      }
      garageOrbitTime += 0.4;
      rebuildCars();
      renderGarage();
      refreshMenuUI();
    });
  });

  garageCarsEl.querySelectorAll('.car-action-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const carDef = getCarById(btn.dataset.car);
      garagePreviewCarId = carDef.id;
      if (!save.unlockedCars.includes(carDef.id)) {
        if (save.coins < carDef.cost) {
          rebuildCars();
          renderGarage();
          return;
        }
        save.coins -= carDef.cost;
        save.unlockedCars.push(carDef.id);
      }
      save.selectedCarId = carDef.id;
      writeSave(save);
      rebuildCars();
      renderGarage();
      refreshMenuUI();
    });
  });

  const activeCar = getCarById(garagePreviewCarId);
  const activePaint = getPlayerPaint(activeCar);
  paintPickerEl.innerHTML = PAINT_OPTIONS.map(
    (p) =>
      `<button class="paint-dot ${p.hex === activePaint ? 'active' : ''}" data-hex="${p.hex}" title="${
        p.name
      }" style="background:${hexCss(p.hex)}" type="button"></button>`
  ).join('');

  paintPickerEl.querySelectorAll('.paint-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      save.paints[activeCar.id] = Number(dot.dataset.hex);
      writeSave(save);
      rebuildCars();
      renderGarage();
    });
  });

  if (plateInputEl && document.activeElement !== plateInputEl) {
    plateInputEl.value = save.plateText || 'MARIGOLD';
  }
}

if (plateInputEl) {
  plateInputEl.addEventListener('input', () => {
    const cleaned = plateInputEl.value.toUpperCase().slice(0, 10);
    if (plateInputEl.value !== cleaned) plateInputEl.value = cleaned;
    save.plateText = cleaned.trim() || 'MARIGOLD';
    writeSave(save);
    const pIdx = playerCar ? cars.indexOf(playerCar) : -1;
    if (pIdx >= 0) carMeshes[pIdx]?.setPlateText?.(save.plateText);
  });
}

// --- Settings, Audio, Graphics, Dynamic Resolution & Touch State ---
const CAMERA_LABELS = ['DYNAMIC CHASE', 'FAR CHASE', 'ACTION BUMPER', 'HOOD CAM', 'ACTION CAM'];
const isTouchDevice =
  window.matchMedia('(pointer: coarse)').matches ||
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0;
let paused = false;
let audioMuted = false;
let returnToOverlay = 'menu'; // 'menu' | 'pause'
let toastTimer = null;

let dynamicResScale = 1.0;
let fpsFrames = 0;
let fpsAccum = 0;

const touchState = { left: false, right: false, brake: false, drift: false, boost: false };
let prevGamepadBtns = { cam: false, pause: false, restart: false };

function showToast(msg, duration = 1400) {
  if (!hudToastEl) return;
  hudToastEl.textContent = msg;
  hudToastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hudToastEl.classList.add('hidden'), duration);
}

function isTouchActive() {
  if (save.settings.touchControls === 'on') return true;
  if (save.settings.touchControls === 'off') return false;
  return isTouchDevice;
}

function updateTouchVisibility() {
  const show =
    isTouchActive() &&
    (raceState === 'racing' || raceState === 'countdown') &&
    !paused &&
    !crashReplayActive;
  touchControlsEl.classList.toggle('hidden', !show);
  document.body.classList.toggle('touch-active', isTouchActive());
}

function getBasePixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  if (isMobileLite || save.settings.graphics === 'low') return 1.0;
  if (save.settings.graphics === 'medium') return Math.min(dpr, 1.25);
  return Math.min(dpr, 1.5);
}

function applyRendererResolution() {
  const ratio = Math.max(0.55, getBasePixelRatio() * dynamicResScale);
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  postfx.resize(window.innerWidth, window.innerHeight);
  roadReflector.resize();
  if (resStatusEl) {
    resStatusEl.textContent = `Resolution scale: ${Math.round(dynamicResScale * 100)}%`;
  }
}

function refreshSettingsUI() {
  document.querySelectorAll('.gfx-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.gfx === save.settings.graphics);
  });
  document.querySelectorAll('.touch-opt-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.touch === save.settings.touchControls);
  });
  settingAutoResEl.checked = save.settings.autoRes;
  if (settingMotionBlurEl) settingMotionBlurEl.checked = save.settings.motionBlur !== false;
  const sfxPct = Math.round(save.settings.sfxVolume * 100);
  const musPct = Math.round(save.settings.musicVolume * 100);
  settingSfxEl.value = String(sfxPct);
  settingSfxValEl.textContent = `${sfxPct}%`;
  settingMusicEl.value = String(musPct);
  settingMusicValEl.textContent = `${musPct}%`;
  hudMuteBtn.textContent = audioMuted ? 'MUTE' : 'SFX';
  hudMuteBtn.classList.toggle('muted', audioMuted);
  if (resStatusEl) {
    resStatusEl.textContent = `Resolution scale: ${Math.round(dynamicResScale * 100)}%`;
  }
}

function applySettings() {
  postfx.setQuality(save.settings.graphics);
  postfx.setMotionBlur(save.settings.motionBlur !== false);
  if (!save.settings.autoRes) dynamicResScale = 1.0;
  applyRendererResolution();
  audio.setVolumes(save.settings.sfxVolume, save.settings.musicVolume);
  audio.setMuted(audioMuted);
  updateTouchVisibility();
  refreshSettingsUI();
}

function cycleCamera() {
  cameraMode = (cameraMode + 1) % CAMERA_LABELS.length;
  showToast(CAMERA_LABELS[cameraMode], 1200);
}

function setPaused(val) {
  if (raceState === 'menu' || raceState === 'finished') return;
  paused = Boolean(val);
  audio.setPaused(paused);
  pauseOverlay.classList.toggle('hidden', !paused);
  if (paused) {
    settingsOverlay.classList.add('hidden');
    helpOverlay.classList.add('hidden');
  } else {
    lastFrameTime = performance.now();
    accumulator = 0;
  }
  updateTouchVisibility();
}

const menuCarNameEl = document.getElementById('menu-car-name');
const menuCarPrevBtn = document.getElementById('menu-car-prev');
const menuCarNextBtn = document.getElementById('menu-car-next');

function cycleSelectedCar(dir) {
  const idx = Math.max(0, CARS.findIndex((c) => c.id === save.selectedCarId));
  const next = CARS[(idx + dir + CARS.length) % CARS.length];
  save.selectedCarId = next.id;
  garagePreviewCarId = next.id;
  writeSave(save);
  rebuildCars();
  refreshMenuUI();
  if (menuCarNameEl) menuCarNameEl.textContent = next.name;
}

menuCarPrevBtn?.addEventListener('click', () => cycleSelectedCar(-1));
menuCarNextBtn?.addEventListener('click', () => cycleSelectedCar(1));

// Wire menu controls
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedMode = btn.dataset.mode;
    rebuildCars();
    refreshMenuUI();
  });
});

document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentDifficulty = btn.dataset.diff;
    save.difficulty = currentDifficulty;
    writeSave(save);
    refreshMenuUI();
  });
});

openGarageBtn.addEventListener('click', () => {
  garageOpen = true;
  garagePreviewCarId = save.selectedCarId;
  garageOrbitTime = 0.65;
  overlay.classList.add('fade-out');
  settingsOverlay.classList.add('hidden');
  helpOverlay.classList.add('hidden');
  rebuildCars();
  renderGarage();
  garageOverlay.classList.remove('hidden');
});
closeGarageBtn.addEventListener('click', () => {
  garageOpen = false;
  garagePreviewCarId = save.selectedCarId;
  garageOverlay.classList.add('hidden');
  overlay.classList.remove('fade-out');
  rebuildCars();
  refreshMenuUI();
});

function openSettings(from = 'menu') {
  returnToOverlay = from;
  overlay.classList.add('fade-out');
  pauseOverlay.classList.add('hidden');
  helpOverlay.classList.add('hidden');
  garageOverlay.classList.add('hidden');
  refreshSettingsUI();
  settingsOverlay.classList.remove('hidden');
}

function closeSettings() {
  settingsOverlay.classList.add('hidden');
  if (returnToOverlay === 'pause' && paused) {
    pauseOverlay.classList.remove('hidden');
  } else {
    overlay.classList.remove('fade-out');
  }
}

function openHelp(from = 'menu') {
  returnToOverlay = from;
  overlay.classList.add('fade-out');
  pauseOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  garageOverlay.classList.add('hidden');
  helpOverlay.classList.remove('hidden');
}

function closeHelp() {
  helpOverlay.classList.add('hidden');
  if (returnToOverlay === 'pause' && paused) {
    pauseOverlay.classList.remove('hidden');
  } else {
    overlay.classList.remove('fade-out');
  }
}

openSettingsBtn.addEventListener('click', () => openSettings('menu'));
closeSettingsBtn.addEventListener('click', closeSettings);
openHelpBtn.addEventListener('click', () => openHelp('menu'));
closeHelpBtn.addEventListener('click', closeHelp);

resumeBtn.addEventListener('click', () => setPaused(false));
pauseRestartBtn.addEventListener('click', () => {
  setPaused(false);
  startSession(selectedMode !== 'championship');
});
pauseSettingsBtn.addEventListener('click', () => openSettings('pause'));
pauseHelpBtn.addEventListener('click', () => openHelp('pause'));
pauseMenuBtn.addEventListener('click', openMenu);

let globalNightOverlay = null;

function createGlobalNightSky() {
  const grp = new THREE.Group();
  grp.name = 'global_night_sky';

  // Glowing full moon (chaand) sprite
  const mc = document.createElement('canvas');
  mc.width = 128;
  mc.height = 128;
  const ctx = mc.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(220,236,255,0.92)');
  g.addColorStop(0.75, 'rgba(155,195,255,0.28)');
  g.addColorStop(1, 'rgba(110,155,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const mTex = new THREE.CanvasTexture(mc);
  mTex.colorSpace = THREE.SRGBColorSpace;
  const moon = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: mTex, transparent: true, fog: false, depthWrite: false })
  );
  moon.position.set(220, 320, -820);
  moon.scale.set(190, 190, 1);
  grp.add(moon);

  // Subtle starfield
  const pos = new Float32Array(500 * 3);
  for (let i = 0; i < 500; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = 0.16 + Math.random() * 1.1;
    const r = 1100;
    pos[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    pos[i * 3 + 1] = Math.sin(phi) * r + 40;
    pos[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(
    sGeo,
    new THREE.PointsMaterial({ color: 0xeaf2ff, size: 4.0, fog: false, depthWrite: false })
  );
  grp.add(stars);
  return grp;
}

function captureTrackDayState() {
  scene.userData.__dayState = {
    background: scene.background,
    environment: scene.environment,
    fog: scene.fog,
    exposure: renderer.toneMappingExposure,
    sunColor: world?.sunLight?.color ? world.sunLight.color.getHex() : 0xffffff,
    sunIntensity: world?.sunLight ? world.sunLight.intensity : 2.0,
  };
  if (globalNightOverlay && globalNightOverlay.parent) {
    globalNightOverlay.parent.remove(globalNightOverlay);
  }
  globalNightOverlay = null;
}

function applyGlobalNightMode(isNight) {
  if (world?.setNightMode) {
    world.setNightMode(isNight);
    return;
  }
  const st = scene.userData.__dayState;
  if (!st) return;

  if (isNight) {
    scene.background = new THREE.Color(0x070e20);
    scene.fog = new THREE.Fog(0x0b152b, 38, 420);
    renderer.toneMappingExposure = 0.85;
    if (world?.sunLight) {
      world.sunLight.color.setHex(0x92b8f5);
      world.sunLight.intensity = 1.15;
    }
    if (!globalNightOverlay) {
      globalNightOverlay = createGlobalNightSky();
    }
    if (world?.root && globalNightOverlay.parent !== world.root) {
      world.root.add(globalNightOverlay);
    }
    globalNightOverlay.visible = true;
  } else {
    scene.background = st.background;
    scene.environment = st.environment;
    scene.fog = st.fog;
    renderer.toneMappingExposure = st.exposure;
    if (world?.sunLight) {
      world.sunLight.color.setHex(st.sunColor);
      world.sunLight.intensity = st.sunIntensity;
    }
    if (globalNightOverlay) globalNightOverlay.visible = false;
  }
  if (world?.setLampNightMode) {
    world.setLampNightMode(isNight);
  }
}

function syncNightModeUI() {
  const isNight = Boolean(save.bridgeNightMode);
  if (hudNightBtn) {
    hudNightBtn.classList.remove('hidden');
    hudNightBtn.classList.toggle('night-active', isNight);
    hudNightBtn.textContent = isNight ? '☀ DAY' : '🌙 NIGHT';
  }
  if (menuNightBtn) {
    menuNightBtn.classList.add('hidden');
  }
}

function toggleBridgeNightMode() {
  save.bridgeNightMode = !save.bridgeNightMode;
  writeSave(save);
  applyGlobalNightMode(save.bridgeNightMode);
  syncNightModeUI();
  refreshMenuUI();
  showToast(save.bridgeNightMode ? 'NIGHT MODE ON' : 'DAY MODE ON', 1200);
}

hudNightBtn?.addEventListener('click', toggleBridgeNightMode);
menuNightBtn?.addEventListener('click', toggleBridgeNightMode);
document.getElementById('track-day-btn')?.addEventListener('click', () => {
  save.bridgeNightMode = false;
  writeSave(save);
  applyGlobalNightMode(false);
  syncNightModeUI();
  refreshMenuUI();
});
document.getElementById('track-night-btn')?.addEventListener('click', () => {
  save.bridgeNightMode = true;
  writeSave(save);
  applyGlobalNightMode(true);
  syncNightModeUI();
  refreshMenuUI();
});

hudCamBtn.addEventListener('click', () => {
  audio.init();
  cycleCamera();
});
hudMuteBtn.addEventListener('click', () => {
  audio.init();
  audioMuted = !audioMuted;
  audio.setMuted(audioMuted);
  refreshSettingsUI();
});
hudPauseBtn.addEventListener('click', () => {
  if (raceState === 'racing' || raceState === 'countdown') setPaused(!paused);
});

document.querySelectorAll('.gfx-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    save.settings.graphics = btn.dataset.gfx;
    dynamicResScale = 1.0;
    writeSave(save);
    applySettings();
  });
});
document.querySelectorAll('.touch-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    save.settings.touchControls = btn.dataset.touch;
    writeSave(save);
    applySettings();
  });
});
settingAutoResEl.addEventListener('change', () => {
  save.settings.autoRes = settingAutoResEl.checked;
  if (!save.settings.autoRes) dynamicResScale = 1.0;
  writeSave(save);
  applyRendererResolution();
});
if (settingMotionBlurEl) {
  settingMotionBlurEl.addEventListener('change', () => {
    save.settings.motionBlur = settingMotionBlurEl.checked;
    postfx.setMotionBlur(save.settings.motionBlur);
    writeSave(save);
  });
}
settingSfxEl.addEventListener('input', () => {
  save.settings.sfxVolume = Number(settingSfxEl.value) / 100;
  settingSfxValEl.textContent = `${settingSfxEl.value}%`;
  audio.setVolumes(save.settings.sfxVolume, save.settings.musicVolume);
  writeSave(save);
});
settingMusicEl.addEventListener('input', () => {
  save.settings.musicVolume = Number(settingMusicEl.value) / 100;
  settingMusicValEl.textContent = `${settingMusicEl.value}%`;
  audio.setVolumes(save.settings.sfxVolume, save.settings.musicVolume);
  writeSave(save);
});

// Multi-touch pointer bindings
function bindTouchButton(el, key) {
  if (!el) return;
  const setActive = (val) => {
    touchState[key] = val;
    el.classList.toggle('active', val);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.init();
    el.setPointerCapture?.(e.pointerId);
    setActive(true);
  });
  el.addEventListener('pointerup', () => setActive(false));
  el.addEventListener('pointercancel', () => setActive(false));
  el.addEventListener('lostpointercapture', () => setActive(false));
}
bindTouchButton(touchLeftBtn, 'left');
bindTouchButton(touchRightBtn, 'right');
bindTouchButton(touchBrakeBtn, 'brake');
bindTouchButton(touchDriftBtn, 'drift');
bindTouchButton(touchBoostBtn, 'boost');

function openMenu() {
  paused = false;
  audio.setPaused(false);
  raceState = 'menu';
  garageOpen = false;
  document.body.classList.add('in-menu');
  pauseOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  helpOverlay.classList.add('hidden');
  resultsOverlay.classList.add('hidden');
  garageOverlay.classList.add('hidden');
  overlay.classList.remove('fade-out');
  countdownEl.classList.add('hidden');
  updateTouchVisibility();
  refreshMenuUI();
}

menuBtn.addEventListener('click', openMenu);

function startSession(resetChampionship = true) {
  audio.init();
  paused = false;
  audio.setPaused(false);
  document.body.classList.remove('in-menu');
  overlay.classList.add('fade-out');
  garageOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  helpOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  resultsOverlay.classList.add('hidden');

  if (selectedMode === 'championship' && resetChampionship) {
    const startIdx = TRACKS.findIndex((t) => t.id === selectedTrackId);
    championshipRound = startIdx >= 0 ? startIdx : 0;
    championshipPoints = {};
    selectedTrackId = TRACKS[championshipRound].id;
  }

  loadTrackScene(selectedMode === 'championship' ? TRACKS[championshipRound].id : selectedTrackId);
  raceState = 'countdown';
  countdownTimer = 3.0;
  lastCountdownStep = 4;
  goBannerTimer = 0;
  countdownEl.classList.remove('hidden', 'go');
  countdownEl.textContent = '3';
  updateTouchVisibility();
}

startBtn.addEventListener('click', () => startSession(true));
restartBtn.addEventListener('click', () => {
  if (selectedMode === 'championship' && championshipRound < TRACKS.length - 1) {
    championshipRound += 1;
    startSession(false);
  } else {
    startSession(true);
  }
});

// Keyboard + Gamepad Input
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (crashReplayActive && ['Space', 'Enter', 'Escape'].includes(e.code)) {
    crashReplayActive = false;
    crashCooldown = 3.5;
    if (replayOverlay) replayOverlay.classList.add('hidden');
    lastFrameTime = performance.now();
    accumulator = 0;
    updateTouchVisibility();
    return;
  }
  if ((e.code === 'Escape' || e.code === 'KeyP') && (raceState === 'racing' || raceState === 'countdown')) {
    if (!settingsOverlay.classList.contains('hidden')) {
      closeSettings();
      return;
    }
    if (!helpOverlay.classList.contains('hidden')) {
      closeHelp();
      return;
    }
    setPaused(!paused);
    return;
  }
  if (e.code === 'Escape' && raceState === 'finished') {
    openMenu();
    return;
  }
  if (e.code === 'KeyC' && raceState !== 'menu') {
    cycleCamera();
    return;
  }
  if (e.code === 'KeyR' && raceState !== 'menu' && !paused) {
    startSession(selectedMode !== 'championship');
    return;
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

window.addEventListener('gamepadconnected', () => showToast('GAMEPAD CONNECTED', 1800));
window.addEventListener('gamepaddisconnected', () => showToast('GAMEPAD DISCONNECTED', 1600));

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  applyRendererResolution();
});

function getActiveGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (gp && gp.connected) return gp;
  }
  return null;
}

function pollGamepadEdges() {
  const gp = getActiveGamepad();
  if (!gp) return;
  const camDown = Boolean(gp.buttons[3]?.pressed);
  const pauseDown = Boolean(gp.buttons[9]?.pressed);
  const restartDown = Boolean(gp.buttons[8]?.pressed);

  if (camDown && !prevGamepadBtns.cam && raceState !== 'menu') cycleCamera();
  if (pauseDown && !prevGamepadBtns.pause && (raceState === 'racing' || raceState === 'countdown')) setPaused(!paused);
  if (restartDown && !prevGamepadBtns.restart && raceState !== 'menu' && !paused) startSession(selectedMode !== 'championship');

  prevGamepadBtns = { cam: camDown, pause: pauseDown, restart: restartDown };
}

function readPlayerInput() {
  if (raceState !== 'racing' || paused) return { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };

  let throttle = keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0;
  let brake = keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0;
  let steer = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  let drift = keys.has('Space');
  let boost = keys.has('ShiftLeft') || keys.has('ShiftRight');

  // Phone touch controls with automatic acceleration
  if (isTouchActive()) {
    const tSteer = (touchState.right ? 1 : 0) - (touchState.left ? 1 : 0);
    if (tSteer !== 0) steer = tSteer;
    if (touchState.brake) brake = 1;
    if (touchState.drift) drift = true;
    if (touchState.boost) boost = true;
    if (!brake) throttle = 1; // Auto-accelerate on phones
  }

  // Gamepad analog + digital controls
  const gp = getActiveGamepad();
  if (gp) {
    const rawX = gp.axes[0] ?? 0;
    const stickX = Math.abs(rawX) > 0.15 ? rawX : 0;
    const dpadX = (gp.buttons[15]?.pressed ? 1 : 0) - (gp.buttons[14]?.pressed ? 1 : 0);
    if (Math.abs(stickX) > 0) steer = stickX;
    else if (dpadX !== 0) steer = dpadX;
    const rt = gp.buttons[7]?.value ?? 0;
    const lt = gp.buttons[6]?.value ?? 0;
    if (rt > 0.08) throttle = Math.max(throttle, rt);
    if (lt > 0.08) brake = Math.max(brake, lt);
    if (gp.buttons[0]?.pressed || gp.buttons[2]?.pressed) drift = true;
    if (gp.buttons[1]?.pressed || gp.buttons[5]?.pressed) boost = true;
  }

  return { throttle, brake, steer: Math.max(-1, Math.min(1, steer)), drift, boost };
}

function getRankings() {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

function formatTime(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function showResults() {
  const ranked = getRankings();
  const playerPos = ranked.findIndex((c) => c.isPlayer) + 1;
  const winner = ranked[0];
  const leaderTime = winner.finishTime ?? winner.totalTime;

  let earned = 0;
  if (selectedMode === 'timetrial') {
    const prevBest = save.bestLaps[track.id];
    const pb = playerCar.bestLap;
    earned = 60 + (pb && (!prevBest || pb < prevBest) ? 100 : 0);
    save.coins += earned;
    writeSave(save);
    resultsKicker.textContent = `TIME TRIAL • ${track.name.toUpperCase()}`;
    resultsTitle.textContent = pb ? `BEST LAP ${formatTime(pb)}` : 'COMPLETE';
    resultsReward.textContent = `+${earned} coins earned`;
    resultsTheadRow.innerHTML = '<th>LAP</th><th>TIME</th><th>STATUS</th>';
    resultsBody.innerHTML = playerCar.lapTimes
      .map(
        (t, idx) => `<tr class="${t === playerCar.bestLap ? 'player-row' : ''}">
          <td>Lap ${idx + 1}</td>
          <td>${formatTime(t)}</td>
          <td>${t === playerCar.bestLap ? 'BEST' : ''}</td>
        </tr>`
      )
      .join('');
    restartBtn.textContent = 'RETRY TRIAL';
  } else {
    const diffBonus = currentDifficulty === 'hard' ? 50 : currentDifficulty === 'normal' ? 20 : 0;
    earned = (COINS_BY_POS[playerPos - 1] ?? 40) + diffBonus;

    if (selectedMode === 'championship') {
      ranked.forEach((c, idx) => {
        championshipPoints[c.id] = (championshipPoints[c.id] ?? 0) + (POINTS_BY_POS[idx] ?? 0);
      });
      const isFinal = championshipRound >= TRACKS.length - 1;
      if (isFinal) {
        const champSorted = [...ranked].sort(
          (a, b) => (championshipPoints[b.id] ?? 0) - (championshipPoints[a.id] ?? 0)
        );
        const champPos = champSorted.findIndex((c) => c.isPlayer) + 1;
        const bonus = champPos === 1 ? 300 : champPos === 2 ? 150 : champPos === 3 ? 75 : 0;
        earned += bonus;
        if (champPos === 1) save.championshipWins += 1;
        resultsKicker.textContent = 'CHAMPIONSHIP COMPLETE';
        resultsTitle.textContent = champPos === 1 ? 'CHAMPION! P1' : `STANDINGS P${champPos}`;
        restartBtn.textContent = 'NEW CHAMPIONSHIP';
      } else {
        resultsKicker.textContent = `ROUND ${championshipRound + 1} OF ${TRACKS.length} • ${track.name.toUpperCase()}`;
        resultsTitle.textContent = `FINISHED P${playerPos}`;
        restartBtn.textContent = 'NEXT ROUND';
      }
      resultsTheadRow.innerHTML = '<th>POS</th><th>DRIVER</th><th>TIME / GAP</th><th>POINTS</th>';
      resultsBody.innerHTML = ranked
        .map((c, idx) => {
          const tStr = c.finished
            ? idx === 0
              ? formatTime(c.finishTime)
              : `+${(c.finishTime - leaderTime).toFixed(2)}s`
            : 'RACING';
          const pts = championshipPoints[c.id] ?? 0;
          return `<tr class="${c.isPlayer ? 'player-row' : ''}">
            <td>P${idx + 1}</td>
            <td><div class="driver-cell"><span class="swatch" style="background:${hexCss(c.colorHex)}"></span>${c.name}</div></td>
            <td>${tStr}</td>
            <td>${pts} pts</td>
          </tr>`;
        })
        .join('');
    } else {
      resultsKicker.textContent = `${DIFFICULTY_PROFILES[currentDifficulty].label} • ${track.name.toUpperCase()}`;
      resultsTitle.textContent = playerPos === 1 ? 'VICTORY! P1' : `FINISHED P${playerPos}`;
      resultsTheadRow.innerHTML = '<th>POS</th><th>DRIVER</th><th>TIME / GAP</th><th>BEST LAP</th>';
      resultsBody.innerHTML = ranked
        .map((c, idx) => {
          const tStr = c.finished
            ? idx === 0
              ? formatTime(c.finishTime)
              : `+${(c.finishTime - leaderTime).toFixed(2)}s`
            : `+${Math.max(0.1, (winner.progress - c.progress) / 62).toFixed(2)}s*`;
          return `<tr class="${c.isPlayer ? 'player-row' : ''}">
            <td>P${idx + 1}</td>
            <td><div class="driver-cell"><span class="swatch" style="background:${hexCss(c.colorHex)}"></span>${c.name}</div></td>
            <td>${tStr}</td>
            <td>${formatTime(c.bestLap)}</td>
          </tr>`;
        })
        .join('');
      restartBtn.textContent = 'RACE AGAIN';
    }

    save.coins += earned;
    writeSave(save);
    resultsReward.textContent = `+${earned} coins earned`;
  }

  resultsOverlay.classList.remove('hidden');
}

// --- Transform helpers ---
const _basisMat = new THREE.Matrix4();
const _yawQuat = new THREE.Quaternion();
const _carForward = new THREE.Vector3();
const _carUp = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();

function applyCarPose(mesh, s, d, heading) {
  // Ground tyres flush on the road surface (wheel bottoms sit at local y = 0.0)
  const placed = track.trackToWorld(s, d, 0.0);
  const f = placed.frame;
  mesh.root.position.set(placed.x, placed.y, placed.z);
  _basisMat.makeBasis(
    new THREE.Vector3(f.rx, f.ry, f.rz),
    new THREE.Vector3(f.ux, f.uy, f.uz),
    new THREE.Vector3(-f.tx, -f.ty, -f.tz)
  );
  mesh.root.quaternion.setFromRotationMatrix(_basisMat);
  _yawQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading);
  mesh.root.quaternion.multiply(_yawQuat);
}

function updateAllCarTransforms() {
  for (let i = 0; i < cars.length; i++) {
    applyCarPose(carMeshes[i], cars[i].s, cars[i].d, cars[i].heading);
    if (cars[i].isPlayer) {
      _carForward.set(0, 0, -1).applyQuaternion(carMeshes[i].root.quaternion);
      _carUp.set(0, 1, 0).applyQuaternion(carMeshes[i].root.quaternion);
      _carRight.set(1, 0, 0).applyQuaternion(carMeshes[i].root.quaternion);
    }
  }
}

const _camUp = new THREE.Vector3(0, 1, 0);
const _bankQuat = new THREE.Quaternion();

function snapCameraToCar() {
  if (!playerCar || !carMeshes.length) return;
  const pRoot = carMeshes[cars.indexOf(playerCar)].root;
  _camPos.copy(pRoot.position).addScaledVector(_carForward, -7.8).addScaledVector(_carUp, 2.6);
  _camTarget.copy(pRoot.position).addScaledVector(_carForward, 14.0).addScaledVector(_carUp, 1.15);
  camRoll = 0;
  camLatOffset = 0;
  camera.up.set(0, 1, 0);
  camera.position.copy(_camPos);
  camera.lookAt(_camTarget);
}

function updateCamera(dt) {
  const pRoot = carMeshes[cars.indexOf(playerCar)].root;
  const speedRatio = Math.min(1.25, Math.abs(playerCar.speed) / (265 / 3.6));

  if (garageOpen) {
    // Real-time cinematic showroom orbit framing the car cleanly in the open left half
    garageOrbitTime += dt * 0.45;
    const radius = 5.9;
    _desiredCamPos
      .copy(pRoot.position)
      .addScaledVector(_carForward, Math.cos(garageOrbitTime) * radius)
      .addScaledVector(_carRight, Math.sin(garageOrbitTime) * radius)
      .addScaledVector(_carUp, 1.55 + Math.sin(garageOrbitTime * 1.4) * 0.28);
    // Shift look-at slightly right of the car so the car renders cleanly left of the docked panel
    const sideShift = new THREE.Vector3().subVectors(pRoot.position, _desiredCamPos).normalize();
    const rightOfCam = new THREE.Vector3().crossVectors(sideShift, THREE.Object3D.DEFAULT_UP).normalize();
    _desiredLookAt
      .copy(pRoot.position)
      .addScaledVector(rightOfCam, 1.35)
      .addScaledVector(_carUp, 0.72);
    _camPos.lerp(_desiredCamPos, 1 - Math.exp(-5.0 * dt));
    _camTarget.lerp(_desiredLookAt, 1 - Math.exp(-6.5 * dt));
    camera.position.copy(_camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(_camTarget);
    camera.fov += (46 - camera.fov) * Math.min(1, dt * 5.0);
    camera.updateProjectionMatrix();
  } else if (raceState === 'menu') {
    // Frame the hero 3D supercar cleanly on the left side behind the side-docked menu
    const isPortrait = window.innerWidth < 760;
    _desiredCamPos
      .copy(pRoot.position)
      .addScaledVector(_carForward, isPortrait ? -6.4 : -5.8)
      .addScaledVector(_carRight, isPortrait ? 2.4 : 3.2)
      .addScaledVector(_carUp, isPortrait ? 2.2 : 1.75);
    const toCar = new THREE.Vector3().subVectors(pRoot.position, _desiredCamPos).normalize();
    const camRight = new THREE.Vector3().crossVectors(toCar, THREE.Object3D.DEFAULT_UP).normalize();
    _desiredLookAt
      .copy(pRoot.position)
      .addScaledVector(camRight, isPortrait ? 0.0 : 1.45)
      .addScaledVector(_carUp, isPortrait ? -0.35 : 0.72);
    _camPos.lerp(_desiredCamPos, 1 - Math.exp(-6.0 * dt));
    _camTarget.lerp(_desiredLookAt, 1 - Math.exp(-7.0 * dt));
    camera.position.copy(_camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(_camTarget);
    camera.fov += (50 - camera.fov) * Math.min(1, dt * 5.0);
    camera.updateProjectionMatrix();
  } else if (raceState === 'countdown') {
    // Fixed dramatic low rear launch camera
    _desiredCamPos
      .copy(pRoot.position)
      .addScaledVector(_carForward, -7.2)
      .addScaledVector(_carUp, 2.15);
    _desiredLookAt.copy(pRoot.position).addScaledVector(_carForward, 16.0).addScaledVector(_carUp, 1.05);
    _camPos.lerp(_desiredCamPos, 1 - Math.exp(-7.0 * dt));
    _camTarget.lerp(_desiredLookAt, 1 - Math.exp(-9.0 * dt));
    camera.position.copy(_camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(_camTarget);
    camera.fov += (58 - camera.fov) * Math.min(1, dt * 5.0);
    camera.updateProjectionMatrix();
  } else {
    // 5 Asphalt 9 / Forza Horizon / Need for Speed inspired camera modes
    const boostAdd = playerCar.boosting ? 1 : 0;
    const slipAdd = playerCar.slipstreaming ? 1 : 0;
    const steerLead = THREE.MathUtils.clamp(playerCar.steerAngle * 1.45 + playerCar.yawRate * 0.42, -1.6, 1.6);

    // Default Chase (mode 0): low, dead-center, level-horizon cinematic view matching reference
    let followDist = 5.35 + speedRatio * 0.45 + boostAdd * 0.55;
    let followHeight = 1.5 + speedRatio * 0.08;
    let lookAhead = 30.0;
    let lookUp = 1.82;
    let targetFov = 58 + speedRatio * 8 + boostAdd * 7 + slipAdd * 1.5;
    let desiredLatOffset = 0;
    let desiredRoll = 0;
    let posStiff = 15.0;
    let tgtStiff = 18.0;

    if (cameraMode === 1) {
      // Far Chase (Forza Horizon wide sweeping apex view)
      followDist = 10.2 + speedRatio * 1.4 + boostAdd * 1.2;
      followHeight = 3.55 + speedRatio * 0.28;
      lookAhead = 21.0;
      lookUp = 1.5;
      targetFov = 62 + speedRatio * 12 + boostAdd * 8;
      desiredLatOffset = -steerLead * 0.28;
      desiredRoll = THREE.MathUtils.clamp(playerCar.yawRate * 0.014, -0.025, 0.025);
      posStiff = 10.5;
      tgtStiff = 14.0;
    } else if (cameraMode === 2) {
      // Action Bumper (asphalt-skimming speed rush)
      followDist = -1.85;
      followHeight = 0.72;
      lookAhead = 34.0;
      lookUp = 0.72;
      targetFov = 76 + speedRatio * 16 + boostAdd * 10 + slipAdd * 2;
      desiredLatOffset = 0;
      desiredRoll = THREE.MathUtils.clamp(playerCar.yawRate * 0.018, -0.032, 0.032);
      posStiff = 28.0;
      tgtStiff = 30.0;
    } else if (cameraMode === 3) {
      // Hood Cam (bonnet & windscreen view showing hood stripes & road)
      followDist = -0.35;
      followHeight = 1.24;
      lookAhead = 30.0;
      lookUp = 1.02;
      targetFov = 68 + speedRatio * 14 + boostAdd * 8;
      desiredLatOffset = 0;
      desiredRoll = THREE.MathUtils.clamp(playerCar.yawRate * 0.012, -0.022, 0.022);
      posStiff = 26.0;
      tgtStiff = 28.0;
    } else if (cameraMode === 4) {
      // Action Cam (Asphalt 9 dynamic rear-3/4 swing opposite drift/steer)
      followDist = 6.8 + speedRatio * 1.0 + boostAdd * 0.9;
      followHeight = 2.25 + speedRatio * 0.14;
      lookAhead = 22.0;
      lookUp = 1.38;
      targetFov = 68 + speedRatio * 14 + boostAdd * 10 + slipAdd * 2;
      desiredLatOffset = -steerLead * (1.25 + speedRatio * 0.75);
      desiredRoll = THREE.MathUtils.clamp(playerCar.yawRate * 0.032, -0.052, 0.052);
      posStiff = 9.0;
      tgtStiff = 12.5;
    }

    camLatOffset += (desiredLatOffset - camLatOffset) * (1 - Math.exp(-7.5 * dt));
    camRoll += (desiredRoll - camRoll) * (1 - Math.exp(-8.5 * dt));

    _desiredCamPos
      .copy(pRoot.position)
      .addScaledVector(_carForward, -followDist)
      .addScaledVector(_carRight, camLatOffset)
      .addScaledVector(_carUp, followHeight);
    _desiredLookAt
      .copy(pRoot.position)
      .addScaledVector(_carForward, lookAhead)
      .addScaledVector(_carRight, camLatOffset * -0.18)
      .addScaledVector(_carUp, lookUp);

    const posLerp = 1 - Math.exp(-posStiff * dt);
    const tgtLerp = 1 - Math.exp(-tgtStiff * dt);
    _camPos.lerp(_desiredCamPos, posLerp);
    _camTarget.lerp(_desiredLookAt, tgtLerp);

    const minCamY = pRoot.position.y + (cameraMode === 2 ? 0.58 : cameraMode === 3 ? 1.08 : 1.25);
    if (_camPos.y < minCamY) _camPos.y = minCamY;

    shakeAmp *= Math.exp(-12 * dt);
    const boostRumble = playerCar.boosting ? 0.032 : 0;
    camera.position.copy(_camPos);
    if (shakeAmp > 0.005 || boostRumble > 0) {
      const s = shakeAmp + boostRumble;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
    }

    camera.up.set(0, 1, 0);
    camera.lookAt(_camTarget);
    if (Math.abs(camRoll) > 0.0005) camera.rotateZ(camRoll);

    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6.8);
    camera.updateProjectionMatrix();
  }

  // Keep the sun shadow camera tightly centered on the player & texel-snapped so shadows stay sharp without shimmering
  const shadowRange = 68 * 2;
  const shadowMapSize = world.sunLight.shadow.mapSize.x || 2048;
  const texelSize = shadowRange / shadowMapSize;
  const snappedX = Math.round(pRoot.position.x / texelSize) * texelSize;
  const snappedY = Math.round(pRoot.position.y / texelSize) * texelSize;
  const snappedZ = Math.round(pRoot.position.z / texelSize) * texelSize;
  world.sunLight.target.position.set(snappedX, snappedY, snappedZ);
  world.sunLight.position.copy(world.sunLight.target.position).addScaledVector(world.sunDir, 200);
  world.sunLight.target.updateMatrixWorld();

  return speedRatio;
}

function drawMinimap() {
  const w = minimap.width;
  const h = minimap.height;
  mmCtx.clearRect(0, 0, w, h);

  // Subtle radar crosshair rings
  mmCtx.save();
  mmCtx.strokeStyle = 'rgba(255,255,255,0.06)';
  mmCtx.lineWidth = 1;
  mmCtx.beginPath();
  mmCtx.arc(w * 0.5, h * 0.5, w * 0.36, 0, Math.PI * 2);
  mmCtx.stroke();
  mmCtx.restore();

  const b = track.bounds;
  const pad = 26;
  const spanX = b.maxX - b.minX || 1;
  const spanZ = b.maxZ - b.minZ || 1;
  const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
  const ox = (w - spanX * scale) * 0.5 - b.minX * scale;
  const oz = (h - spanZ * scale) * 0.5 - b.minZ * scale;

  mmCtx.beginPath();
  for (let i = 0; i < track.samples.length; i += 4) {
    const p = track.samples[i];
    if (i === 0) mmCtx.moveTo(p.x * scale + ox, p.z * scale + oz);
    else mmCtx.lineTo(p.x * scale + ox, p.z * scale + oz);
  }
  mmCtx.closePath();
  mmCtx.lineJoin = 'round';
  mmCtx.strokeStyle = 'rgba(8, 12, 22, 0.85)';
  mmCtx.lineWidth = 10;
  mmCtx.stroke();
  mmCtx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  mmCtx.lineWidth = 6.5;
  mmCtx.stroke();
  mmCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  mmCtx.lineWidth = 2.6;
  mmCtx.stroke();

  // Start/finish gold marker bar
  const sf = track.sample(0);
  const sx = sf.x * scale + ox;
  const sz = sf.z * scale + oz;
  mmCtx.save();
  mmCtx.translate(sx, sz);
  mmCtx.rotate(Math.atan2(sf.rz, sf.rx));
  mmCtx.fillStyle = '#ffd166';
  mmCtx.fillRect(-6, -2, 12, 4);
  mmCtx.restore();

  // Rivals
  for (const c of cars) {
    if (c.isPlayer) continue;
    const cp = track.trackToWorld(c.s, c.d, 0);
    mmCtx.fillStyle = hexCss(c.colorHex);
    mmCtx.strokeStyle = 'rgba(8,12,22,0.9)';
    mmCtx.lineWidth = 1.5;
    mmCtx.beginPath();
    mmCtx.arc(cp.x * scale + ox, cp.z * scale + oz, 4.1, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.stroke();
  }

  // Player glowing beacon
  const pp = track.trackToWorld(playerCar.s, playerCar.d, 0);
  const px = pp.x * scale + ox;
  const pz = pp.z * scale + oz;
  mmCtx.fillStyle = playerCar.boosting ? 'rgba(56, 232, 255, 0.32)' : 'rgba(255, 209, 102, 0.28)';
  mmCtx.beginPath();
  mmCtx.arc(px, pz, 9.5, 0, Math.PI * 2);
  mmCtx.fill();

  mmCtx.fillStyle = playerCar.boosting ? '#7ef9ff' : '#ffffff';
  mmCtx.strokeStyle = hexCss(playerCar.colorHex);
  mmCtx.lineWidth = 2.6;
  mmCtx.beginPath();
  mmCtx.arc(px, pz, 5.2, 0, Math.PI * 2);
  mmCtx.fill();
  mmCtx.stroke();
}

function updateHUD() {
  posMetric.classList.toggle('hidden', selectedMode === 'timetrial');
  if (selectedMode !== 'timetrial') {
    const pos = getRankings().findIndex((c) => c.isPlayer) + 1;
    posValue.textContent = `P${pos}/${cars.length}`;
  }
  lapValue.textContent = `${Math.min(track.laps, playerCar.lap)}/${track.laps}`;
  timeValue.textContent = formatTime(playerCar.lapTime);
  const trackBest = save.bestLaps[track.id] ?? playerCar.bestLap;
  bestValue.textContent = formatTime(trackBest);

  const kmh = Math.round(Math.abs(playerCar.speed) * 3.6);
  speedValue.textContent = String(kmh);
  let rpmRatio = 0.04;
  if (playerCar.speed < -0.5) {
    gearValue.textContent = 'R';
    rpmRatio = Math.min(1, kmh / 60);
  } else if (kmh < 2) {
    gearValue.textContent = 'N';
    rpmRatio = 0.04;
  } else {
    const gear = Math.min(6, Math.max(1, Math.ceil(kmh / 48)));
    gearValue.textContent = String(gear);
    rpmRatio = Math.min(1, ((kmh - (gear - 1) * 48) / 48) * 0.78 + 0.22);
  }
  if (rpmBar) rpmBar.style.width = `${rpmRatio * 100}%`;
  if (rpmArc) rpmArc.style.strokeDashoffset = String(358 * (1 - rpmRatio));

  const bPct = Math.round(playerCar.boost);
  boostPct.textContent = `${bPct}%`;
  if (boostBar) {
    boostBar.style.width = `${bPct}%`;
    boostBar.classList.toggle('boosting', playerCar.boosting);
  }
  if (boostArc) boostArc.style.strokeDashoffset = String(297 * (1 - bPct / 100));
  if (speedGauge) speedGauge.classList.toggle('boosting', playerCar.boosting);
  boostState.classList.toggle('active', playerCar.boosting);
  boostState.textContent = playerCar.boosting ? 'BOOSTING!' : bPct >= 10 ? 'BOOST READY' : 'DRIFT TO CHARGE';

  surfaceBadge.classList.toggle('hidden', playerCar.surface !== 'dirt');
  driftBadge.classList.toggle('hidden', !(playerCar.drifting && playerCar.driftIntensity > 0.25));
  draftBadge.classList.toggle('hidden', !playerCar.slipstreaming);
}

// --- Boot default scene ---
loadTrackScene(selectedTrackId);
applySettings();
refreshMenuUI();
updateHUD();
drawMinimap();

// --- Main loop ---
function animate(now) {
  requestAnimationFrame(animate);
  const frameDt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  pollGamepadEdges();

  if (paused) {
    world.updateWorld(now * 0.0002, camera.position);
    audio.update(playerCar, false);
    postfx.render(0, false);
    return;
  }

  // Dynamic auto-resolution scaling tuned to actively hold 60 FPS
  if (save.settings.autoRes && raceState === 'racing' && !crashReplayActive && frameDt > 0.001) {
    fpsFrames += 1;
    fpsAccum += frameDt;
    if (fpsAccum >= 1.2) {
      const avgFps = fpsFrames / fpsAccum;
      fpsFrames = 0;
      fpsAccum = 0;
      if (avgFps < 54 && dynamicResScale > 0.58) {
        dynamicResScale = Math.max(0.58, Number((dynamicResScale - 0.1).toFixed(2)));
        applyRendererResolution();
      } else if (avgFps > 59 && dynamicResScale < 1.0) {
        dynamicResScale = Math.min(1.0, Number((dynamicResScale + 0.05).toFixed(2)));
        applyRendererResolution();
      }
    }
  }

  if (raceState === 'countdown') {
    countdownTimer -= frameDt;
    const step = Math.ceil(countdownTimer);
    if (step !== lastCountdownStep && step >= 1 && step <= 3) {
      lastCountdownStep = step;
      countdownEl.textContent = String(step);
      audio.playCountdownBeep(false);
    }
    if (countdownTimer <= 0) {
      raceState = 'racing';
      countdownEl.textContent = 'GO!';
      countdownEl.classList.add('go');
      goBannerTimer = 0.85;
      audio.playCountdownBeep(true);
    }
  } else if (goBannerTimer > 0) {
    goBannerTimer -= frameDt;
    if (goBannerTimer <= 0) {
      countdownEl.classList.add('hidden');
      countdownEl.classList.remove('go');
    }
  }

  if (crashCooldown > 0) crashCooldown = Math.max(0, crashCooldown - frameDt);

  // Multi-cut slow-motion cinematic crash replay playback (Asphalt 9 / Burnout / NFS style)
  if (crashReplayActive && crashHistory.length > 4) {
    crashReplayElapsed += frameDt;
    const progress = Math.min(1, crashReplayElapsed / crashReplayDuration);
    const replaySpan = crashReplayElapsed * crashReplaySpeed;
    const startT = crashHistory[crashReplayStartIdx].t;
    const targetT = startT + replaySpan;

    let snap = crashHistory[crashReplayStartIdx];
    for (let i = crashReplayStartIdx; i < crashHistory.length; i++) {
      snap = crashHistory[i];
      if (snap.t >= targetT) break;
    }

    for (let i = 0; i < Math.min(snap.cars.length, carMeshes.length); i++) {
      const sc = snap.cars[i];
      applyCarPose(carMeshes[i], sc.s, sc.d, sc.heading);
      carMeshes[i].updateVisuals(sc, now * 0.0003);
    }

    const pIdx = Math.max(0, cars.findIndex((c) => c.isPlayer));
    const pSnap = snap.cars[Math.min(pIdx, snap.cars.length - 1)];
    const sweepSide = pSnap.d > 0 ? -1 : 1; // Always shoot from the open track side

    let camS;
    let camD;
    let camH;
    let lookAheadS;
    let targetReplayFov;
    let rollAmt = 0;

    if (progress < 0.4) {
      // Cut 1: Low heroic impact tracking orbit
      const u = progress / 0.4;
      camS = pSnap.s - 6.8 + u * 6.4;
      camD = pSnap.d + sweepSide * (4.1 + Math.sin(u * Math.PI) * 1.1);
      camH = 1.45 + Math.sin(u * Math.PI) * 0.45;
      lookAheadS = 0.6;
      targetReplayFov = 42 + u * 8;
      rollAmt = sweepSide * 0.045;
    } else if (progress < 0.78) {
      // Cut 2: Sweeping front-3/4 reverse fly-by showing damaged car & sparks
      const u = (progress - 0.4) / 0.38;
      camS = pSnap.s + 7.2 - u * 10.0;
      camD = pSnap.d + sweepSide * (5.2 - u * 1.1);
      camH = 1.85 + u * 0.65;
      lookAheadS = -0.5;
      targetReplayFov = 48 + u * 6;
      rollAmt = -sweepSide * 0.035;
    } else {
      // Cut 3: Dramatic pull-back transitioning seamlessly back to chase cam
      const u = (progress - 0.78) / 0.22;
      camS = pSnap.s - 5.2 - u * 2.2;
      camD = pSnap.d + sweepSide * (3.2 * (1 - u));
      camH = 2.0 + u * 0.25;
      lookAheadS = 1.2 + u * 12.0;
      targetReplayFov = 54 + u * 12;
      rollAmt = 0;
    }

    camD = THREE.MathUtils.clamp(camD, -track.wallOffset + 1.8, track.wallOffset - 1.8);
    const camWorld = track.trackToWorld(camS, camD, camH);
    const lookWorld = track.trackToWorld(pSnap.s + lookAheadS, pSnap.d, 0.85);

    camera.position.set(camWorld.x, Math.max(camWorld.y, lookWorld.y + 0.55), camWorld.z);
    // Punchy micro-shake right around the impact peak
    if (progress > 0.2 && progress < 0.42) {
      const impactShake = (1 - Math.abs(progress - 0.31) / 0.11) * 0.18;
      if (impactShake > 0) {
        camera.position.x += (Math.random() - 0.5) * impactShake;
        camera.position.y += (Math.random() - 0.5) * impactShake;
      }
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(lookWorld.x, lookWorld.y, lookWorld.z);
    if (rollAmt !== 0) camera.rotateZ(rollAmt);
    camera.fov += (targetReplayFov - camera.fov) * Math.min(1, frameDt * 8.0);
    camera.updateProjectionMatrix();

    // Sparks & damage smoke during the slow-motion replay (oriented to actual car pose)
    const replayPMesh = carMeshes[pIdx];
    if (progress > 0.22 && progress < 0.7 && Math.random() < 0.38) {
      const f = track.sample(pSnap.s);
      effects.emitSparks(lookWorld.x, lookWorld.y, lookWorld.z, f, sweepSide, 0.7);
    }
    if ((playerCar.damage || 0) > 0.35 && Math.random() < 0.32 && replayPMesh) {
      const rFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(replayPMesh.root.quaternion);
      const rUp = new THREE.Vector3(0, 1, 0).applyQuaternion(replayPMesh.root.quaternion);
      const hoodWorld = replayPMesh.root.position.clone().addScaledVector(rFwd, 1.68).addScaledVector(rUp, 0.52);
      effects.emitSmoke(hoodWorld.x, hoodWorld.y, hoodWorld.z, false);
    }

    world.updateWorld(now * 0.0003, camera.position);
    effects.update(frameDt * crashReplaySpeed);
    postfx.render(0.32, false, replayPMesh ? replayPMesh.root : null);

    if (crashReplayElapsed >= crashReplayDuration) {
      crashReplayActive = false;
      crashCooldown = 5.0;
      if (replayOverlay) replayOverlay.classList.add('hidden');
      lastFrameTime = performance.now();
      accumulator = 0;
    }
    return;
  }

  accumulator += frameDt;
  const diffProfile = DIFFICULTY_PROFILES[currentDifficulty];

  while (accumulator >= FIXED_DT) {
    if (raceState === 'racing' || raceState === 'finished') {
      crashSimTime += FIXED_DT;
      if (cars.length > 1) updateSlipstream(cars, track);
      for (const c of cars) c.bumpEvents.length = 0;

      for (const c of cars) {
        const input = c.isPlayer
          ? raceState === 'finished'
            ? computeAIInput(c, cars, track, DIFFICULTY_PROFILES.normal)
            : readPlayerInput()
          : computeAIInput(c, cars, track, diffProfile);

        stepCarPhysics(c, track, input, FIXED_DT);

        // Save ghost recording on completed time-trial lap
        if (c.isPlayer && c.lap > lastObservedLap) {
          lastObservedLap = c.lap;
          const completedTime = c.lapTimes[c.lapTimes.length - 1];
          if (completedTime && (!save.bestLaps[track.id] || completedTime < save.bestLaps[track.id])) {
            save.bestLaps[track.id] = completedTime;
            if (ghostRecording.length >= 16) {
              save.ghosts[track.id] = { lapTime: completedTime, samples: ghostRecording };
            }
            writeSave(save);
          }
          ghostRecording = [];
          ghostRecordAccum = 0;
          ghostPlaybackTime = 0;
        }

        if (c.lap > track.laps && !c.finished) {
          c.finished = true;
          c.finishTime = c.totalTime;
          if (c.isPlayer && raceState === 'racing') {
            raceState = 'finished';
            showResults();
          }
        }

        for (const ev of c.wallEvents) {
          const f = track.sample(c.s);
          effects.emitSparks(ev.x, ev.y, ev.z, f, ev.side, ev.intensity);
          c.damage = Math.min(1, (c.damage || 0) + ev.intensity * 0.26);
          const meshIdx = cars.indexOf(c);
          if (meshIdx >= 0) carMeshes[meshIdx]?.applyDamage?.(c.damage);
          if (c.isPlayer) {
            audio.playWallHit(ev.intensity);
            shakeAmp = Math.max(shakeAmp, 0.28 + ev.intensity * 0.78);
            if (raceState === 'racing' && ev.intensity >= 0.58 && crashCooldown <= 0 && crashHistory.length >= 8) {
              crashReplayActive = true;
              crashReplayElapsed = 0;
              crashReplayStartIdx = Math.max(0, crashHistory.length - 36);
              crashMidX = ev.x;
              crashMidY = ev.y;
              crashMidZ = ev.z;
              crashAngleOffset = Math.atan2(camera.position.z - ev.z, camera.position.x - ev.x);
              if (replayOverlay) replayOverlay.classList.remove('hidden');
            }
          }
        }
      }

      if (cars.length > 1) {
        resolveCarCollisions(cars, track);
        for (const c of cars) {
          for (const bev of c.bumpEvents) {
            const f = track.sample(c.s);
            effects.emitSparks(bev.x, bev.y, bev.z, f, 1, bev.intensity * 0.75);
            c.damage = Math.min(1, (c.damage || 0) + bev.intensity * 0.22);
            const meshIdx = cars.indexOf(c);
            if (meshIdx >= 0) carMeshes[meshIdx]?.applyDamage?.(c.damage);
            if (c.isPlayer) {
              audio.playCarBump(bev.intensity);
              shakeAmp = Math.max(shakeAmp, 0.24 + bev.intensity * 0.6);
              if (raceState === 'racing' && bev.intensity >= 0.38 && crashCooldown <= 0 && crashHistory.length >= 8) {
                crashReplayActive = true;
                crashReplayElapsed = 0;
                crashReplayStartIdx = Math.max(0, crashHistory.length - 36);
                crashMidX = bev.x;
                crashMidY = bev.y;
                crashMidZ = bev.z;
                crashAngleOffset = Math.atan2(camera.position.z - bev.z, camera.position.x - bev.x);
                if (replayOverlay) replayOverlay.classList.remove('hidden');
              }
            }
          }
        }
      }
    }
    accumulator -= FIXED_DT;
  }

  // Record rolling snapshot ring buffer for slow-mo crash replays
  if (raceState === 'racing' && cars.length > 1) {
    crashHistory.push({
      t: crashSimTime,
      cars: cars.map((c) => ({
        s: c.s,
        d: c.d,
        heading: c.heading,
        steerAngle: c.steerAngle,
        wheelSpin: c.wheelSpin,
        yawRate: c.yawRate,
        speed: c.speed,
        boosting: c.boosting,
        drifting: c.drifting,
      })),
    });
    if (crashHistory.length > CRASH_BUFFER_MAX) crashHistory.shift();
  }

  // Record & replay ghost car in Time Trial mode
  if (selectedMode === 'timetrial' && raceState === 'racing') {
    ghostRecordAccum += frameDt;
    if (ghostRecordAccum >= GHOST_SAMPLE_DT) {
      ghostRecordAccum -= GHOST_SAMPLE_DT;
      if (ghostRecording.length < 18000) {
        ghostRecording.push(
          Number(playerCar.s.toFixed(2)),
          Number(playerCar.d.toFixed(2)),
          Number(playerCar.heading.toFixed(3))
        );
      }
    }
    const savedGhost = save.ghosts[track.id];
    if (ghostMesh && savedGhost && savedGhost.samples.length >= 6) {
      ghostPlaybackTime += frameDt;
      const idx = Math.floor(ghostPlaybackTime / GHOST_SAMPLE_DT);
      const base = idx * 3;
      if (base + 2 < savedGhost.samples.length) {
        ghostMesh.root.visible = true;
        applyCarPose(
          ghostMesh,
          savedGhost.samples[base],
          savedGhost.samples[base + 1],
          savedGhost.samples[base + 2]
        );
      } else {
        ghostMesh.root.visible = false;
      }
    }
  }

  updateAllCarTransforms();
  for (let i = 0; i < cars.length; i++) carMeshes[i].updateVisuals(cars[i], now * 0.001);

  const pRoot = carMeshes[cars.indexOf(playerCar)].root;
  // Exact CarConcept rear wheel contact positions (rearZ = 1.37, half-track = 1.02)
  const rearPos = pRoot.position.clone().addScaledVector(_carForward, -1.37).addScaledVector(_carUp, 0.04);
  const leftW = rearPos.clone().addScaledVector(_carRight, -1.02);
  const rightW = rearPos.clone().addScaledVector(_carRight, 1.02);

  if (playerCar.surface !== 'dirt' && playerCar.driftIntensity > 0.28 && Math.abs(playerCar.speed) > 14) {
    if (lastSkidL && lastSkidR && lastSkidL.distanceTo(leftW) < 4.5) {
      effects.emitSkidSegment(lastSkidL, leftW, _carRight, _carUp, 0.36);
      effects.emitSkidSegment(lastSkidR, rightW, _carRight, _carUp, 0.36);
    }
    lastSkidL = leftW.clone();
    lastSkidR = rightW.clone();
  } else {
    lastSkidL = null;
    lastSkidR = null;
  }

  smokeTimer += frameDt;
  if (smokeTimer > 0.032) {
    smokeTimer = 0;
    const isDirt = playerCar.surface === 'dirt' && Math.abs(playerCar.speed) > 8;
    const isDriftSmoke = playerCar.surface !== 'dirt' && playerCar.driftIntensity > 0.3 && Math.abs(playerCar.speed) > 15;
    if (isDirt || isDriftSmoke) {
      effects.emitSmoke(leftW.x, leftW.y, leftW.z, isDirt);
      effects.emitSmoke(rightW.x, rightW.y, rightW.z, isDirt);
    }
    if ((playerCar.damage || 0) > 0.45 && Math.random() < (playerCar.damage - 0.3) * 0.9) {
      // Exact CarConcept front hood position
      const hoodPos = pRoot.position.clone().addScaledVector(_carForward, 1.68).addScaledVector(_carUp, 0.52);
      effects.emitSmoke(hoodPos.x, hoodPos.y, hoodPos.z, false);
    }
  }

  world.updateWorld(now * 0.001, camera.position);
  effects.update(frameDt);
  audio.update(playerCar, raceState === 'racing');
  const speedRatio = updateCamera(frameDt, now * 0.001);
  updateHUD();
  drawMinimap();

  updatePlayerReflections(carMeshes[cars.indexOf(playerCar)]);
  if (world?.roadMesh && playerCar) {
    const rs = track.sample(playerCar.s);
    _reflPoint.set(rs.x, rs.y, rs.z);
    _reflNormal.set(rs.ux, rs.uy, rs.uz);
    roadReflector.update(
      scene,
      camera,
      world.roadMesh,
      _reflPoint,
      _reflNormal,
      save.settings.graphics !== 'low' && !isMobileLite
    );
  }
  const pMesh = playerCar ? carMeshes[cars.indexOf(playerCar)] : null;
  postfx.render(speedRatio, playerCar.boosting, pMesh ? pMesh.root : null);
}

requestAnimationFrame(animate);
