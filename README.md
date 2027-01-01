# Rafis Racing

A 3D arcade racing game built with **Three.js** and **Vite**, featuring four themed circuits, live Day/Night mode across every track, dynamic lamppost lighting, custom number plates, ghost time trials, and a full Championship mode.

## Credits
3D car: "Car Concept" by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, licensed under CC BY 4.0.

---

## How to Run

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended)

### Development Server
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173`).

### Production Build & Preview
```bash
npm run build
npm run preview
```

### Automated Tests
Runs headless full 3-lap races on all 4 tracks and verifies track geometry, lap counting, finish ordering, championship points, and `localStorage` save/recovery:
```bash
npm test
```

### Double-Click Standalone HTML
If you want to share or play without running a server, double-click **`Rafis-Racing-Standalone.html`** in the project folder. All CSS, JavaScript, and the `CarConcept.glb` 3D car model are bundled inside that single file.

To rebuild the standalone HTML after editing source files:
```bash
npm run build
node scripts/build-single-html.mjs
```

---

## Controls

| Action | Keyboard | Touch (Phone / Tablet) |
| --- | --- | --- |
| Accelerate / Brake | `W` / `S` or `↑` / `↓` | Right-side **GAS** / **BRK** pedals |
| Steer Left / Right | `A` / `D` or `←` / `→` | Left-side steer buttons |
| Drift (charges boost) | `Space` | **DRIFT** button |
| Boost | `Shift` | **BOOST** button |
| Switch Camera | `C` | **CAM** HUD button |
| Restart Race | `R` | Pause menu → Restart |
| Pause / Resume | `P` or `Esc` | Pause HUD button |
| Toggle Day / Night | Click `☀ Day` / `🌙 Night` | Same (menu & in-game HUD) |
| Mute / Unmute Audio | Click `SFX` HUD button | Same |

---

## How the Code Is Organised

```text
D:\Rafis racing game\
├── index.html                  # App shell, Main Menu, Garage, Settings, Help & HUD markup
├── package.json                # Scripts: dev, build, preview, test
├── public/
│   └── models/
│       └── CarConcept.glb      # Khronos CarConcept 3D model (CC BY 4.0)
├── scripts/
│   └── build-single-html.mjs   # Bundles dist/ + CarConcept.glb into Rafis-Racing-Standalone.html
├── tests/
│   └── race.test.mjs           # Node.js automated tests (tracks, full races, points, saves)
└── src/
    ├── main.js                 # Game loop, UI screens, modes, camera, audio hooks & global Night Mode
    ├── style.css               # Responsive styling for desktop & mobile layouts
    ├── track.js                # Pure mathematical spline builder (orthonormal frames, banking, curvature)
    ├── physics.js              # Pure arcade physics in (s, d) track coords (drift, boost, slipstream, collisions)
    ├── ai.js                   # Rival definitions, difficulty profiles & racing-line AI driver
    ├── save.js                 # Bulletproof localStorage persistence with corruption fallback
    ├── carMesh.js              # GLTFLoader car builder, paint cloning, rear wing/jets, editable plate, damage
    ├── effects.js              # Exhaust boost flames, sparks, skid marks & tire/engine smoke
    ├── atmosphere.js           # Volumetric lamp light cones & dynamic PointLight pool
    ├── roadReflection.js       # Planar road mirror reflection shader
    ├── textures.js             # Procedural PBR canvas textures (asphalt, curbs, concrete, sky, city windows)
    ├── scenery.js              # Mountains, crowds, flags, boulders & harbour cranes
    ├── postfx.js               # Optional post-processing effects
    ├── audio.js                # Web Audio engine, drift, collision & boost synth
    ├── world.js                # Cox's Bazar Island world builder + theme router
    ├── worldThemes.js          # Harbour City Night & Monsoon Green Hills builders
    ├── bridgeTheme.js          # Golden Bay Bridge sunset/night cable-stayed bridge builder
    └── data/
        ├── cars.js             # Car specs, paint swatches & unlock metadata
        └── tracks.js           # Track definitions, lengths, grip, weather & spline control points
```

---

## How to Add a Car

Open `src/data/cars.js` and append a new object to the `CARS` array:

```js
{
  id: 'bengal_gt',              // Unique lowercase ID
  name: 'BENGAL GT',            // Display name in Garage & HUD
  tagline: 'Agile corner carver',
  bodyStyle: 'apex',
  cost: 0,                      // Informational cost (all cars unlock by default in save.js)
  defaultPaint: 0x0a5ea8,       // Hex color (0xRRGGBB)
  stripeHex: 0xf8fafc,
  accentHex: 0xffd166,
  stats: {
    topSpeedKmh: 276,
    boostTopSpeedKmh: 334,
    accelMult: 1.08,
    gripMult: 1.1,
    boostMult: 1.08,
  },
  bars: { speed: 82, accel: 82, grip: 88, boost: 80 }, // 0–100 UI stat bars
},
```

Run `npm test` and `npm run build` afterward—the new car automatically appears in the Garage and is validated by `save.js`.

---

## How to Add a Track

Open `src/data/tracks.js` and append a new object to the `TRACKS` array:

```js
{
  id: 'coastal_loop',           // Unique lowercase ID
  name: 'Coastal Loop',         // Display name on track cards & results
  subtitle: 'Fast seaside sweepers',
  theme: 'island',              // 'island' | 'harbour' | 'hills' | 'bridge'
  laps: 3,
  targetLength: 2100,           // Approx. circuit length in metres
  gripMultiplier: 1.0,          // 1.0 = dry grip, ~0.78 = wet/rain
  rain: false,
  roadHalfWidth: 8.8,           // Half road width in metres
  curbWidth: 1.0,
  wallOffset: 13.8,             // Distance from centerline to barrier
  controlPoints: [              // Closed 3D loop [x, y, z] points
    [0, 0, 200],
    [0, 0, 0],
    [120, 4, -180],
    [260, 0, -60],
    [240, 0, 180],
    [110, 0, 260],
  ],
},
```

1. To give the new track its own card color on the Main Menu, add an entry to `TRACK_CARD_COLORS` in `src/main.js`.
2. If you want a brand-new visual theme beyond `island`, `harbour`, `hills`, or `bridge`, add a builder function and route it inside `buildWorld()` in `src/world.js`.
3. Run `npm test` to verify closed-loop geometry, full 3-lap AI race completion, and championship scoring on your new track.
