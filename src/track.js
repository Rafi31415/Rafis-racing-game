// Pure mathematical definition of the closed ~2 km circuit.
// No Three.js or DOM imports.

const RAW_CONTROL_POINTS = [
  // Start/finish straight heading -Z (north)
  [0, 0, 180],
  [0, 0, 40],
  [0, 2, -110],
  // Turn 1: sweeping right-hander climbing onto the east ridge
  [35, 8, -245],
  [145, 18, -320],
  [280, 26, -290],
  // Flowing hilltop S-curve
  [370, 22, -190],
  [355, 14, -55],
  [275, 10, 45],
  // High-speed banked bowl plunging downhill
  [310, 2, 185],
  [410, -4, 315],
  [360, -8, 435],
  [220, -6, 470],
  // Backstretch chicane rising slightly back toward start straight
  [90, -2, 415],
  [15, 4, 355],
  [-85, 6, 360],
  // Final wide banked sweeper back onto main straight
  [-155, 3, 290],
  [-105, 0, 215],
];

const TARGET_LENGTH_METERS = 2000;
const DENSE_SAMPLES = 1600;
const LUT_SAMPLES = 1000;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function evalClosedSpline(points, u) {
  const n = points.length;
  const wrapped = ((u % 1) + 1) % 1;
  const f = wrapped * n;
  const i = Math.floor(f);
  const t = f - i;

  const p0 = points[(i - 1 + n) % n];
  const p1 = points[i % n];
  const p2 = points[(i + 1) % n];
  const p3 = points[(i + 2) % n];

  return [
    catmullRom(p0[0], p1[0], p2[0], p3[0], t),
    catmullRom(p0[1], p1[1], p2[1], p3[1], t),
    catmullRom(p0[2], p1[2], p2[2], p3[2], t),
  ];
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function cross3(ax, ay, az, bx, by, bz) {
  return [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx,
  ];
}

function dot3(ax, ay, az, bx, by, bz) {
  return ax * bx + ay * by + az * bz;
}

function smoothCircular(values, radius) {
  const n = values.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let wSum = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = radius + 1 - Math.abs(k);
      sum += values[(i + k + n) % n] * w;
      wSum += w;
    }
    out[i] = sum / wSum;
  }
  return out;
}

export function createTrack(trackDef = null) {
  const controlPoints = trackDef?.controlPoints || RAW_CONTROL_POINTS;
  const targetLen = trackDef?.targetLength || TARGET_LENGTH_METERS;
  // 1. Measure raw spline length to rescale to target circuit length
  let rawLen = 0;
  let prev = evalClosedSpline(controlPoints, 0);
  for (let i = 1; i <= DENSE_SAMPLES; i++) {
    const p = evalClosedSpline(controlPoints, i / DENSE_SAMPLES);
    rawLen += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p;
  }
  const scale = targetLen / rawLen;
  const scaledPoints = controlPoints.map(([x, y, z]) => [
    x * scale,
    y * scale * 0.9,
    z * scale,
  ]);

  // 2. Build arc-length table on scaled spline
  const arcU = new Array(DENSE_SAMPLES + 1);
  const arcS = new Array(DENSE_SAMPLES + 1);
  arcU[0] = 0;
  arcS[0] = 0;
  prev = evalClosedSpline(scaledPoints, 0);
  for (let i = 1; i <= DENSE_SAMPLES; i++) {
    const u = i / DENSE_SAMPLES;
    const p = evalClosedSpline(scaledPoints, u);
    arcU[i] = u;
    arcS[i] = arcS[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p;
  }
  const totalLength = arcS[DENSE_SAMPLES];

  function uAtArcLength(s) {
    const target = ((s % totalLength) + totalLength) % totalLength;
    let lo = 0;
    let hi = DENSE_SAMPLES;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arcS[mid] <= target) lo = mid;
      else hi = mid;
    }
    const span = arcS[hi] - arcS[lo] || 1;
    const frac = (target - arcS[lo]) / span;
    return arcU[lo] + frac * (arcU[hi] - arcU[lo]);
  }

  // 3. Resample evenly by arc length
  const positions = new Array(LUT_SAMPLES);
  const ds = totalLength / LUT_SAMPLES;
  for (let i = 0; i < LUT_SAMPLES; i++) {
    const u = uAtArcLength(i * ds);
    positions[i] = evalClosedSpline(scaledPoints, u);
  }

  // 4. Compute tangents, flat right vectors, and signed horizontal curvature
  const tangents = new Array(LUT_SAMPLES);
  const flatRights = new Array(LUT_SAMPLES);
  const rawCurvature = new Array(LUT_SAMPLES);

  for (let i = 0; i < LUT_SAMPLES; i++) {
    const pPrev = positions[(i - 1 + LUT_SAMPLES) % LUT_SAMPLES];
    const pNext = positions[(i + 1) % LUT_SAMPLES];
    const t = normalize3(pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]);
    tangents[i] = t;
    const r = normalize3(-t[2], 0, t[0]);
    flatRights[i] = r;
  }

  for (let i = 0; i < LUT_SAMPLES; i++) {
    const tPrev = tangents[(i - 2 + LUT_SAMPLES) % LUT_SAMPLES];
    const tNext = tangents[(i + 2) % LUT_SAMPLES];
    const dtdx = (tNext[0] - tPrev[0]) / (4 * ds);
    const dtdy = (tNext[1] - tPrev[1]) / (4 * ds);
    const dtdz = (tNext[2] - tPrev[2]) / (4 * ds);
    // Positive curvature = turning RIGHT
    rawCurvature[i] = dot3(dtdx, dtdy, dtdz, flatRights[i][0], flatRights[i][1], flatRights[i][2]);
  }

  const curvatureSmooth = smoothCircular(rawCurvature, 8);

  // Derive banking angle from curvature so bends tilt smoothly inward
  const maxBankRad = (15 * Math.PI) / 180; // 15 deg max banking
  const rawBank = curvatureSmooth.map((k) => {
    const b = k * 24;
    return Math.max(-maxBankRad, Math.min(maxBankRad, b));
  });
  const bankSmooth = smoothCircular(rawBank, 14);

  // 5. Build final LUT samples with banked orthonormal frame (t, r, u)
  const samples = new Array(LUT_SAMPLES);
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < LUT_SAMPLES; i++) {
    const [x, y, z] = positions[i];
    const [tx, ty, tz] = tangents[i];
    const r0 = flatRights[i];
    const u0 = normalize3(...cross3(r0[0], r0[1], r0[2], tx, ty, tz));
    const bank = bankSmooth[i];
    const cosB = Math.cos(bank);
    const sinB = Math.sin(bank);

    // Positive bank tilts road's UP vector to the RIGHT (for right-hand bends)
    const rx = r0[0] * cosB - u0[0] * sinB;
    const ry = r0[1] * cosB - u0[1] * sinB;
    const rz = r0[2] * cosB - u0[2] * sinB;

    const ux = u0[0] * cosB + r0[0] * sinB;
    const uy = u0[1] * cosB + r0[1] * sinB;
    const uz = u0[2] * cosB + r0[2] * sinB;

    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);

    samples[i] = {
      s: i * ds,
      x,
      y,
      z,
      tx,
      ty,
      tz,
      rx,
      ry,
      rz,
      ux,
      uy,
      uz,
      bank,
      curvature: curvatureSmooth[i],
      grade: ty,
    };
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function sample(s) {
    const wrapped = ((s % totalLength) + totalLength) % totalLength;
    const f = wrapped / ds;
    const i0 = Math.floor(f) % LUT_SAMPLES;
    const i1 = (i0 + 1) % LUT_SAMPLES;
    const t = f - Math.floor(f);
    const a = samples[i0];
    const b = samples[i1];

    const tx = lerp(a.tx, b.tx, t);
    const ty = lerp(a.ty, b.ty, t);
    const tz = lerp(a.tz, b.tz, t);
    const tLen = Math.hypot(tx, ty, tz) || 1;

    const rx = lerp(a.rx, b.rx, t);
    const ry = lerp(a.ry, b.ry, t);
    const rz = lerp(a.rz, b.rz, t);
    const rLen = Math.hypot(rx, ry, rz) || 1;

    const ux = lerp(a.ux, b.ux, t);
    const uy = lerp(a.uy, b.uy, t);
    const uz = lerp(a.uz, b.uz, t);
    const uLen = Math.hypot(ux, uy, uz) || 1;

    return {
      s: wrapped,
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
      tx: tx / tLen,
      ty: ty / tLen,
      tz: tz / tLen,
      rx: rx / rLen,
      ry: ry / rLen,
      rz: rz / rLen,
      ux: ux / uLen,
      uy: uy / uLen,
      uz: uz / uLen,
      bank: lerp(a.bank, b.bank, t),
      curvature: lerp(a.curvature, b.curvature, t),
      grade: lerp(a.grade, b.grade, t),
    };
  }

  function trackToWorld(s, d, h = 0) {
    const p = sample(s);
    return {
      x: p.x + p.rx * d + p.ux * h,
      y: p.y + p.ry * d + p.uy * h,
      z: p.z + p.rz * d + p.uz * h,
      frame: p,
    };
  }

  return {
    id: trackDef?.id || 'coxs_bazar',
    name: trackDef?.name || "Cox's Bazar Island",
    theme: trackDef?.theme || 'island',
    laps: trackDef?.laps ?? 3,
    gripMultiplier: trackDef?.gripMultiplier ?? 1.0,
    rain: Boolean(trackDef?.rain),
    length: totalLength,
    roadHalfWidth: trackDef?.roadHalfWidth ?? 8.5,
    curbWidth: trackDef?.curbWidth ?? 1.0,
    wallOffset: trackDef?.wallOffset ?? 13.8,
    carHalfWidth: 1.05,
    samples,
    ds,
    sample,
    trackToWorld,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}
