// Simple data file for cars & paint options.
// To add a new car, just append another object to CARS below!

export const PAINT_OPTIONS = [
  { name: 'Sapphire', hex: 0x0a5ea8 },
  { name: 'Copper', hex: 0xd45d1e },
  { name: 'Emerald', hex: 0x0f8a5f },
  { name: 'Amethyst', hex: 0x6d28d9 },
  { name: 'Crimson', hex: 0x7f0d1b },
  { name: 'Glacier', hex: 0xe8edf5 },
  { name: 'Sunburst', hex: 0xe5a00d },
  { name: 'Obsidian', hex: 0x262e3d },
];

export const CARS = [
  {
    id: 'apex_gt',
    name: 'APEX GT',
    tagline: 'Balanced island racer',
    bodyStyle: 'apex',
    cost: 0,
    defaultPaint: 0x7f0d1b,
    stripeHex: 0xf8fafc,
    accentHex: 0xffd166,
    stats: {
      topSpeedKmh: 265,
      boostTopSpeedKmh: 320,
      accelMult: 1.0,
      gripMult: 1.0,
      boostMult: 1.0,
    },
    bars: { speed: 70, accel: 70, grip: 72, boost: 70 },
  },
  {
    id: 'harbor_v8',
    name: 'HARBOR V8',
    tagline: 'High top speed straight-line cruiser',
    bodyStyle: 'muscle',
    cost: 400,
    defaultPaint: 0xd45d1e,
    stripeHex: 0x1e242e,
    accentHex: 0xf4c452,
    stats: {
      topSpeedKmh: 274,
      boostTopSpeedKmh: 332,
      accelMult: 1.04,
      gripMult: 0.94,
      boostMult: 1.06,
    },
    bars: { speed: 84, accel: 76, grip: 62, boost: 78 },
  },
  {
    id: 'monsoon_rs',
    name: 'MONSOON RS',
    tagline: 'Built for wet hairpins & heavy grip',
    bodyStyle: 'rally',
    cost: 750,
    defaultPaint: 0x0f8a5f,
    stripeHex: 0xf1f5f9,
    accentHex: 0xf4c452,
    stats: {
      topSpeedKmh: 269,
      boostTopSpeedKmh: 326,
      accelMult: 1.06,
      gripMult: 1.15,
      boostMult: 1.05,
    },
    bars: { speed: 75, accel: 80, grip: 94, boost: 76 },
  },
  {
    id: 'typhoon_x',
    name: 'TYPHOON X',
    tagline: 'Hypercar launch & explosive boost',
    bodyStyle: 'proto',
    cost: 1200,
    defaultPaint: 0x6d28d9,
    stripeHex: 0xe2e8f0,
    accentHex: 0x38e8ff,
    stats: {
      topSpeedKmh: 282,
      boostTopSpeedKmh: 342,
      accelMult: 1.16,
      gripMult: 1.08,
      boostMult: 1.2,
    },
    bars: { speed: 95, accel: 94, grip: 85, boost: 96 },
  },
];

export function getCarById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}
