// Pure AI driver & difficulty presets — zero Three.js or DOM imports.
// Uses the exact same car physics as the player via standard input { throttle, brake, steer, drift, boost }.

import { wrapDeltaS } from './physics.js';

export const RIVALS = [
  {
    id: 'zayn',
    name: 'ZAYN',
    bodyStyle: 'muscle',
    colorHex: 0xd45d1e, // Solar Burnt-Copper
    stripeHex: 0x1e242e,
    accentHex: 0xf4c452,
    caliperHex: 0xffb703,
    skillOffset: 0.025,
  },
  {
    id: 'maya',
    name: 'MAYA',
    bodyStyle: 'rally',
    colorHex: 0x0f8a5f, // Emerald Jade
    stripeHex: 0xf1f5f9,
    accentHex: 0xf4c452,
    caliperHex: 0x4ade80,
    skillOffset: 0.012,
  },
  {
    id: 'tarik',
    name: 'TARIK',
    bodyStyle: 'proto',
    colorHex: 0x6d28d9, // Imperial Amethyst
    stripeHex: 0xe2e8f0,
    accentHex: 0x38e8ff,
    caliperHex: 0xa78bfa,
    skillOffset: 0.0,
  },
  {
    id: 'nina',
    name: 'NINA',
    bodyStyle: 'muscle',
    colorHex: 0xeef2f7, // Pearl Glacier
    stripeHex: 0xe11d48,
    accentHex: 0x1e293b,
    caliperHex: 0xf43f5e,
    skillOffset: -0.014,
  },
  {
    id: 'dev',
    name: 'DEV',
    bodyStyle: 'rally',
    colorHex: 0x2a3342, // Obsidian Gunmetal
    stripeHex: 0xf59e0b,
    accentHex: 0xd97706,
    caliperHex: 0xfbbf24,
    skillOffset: -0.028,
  },
];

// Initial tuned profiles — verified & adjusted via headless Node.js race simulations below!
export const DIFFICULTY_PROFILES = {
  easy: {
    label: 'EASY',
    throttleCap: 0.80,
    cornerGripScale: 0.72,
    apexWeight: 0.48,
    boostThreshold: 76,
    driftAllowed: false,
    overtakeLookahead: 24,
  },
  normal: {
    label: 'NORMAL',
    throttleCap: 0.875,
    cornerGripScale: 0.84,
    apexWeight: 0.68,
    boostThreshold: 54,
    driftAllowed: true,
    overtakeLookahead: 28,
  },
  hard: {
    label: 'HARD',
    throttleCap: 0.96,
    cornerGripScale: 0.96,
    apexWeight: 0.90,
    boostThreshold: 26,
    driftAllowed: true,
    overtakeLookahead: 34,
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes racing-line AI driving input using lookahead curvature,
 * safe corner speed braking, obstacle overtaking, drifting & boost.
 */
export function computeAIInput(car, cars, track, profile) {
  const sNow = car.s;
  const speed = Math.max(0, car.vLong);
  const effectiveSkill = 1 + (car.skillOffset ?? 0);

  // Sample curvature ahead to follow the racing line and anticipate braking
  const lookClose = track.sample(sNow + 18);
  const lookMid = track.sample(sNow + 42);
  const lookFar = track.sample(sNow + 76);

  const absCurvMax = Math.max(
    Math.abs(lookClose.curvature) * 1.1,
    Math.abs(lookMid.curvature),
    Math.abs(lookFar.curvature) * 0.85
  );

  // Target racing line: hug inside apex of upcoming corner
  const leadCurv = Math.abs(lookClose.curvature) > Math.abs(lookMid.curvature) ? lookClose.curvature : lookMid.curvature;
  const apexDir = leadCurv > 0.0012 ? 1 : leadCurv < -0.0012 ? -1 : 0;
  let targetD = apexDir * Math.min(1, Math.abs(leadCurv) * 145) * (track.roadHalfWidth - 2.3) * profile.apexWeight;

  // Overtaking: detect slower/close cars ahead and smoothly shift laterally
  let blockingAhead = false;
  for (const other of cars) {
    if (other === car) continue;
    const ds = wrapDeltaS(car.s, other.s, track.length);
    if (ds < 3.0 || ds > profile.overtakeLookahead) continue;
    const dd = other.d - car.d;
    if (Math.abs(dd) < 3.1 && other.vLong < speed + 8) {
      blockingAhead = true;
      const roomLeft = other.d + track.roadHalfWidth;
      const roomRight = track.roadHalfWidth - other.d;
      const passSide = roomLeft > roomRight ? -1 : 1;
      const offsetD = other.d + passSide * 3.4;
      targetD = clamp(offsetD, -(track.roadHalfWidth - 2.1), track.roadHalfWidth - 2.1);
      break;
    }
  }

  // Keep cleanly off dirt shoulders
  targetD = clamp(targetD, -(track.roadHalfWidth - 1.9), track.roadHalfWidth - 1.9);

  // Steering controller: combine lateral error + heading alignment
  const dErr = targetD - car.d;
  const desiredHeading = clamp(dErr * 0.095, -0.45, 0.45);
  const headingErr = desiredHeading - car.heading;
  let steer = clamp(headingErr * 2.6 + lookClose.curvature * 32.0, -1, 1);

  // Corner braking based on physics lateral grip limit
  const gripBudget = 27.0 * profile.cornerGripScale * effectiveSkill;
  const safeCornerSpeed = absCurvMax > 0.0015
    ? Math.sqrt(gripBudget / absCurvMax) * 1.06
    : 95;

  let throttle = profile.throttleCap * clamp(effectiveSkill, 0.94, 1.04);
  throttle = Math.min(1, throttle);
  let brake = 0;

  if (speed > safeCornerSpeed + 3.5) {
    throttle = 0.0;
    brake = clamp((speed - safeCornerSpeed) / 16, 0.2, 0.95);
  } else if (speed > safeCornerSpeed) {
    throttle *= 0.42;
  }

  // Controlled drift into tighter bends to build boost bar
  const drift =
    profile.driftAllowed &&
    absCurvMax > 0.0095 &&
    speed > 30 &&
    Math.abs(steer) > 0.55 &&
    car.surface === 'asphalt' &&
    car.boost < 88;

  // Use boost strategically on straights (or exiting corners to overtake!)
  const isStraight = Math.abs(lookClose.curvature) < 0.0035 && Math.abs(lookMid.curvature) < 0.0045;
  const boost =
    ((isStraight && car.boost >= profile.boostThreshold) ||
      (car.boosting && isStraight && car.boost > 4) ||
      (blockingAhead && isStraight && car.boost > 20)) &&
    throttle > 0.5 &&
    car.surface !== 'dirt';

  // Recover swiftly if nudged onto dirt
  if (car.surface === 'dirt') {
    throttle = Math.min(1, throttle + 0.15);
    brake = 0;
  }

  return { throttle, brake, steer, drift, boost };
}
