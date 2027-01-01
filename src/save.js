// Bulletproof localStorage save system.
// Corrupted, truncated, or malformed saves safely fall back to clean defaults.

import { CARS } from './data/cars.js';
import { TRACKS } from './data/tracks.js';

const SAVE_KEY = 'rafis_racing_save_v1';
const VALID_CAR_IDS = new Set(CARS.map((c) => c.id));
const VALID_TRACK_IDS = new Set(TRACKS.map((t) => t.id));
const DEFAULT_CAR_ID = CARS[0].id;

export function createDefaultSave() {
  return {
    version: 1,
    coins: 0,
    unlockedCars: CARS.map((c) => c.id),
    selectedCarId: DEFAULT_CAR_ID,
    paints: {}, // { [carId]: number (hex color) }
    plateText: 'MARIGOLD',
    bridgeNightMode: false,
    selectedTrackId: TRACKS[0].id,
    difficulty: 'normal',
    bestLaps: {}, // { [trackId]: number (seconds) }
    ghosts: {}, // { [trackId]: { lapTime: number, samples: number[] } }
    championshipWins: 0,
    settings: {
      graphics:
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches ||
          navigator.maxTouchPoints > 0 ||
          Math.min(window.innerWidth, window.innerHeight) <= 760)
          ? 'low'
          : 'high', // Auto-selects lighter mode for phones
      autoRes: true,
      motionBlur: true,
      sfxVolume: 0.75,
      musicVolume: 0.45,
      touchControls: 'auto', // 'auto' | 'on' | 'off'
    },
  };
}

function isValidNumber(v, min = 0, max = 1e9) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

export function loadSave() {
  const def = createDefaultSave();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw || typeof raw !== 'string') return def;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return def;

    const coins = isValidNumber(parsed.coins, 0, 9999999) ? Math.floor(parsed.coins) : 0;

    const unlockedCars = Array.from(VALID_CAR_IDS);

    const selectedCarId =
      typeof parsed.selectedCarId === 'string' && unlockedCars.includes(parsed.selectedCarId)
        ? parsed.selectedCarId
        : DEFAULT_CAR_ID;

    const paints = {};
    if (parsed.paints && typeof parsed.paints === 'object' && !Array.isArray(parsed.paints)) {
      for (const [carId, hex] of Object.entries(parsed.paints)) {
        if (VALID_CAR_IDS.has(carId) && isValidNumber(hex, 0, 0xffffff)) {
          paints[carId] = Math.floor(hex);
        }
      }
    }

    const selectedTrackId =
      typeof parsed.selectedTrackId === 'string' && VALID_TRACK_IDS.has(parsed.selectedTrackId)
        ? parsed.selectedTrackId
        : TRACKS[0].id;

    const difficulty = ['easy', 'normal', 'hard'].includes(parsed.difficulty)
      ? parsed.difficulty
      : 'normal';

    const bestLaps = {};
    if (parsed.bestLaps && typeof parsed.bestLaps === 'object' && !Array.isArray(parsed.bestLaps)) {
      for (const [tid, t] of Object.entries(parsed.bestLaps)) {
        if (VALID_TRACK_IDS.has(tid) && isValidNumber(t, 5, 3600)) {
          bestLaps[tid] = t;
        }
      }
    }

    const ghosts = {};
    if (parsed.ghosts && typeof parsed.ghosts === 'object' && !Array.isArray(parsed.ghosts)) {
      for (const [tid, g] of Object.entries(parsed.ghosts)) {
        if (
          VALID_TRACK_IDS.has(tid) &&
          g &&
          typeof g === 'object' &&
          isValidNumber(g.lapTime, 5, 3600) &&
          Array.isArray(g.samples) &&
          g.samples.length >= 16 &&
          g.samples.length <= 24000 &&
          g.samples.every((n) => typeof n === 'number' && Number.isFinite(n))
        ) {
          ghosts[tid] = { lapTime: g.lapTime, samples: g.samples };
        }
      }
    }

    const championshipWins = isValidNumber(parsed.championshipWins, 0, 99999)
      ? Math.floor(parsed.championshipWins)
      : 0;

    const rawSettings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
    const settings = {
      graphics: ['low', 'medium', 'high'].includes(rawSettings.graphics)
        ? rawSettings.graphics
        : def.settings.graphics,
      autoRes: typeof rawSettings.autoRes === 'boolean' ? rawSettings.autoRes : def.settings.autoRes,
      motionBlur: typeof rawSettings.motionBlur === 'boolean' ? rawSettings.motionBlur : def.settings.motionBlur,
      sfxVolume: isValidNumber(rawSettings.sfxVolume, 0, 1)
        ? rawSettings.sfxVolume
        : def.settings.sfxVolume,
      musicVolume: isValidNumber(rawSettings.musicVolume, 0, 1)
        ? rawSettings.musicVolume
        : def.settings.musicVolume,
      touchControls: ['auto', 'on', 'off'].includes(rawSettings.touchControls)
        ? rawSettings.touchControls
        : def.settings.touchControls,
    };

    const plateText =
      typeof parsed.plateText === 'string' && parsed.plateText.trim().length > 0
        ? parsed.plateText.trim().toUpperCase().slice(0, 10)
        : def.plateText;

    const bridgeNightMode = typeof parsed.bridgeNightMode === 'boolean' ? parsed.bridgeNightMode : false;

    return {
      version: 1,
      coins,
      unlockedCars,
      selectedCarId,
      paints,
      plateText,
      bridgeNightMode,
      selectedTrackId,
      difficulty,
      bestLaps,
      ghosts,
      championshipWins,
      settings,
    };
  } catch {
    return def;
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}
