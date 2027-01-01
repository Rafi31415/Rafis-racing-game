// Procedural Web Audio API sound synthesizer + synthwave racing music — zero external audio files.

export function createAudio() {
  let ctx = null;
  let sfxBus = null;
  let musicBus = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let screechFilter = null;
  let screechGain = null;
  let dirtFilter = null;
  let dirtGain = null;
  let windFilter = null;
  let windGain = null;
  let boostGain = null;
  let boostFilter = null;
  let noiseBuffer = null;
  let lastWallTime = 0;
  let lastBumpTime = 0;

  let sfxVol = 0.75;
  let musicVol = 0.45;
  let muted = false;
  let paused = false;

  // Procedural music sequencer state (128 BPM)
  const BPM = 128;
  const STEP_TIME = 60 / BPM / 4; // 16th note
  let musicTimer = null;
  let nextNoteTime = 0;
  let stepIndex = 0;

  // Driving minor synthwave progression: Am - F - C - G
  const BASS_ROOTS = [55.0, 43.65, 65.41, 49.0]; // A1, F1, C2, G1
  const ARP_CHORDS = [
    [220.0, 261.63, 329.63, 440.0],
    [174.61, 220.0, 261.63, 349.23],
    [196.0, 261.63, 329.63, 392.0],
    [196.0, 246.94, 293.66, 392.0],
  ];

  function applyVolumes() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const s = muted ? 0 : sfxVol * 0.34;
    const m = muted ? 0 : musicVol * (paused ? 0.12 : 0.24);
    sfxBus.gain.setTargetAtTime(s, now, 0.05);
    musicBus.gain.setTargetAtTime(m, now, 0.08);
  }

  function scheduleKick(time) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    g.gain.setValueAtTime(0.42, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    osc.connect(g);
    g.connect(musicBus);
    osc.start(time);
    osc.stop(time + 0.17);
  }

  function scheduleHat(time, accent) {
    if (!noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.09 : 0.045, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    src.connect(hp);
    hp.connect(g);
    g.connect(musicBus);
    src.start(time);
    src.stop(time + 0.05);
  }

  function scheduleBass(time, freq) {
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(520, time);
    flt.frequency.exponentialRampToValueAtTime(180, time + STEP_TIME * 0.9);
    g.gain.setValueAtTime(0.22, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + STEP_TIME * 0.95);
    osc.connect(flt);
    flt.connect(g);
    g.connect(musicBus);
    osc.start(time);
    osc.stop(time + STEP_TIME);
  }

  function scheduleArp(time, freq) {
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    flt.type = 'lowpass';
    flt.frequency.value = 2100;
    g.gain.setValueAtTime(0.085, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + STEP_TIME * 1.4);
    osc.connect(flt);
    flt.connect(g);
    g.connect(musicBus);
    osc.start(time);
    osc.stop(time + STEP_TIME * 1.45);
  }

  function musicScheduler() {
    if (!ctx || ctx.state !== 'running') return;
    while (nextNoteTime < ctx.currentTime + 0.14) {
      const bar = Math.floor(stepIndex / 16) % BASS_ROOTS.length;
      const stepInBar = stepIndex % 16;

      if (stepInBar % 4 === 0) scheduleKick(nextNoteTime);
      if (stepInBar % 2 === 1) scheduleHat(nextNoteTime, stepInBar % 4 === 2);

      // Driving off-beat 8th bass
      if (stepInBar % 2 === 0) {
        const oct = stepInBar === 14 ? 2 : 1;
        scheduleBass(nextNoteTime, BASS_ROOTS[bar] * oct);
      }

      // Shimmering arpeggio notes
      const chord = ARP_CHORDS[bar];
      const note = chord[stepInBar % chord.length] * (stepInBar >= 8 ? 2 : 1);
      if (stepInBar % 2 === 0 || stepInBar === 7 || stepInBar === 15) {
        scheduleArp(nextNoteTime, note);
      }

      nextNoteTime += STEP_TIME;
      stepIndex = (stepIndex + 1) % 64;
    }
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      applyVolumes();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    sfxBus.connect(ctx.destination);
    musicBus.connect(ctx.destination);
    applyVolumes();

    const len = ctx.sampleRate * 2;
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Engine synth (sawtooth + triangle harmonic)
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineFilter.Q.value = 3.2;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;

    engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc1.frequency.value = 55;

    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'triangle';
    engineOsc2.frequency.value = 110;

    engineOsc1.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(sfxBus);
    engineOsc1.start();
    engineOsc2.start();

    // Tyre screech
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuffer;
    screechSrc.loop = true;
    screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1450;
    screechFilter.Q.value = 6.0;
    screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(sfxBus);
    screechSrc.start();

    // Dirt / gravel rumble
    const dirtSrc = ctx.createBufferSource();
    dirtSrc.buffer = noiseBuffer;
    dirtSrc.loop = true;
    dirtFilter = ctx.createBiquadFilter();
    dirtFilter.type = 'lowpass';
    dirtFilter.frequency.value = 260;
    dirtGain = ctx.createGain();
    dirtGain.gain.value = 0;
    dirtSrc.connect(dirtFilter);
    dirtFilter.connect(dirtGain);
    dirtGain.connect(sfxBus);
    dirtSrc.start();

    // High-speed aerodynamic wind rush
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.75;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(sfxBus);
    windSrc.start();

    // Boost jet whoosh
    const boostSrc = ctx.createBufferSource();
    boostSrc.buffer = noiseBuffer;
    boostSrc.loop = true;
    boostFilter = ctx.createBiquadFilter();
    boostFilter.type = 'bandpass';
    boostFilter.frequency.value = 650;
    boostFilter.Q.value = 1.4;
    boostGain = ctx.createGain();
    boostGain.gain.value = 0;
    boostSrc.connect(boostFilter);
    boostFilter.connect(boostGain);
    boostGain.connect(sfxBus);
    boostSrc.start();

    // Start lookahead music scheduler
    nextNoteTime = ctx.currentTime + 0.08;
    if (!musicTimer) {
      musicTimer = setInterval(musicScheduler, 40);
    }
  }

  function update(car, active = true) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (!active || paused) {
      engineGain.gain.setTargetAtTime(0.0, now, 0.12);
      screechGain.gain.setTargetAtTime(0.0, now, 0.08);
      dirtGain.gain.setTargetAtTime(0.0, now, 0.08);
      windGain.gain.setTargetAtTime(0.0, now, 0.12);
      boostGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const kmh = Math.abs(car.speed) * 3.6;
    const gearSpan = 48;
    const gearFloat = kmh / gearSpan;
    const rpmFrac = Math.min(1, kmh < 2 ? 0.12 : (gearFloat % 1) * 0.72 + 0.28);
    const baseFreq = 46 + rpmFrac * 115 + (car.boosting ? 28 : 0);

    engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
    engineFilter.frequency.setTargetAtTime(320 + rpmFrac * 1200 + (car.boosting ? 700 : 0), now, 0.06);
    engineGain.gain.setTargetAtTime(0.09 + Math.min(0.18, kmh / 820), now, 0.06);

    const screechAmt =
      car.surface !== 'dirt' && car.driftIntensity > 0.28 && kmh > 45
        ? Math.min(0.22, (car.driftIntensity - 0.2) * 0.24)
        : 0;
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);
    screechFilter.frequency.setTargetAtTime(1250 + car.driftIntensity * 550, now, 0.05);

    const dirtAmt = car.surface === 'dirt' && kmh > 8 ? Math.min(0.28, kmh / 260) : 0;
    dirtGain.gain.setTargetAtTime(dirtAmt, now, 0.06);

    const windAmt = kmh > 35 ? Math.min(0.2, ((kmh - 35) / 280) * 0.22) : 0;
    windGain.gain.setTargetAtTime(windAmt, now, 0.09);
    windFilter.frequency.setTargetAtTime(280 + kmh * 3.8 + (car.boosting ? 280 : 0), now, 0.1);

    boostGain.gain.setTargetAtTime(car.boosting ? 0.28 : 0, now, 0.05);
    boostFilter.frequency.setTargetAtTime(car.boosting ? 800 + kmh * 2.5 : 500, now, 0.08);
  }

  function playWallHit(intensity = 0.6) {
    if (!ctx || ctx.state !== 'running' || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastWallTime < 0.09) return;
    lastWallTime = now;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340 + intensity * 420;
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(sfxBus);
    src.start(now);
    src.stop(now + 0.18);
  }

  function playCarBump(intensity = 0.6) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastBumpTime < 0.12) return;
    lastBumpTime = now;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.34 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(sfxBus);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  function playCountdownBeep(isGo = false) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = isGo ? 880 : 440;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.36 : 0.18));

    osc.connect(gain);
    gain.connect(sfxBus);
    osc.start(now);
    osc.stop(now + (isGo ? 0.38 : 0.2));
  }

  function setVolumes(sfx, music) {
    sfxVol = Math.max(0, Math.min(1, sfx));
    musicVol = Math.max(0, Math.min(1, music));
    applyVolumes();
  }

  function setMuted(m) {
    muted = Boolean(m);
    applyVolumes();
  }

  function setPaused(p) {
    paused = Boolean(p);
    applyVolumes();
  }

  return {
    init,
    update,
    playWallHit,
    playCarBump,
    playCountdownBeep,
    setVolumes,
    setMuted,
    setPaused,
  };
}
