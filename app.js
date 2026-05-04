/* ============================================================
   Botanical Beats — app.js
   Browser-based generative WebAudio garden sequencer
   ============================================================ */

import { Garden3D } from './garden3d.js';

// ── A. Constants & State ────────────────────────────────────

const COLS = 8;
const ROWS = 6;

// C major pentatonic — 10 notes across 2 octaves
const SCALE_FREQS = [261.63, 293.66, 329.63, 392.00, 440.00,
                     523.25, 587.33, 659.25, 783.99, 880.00];

const PLANT_TYPES = ['bellflower', 'bassroot', 'cactus', 'mushroom', 'glitchweed', 'boombulb'];

let garden = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));

const state = {
  playing: false,
  currentCol: 0,
  tempo: 90,
  evolutionEnabled: true,
  cycleCount: 0,
  glitchStorm: false,
};

let selectedPlant    = null;
let schedulerInterval = null;


// ── B. AudioEngine ──────────────────────────────────────────

const AudioEngine = (() => {
  let ctx           = null;
  let masterGain    = null;
  let analyser      = null;
  let delayNode     = null;
  let feedbackGain  = null;
  let reverbNode    = null;
  let effectsBus    = null;

  // Glitch Storm nodes (always in chain; passthrough when inactive)
  let stormFilter  = null;
  let filterTimer  = null;
  let thunderTimer = null;
  let chopTimer    = null;
  let stormActive  = false;

  function buildImpulse(c, duration, decay) {
    const sr  = c.sampleRate;
    const len = Math.floor(sr * duration);
    const buf = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();

    masterGain = ctx.createGain();
    masterGain.gain.value = 0.65;

    // Storm filter — allpass (transparent) until glitch storm activates
    stormFilter = ctx.createBiquadFilter();
    stormFilter.type = 'allpass';

    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;

    // Chain: masterGain → stormFilter → analyser → destination
    masterGain.connect(stormFilter);
    stormFilter.connect(analyser);
    analyser.connect(ctx.destination);

    delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = 0.25;
    feedbackGain = ctx.createGain();
    feedbackGain.gain.value = 0.22;
    delayNode.connect(feedbackGain);
    feedbackGain.connect(delayNode);

    reverbNode = ctx.createConvolver();
    reverbNode.buffer = buildImpulse(ctx, 2.2, 3.0);

    effectsBus = ctx.createGain();
    effectsBus.gain.value = 0.15;
    delayNode.connect(effectsBus);
    reverbNode.connect(effectsBus);
    effectsBus.connect(masterGain);
  }

  function connectToOutput(node) {
    node.connect(masterGain);
    node.connect(delayNode);
    node.connect(reverbNode);
  }

  function applyRandomFilter() {
    stormFilter.Q.value = 4 + Math.random() * 6;
    if (Math.random() < 0.5) {
      stormFilter.type = 'lowpass';
      stormFilter.frequency.setTargetAtTime(100 + Math.random() * 400, ctx.currentTime, 0.18);
    } else {
      stormFilter.type = 'highpass';
      stormFilter.frequency.setTargetAtTime(400 + Math.random() * 500, ctx.currentTime, 0.18);
    }
  }

  function scheduleFilterChange() {
    filterTimer = setTimeout(() => {
      if (!stormActive) return;
      applyRandomFilter();
      scheduleFilterChange();
    }, 1200 + Math.random() * 2400);
  }

  function playThunderCrack(now) {
    const crackLen = Math.floor(ctx.sampleRate * 0.12);
    const crackBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const crackArr = crackBuf.getChannelData(0);
    for (let i = 0; i < crackLen; i++) crackArr[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = crackBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3000 + Math.random() * 3000;
    bp.Q.value = 1.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(1.0, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(bp);
    bp.connect(env);
    env.connect(analyser);
    src.start(now);
    src.stop(now + 0.15);
  }

  function scheduleChop() {
    const interval = 150 + Math.random() * 350;
    chopTimer = setTimeout(() => {
      if (!stormActive) return;
      const now = ctx.currentTime;
      const chopDur = 0.06 + Math.random() * 0.06;
      masterGain.gain.setValueAtTime(0.05, now);
      masterGain.gain.linearRampToValueAtTime(0.65, now + chopDur);
      scheduleChop();
    }, interval);
  }

  function playThunder() {
    const now      = ctx.currentTime;
    const duration = 3.5 + Math.random() * 4;
    playThunderCrack(now);

    const noiseLen = Math.floor(ctx.sampleRate * duration);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseArr = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) noiseArr[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;

    const rumble = ctx.createBiquadFilter();
    rumble.type = 'lowpass';
    rumble.frequency.value = 400;

    const env = ctx.createGain();
    const peak = 0.75 + Math.random() * 0.25;
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(rumble);
    rumble.connect(env);
    // connect directly to analyser so the storm filter never cuts it
    env.connect(analyser);
    src.start(now);
    src.stop(now + duration + 0.1);
  }

  function scheduleThunder() {
    thunderTimer = setTimeout(() => {
      if (!stormActive) return;
      playThunder();
      scheduleThunder();
    }, 800 + Math.random() * 1700);
  }

  function startGlitch() {
    if (!ctx || stormActive) return;
    stormActive = true;
    applyRandomFilter();
    scheduleFilterChange();
    playThunder();
    scheduleThunder();
    scheduleChop();
  }

  function stopGlitch() {
    if (!ctx || !stormActive) return;
    stormActive = false;
    stormFilter.type = 'allpass';
    stormFilter.Q.value = 1;
    masterGain.gain.setValueAtTime(0.65, ctx.currentTime);
    clearTimeout(filterTimer);
    clearTimeout(thunderTimer);
    clearTimeout(chopTimer);
    filterTimer = thunderTimer = chopTimer = null;
  }

  return {
    init,
    connectToOutput,
    getCtx:      () => ctx,
    getAnalyser: () => analyser,
    startGlitch,
    stopGlitch,
  };
})();


// ── Helper: waveshaping curve ────────────────────────────────

function makeDistortionCurve(amount) {
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x  = (i * 2) / 256 - 1;
    curve[i] = (Math.PI + amount) * x / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

// ── Helper: row → frequency ─────────────────────────────────

function rowToFreq(row) {
  const idx = 9 - row;
  return SCALE_FREQS[Math.max(0, Math.min(9, idx))];
}


// ── C. Sound Functions ──────────────────────────────────────

// Bellflower — Bell Lead: FM marimba-bell in mid register
function playBellflower(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const freq    = rowToFreq(row) * 0.75;
  const now     = ctx.currentTime;
  const peakVol = Math.min(0.32 + age * 0.007, 0.50);
  const decay   = 1.6 + age * 0.05;

  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.value = freq;

  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = freq * 2.0;

  const modDepth = ctx.createGain();
  modDepth.gain.value = freq * (1.4 + mutationLevel * 2.0);
  mod.connect(modDepth);
  modDepth.connect(carrier.frequency);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(peakVol, now + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, now + decay);
  carrier.connect(env);
  AudioEngine.connectToOutput(env);

  // Inharmonic bright partial (2.756×)
  const p2 = ctx.createOscillator();
  p2.type = 'sine';
  p2.frequency.value = freq * 2.756;
  const env2 = ctx.createGain();
  env2.gain.setValueAtTime(0.0001, now);
  env2.gain.linearRampToValueAtTime(peakVol * 0.28, now + 0.004);
  env2.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.45);
  p2.connect(env2);
  AudioEngine.connectToOutput(env2);

  const stopAt = now + decay + 0.1;
  [carrier, mod, p2].forEach(o => { o.start(now); o.stop(stopAt); });
}

// Bass Root — Synth Bass: resonant sawtooth with filter sweep
function playBassRoot(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const freq = rowToFreq(row) * 0.5;
  const now  = ctx.currentTime;

  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.value = freq;

  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = freq;
  osc2.detune.value = 8;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(350 + age * 28, now);
  filter.frequency.exponentialRampToValueAtTime(1400 + age * 55, now + 0.055);
  filter.frequency.exponentialRampToValueAtTime(400, now + 0.48);
  filter.Q.value = 4.5;

  const envGain = ctx.createGain();
  const peakVol = Math.min(0.44 + age * 0.012, 0.60);
  envGain.gain.setValueAtTime(0.0001, now);
  envGain.gain.linearRampToValueAtTime(peakVol, now + 0.007);
  envGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55 + age * 0.01);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(envGain);
  AudioEngine.connectToOutput(envGain);

  const dur = 0.65 + age * 0.01;
  osc1.start(now); osc1.stop(now + dur);
  osc2.start(now); osc2.stop(now + dur);
}

// Cactus Drum — Kick: deep pitch-sweep kick with sub rumble
function playCactusDrum(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const now  = ctx.currentTime;

  const pitchStart = 220 + age * 5;
  const pitchEnd   = 38  + age * 1.2;
  const kickDecay  = 0.32 + age * 0.005;

  const kickOsc = ctx.createOscillator();
  kickOsc.type = 'sine';
  kickOsc.frequency.setValueAtTime(pitchStart, now);
  kickOsc.frequency.exponentialRampToValueAtTime(pitchEnd, now + 0.055);

  const shaper = ctx.createWaveShaper();
  shaper.curve      = makeDistortionCurve(28);
  shaper.oversample = '2x';

  const kickGain = ctx.createGain();
  kickGain.gain.setValueAtTime(0.0001, now);
  kickGain.gain.linearRampToValueAtTime(0.80, now + 0.002);
  kickGain.gain.exponentialRampToValueAtTime(0.0001, now + kickDecay);

  kickOsc.connect(shaper);
  shaper.connect(kickGain);
  AudioEngine.connectToOutput(kickGain);
  kickOsc.start(now);
  kickOsc.stop(now + kickDecay + 0.05);

  // Click transient
  const clickLen = Math.floor(ctx.sampleRate * 0.006);
  const clickBuf = ctx.createBuffer(1, clickLen, ctx.sampleRate);
  const clickArr = clickBuf.getChannelData(0);
  for (let i = 0; i < clickLen; i++) clickArr[i] = Math.random() * 2 - 1;

  const clickSrc  = ctx.createBufferSource();
  clickSrc.buffer = clickBuf;

  const clickFilt = ctx.createBiquadFilter();
  clickFilt.type = 'highpass';
  clickFilt.frequency.value = 700;

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.65, now);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.007);

  clickSrc.connect(clickFilt);
  clickFilt.connect(clickGain);
  AudioEngine.connectToOutput(clickGain);
  clickSrc.start(now);
  clickSrc.stop(now + 0.01);
}

// Mushroom — Snare: noise burst with tonal body
function playMushroomDrone(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const now  = ctx.currentTime;
  const snap = 0.13 + age * 0.003 + mutationLevel * 0.04;

  // Noise body
  const noiseLen = Math.floor(ctx.sampleRate * (snap + 0.04));
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const noiseArr = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) noiseArr[i] = Math.random() * 2 - 1;

  const noiseSrc  = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 1600 - age * 20;

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.60, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + snap);

  noiseSrc.connect(hpf);
  hpf.connect(noiseGain);
  AudioEngine.connectToOutput(noiseGain);
  noiseSrc.start(now);

  // Tonal snap — quick pitch drop
  const snapOsc = ctx.createOscillator();
  snapOsc.type = 'triangle';
  snapOsc.frequency.setValueAtTime(210, now);
  snapOsc.frequency.exponentialRampToValueAtTime(85, now + 0.045);

  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(0.52, now);
  snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

  snapOsc.connect(snapGain);
  AudioEngine.connectToOutput(snapGain);
  snapOsc.start(now); snapOsc.stop(now + 0.08);
}

// Glitchweed — Hi-Hat: metallic noise burst (closed or open by mutation)
function playGuitarString(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const now    = ctx.currentTime;
  const isOpen = mutationLevel > 0.5;
  const decay  = isOpen
    ? 0.30 + age * 0.005
    : 0.055 + age * 0.001;

  const noiseLen = Math.floor(ctx.sampleRate * (decay + 0.02));
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const noiseArr = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) noiseArr[i] = Math.random() * 2 - 1;

  const noiseSrc  = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  // Stack of filters for metallic shimmer
  const bpf = ctx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.frequency.value = 7000 + row * 180;
  bpf.Q.value = 1.4;

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 5500;

  const hatGain = ctx.createGain();
  const vol = 0.40 + mutationLevel * 0.15;
  hatGain.gain.setValueAtTime(vol, now);
  hatGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

  noiseSrc.connect(bpf);
  bpf.connect(hpf);
  hpf.connect(hatGain);
  AudioEngine.connectToOutput(hatGain);
  noiseSrc.start(now);
}

// Boom Bulb — 808 Sub: deep sine sweep with sub octave
function playBoomBulb(row, age, mutationLevel) {
  const ctx  = AudioEngine.getCtx();
  if (!ctx) return;
  const now  = ctx.currentTime;

  const startFreq = 155 + age * 4;
  const endFreq   = 34;
  const boomDecay = 1.2 + age * 0.04 + mutationLevel * 0.28;

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.12);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(0.92, now + 0.003);
  env.gain.exponentialRampToValueAtTime(0.0001, now + boomDecay);

  osc.connect(env);
  AudioEngine.connectToOutput(env);
  osc.start(now);
  osc.stop(now + boomDecay + 0.1);

  // Sub-octave reinforcement
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(startFreq * 0.5, now);
  sub.frequency.exponentialRampToValueAtTime(endFreq * 0.5, now + 0.16);

  const subEnv = ctx.createGain();
  subEnv.gain.setValueAtTime(0.0001, now);
  subEnv.gain.linearRampToValueAtTime(0.52, now + 0.005);
  subEnv.gain.exponentialRampToValueAtTime(0.0001, now + boomDecay * 1.3);

  sub.connect(subEnv);
  AudioEngine.connectToOutput(subEnv);
  sub.start(now);
  sub.stop(now + boomDecay * 1.4);

  // Impact click
  const clickLen = Math.floor(ctx.sampleRate * 0.005);
  const clickBuf = ctx.createBuffer(1, clickLen, ctx.sampleRate);
  const cArr     = clickBuf.getChannelData(0);
  for (let i = 0; i < clickLen; i++) cArr[i] = Math.random() * 2 - 1;

  const clickSrc  = ctx.createBufferSource();
  clickSrc.buffer = clickBuf;

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.50, now);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.005);

  clickSrc.connect(clickGain);
  AudioEngine.connectToOutput(clickGain);
  clickSrc.start(now);
  clickSrc.stop(now + 0.007);
}


// ── D. Garden Rendering ─────────────────────────────────────

function initGrid() {
  const canvas = document.getElementById('garden-canvas');
  Garden3D.init(canvas);
  Garden3D.onCellClick((r, c) => onCellClick(r, c));
}

function renderGarden() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const plant = garden[r][c];
      if (plant) Garden3D.setCell(r, c, plant);
      else       Garden3D.clearCell(r, c);
    }
  }
}


// ── E. Sequencer ────────────────────────────────────────────

const PLAY_FN = {
  bellflower: playBellflower,
  bassroot:   playBassRoot,
  cactus:     playCactusDrum,
  mushroom:   playMushroomDrone,
  glitchweed: playGuitarString,
  boombulb:   playBoomBulb,
};

function stepDurationMs() {
  return 60000 / (state.tempo * 2);
}

function triggerColumn(col) {
  for (let r = 0; r < ROWS; r++) {
    const plant = garden[r][col];
    if (!plant) continue;
    PLAY_FN[plant.type]?.(r, plant.age, plant.mutationLevel);
    Garden3D.triggerCell(r, col);
  }
}

function advancePlayhead() {
  triggerColumn(state.currentCol);
  Garden3D.setPlayhead(state.currentCol);
  state.currentCol = (state.currentCol + 1) % COLS;

  if (state.currentCol === 0) {
    state.cycleCount++;
    document.getElementById('cycle-count').textContent = state.cycleCount;
    if (state.evolutionEnabled) evolveGarden();
  }
}

function startSequencer() {
  if (schedulerInterval) clearInterval(schedulerInterval);
  schedulerInterval = setInterval(advancePlayhead, stepDurationMs());
}

function stopSequencer() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}


// ── F. Cellular Automata ────────────────────────────────────

function getNeighbors(r, c) {
  const out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) out.push(garden[nr][nc]);
    }
  }
  return out;
}

function deepCopyGarden(g) {
  return g.map(row => row.map(cell => cell ? { ...cell } : null));
}

function evolveGarden() {
  const next = deepCopyGarden(garden);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell    = garden[r][c];
      const nbrs    = getNeighbors(r, c);
      const living  = nbrs.filter(n => n !== null);

      if (cell) {
        next[r][c].age++;

        // Bellflower resonance
        if (cell.type === 'bellflower' && living.filter(n => n.type === 'bellflower').length >= 2) {
          next[r][c].mutationLevel = Math.min(1, next[r][c].mutationLevel + 0.05);
        }
        // Boom Bulb: resonates with bassroot neighbors
        if (cell.type === 'boombulb' && living.some(n => n.type === 'bassroot')) {
          next[r][c].mutationLevel = Math.min(1, next[r][c].mutationLevel + 0.03);
        }

        const age = next[r][c].age;

        // Plants die after reaching the end of stage 3
        if (age > 10) { next[r][c] = null; continue; }

        // Guitar vine self-mutation
        if (cell.type === 'glitchweed') {
          next[r][c].mutationLevel = Math.min(1, next[r][c].mutationLevel + 0.02);
          if (next[r][c].mutationLevel > 0.9 && Math.random() < 0.15) {
            const others = PLANT_TYPES.filter(t => t !== 'glitchweed');
            next[r][c] = { type: others[Math.floor(Math.random() * others.length)], age: 0, mutationLevel: 0.2 };
          }
        }

      } else {
        // Sprouting — any 2+ living neighbors can seed an empty cell
        if (living.length >= 2 && Math.random() < 0.12) {
          const picked = living[Math.floor(Math.random() * living.length)];
          next[r][c] = { type: picked.type, age: 0, mutationLevel: 0 };
        } else if (living.length === 1 && Math.random() < 0.04) {
          next[r][c] = { type: living[0].type, age: 0, mutationLevel: 0 };
        }
      }
    }
  }

  garden = next;
  renderGarden();
}


// ── G. Randomize ────────────────────────────────────────────

function randomizeGarden() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (Math.random() < 0.42) {
        const type = PLANT_TYPES[Math.floor(Math.random() * PLANT_TYPES.length)];
        garden[r][c] = { type, age: 0, mutationLevel: 0 };
      } else {
        garden[r][c] = null;
      }
    }
  }
  state.cycleCount = 0;
  document.getElementById('cycle-count').textContent = '0';
  renderGarden();
}


// ── H. Event Listeners ──────────────────────────────────────

function onCellClick(r, c) {
  if (!selectedPlant) return;
  const existing = garden[r][c];
  if (existing && existing.type === selectedPlant) {
    garden[r][c] = null;
    Garden3D.clearCell(r, c);
  } else {
    const plant = { type: selectedPlant, age: 0, mutationLevel: 0 };
    garden[r][c] = plant;
    Garden3D.walkAndPlant(r, c, plant);
  }
}

function ensureAudio() {
  AudioEngine.init();
  const ctx = AudioEngine.getCtx();
  if (ctx && ctx.state === 'suspended') ctx.resume();
  Garden3D.connectAnalyser(AudioEngine.getAnalyser());
}

function initEventListeners() {
  const btnPlay = document.getElementById('btn-play');
  btnPlay.addEventListener('click', () => {
    ensureAudio();
    state.playing = !state.playing;
    if (state.playing) {
      btnPlay.textContent = '■ Stop';
      btnPlay.classList.add('playing');
      startSequencer();
    } else {
      btnPlay.textContent = '▶ Play';
      btnPlay.classList.remove('playing');
      stopSequencer();
    }
  });

  document.getElementById('btn-randomize').addEventListener('click', randomizeGarden);

  document.getElementById('btn-clear').addEventListener('click', () => {
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) garden[r][c] = null;
    state.cycleCount = 0;
    document.getElementById('cycle-count').textContent = '0';
    Garden3D.clearAll();
  });

  const tempoSlider  = document.getElementById('tempo-slider');
  const tempoDisplay = document.getElementById('tempo-display');
  tempoSlider.addEventListener('input', () => {
    state.tempo = parseInt(tempoSlider.value);
    tempoDisplay.textContent = `${state.tempo} BPM`;
    if (state.playing) startSequencer();
  });

  document.getElementById('evolution-toggle').addEventListener('change', e => {
    state.evolutionEnabled = e.target.checked;
  });

  document.getElementById('btn-glitch').addEventListener('click', () => {
    ensureAudio();
    state.glitchStorm = !state.glitchStorm;
    const btn = document.getElementById('btn-glitch');
    if (state.glitchStorm) {
      AudioEngine.startGlitch();
      btn.textContent = '⚡ Storm Active';
      btn.classList.add('active');
    } else {
      AudioEngine.stopGlitch();
      btn.textContent = '⚡ Glitch Storm';
      btn.classList.remove('active');
    }
  });

  document.querySelectorAll('.plant-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.type;
      if (selectedPlant === type) {
        selectedPlant = null;
        btn.classList.remove('selected');
      } else {
        selectedPlant = type;
        document.querySelectorAll('.plant-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
      }
    });
  });
}


// ── Init ────────────────────────────────────────────────────

function init() {
  initGrid();
  initEventListeners();
}

init();
