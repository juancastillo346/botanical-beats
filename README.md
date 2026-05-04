# 🌿 Botanical Beats

**A generative music garden that runs entirely in the browser — no server, no build step, no dependencies beyond a script tag.**

Plant six species of sound-producing flora on an 8×6 grid. Press Play and a column sequencer sweeps left to right, triggering each plant's synthesizer. Enable Evolution and the garden starts running cellular automata rules every two cycles — plants age, mutate, spread to neighbors, and die. The composition you hear was never written. It emerges.

---

## Quickstart

```bash
open index.html   # macOS
# or just drag index.html into Chrome / Firefox
```

That's the entire setup. Everything runs in-browser using native WebAudio and Three.js loaded via import map.

---

## How It Works

The project has two layers that talk to each other:

| Layer | File | Responsibility |
|---|---|---|
| Game logic + audio | `app.js` | Sequencer, cellular automata, all synth engines |
| 3D scene | `garden3d.js` | Three.js rendering, plant meshes, particles, stick figure |

`app.js` calls into `garden3d.js` to update visuals; `garden3d.js` fires a callback on cell click to place a plant. No framework, no state library — just two ES modules and a clean public API.

---

## Plant Compendium

Each plant is a unique synthesizer. Row position sets pitch across a **C major pentatonic** spread (C4–A5) so any combination sounds musical.

| | Plant | Sound Engine | Character |
|---|---|---|---|
| 🔔 | **Bellflower** | FM synthesis — a carrier modulated by a second oscillator | Clustered bellflowers amplify each other's mutation, producing increasingly complex timbres |
| 🌿 | **Bass Root** | Sawtooth through a lowpass filter that opens with age | The low-end anchor; filter cutoff rises as the plant matures |
| 🌵 | **Cactus Drum** | White noise through a bandpass filter | Percussive transients; row position sets the center frequency |
| 🍄 | **Mushroom Drone** | Twin sine oscillators 0.8 Hz apart | Acoustic beating creates a tremolo without an LFO; calms neighboring plants |
| ⚡ | **Glitch Weed** | Staggered square/sawtooth bursts | Spreads mutation to neighbors; self-mutates until it either burns out or transforms |
| 💥 | **Boom Bulb** | 808-style sub-bass — sine swept from ~155 Hz to 34 Hz + sub-octave | Layered kick with a click transient; age stretches the decay so older plants hit harder |

---

## Growth Stages

Plants age each evolution cycle. Visual scale and sound intensity both track age.

| Stage | Age | Scale | Sound |
|---|---|---|---|
| Seedling | 0 – 3 | 28% | Quiet |
| Growing | 4 – 7 | 65% | Normal volume |
| Mature | 8 – 10 | Full size | Fuller tone, more modulation |
| Death | > 10 | — | Plant is removed; may sprout neighbors before going |

---

## Cellular Automata Rules

Evolution fires every 2 full left→right sweeps (when enabled). All cells update simultaneously from a snapshot of the previous state — classic CA semantics.

1. **Aging** — every living plant gains +1 age each evolution step
2. **Bellflower resonance** — a Bellflower with ≥ 2 Bellflower neighbors gains +0.05 mutation (cluster enrichment)
3. **Boom Bulb resonance** — a Boom Bulb adjacent to any Bass Root gains +0.03 mutation
4. **Glitch self-mutation** — Glitch Weed gains +0.02 mutation per cycle; at > 0.9 mutation there's a 15% chance it transforms into a random other type
5. **Sprouting** — an empty cell with ≥ 2 living neighbors has a 12% chance to sprout one of their types; 1 neighbor gives 4%
6. **Death** — age > 10 removes the plant

---

## Audio Architecture

All synthesis is real-time WebAudio with no pre-recorded samples.

- **FM Synthesis** (Bellflower) — modulator depth scales with age and mutation, producing increasingly inharmonic overtones
- **Subtractive** (Bass Root) — sawtooth rich in harmonics; lowpass cutoff opens with age
- **Noise + bandpass** (Cactus Drum) — shaped white noise gives pitched percussive transients
- **Additive beating** (Mushroom Drone) — two sines 0.8 Hz apart; no LFO, the beating is acoustic
- **Burst synthesis** (Glitch Weed) — multiple short oscillator instances fire in staggered sequence
- **Pitch-swept sine** (Boom Bulb) — `exponentialRampToValueAtTime` drops from ~155 Hz to 34 Hz; a sub-octave sine reinforces the low end

**Shared effects chain:** all voices route through a 250 ms delay (25% feedback) and a synthetic convolution reverb (white-noise impulse × exponential decay) for spatial glue.

---

## 3D Rendering Notes

The garden is a Three.js scene rendered at 60 FPS with a procedural stick-figure farmer who walks between newly planted cells.

- Each plant is a hand-authored `THREE.Group` of 20–50 meshes built from `TubeGeometry`, `LatheGeometry`, `SphereGeometry`, etc. — no external 3D assets
- 1,100 grass blades rendered in a single draw call via `InstancedMesh`
- Boom Bulb's allium head uses a Fibonacci sphere distribution (golden angle ≈ 137.5°) to place 38 floret instances uniformly across a sphere — a standard technique for near-uniform point distribution
- Trigger flashes are animated via `emissiveIntensity` rather than per-plant `PointLight`, keeping the light count constant regardless of garden density
- A 2D canvas overlay draws the real-time audio waveform on top of the WebGL canvas

---

## Controls

| Control | What it does |
|---|---|
| Click a plant in the palette | Select it for placement |
| Click a grid cell | Place / remove the selected plant |
| **Play / Pause** | Start or stop the column sequencer |
| **Tempo** slider | 40 – 200 BPM |
| **Evolution** checkbox | Enable cellular automata after every 2 sweeps |
| **Glitch Storm** | 5-second chaos burst — visual shake, extra plants, wilder sounds |
| **Randomize** | Fill the garden with a random 42%-density arrangement |
| **Clear** | Reset to empty grid |
| Drag canvas | Orbit the camera |
| Scroll | Zoom in / out |

---

## Blog

The [blog post](blog.html) covers the design decisions in depth: why the sequencer goes column by column instead of all at once, how the Boom Bulb's 808 kick was tuned, and why a pentatonic scale makes random gardens sound good.

---

## Stack

- [Three.js](https://threejs.org) r168 — 3D scene, procedural geometry
- [WebAudio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) — all synthesis, no samples
- Vanilla ES modules — no bundler, no framework
