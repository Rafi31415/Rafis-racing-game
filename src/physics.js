// Pure arcade car physics in track coordinates (s, d).
// NO graphics / Three.js / DOM code allowed in this file.

export const PHYSICS_CONFIG = {
  // Speeds in m/s (1 m/s = 3.6 km/h)
  topSpeedNormal: 265 / 3.6, // ~73.61 m/s (265 km/h)
  topSpeedBoost: 320 / 3.6,  // ~88.89 m/s (320 km/h)
  topSpeedDirt: 118 / 3.6,   // ~32.78 m/s (118 km/h)
  maxReverseSpeed: 18,       // ~65 km/h

  // Longitudinal forces (m/s^2)
  accelBase: 21.5,
  accelBoostBonus: 19.5,
  accelSlipstreamBonus: 7.5,
  slipstreamTopSpeedBonus: 6.5, // ~+23 km/h tow while drafting close behind
  brakeDecel: 34.0,
  coastDrag: 5.5,
  dirtDrag: 9.8,
  gravitySlopeFactor: 8.5,

  // Lateral grip & steering
  maxSteerRate: 2.35,
  gripAsphalt: 33.0,
  gripCurb: 27.0,
  gripDirt: 12.5,
  driftGripFactor: 0.42,

  // Drift & boost bar (0..100)
  boostStart: 25,
  boostFillPerSec: 28.0,
  boostDrainPerSec: 26.0,
  boostMinToActivate: 2.0,

  // Wall collision
  wallSpeedLossFactor: 0.24,
  wallScrapeLossPerSec: 0.55,
  wallBounceRestitution: 0.32,

  // Car-to-car collision bounds (metres)
  carLength: 4.5,
  carWidth: 2.06,
};

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function wrapDeltaS(fromS, toS, length) {
  let ds = toS - fromS;
  if (ds > length * 0.5) ds -= length;
  if (ds < -length * 0.5) ds += length;
  return ds;
}

export function createCarState(s = 0, d = 0, meta = {}) {
  return {
    // Identity metadata (pure data)
    id: meta.id || 'player',
    name: meta.name || 'RAFI',
    isPlayer: Boolean(meta.isPlayer),
    colorHex: meta.colorHex ?? 0x0a5ea8,
    skillOffset: meta.skillOffset ?? 0,
    stats: meta.stats || null,

    // Primary track-relative position (s along track, d right of centre line)
    s,
    d,

    // Motion state
    speed: 0,
    vLong: 0,
    vLat: 0,
    heading: 0,
    yawRate: 0,
    steerAngle: 0,

    // Drift, boost & slipstream
    drifting: false,
    driftIntensity: 0,
    boost: PHYSICS_CONFIG.boostStart,
    boosting: false,
    slipstreaming: false,
    slipstreamStrength: 0,

    // Surface & FX
    surface: 'asphalt',
    wheelSpin: 0,
    wallContact: 0,

    // Timing & race progression
    lap: 1,
    lapTime: 0,
    lapTimes: [],
    bestLap: null,
    totalTime: 0,
    finished: false,
    finishTime: null,
    distanceTotal: s > 1000 ? 0 : 0, // progress relative to start line crossings
    progress: s > 1000 ? -((2000 - s)) : s, // monotonic race progress score
    maxProgressThisLap: 0,
    hasCrossedStart: s <= 5 || s < 1000,

    // Per-step transient event queues
    wallEvents: [],
    bumpEvents: [],
  };
}

export function resetCarToGrid(car, startS, startD, trackLength) {
  const fresh = createCarState(startS, startD, {
    id: car.id,
    name: car.name,
    isPlayer: car.isPlayer,
    colorHex: car.colorHex,
    skillOffset: car.skillOffset,
    stats: car.stats,
  });
  // Cars lined up just behind the start line (e.g. s = trackLength - 18) have slightly negative initial progress
  fresh.progress = startS > trackLength * 0.5 ? startS - trackLength : startS;
  fresh.hasCrossedStart = startS < trackLength * 0.5;
  fresh.distanceTotal = fresh.progress;
  fresh.maxProgressThisLap = fresh.hasCrossedStart ? startS : 0;
  Object.assign(car, fresh);
}

export function resetCarToStart(car) {
  const bestLap = car.bestLap;
  const fresh = createCarState(0, 0, {
    id: car.id,
    name: car.name,
    isPlayer: car.isPlayer,
    colorHex: car.colorHex,
    skillOffset: car.skillOffset,
  });
  fresh.bestLap = bestLap;
  Object.assign(car, fresh);
}

/**
 * Computes slipstream (drafting) strength for every car driving closely behind another.
 */
export function updateSlipstream(cars, track) {
  for (const car of cars) {
    car.slipstreaming = false;
    car.slipstreamStrength = 0;

    if (car.vLong < 24 || car.surface === 'dirt') continue;

    let best = 0;
    for (const other of cars) {
      if (other === car) continue;
      const ds = wrapDeltaS(car.s, other.s, track.length);
      if (ds < 4.4 || ds > 29.0) continue;
      const dd = Math.abs(other.d - car.d);
      if (dd > 2.3) continue;

      const distFactor = clamp(1 - (ds - 4.4) / 24.6, 0, 1);
      const alignFactor = clamp(1 - dd / 2.3, 0, 1);
      const strength = distFactor * alignFactor;
      if (strength > best) best = strength;
    }

    if (best > 0.14) {
      car.slipstreaming = true;
      car.slipstreamStrength = best;
    }
  }
}

/**
 * Pairwise car-to-car collision & bump resolution in track coordinates (s, d).
 */
export function resolveCarCollisions(cars, track) {
  const cfg = PHYSICS_CONFIG;
  const minLen = cfg.carLength;
  const minWid = cfg.carWidth;

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const ds = wrapDeltaS(a.s, b.s, track.length);
      const dd = b.d - a.d;

      const absDs = Math.abs(ds);
      const absDd = Math.abs(dd);
      if (absDs >= minLen || absDd >= minWid) continue;

      const overlapS = minLen - absDs;
      const overlapD = minWid - absDd;

      let nx = 0;
      let nd = 0;
      let pen = 0;

      if (overlapD < overlapS * 0.92) {
        // Side-by-side bump
        nd = dd >= 0 ? 1 : -1;
        pen = overlapD * 0.52;
        a.d -= nd * pen;
        b.d += nd * pen;

        const relVLat = b.vLat - a.vLat;
        if (relVLat * nd < 0) {
          const impulse = -relVLat * 0.62;
          a.vLat -= nd * impulse;
          b.vLat += nd * impulse;
        }
        // Gentle nudge keeps cars side-by-side clean without sticking
        const severity = clamp(Math.abs(relVLat) / 14 + 0.2, 0.2, 1.0);
        a.vLong *= 1 - 0.025 * severity;
        b.vLong *= 1 - 0.025 * severity;

        if (track.trackToWorld && Math.max(Math.abs(a.speed), Math.abs(b.speed)) > 5) {
          const midS = ((a.s + ds * 0.5) % track.length + track.length) % track.length;
          const midD = (a.d + b.d) * 0.5;
          const wp = track.trackToWorld(midS, midD, 0.68);
          const ev = { x: wp.x, y: wp.y, z: wp.z, intensity: severity };
          a.bumpEvents.push(ev);
          b.bumpEvents.push(ev);
        }
      } else {
        // Nose-to-tail shunt
        nx = ds >= 0 ? 1 : -1;
        pen = overlapS * 0.52;
        a.s = ((a.s - nx * pen) % track.length + track.length) % track.length;
        b.s = ((b.s + nx * pen) % track.length + track.length) % track.length;

        const relVLong = b.vLong - a.vLong;
        if (relVLong * nx < 0) {
          const impulse = -relVLong * 0.65;
          a.vLong -= nx * impulse;
          b.vLong += nx * impulse;
        }
        const severity = clamp(Math.abs(relVLong) / 18 + 0.22, 0.22, 1.0);
        if (track.trackToWorld && Math.max(Math.abs(a.speed), Math.abs(b.speed)) > 5) {
          const midS = ((a.s + ds * 0.5) % track.length + track.length) % track.length;
          const midD = (a.d + b.d) * 0.5;
          const wp = track.trackToWorld(midS, midD, 0.68);
          const ev = { x: wp.x, y: wp.y, z: wp.z, intensity: severity };
          a.bumpEvents.push(ev);
          b.bumpEvents.push(ev);
        }
      }

      // Re-clamp inside outer walls
      const maxD = track.wallOffset - (track.carHalfWidth ?? 1.05);
      a.d = clamp(a.d, -maxD, maxD);
      b.d = clamp(b.d, -maxD, maxD);
    }
  }
}

/**
 * Advance car physics by dt seconds (call with fixed small timestep, e.g. 1/120).
 */
export function stepCarPhysics(car, track, input, dt) {
  car.wallEvents.length = 0;
  const cfg = PHYSICS_CONFIG;

  const sample = track.sample(car.s);
  const absD = Math.abs(car.d);

  // 1. Determine surface
  if (absD <= track.roadHalfWidth - 0.1) {
    car.surface = 'asphalt';
  } else if (absD <= track.roadHalfWidth + track.curbWidth) {
    car.surface = 'curb';
  } else {
    car.surface = 'dirt';
  }

  const targetSteer = input.steer * 0.48;
  car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * 16);

  // 2. Boost logic
  const wantsBoost = Boolean(input.boost) && input.throttle >= 0 && car.speed > 5;
  if (car.boosting) {
    if (!wantsBoost || car.boost <= 0) {
      car.boosting = false;
    }
  } else if (wantsBoost && car.boost >= cfg.boostMinToActivate) {
    car.boosting = true;
  }

  if (car.boosting) {
    car.boost = Math.max(0, car.boost - cfg.boostDrainPerSec * dt);
    if (car.boost <= 0) car.boosting = false;
  }

  // 3. Target top speed (with slipstream tow!) & longitudinal acceleration
  const st = car.stats;
  const baseTop = st?.topSpeedKmh ? st.topSpeedKmh / 3.6 : cfg.topSpeedNormal;
  const boostTop = st?.boostTopSpeedKmh ? st.boostTopSpeedKmh / 3.6 : cfg.topSpeedBoost;
  const accelMult = st?.accelMult ?? 1.0;
  const gripMult = (st?.gripMult ?? 1.0) * (track.gripMultiplier ?? 1.0);
  const boostMult = st?.boostMult ?? 1.0;
  let topSpeed = car.boosting ? boostTop : baseTop;
  if (car.slipstreaming && car.surface !== 'dirt') {
    topSpeed += cfg.slipstreamTopSpeedBonus * car.slipstreamStrength;
  }
  if (car.surface === 'dirt') {
    topSpeed = car.boosting ? cfg.topSpeedDirt * 1.38 : cfg.topSpeedDirt;
  } else if (car.surface === 'curb' && !car.boosting) {
    topSpeed = cfg.topSpeedNormal * 0.96;
  }

  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);
  let vForward = car.vLong * cosH + car.vLat * sinH;
  let vRight = -car.vLong * sinH + car.vLat * cosH;

  const speedRatio = clamp(Math.abs(vForward) / topSpeed, 0, 1.4);
  if (input.throttle > 0) {
    const powerCurve = Math.max(0.18, 1 - Math.pow(Math.min(speedRatio, 1), 1.65));
    const boostBonus =
      car.boosting && vForward < topSpeed
        ? cfg.accelBoostBonus * Math.max(0.15, 1 - Math.pow(Math.min(speedRatio, 1), 3))
        : 0;
    const draftBonus =
      car.slipstreaming && vForward < topSpeed
        ? cfg.accelSlipstreamBonus * car.slipstreamStrength
        : 0;
    const accel = cfg.accelBase * accelMult * powerCurve + boostBonus * boostMult + draftBonus;
    vForward += input.throttle * accel * dt;
  }

  if (input.brake > 0) {
    if (vForward > 1.5) {
      vForward -= input.brake * cfg.brakeDecel * dt;
      if (vForward < 0) vForward = 0;
    } else {
      vForward -= input.brake * 16.0 * dt;
      if (vForward < -cfg.maxReverseSpeed) vForward = -cfg.maxReverseSpeed;
    }
  }

  const drag =
    car.surface === 'dirt'
      ? vForward > topSpeed
        ? cfg.dirtDrag * 2.2
        : cfg.dirtDrag * 0.25
      : input.throttle > 0.05
      ? cfg.coastDrag * 0.35
      : cfg.coastDrag;
  if (vForward > 0) {
    vForward = Math.max(0, vForward - drag * (0.25 + 0.75 * speedRatio) * dt);
  } else if (vForward < 0 && input.brake <= 0) {
    vForward = Math.min(0, vForward + drag * dt);
  }

  if (vForward > topSpeed) {
    const overspeedDrop = car.surface === 'dirt' ? 28 : car.boosting ? 24 : 11;
    vForward = Math.max(topSpeed, vForward - overspeedDrop * dt);
  }

  vForward -= sample.grade * cfg.gravitySlopeFactor * dt;

  // 4. Drift state & grip calculation
  const absSpeed = Math.abs(vForward);
  const canDrift = input.drift && absSpeed > 18 && car.surface !== 'dirt';
  const activeDrift = canDrift && (Math.abs(input.steer) > 0.08 || Math.abs(vRight) > 4.2);

  car.drifting = activeDrift;

  let maxLatAccel =
    car.surface === 'asphalt'
      ? cfg.gripAsphalt
      : car.surface === 'curb'
      ? cfg.gripCurb
      : cfg.gripDirt;

  const bankHelp = 1 + Math.min(0.18, Math.abs(sample.bank) * 0.9);
  maxLatAccel *= bankHelp * gripMult;

  const speedSteerFactor =
    absSpeed < 1.5
      ? 0
      : clamp(absSpeed / 10, 0.35, 1.0) * (1 - clamp((absSpeed - 48) / 110, 0, 0.18));
  const dirSign = vForward >= -0.2 ? 1 : -1;
  let targetYawRate = input.steer * cfg.maxSteerRate * speedSteerFactor * dirSign;

  if (activeDrift) {
    targetYawRate *= 1.38;
    maxLatAccel *= cfg.driftGripFactor;
  }

  if (absSpeed > 6 && !activeDrift) {
    const maxYawFromGrip = Math.max(0.72, (maxLatAccel * 1.75) / absSpeed);
    if (Math.abs(targetYawRate) > maxYawFromGrip) {
      targetYawRate = Math.sign(targetYawRate) * maxYawFromGrip;
    }
  }

  const yawResponse = activeDrift ? 9.5 : Math.abs(input.steer) < 0.05 ? 18.0 : 15.0;
  car.yawRate += (targetYawRate - car.yawRate) * Math.min(1, yawResponse * dt);

  const roadTurnRate = sample.curvature * car.vLong;
  car.heading = wrapAngle(car.heading + (car.yawRate - roadTurnRate) * dt);

  const lateralGripDamping = activeDrift ? 2.6 : car.surface === 'dirt' ? 4.4 : 10.5;
  const maxSlipDelta = maxLatAccel * dt;
  const desiredSlipCancel = -vRight * Math.min(1, lateralGripDamping * dt);
  vRight += clamp(desiredSlipCancel, -maxSlipDelta, maxSlipDelta);

  if (activeDrift && absSpeed > 15) {
    vForward *= 1 - 0.08 * dt;
  }

  const slipRatio = absSpeed > 8 ? clamp(Math.abs(vRight) / 14, 0, 1) : 0;
  const driftTarget = activeDrift ? clamp(0.35 + slipRatio * 0.85, 0, 1) : slipRatio * 0.65;
  car.driftIntensity += (driftTarget - car.driftIntensity) * Math.min(1, dt * 10);

  if (car.driftIntensity > 0.25 && absSpeed > 18 && !car.boosting) {
    car.boost = Math.min(100, car.boost + cfg.boostFillPerSec * car.driftIntensity * dt);
  }

  if (absSpeed > 10 && Math.abs(car.heading) > 0.95) {
    car.heading = Math.sign(car.heading) * 0.95;
    car.yawRate *= 0.7;
  }

  const newCosH = Math.cos(car.heading);
  const newSinH = Math.sin(car.heading);
  car.vLong = vForward * newCosH - vRight * newSinH;
  car.vLat = vForward * newSinH + vRight * newCosH;

  // 5. Integrate position directly in track coordinates (s, d)
  const arcScale = Math.max(0.45, 1 - car.d * sample.curvature);
  const dsStep = (car.vLong / arcScale) * dt;
  const prevS = car.s;
  car.s = ((car.s + dsStep) % track.length + track.length) % track.length;
  car.d += car.vLat * dt;

  // Track timing & lap progression
  car.distanceTotal += dsStep;
  car.totalTime += dt;
  car.lapTime += dt;

  if (!car.hasCrossedStart && prevS > track.length * 0.8 && car.s < track.length * 0.2) {
    // First crossing from staggered starting grid behind s=0 starts Lap 1 cleanly
    car.hasCrossedStart = true;
    car.maxProgressThisLap = car.s;
  } else if (car.hasCrossedStart) {
    // Only advance lap checkpoint progress smoothly forward so wrapping backward
    // across s=0 from a start-line bump can never grant a false full lap.
    const fwdGap = car.s - car.maxProgressThisLap;
    if (fwdGap > 0 && fwdGap < track.length * 0.35 && car.s < track.length * 0.95) {
      car.maxProgressThisLap = car.s;
    }
    if (prevS > track.length * 0.8 && car.s < track.length * 0.2 && car.maxProgressThisLap > track.length * 0.75) {
      car.lapTimes.push(car.lapTime);
      if (car.bestLap === null || car.lapTime < car.bestLap) {
        car.bestLap = car.lapTime;
      }
      car.lap += 1;
      car.lapTime = 0;
      car.maxProgressThisLap = 0;
    }
  }

  // Monotonic race progress for live position sorting
  if (!car.hasCrossedStart) {
    car.progress = car.s - track.length;
  } else {
    car.progress = (car.lap - 1) * track.length + car.s;
  }

  // 6. Wall collision
  const maxD = track.wallOffset - (track.carHalfWidth ?? 1.05);
  car.wallContact *= Math.max(0, 1 - dt * 10);

  if (Math.abs(car.d) > maxD) {
    const side = car.d > 0 ? 1 : -1;
    const impactSpeed = Math.abs(car.vLat);
    car.d = side * maxD;

    if (car.vLat * side > 0) {
      car.vLat = -car.vLat * cfg.wallBounceRestitution;
    }

    const severity = clamp(impactSpeed / 18, 0.15, 1.0);
    const speedLoss =
      impactSpeed > 2.2
        ? cfg.wallSpeedLossFactor * severity
        : cfg.wallScrapeLossPerSec * dt;
    car.vLong *= Math.max(0.42, 1 - speedLoss);

    car.heading *= 0.72;
    car.yawRate *= 0.5;
    car.wallContact = Math.max(car.wallContact, clamp(impactSpeed / 10 + 0.3, 0.3, 1.0));

    if (track.trackToWorld && car.speed > 5) {
      const contactPos = track.trackToWorld(car.s, side * (track.wallOffset - 0.15), 0.7);
      car.wallEvents.push({
        side,
        intensity: clamp(impactSpeed / 14 + 0.28, 0.28, 1.0),
        x: contactPos.x,
        y: contactPos.y,
        z: contactPos.z,
      });
    }
  }

  car.speed = Math.hypot(car.vLong, car.vLat) * (car.vLong >= -0.5 ? 1 : -1);
  car.wheelSpin += (car.speed / 0.36) * dt;
}
