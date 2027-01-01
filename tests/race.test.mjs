import test from 'node:test';
import assert from 'node:assert/strict';

import { createTrack } from '../src/track.js';
import {
  createCarState,
  resetCarToGrid,
  stepCarPhysics,
  resolveCarCollisions,
  updateSlipstream,
} from '../src/physics.js';
import { RIVALS, DIFFICULTY_PROFILES, computeAIInput } from '../src/ai.js';
import { CARS } from '../src/data/cars.js';
import { TRACKS } from '../src/data/tracks.js';
import { createDefaultSave, loadSave, writeSave } from '../src/save.js';

const POINTS_BY_POS = [10, 8, 6, 4, 2, 1];
const DT = 1 / 60;
const MAX_RACE_SECONDS = 240;

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
}

function buildTestRoster(track, playerCar) {
  const roster = [
    createCarState(0, 0, {
      id: 'player',
      name: 'RAFI',
      isPlayer: true,
      colorHex: playerCar.defaultPaint,
      skillOffset: 0.03,
      stats: playerCar.stats,
    }),
    ...RIVALS.map((r) =>
      createCarState(0, 0, {
        id: r.id,
        name: r.name,
        isPlayer: false,
        colorHex: r.colorHex,
        skillOffset: r.skillOffset,
        stats: CARS[0].stats,
      })
    ),
  ];

  // Staggered 2x3 starting grid behind s=0
  roster.forEach((car, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    const startS = (track.length - (8 + row * 7.5)) % track.length;
    const startD = col === 0 ? -2.8 : 2.8;
    resetCarToGrid(car, startS, startD, track.length);
  });

  return roster;
}

function simulateFullRace(trackDef, difficultyKey = 'normal', playerCar = CARS[0]) {
  const track = createTrack(trackDef);
  const profile = DIFFICULTY_PROFILES[difficultyKey];
  const cars = buildTestRoster(track, playerCar);
  const maxD = track.wallOffset - (track.carHalfWidth ?? 1.05);

  const steps = Math.ceil(MAX_RACE_SECONDS / DT);
  for (let step = 0; step < steps; step++) {
    updateSlipstream(cars, track);

    for (const car of cars) {
      const input = computeAIInput(car, cars, track, profile);
      stepCarPhysics(car, track, input, DT);

      assert.ok(Number.isFinite(car.s), `Non-finite s on ${track.id} for ${car.id}`);
      assert.ok(Number.isFinite(car.d), `Non-finite d on ${track.id} for ${car.id}`);
      assert.ok(Number.isFinite(car.speed), `Non-finite speed on ${track.id} for ${car.id}`);
      assert.ok(
        Math.abs(car.d) <= maxD + 0.25,
        `Car ${car.id} escaped wall bounds on ${track.id}: d=${car.d}, maxD=${maxD}`
      );

      if (!car.finished && car.lap > track.laps) {
        car.finished = true;
        car.finishTime = car.totalTime;
      }
    }

    resolveCarCollisions(cars, track);

    if (cars.every((c) => c.finished)) break;
  }

  const standings = [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });

  return { track, standings };
}

test('all 4 tracks generate valid closed orthonormal geometry', () => {
  assert.equal(TRACKS.length, 4, 'Expected 4 tracks');
  for (const def of TRACKS) {
    const t = createTrack(def);
    assert.ok(t.length > 1000 && Number.isFinite(t.length), `${def.id} length invalid: ${t.length}`);
    assert.equal(t.laps, 3, `${def.id} expected 3 laps`);
    assert.equal(t.samples.length, 1000);

    // Check first sample frame is orthonormal
    const s0 = t.sample(0);
    const tLen = Math.hypot(s0.tx, s0.ty, s0.tz);
    const rLen = Math.hypot(s0.rx, s0.ry, s0.rz);
    const uLen = Math.hypot(s0.ux, s0.uy, s0.uz);
    assert.ok(Math.abs(tLen - 1) < 1e-4, `${def.id} tangent not unit length`);
    assert.ok(Math.abs(rLen - 1) < 1e-4, `${def.id} right not unit length`);
    assert.ok(Math.abs(uLen - 1) < 1e-4, `${def.id} up not unit length`);

    // Check closed loop wrap-around continuity
    const pStart = t.sample(0);
    const pWrap = t.sample(t.length);
    const gap = Math.hypot(pStart.x - pWrap.x, pStart.y - pWrap.y, pStart.z - pWrap.z);
    assert.ok(gap < 1e-3, `${def.id} loop not closed: gap=${gap}`);
  }
});

test('full 3-lap races complete cleanly on every track with valid laps and finish times', () => {
  for (const def of TRACKS) {
    const { track, standings } = simulateFullRace(def, 'normal', CARS[0]);

    assert.equal(standings.length, 6, `${def.id}: expected 6 cars`);
    for (const car of standings) {
      assert.equal(
        car.finished,
        true,
        `${def.id}: ${car.name} did not finish within ${MAX_RACE_SECONDS}s (lap ${car.lap}, s=${car.s.toFixed(1)})`
      );
      assert.ok(
        car.lapTimes.length >= track.laps,
        `${def.id}: ${car.name} recorded ${car.lapTimes.length} laps, expected >= ${track.laps}`
      );
      for (const lt of car.lapTimes) {
        assert.ok(lt > 12 && lt < 90, `${def.id}: ${car.name} lap time out of range: ${lt.toFixed(2)}s`);
      }
      const minLap = Math.min(...car.lapTimes);
      assert.ok(
        Math.abs(car.bestLap - minLap) < 1e-6,
        `${def.id}: ${car.name} bestLap (${car.bestLap}) != min lapTimes (${minLap})`
      );
    }

    // Finish times must be strictly non-decreasing across standings
    for (let i = 1; i < standings.length; i++) {
      assert.ok(
        standings[i].finishTime >= standings[i - 1].finishTime,
        `${def.id}: standings order invalid`
      );
    }
  }
});

test('championship points accumulate accurately across all 4 tracks', () => {
  const champPoints = {};
  const expectedPerRace = POINTS_BY_POS.reduce((a, b) => a + b, 0);
  assert.equal(expectedPerRace, 31);

  for (const def of TRACKS) {
    const { standings } = simulateFullRace(def, 'normal', CARS[0]);
    standings.forEach((car, idx) => {
      const pts = POINTS_BY_POS[idx] ?? 0;
      champPoints[car.id] = (champPoints[car.id] ?? 0) + pts;
    });
  }

  const totalPoints = Object.values(champPoints).reduce((a, b) => a + b, 0);
  assert.equal(totalPoints, expectedPerRace * TRACKS.length, 'Total championship points mismatch');
  assert.equal(Object.keys(champPoints).length, 6, 'Expected 6 drivers with championship points');

  const sorted = Object.entries(champPoints).sort((a, b) => b[1] - a[1]);
  assert.ok(sorted[0][1] >= sorted[1][1] && sorted[1][1] >= sorted[5][1]);
});

test('save system persists progress and safely recovers from corrupted data', () => {
  const mockLS = createMockLocalStorage();
  globalThis.localStorage = mockLS;

  // Fresh default save
  const def = createDefaultSave();
  assert.equal(def.unlockedCars.length, CARS.length, 'All cars should be unlocked by default');
  assert.equal(def.plateText, 'MARIGOLD');
  assert.equal(def.bridgeNightMode, false);

  // Save & reload full progress
  const modified = {
    ...def,
    coins: 1250,
    selectedCarId: CARS[2].id,
    paints: { [CARS[2].id]: 0x0a5ea8, bad_car: 0xffffff },
    plateText: 'rafi-gt-9999', // should trim & uppercase to 10 chars
    bridgeNightMode: true,
    selectedTrackId: 'sunset_bridge',
    difficulty: 'hard',
    bestLaps: {
      coxs_bazar: 33.42,
      sunset_bridge: 38.15,
      invalid_track: 12.0,
    },
    ghosts: {
      coxs_bazar: {
        lapTime: 33.42,
        samples: Array.from({ length: 32 }, (_, i) => i * 1.25),
      },
      sunset_bridge: {
        lapTime: 1.0, // invalid (< 5s), should be dropped
        samples: [1, 2, 3],
      },
    },
    championshipWins: 2,
    settings: {
      graphics: 'medium',
      autoRes: false,
      motionBlur: false,
      sfxVolume: 0.5,
      musicVolume: 0.25,
      touchControls: 'on',
    },
  };

  assert.equal(writeSave(modified), true);
  const loaded = loadSave();

  assert.equal(loaded.coins, 1250);
  assert.equal(loaded.selectedCarId, CARS[2].id);
  assert.equal(loaded.paints[CARS[2].id], 0x0a5ea8);
  assert.equal(loaded.paints.bad_car, undefined);
  assert.equal(loaded.plateText, 'RAFI-GT-99');
  assert.equal(loaded.bridgeNightMode, true);
  assert.equal(loaded.selectedTrackId, 'sunset_bridge');
  assert.equal(loaded.difficulty, 'hard');
  assert.equal(loaded.bestLaps.coxs_bazar, 33.42);
  assert.equal(loaded.bestLaps.sunset_bridge, 38.15);
  assert.equal(loaded.bestLaps.invalid_track, undefined);
  assert.ok(loaded.ghosts.coxs_bazar && loaded.ghosts.coxs_bazar.samples.length === 32);
  assert.equal(loaded.ghosts.sunset_bridge, undefined);
  assert.equal(loaded.championshipWins, 2);
  assert.equal(loaded.settings.graphics, 'medium');
  assert.equal(loaded.settings.touchControls, 'on');

  // Corrupted JSON fallback
  mockLS.setItem('rafis_racing_save_v1', '{broken json!!!');
  const recovered = loadSave();
  assert.equal(recovered.coins, 0);
  assert.equal(recovered.selectedTrackId, TRACKS[0].id);
  assert.equal(recovered.plateText, 'MARIGOLD');

  // Malformed types fallback
  mockLS.setItem(
    'rafis_racing_save_v1',
    JSON.stringify({ coins: -999, difficulty: 'impossible', selectedCarId: 'ufo', bestLaps: { coxs_bazar: -5 } })
  );
  const sanitized = loadSave();
  assert.equal(sanitized.coins, 0);
  assert.equal(sanitized.difficulty, 'normal');
  assert.equal(sanitized.selectedCarId, CARS[0].id);
  assert.equal(sanitized.bestLaps.coxs_bazar, undefined);
});
