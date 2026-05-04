/* ============================================================
   Botanical Beats — garden3d.js
   Three.js 3D garden scene: plants, grass, playhead, particles, waveform
   ============================================================ */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ── Constants ────────────────────────────────────────────────

const COLS = 8;
const ROWS = 6;
const SPACING = 1.5;

// ── Plant Colors ─────────────────────────────────────────────

const COLORS = {
  bellflower: { base: 0xa78bfa, emissive: 0x6c47d4 },
  bassroot:   { base: 0x34d399, emissive: 0x1a7a4a },
  cactus:     { base: 0xfb923c, emissive: 0x8a3a00 },
  mushroom:   { base: 0x60a5fa, emissive: 0x1a4a90 },
  glitchweed: { base: 0x06d6f5, emissive: 0x024a60 }, // electric cyan
  boombulb:   { base: 0x9333ea, emissive: 0x3b0764 }, // deep purple
};

// ── Scene State ──────────────────────────────────────────────

let scene, camera, renderer, raycaster;
let hitBoxes = [];
let plantMeshes = {};
let playheadMesh = null;
let playheadTargetX = 0;
let burstPool = [];
let analyserNode = null;
let analyserData = null;
let cameraBasePos;
let cameraTarget;
let cellClickCallback = null;
let controls = null;          // OrbitControls
let mouseDownPos = { x: 0, y: 0 }; // for click-vs-drag detection
let hoverMesh = null;         // cell hover highlight

// ── Stick Figure State ───────────────────────────────────────
const SF_WALK_SPEED = 4.5;
let sf = null;

// 2D waveform overlay
let waveCanvas = null;
let waveCtx2d  = null;

// ── Grid Helpers ─────────────────────────────────────────────

function cellPos(r, c) {
  return new THREE.Vector3(
    (c - (COLS - 1) / 2) * SPACING,
    0,
    (r - (ROWS - 1) / 2) * SPACING
  );
}

// ── Geometry / Material Utilities ────────────────────────────

function makeMat(type, mutLevel) {
  return new THREE.MeshStandardMaterial({
    color:             COLORS[type].base,
    emissive:          COLORS[type].emissive,
    emissiveIntensity: 0.3 + mutLevel * 0.55,
    roughness: 0.5,
    metalness: 0.08,
  });
}

function disposeMeshGroup(group) {
  group.traverse(child => {
    if (!child.isMesh) return;
    child.geometry.dispose();
    if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
    else child.material.dispose();
  });
}

// ── Plant Mesh Factory ───────────────────────────────────────

function createPlantMesh(type, mutLevel) {
  const group = new THREE.Group();
  const mat   = makeMat(type, mutLevel);
  let mats  = [mat]; // primary materials to animate on trigger/mutation
  let rings = null;  // boombulb ring meshes for per-frame pulsing

  switch (type) {

    // ── Bellflower: graceful Campanula with pendant bells ──
    // Real bellflowers (Campanula) have pendant 5-lobed bells, lanceolate leaves,
    // graceful S-curved stems, and prominent stamens/pistil with gold anthers.
    case 'bellflower': {
      const stemMat = new THREE.MeshStandardMaterial({
        color: 0x4a8c3a, emissive: 0x1f4d1a, emissiveIntensity: 0.18, roughness: 0.82,
      });
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x3d8030, emissive: 0x1a3d10, emissiveIntensity: 0.15,
        roughness: 0.85, side: THREE.DoubleSide,
      });
      const stamenMat = new THREE.MeshStandardMaterial({
        color: 0xfde68a, emissive: 0xd97706, emissiveIntensity: 0.7, roughness: 0.35,
      });
      const sepalMat = new THREE.MeshStandardMaterial({
        color: 0x5a9a45, emissive: 0x1f4d1a, emissiveIntensity: 0.15, roughness: 0.8,
      });

      // Graceful S-curved stem
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.07, 0.22, 0),
        new THREE.Vector3(-0.05, 0.50, 0),
        new THREE.Vector3(0.04, 0.75, 0),
        new THREE.Vector3(-0.02, 1.00, 0),
      ]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 16, 0.026, 8, false), stemMat));

      // Lanceolate leaves — two pairs at different heights, alternate sides
      for (const [h, side] of [[0.24, 1], [0.24, -1], [0.56, 1], [0.56, -1]]) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 4), leafMat);
        leaf.scale.set(0.28, 0.065, 1.1);
        leaf.position.set(side * 0.20, h, 0);
        leaf.rotation.z = side * 0.28;
        group.add(leaf);
      }

      // Bell factory — each bell opens downward (pendant), profile narrow→wide top→bottom
      const makeBell = (scale, px, py, pz) => {
        const bg = new THREE.Group();

        // Campanula bell profile: y=0 at attachment, y=-0.46 at flared opening
        const bpts = [];
        for (let i = 0; i <= 20; i++) {
          const t = i / 20;
          const y = -t * 0.46;
          const rBase = 0.022 + Math.pow(t, 1.3) * 0.24;
          // Subtle outward flare near rim suggests 5-petal lobes
          const rFinal = t > 0.86 ? rBase + Math.sin((t - 0.86) / 0.14 * Math.PI) * 0.028 : rBase;
          bpts.push(new THREE.Vector2(rFinal, y));
        }
        bg.add(new THREE.Mesh(new THREE.LatheGeometry(bpts, 16), mat));

        // 5 stamens inside bell with anther bulbs
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const fil = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.004, 0.14, 4), stamenMat);
          fil.position.set(Math.cos(a) * 0.044, -0.20, Math.sin(a) * 0.044);
          bg.add(fil);
          const anther = new THREE.Mesh(new THREE.SphereGeometry(0.013, 5, 3), stamenMat);
          anther.position.set(Math.cos(a) * 0.044, -0.27, Math.sin(a) * 0.044);
          bg.add(anther);
        }
        // Pistil (slightly longer central one)
        const pistil = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.005, 0.18, 4), stamenMat);
        pistil.position.y = -0.18;
        bg.add(pistil);

        // 5 pointed sepals at attachment base
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + 0.3;
          const sepal = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.07, 4), sepalMat);
          sepal.position.set(Math.cos(a) * 0.033, 0.04, Math.sin(a) * 0.033);
          sepal.rotation.z =  Math.cos(a) * 0.44;
          sepal.rotation.x = -Math.sin(a) * 0.44;
          bg.add(sepal);
        }

        bg.scale.setScalar(scale);
        bg.position.set(px, py, pz);
        group.add(bg);
      };

      makeBell(1.00,  0.00, 1.10,  0.00); // primary bell
      makeBell(0.68, -0.16, 0.93,  0.06); // left side-bud
      makeBell(0.68,  0.15, 0.96, -0.05); // right side-bud
      break;
    }

    // ── Bass Root: deep-earth mangrove with buttress roots + waxy crown ──
    // Inspired by mangrove trees and ZZ plants — exposed aerial roots that arch
    // from the trunk to the ground, and large glossy tropical leaves.
    case 'bassroot': {
      const rootMat = new THREE.MeshStandardMaterial({
        color: 0x1e6638, emissive: 0x0a2e18, emissiveIntensity: 0.22, roughness: 0.90,
      });
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x28a855, emissive: 0x0d4422, emissiveIntensity: 0.22,
        roughness: 0.55, metalness: 0.08, side: THREE.DoubleSide,
      });
      const veinMat = new THREE.MeshStandardMaterial({
        color: 0x4fc870, emissive: 0x1a5528, emissiveIntensity: 0.2, roughness: 0.6,
      });
      mats = [leafMat];

      // 5 arching buttress/aerial roots from trunk base to ground
      const spread = 0.46 + mutLevel * 0.10;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.12;
        const rootCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * 0.10, 0.52, Math.sin(a) * 0.10),
          new THREE.Vector3(Math.cos(a) * spread * 0.55, 0.30, Math.sin(a) * spread * 0.55),
          new THREE.Vector3(Math.cos(a) * spread * 0.90, 0.07, Math.sin(a) * spread * 0.90),
          new THREE.Vector3(Math.cos(a) * spread,        0.01, Math.sin(a) * spread),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(rootCurve, 10, 0.040 - i * 0.003, 7, false), rootMat
        ));
        // Foot swell where root meets ground
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.062, 7, 5), rootMat);
        foot.scale.set(1, 0.5, 1);
        foot.position.set(Math.cos(a) * spread * 0.95, 0.03, Math.sin(a) * spread * 0.95);
        group.add(foot);
      }

      // Gnarled central trunk with node bulges
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.155, 0.68, 9), rootMat);
      trunk.position.y = 0.34;
      trunk.castShadow = true;
      group.add(trunk);
      for (let i = 0; i < 3; i++) {
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.088, 7, 5), rootMat);
        knot.scale.set(1.12, 0.60, 1.12);
        knot.position.y = 0.18 + i * 0.22;
        group.add(knot);
      }

      // 4 large waxy tropical leaves spreading from the crown
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.25;
        const droop = i % 2 === 0 ? 0.06 : 0.02;
        const len = 0.52 + (i % 3) * 0.06;

        // Leaf blade (flattened elongated sphere)
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.30, 9, 5), leafMat);
        leaf.scale.set(0.28, 0.055, 1.0);
        leaf.position.set(Math.cos(a) * len * 0.75, 0.78 + droop, Math.sin(a) * len * 0.75);
        leaf.rotation.y = a;
        leaf.rotation.z = Math.cos(a) * 0.18;
        leaf.castShadow = true;
        group.add(leaf);

        // Central midrib vein
        const veinCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * 0.10, 0.74, Math.sin(a) * 0.10),
          new THREE.Vector3(Math.cos(a) * len * 0.5, 0.80, Math.sin(a) * len * 0.5),
          new THREE.Vector3(Math.cos(a) * len, 0.78, Math.sin(a) * len),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(veinCurve, 5, 0.010, 4, false), veinMat
        ));
      }
      break;
    }

    // ── Cactus: iconic Saguaro with vertical ribs, spine clusters, crown flower ──
    // Saguaro (Carnegiea gigantea) — tall fluted columns with upswept arms,
    // dense areole spine clusters, and a waxy cream/yellow flower crown.
    case 'cactus': {
      const spineMat = new THREE.MeshStandardMaterial({
        color: 0xfff3aa, emissive: 0x7a5200, emissiveIntensity: 0.08, roughness: 0.50,
      });
      const flowerMat = new THREE.MeshStandardMaterial({
        color: 0xfffde7, emissive: 0xfbbf24, emissiveIntensity: 0.60, roughness: 0.38,
      });
      const pollenMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.75,
      });

      // Vertical rib helper — N thin tubes running the height of a column
      const addColumnRibs = (height, radius, baseY, ribN) => {
        for (let r = 0; r < ribN; r++) {
          const a = (r / ribN) * Math.PI * 2;
          const cx = Math.cos(a) * (radius + 0.026);
          const cz = Math.sin(a) * (radius + 0.026);
          const ribCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(cx, baseY,            cz),
            new THREE.Vector3(cx, baseY + height * 0.5, cz),
            new THREE.Vector3(cx, baseY + height,   cz),
          ]);
          group.add(new THREE.Mesh(
            new THREE.TubeGeometry(ribCurve, 6, 0.018, 4, false), mat
          ));
        }
      };

      // Spine cluster helper — 1 long central + 4 shorter radials per areole
      const addSpineCluster = (cx, cy, cz, outDir) => {
        const long = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.22, 4), spineMat);
        long.position.set(cx, cy, cz);
        long.rotation.z =  outDir.x * (Math.PI * 0.45);
        long.rotation.x = -outDir.z * (Math.PI * 0.45);
        group.add(long);
        for (let k = 0; k < 4; k++) {
          const ka = (k / 4) * Math.PI * 2;
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.14, 4), spineMat);
          const ox = outDir.x + Math.cos(ka) * 0.35;
          const oz = outDir.z + Math.sin(ka) * 0.35;
          sp.position.set(cx, cy, cz);
          sp.rotation.z =  ox * (Math.PI * 0.44);
          sp.rotation.x = -oz * (Math.PI * 0.44);
          group.add(sp);
        }
      };

      // Main column
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.152, 0.182, 1.10, 10), mat
      );
      col.position.y = 0.55;
      col.castShadow = true;
      group.add(col);
      addColumnRibs(1.10, 0.167, 0.0, 9);

      // 4 rows of spine clusters on the main column
      for (let ring = 0; ring < 4; ring++) {
        const ry = 0.18 + ring * 0.25;
        for (let s = 0; s < 8; s++) {
          const a = (s / 8) * Math.PI * 2 + ring * 0.22;
          addSpineCluster(
            Math.cos(a) * 0.215, ry, Math.sin(a) * 0.215,
            { x: Math.cos(a), z: Math.sin(a) }
          );
        }
      }

      // Two upswept arms — curve outward then up like a real saguaro
      for (const side of [-1, 1]) {
        const armCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.17, 0.52, 0),
          new THREE.Vector3(side * 0.45, 0.48, 0),
          new THREE.Vector3(side * 0.55, 0.60, 0),
          new THREE.Vector3(side * 0.52, 0.90, 0),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(armCurve, 12, 0.105, 8, false), mat
        ));
        // Spine clusters on arm
        for (let s = 0; s < 3; s++) {
          const t = 0.25 + s * 0.35;
          const ap = armCurve.getPoint(t);
          for (let j = 0; j < 6; j++) {
            const a2 = (j / 6) * Math.PI * 2;
            addSpineCluster(
              ap.x + Math.cos(a2) * 0.13, ap.y, ap.z + Math.sin(a2) * 0.13,
              { x: Math.cos(a2), z: Math.sin(a2) }
            );
          }
        }
      }

      // Crown flower at top — 5 waxy cream petals + pollen cluster
      const topY = 1.14;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.10, 7, 5), flowerMat);
        petal.scale.set(0.50, 0.22, 1.0);
        petal.position.set(Math.cos(a) * 0.14, topY, Math.sin(a) * 0.14);
        petal.rotation.y = a;
        group.add(petal);
      }
      // Dense pollen stamens
      for (let p = 0; p < 8; p++) {
        const a = (p / 8) * Math.PI * 2;
        const stamen = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.004, 0.10, 4), pollenMat);
        stamen.position.set(Math.cos(a) * 0.052, topY + 0.04, Math.sin(a) * 0.052);
        group.add(stamen);
        const anther = new THREE.Mesh(new THREE.SphereGeometry(0.014, 4, 3), pollenMat);
        anther.position.set(Math.cos(a) * 0.052, topY + 0.10, Math.sin(a) * 0.052);
        group.add(anther);
      }
      break;
    }

    // ── Mushroom: Amanita-style with volva, skirt ring, domed cap, gills, warts ──
    // Based on Amanita muscaria — distinctive egg-like volva at base, thick flared
    // stem with a skirt ring, tall dome cap, radial gills, and white wart spots.
    case 'mushroom': {
      const stemMat = new THREE.MeshStandardMaterial({
        color: 0xf0e8ff, emissive: 0x9580dd, emissiveIntensity: 0.12, roughness: 0.88,
      });
      const gillMat = new THREE.MeshStandardMaterial({
        color: 0xddd0ff, emissive: 0x8878cc, emissiveIntensity: 0.20,
        roughness: 0.88, side: THREE.DoubleSide,
      });
      const wartMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: 0xd0d8ff, emissiveIntensity: 0.30, roughness: 0.70,
      });

      // Egg-shaped volva — slightly submerged base
      const volva = new THREE.Mesh(new THREE.SphereGeometry(0.175, 10, 8), stemMat);
      volva.scale.set(1, 0.68, 1);
      volva.position.y = 0.12;
      group.add(volva);

      // Thick stem: wider at base, narrower at top
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.078, 0.138, 0.68, 12), stemMat
      );
      stem.position.y = 0.50;
      stem.castShadow = true;
      group.add(stem);

      // Skirt ring (annulus) — drooping flared ring on upper stem
      const skirtPts = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        skirtPts.push(new THREE.Vector2(0.080 + t * 0.135, -t * 0.065));
      }
      const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtPts, 18), stemMat);
      skirt.position.y = 0.72;
      group.add(skirt);

      // Dome cap — tall hemisphere with slight point, built via LatheGeometry
      // Profile sweeps from tip (r=0, top) to rim (r=max, bottom edge)
      const capPts = [];
      for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        // Slightly elongated dome shape (taller than hemisphere)
        const angle = t * Math.PI * 0.58;
        const r = Math.sin(angle) * 0.54;
        const y = Math.cos(angle) * 0.60;
        capPts.push(new THREE.Vector2(r, y - 0.60 + 0.60)); // keep tip at y=0.60 offset
      }
      // Shift so bottom rim sits at y=0
      const capYOffset = Math.cos(0.58 * Math.PI) * 0.60;
      const capPtsShifted = capPts.map(p => new THREE.Vector2(p.x, p.y + capYOffset));
      const cap = new THREE.Mesh(new THREE.LatheGeometry(capPtsShifted, 22), mat);
      cap.position.y = 0.82;
      cap.castShadow = true;
      group.add(cap);

      // Gills: 18 thin triangular fins radiating from center under cap
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const gillGeo = new THREE.PlaneGeometry(0.46, 0.115);
        gillGeo.translate(0.23, 0, 0); // pivot at inner edge
        const gill = new THREE.Mesh(gillGeo, gillMat);
        gill.position.set(0, 0.80, 0);
        gill.rotation.y = a;
        gill.rotation.x = 0.22; // tilt toward cap underside
        group.add(gill);
      }

      // Wart spots on cap — white pyramidal bumps at varying heights
      const warts = [
        { a: 0.0,  d: 0.32, y: 0.86 }, { a: 1.05, d: 0.30, y: 0.88 },
        { a: 2.10, d: 0.31, y: 0.87 }, { a: 3.14, d: 0.29, y: 0.89 },
        { a: 4.20, d: 0.28, y: 0.88 }, { a: 5.24, d: 0.30, y: 0.86 },
        { a: 0.52, d: 0.14, y: 1.04 }, { a: 2.62, d: 0.13, y: 1.05 },
        { a: 4.72, d: 0.14, y: 1.03 },
      ];
      warts.forEach(({ a, d, y }) => {
        const wart = new THREE.Mesh(new THREE.SphereGeometry(0.044, 6, 5), wartMat);
        wart.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
        group.add(wart);
      });
      break;
    }

    // ── Glitchweed: crystalline electric weed — circuit-board flora ──
    // Imagine a plant that grew out of a circuit board: faceted crystal spire,
    // angular branching arms, glowing node clusters, and crackling electric arcs.
    case 'glitchweed': {
      const crystalMat = new THREE.MeshStandardMaterial({
        color: COLORS.glitchweed.base, emissive: COLORS.glitchweed.emissive,
        emissiveIntensity: 0.42 + mutLevel * 0.30, roughness: 0.12, metalness: 0.60,
      });
      const nodeMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: 0x06e8ff, emissiveIntensity: 1.1, roughness: 0.0,
      });
      const arcMat = new THREE.MeshStandardMaterial({
        color: 0x9fffff, emissive: 0x06d6f5, emissiveIntensity: 0.85,
        transparent: true, opacity: 0.72,
      });
      mats = [crystalMat];

      // Dual ground-coil base rings
      for (let i = 0; i < 2; i++) {
        const coil = new THREE.Mesh(
          new THREE.TorusGeometry(0.29 - i * 0.09, 0.026 - i * 0.004, 7, 22), crystalMat
        );
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 0.04 + i * 0.07;
        group.add(coil);
      }

      // Central spire — heptagonal prism
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.055, 1.05, 7), crystalMat);
      spire.position.y = 0.60;
      spire.castShadow = true;
      group.add(spire);

      // Octahedral crystal nodes erupting along the spire
      for (let i = 0; i < 5; i++) {
        const node = new THREE.Mesh(new THREE.OctahedronGeometry(0.045 + (i % 2) * 0.012), crystalMat);
        node.position.y = 0.18 + i * 0.21;
        node.rotation.y = i * 1.05;
        node.rotation.x = i * 0.28;
        group.add(node);
      }

      // 4 branching arms — zigzag outward at mid-height
      const branchSeeds = [0.42, 1.51, 2.55, 3.67]; // asymmetric angles
      branchSeeds.forEach((a, i) => {
        const spread = 0.34 + mutLevel * 0.08;
        const jx = (i % 2 === 0 ? 0.06 : -0.05);
        const jy = (i % 3 === 0 ? 0.08 : -0.04);
        const branchCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.55, 0),
          new THREE.Vector3(Math.cos(a) * spread * 0.45 + jx, 0.68 + jy, Math.sin(a) * spread * 0.45),
          new THREE.Vector3(Math.cos(a) * spread, 0.65 + i * 0.06, Math.sin(a) * spread),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(branchCurve, 6, 0.017, 5, false), crystalMat
        ));
        // Glowing octahedron at branch tip
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.052), nodeMat);
        tip.position.copy(branchCurve.getPoint(1));
        group.add(tip);
        // Small crystal bud at branch midpoint
        const bud = new THREE.Mesh(new THREE.OctahedronGeometry(0.028), crystalMat);
        bud.position.copy(branchCurve.getPoint(0.5));
        bud.rotation.y = a;
        group.add(bud);
      });

      // Electrode orb at top of spire
      const apex = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), nodeMat);
      apex.position.y = 1.13;
      group.add(apex);

      // 5 crackling electric arcs from apex outward
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        const mx = (Math.random() - 0.5) * 0.20;
        const my = (Math.random() - 0.5) * 0.12;
        const arcCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.13, 0),
          new THREE.Vector3(Math.cos(a) * 0.17 + mx, 1.06 + my, Math.sin(a) * 0.17),
          new THREE.Vector3(Math.cos(a) * 0.28, 0.99, Math.sin(a) * 0.28),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(arcCurve, 5, 0.007, 3, false), arcMat
        ));
      }
      break;
    }

    // ── Boom Bulb: allium explosion — sub-bass behemoth ──
    // Inspired by Allium giganteum (ornamental garlic) — a massive round head of
    // dozens of tiny star-shaped florets arranged in a perfect globe, on a thick
    // scape. Scale it up to sub-bass proportions with shockwave energy rings.
    case 'boombulb': {
      const scapeMat = new THREE.MeshStandardMaterial({
        color: 0x2d1050, emissive: 0x3b0764, emissiveIntensity: 0.20, roughness: 0.75,
      });
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0x1e0a3c, metalness: 0.38, roughness: 0.62,
      });
      mats = []; // filled below after floretMat is defined
      const floretMat = new THREE.MeshStandardMaterial({
        color: 0xc084fc, emissive: 0x7c3aed, emissiveIntensity: 0.48, roughness: 0.52,
      });

      // Underground bulb — partially visible dome emerging from soil
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.30, 14, 10), bulbMat);
      bulb.scale.y = 0.62;
      bulb.position.y = 0.10;
      group.add(bulb);

      // 6 surface root tendrils radiating from bulb
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const rLen = 0.50 + (i % 3) * 0.06;
        const rCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * 0.22, 0.04, Math.sin(a) * 0.22),
          new THREE.Vector3(Math.cos(a) * rLen * 0.55, 0.025, Math.sin(a) * rLen * 0.55),
          new THREE.Vector3(Math.cos(a) * rLen, 0.005, Math.sin(a) * rLen),
        ]);
        group.add(new THREE.Mesh(
          new THREE.TubeGeometry(rCurve, 7, 0.022, 5, false), scapeMat
        ));
      }

      // Thick scape (floral stalk)
      const scape = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.072, 0.84, 10), scapeMat);
      scape.position.y = 0.60;
      scape.castShadow = true;
      group.add(scape);

      // Allium head — 38 floret spheres distributed on a sphere via golden-angle
      // Fibonacci sphere gives near-uniform distribution, looks like a real allium
      const headCenter = new THREE.Vector3(0, 1.20, 0);
      const floretCount = 38;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5)); // ≈ 137.5°
      const headR = 0.44 + mutLevel * 0.06;

      const floretGeo = new THREE.SphereGeometry(0.034, 6, 4);
      const floretMesh = new THREE.InstancedMesh(floretGeo, floretMat, floretCount);
      floretMesh.castShadow = true;
      const dummy = new THREE.Object3D();
      const stalkPositions = [];

      for (let fi = 0; fi < floretCount; fi++) {
        const polar   = Math.acos(1 - 2 * (fi + 0.5) / floretCount);
        const azimuth = fi * goldenAngle;
        const fx = headR * Math.sin(polar) * Math.cos(azimuth);
        const fy = headR * Math.cos(polar);
        const fz = headR * Math.sin(polar) * Math.sin(azimuth);
        dummy.position.set(headCenter.x + fx, headCenter.y + fy, headCenter.z + fz);
        dummy.updateMatrix();
        floretMesh.setMatrixAt(fi, dummy.matrix);
        stalkPositions.push([fx, fy, fz]);
      }
      floretMesh.instanceMatrix.needsUpdate = true;
      group.add(floretMesh);

      // Thin stalks from head center to each floret — single LineSegments draw call
      const stalkVerts = [];
      stalkPositions.forEach(([fx, fy, fz]) => {
        stalkVerts.push(headCenter.x, headCenter.y, headCenter.z);
        stalkVerts.push(headCenter.x + fx, headCenter.y + fy, headCenter.z + fz);
      });
      const stalkGeo = new THREE.BufferGeometry();
      stalkGeo.setAttribute('position', new THREE.Float32BufferAttribute(stalkVerts, 3));
      const stalkLines = new THREE.LineSegments(stalkGeo,
        new THREE.LineBasicMaterial({ color: 0x6b21a8, transparent: true, opacity: 0.55 })
      );
      group.add(stalkLines);

      mats = [floretMat];

      // 3 shockwave rings at different tilt angles around the head
      const ringDefs = [
        { r: 0.56, tube: 0.016, color: 0x9333ea, ei: 0.70, tiltX: 0.15, tiltZ: 0.0  },
        { r: 0.70, tube: 0.013, color: 0xa855f7, ei: 0.55, tiltX: 0.0,  tiltZ: 0.20 },
        { r: 0.82, tube: 0.010, color: 0xc084fc, ei: 0.40, tiltX: -0.12, tiltZ: 0.10 },
      ];
      rings = [];
      ringDefs.forEach(({ r, tube, color, ei, tiltX, tiltZ }) => {
        const rMat = new THREE.MeshStandardMaterial({
          color, emissive: color, emissiveIntensity: ei, transparent: true, opacity: 0.62,
        });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 7, 30), rMat);
        ring.position.copy(headCenter);
        ring.position.y -= 0.10;
        ring.rotation.x = Math.PI / 2 + tiltX;
        ring.rotation.z = tiltZ;
        group.add(ring);
        rings.push(ring);
      });
      break;
    }
  }

  return { group, mats, rings };
}

function stageScale(age) {
  if (age <= 3)  return 0.28;
  if (age <= 7)  return 0.65;
  return 1.00;
}

// ── Ground + Grass ───────────────────────────────────────────

function buildGround() {
  // Base ground plane — warm earth
  const gW = COLS * SPACING;
  const gD = ROWS * SPACING;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(gW, gD),
    new THREE.MeshStandardMaterial({ color: 0x9aba80, metalness: 0.0, roughness: 0.92 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Cell base plates — subtle inset tiles showing each placeable cell
  const cellMat = new THREE.MeshStandardMaterial({
    color: 0x88b060, roughness: 0.95, metalness: 0.0,
    transparent: true, opacity: 0.55,
  });
  const cellSize = SPACING - 0.14;
  const cellGeo  = new THREE.PlaneGeometry(cellSize, cellSize);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p    = cellPos(r, c);
      const tile = new THREE.Mesh(cellGeo, cellMat);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(p.x, 0.008, p.z);
      scene.add(tile);
    }
  }

  // Grid lines — lighter, more contrast against the ground
  const gridMat = new THREE.LineBasicMaterial({ color: 0x3a6030, transparent: true, opacity: 0.70 });
  for (let c = 0; c <= COLS; c++) {
    const x = (c - COLS / 2) * SPACING;
    scene.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, 0.015, -gD / 2),
        new THREE.Vector3(x, 0.015,  gD / 2),
      ]),
      gridMat
    ));
  }
  for (let r = 0; r <= ROWS; r++) {
    const z = (r - ROWS / 2) * SPACING;
    scene.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-gW / 2, 0.015, z),
        new THREE.Vector3( gW / 2, 0.015, z),
      ]),
      gridMat
    ));
  }

  // Hover highlight mesh (hidden until mouseover)
  const hoverGeo = new THREE.PlaneGeometry(cellSize, cellSize);
  hoverMesh = new THREE.Mesh(hoverGeo, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false,
  }));
  hoverMesh.rotation.x = -Math.PI / 2;
  hoverMesh.position.y  = 0.020;
  hoverMesh.visible     = false;
  scene.add(hoverMesh);

  // ── Grass Blades ──
  // Single flat quad per blade, double-sided, instanced
  const bladeH  = 0.07;
  const bladeGeo = new THREE.PlaneGeometry(0.018, bladeH);
  // Shift pivot to bottom so blade grows from ground
  bladeGeo.translate(0, bladeH / 2, 0);

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x4aaa1e,
    emissive: 0x1e6008,
    emissiveIntensity: 0.38,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });

  const COUNT = 1100;
  const grass = new THREE.InstancedMesh(bladeGeo, bladeMat, COUNT);
  grass.receiveShadow = false;
  grass.castShadow   = false;

  const dummy  = new THREE.Object3D();
  const color  = new THREE.Color();
  const halfW  = gW / 2 - 0.1;
  const halfD  = gD / 2 - 0.1;

  for (let i = 0; i < COUNT; i++) {
    dummy.position.set(
      (Math.random() - 0.5) * halfW * 2,
      0,
      (Math.random() - 0.5) * halfD * 2
    );
    dummy.rotation.set(
      (Math.random() - 0.5) * 0.12,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.08
    );
    dummy.scale.set(
      0.6 + Math.random() * 0.5,
      0.7 + Math.random() * 0.5,
      1
    );
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);

    color.setRGB(
      0.12 + Math.random() * 0.08,
      0.55 + Math.random() * 0.32,
      0.06 + Math.random() * 0.06
    );
    grass.setColorAt(i, color);
  }
  grass.instanceMatrix.needsUpdate = true;
  if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  scene.add(grass);
}

// ── Stick Figure ─────────────────────────────────────────────

function buildStickFigure() {
  const group = new THREE.Group();

  const figureMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.7 });

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), figureMat);
  head.position.y = 0.90;
  head.castShadow = true;
  group.add(head);

  // Body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.050, 0.42, 6), figureMat);
  body.position.y = 0.52;
  body.castShadow = true;
  group.add(body);

  // Arm pivots at shoulders — limb geometry translated so pivot is at top
  const armGeo = new THREE.CylinderGeometry(0.020, 0.015, 0.30, 5);
  armGeo.translate(0, -0.15, 0);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.11, 0.70, 0);
  leftArmPivot.rotation.z = 0.25;
  leftArmPivot.add(new THREE.Mesh(armGeo, figureMat));

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.11, 0.70, 0);
  rightArmPivot.rotation.z = -0.25;
  rightArmPivot.add(new THREE.Mesh(armGeo, figureMat));

  group.add(leftArmPivot, rightArmPivot);

  // Hoe — pivot sits at the hand so the tool rotates independently during each stroke
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x8b5e2a, roughness: 0.75 });
  const bladeMat  = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.35, metalness: 0.65 });

  const hoePivot = new THREE.Group();
  hoePivot.position.y = -0.30; // hand position at bottom of arm

  const hoeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.52, 6), handleMat);
  hoeHandle.position.y = -0.26; // extends downward from the hand
  hoePivot.add(hoeHandle);

  const hoeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.014, 0.055), bladeMat);
  hoeBlade.position.set(0, -0.54, 0.02);
  hoeBlade.rotation.x = 0.35;
  hoePivot.add(hoeBlade);

  rightArmPivot.add(hoePivot);

  // Leg pivots at hips
  const legGeo = new THREE.CylinderGeometry(0.028, 0.022, 0.34, 6);
  legGeo.translate(0, -0.17, 0);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.058, 0.31, 0);
  leftLegPivot.add(new THREE.Mesh(legGeo, figureMat));

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.058, 0.31, 0);
  rightLegPivot.add(new THREE.Mesh(legGeo, figureMat));

  group.add(leftLegPivot, rightLegPivot);

  // Farmer hat — straw brim + crown sitting on top of the head
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xe8c84a, roughness: 0.85, metalness: 0.0 });
  const hatBandMat = new THREE.MeshStandardMaterial({ color: 0x8b5e2a, roughness: 0.8 });

  // Wide brim (flat disc)
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.025, 16), hatMat);
  brim.position.y = 0.99;
  brim.castShadow = true;
  group.add(brim);

  // Crown (short cylinder on top of brim)
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 12), hatMat);
  crown.position.y = 1.10;
  crown.castShadow = true;
  group.add(crown);

  // Hat band around the base of the crown
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.045, 12), hatBandMat);
  band.position.y = 1.01;
  group.add(band);

  // Soft shadow disc underfoot
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.18, 12),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.005;
  group.add(shadowDisc);

  const homeX = (COLS / 2) * SPACING + 2.2;
  group.position.set(homeX, 0, 0);
  scene.add(group);

  sf = {
    group,
    leftArm:    leftArmPivot,
    rightArm:   rightArmPivot,
    leftLeg:    leftLegPivot,
    rightLeg:   rightLegPivot,
    hoePivot,
    home:       new THREE.Vector3(homeX, 0, 0),
    state:      'idle',   // 'idle' | 'walking-to' | 'planting' | 'walking-back'
    walkPhase:  0,
    idlePhase:  0,
    plantTimer: 0,
    planted:    false,
    pending:    null,     // { r, c, plant, worldPos }
    queued:     null,
  };
}

function resetSFPose() {
  if (!sf) return;
  sf.leftLeg.rotation.x      = 0;
  sf.rightLeg.rotation.x     = 0;
  sf.leftArm.rotation.x      = 0;
  sf.rightArm.rotation.x     = 0;
  sf.group.rotation.x        = 0;
  sf.group.position.y        = 0;
  sf.hoePivot.rotation.x     = 0;
}

function updateStickFigure(dt) {
  if (!sf) return;

  // Idle: subtle breathing and gentle hoe sway
  if (sf.state === 'idle') {
    sf.idlePhase += dt;
    sf.group.position.y    = Math.sin(sf.idlePhase * 1.1) * 0.009;
    sf.hoePivot.rotation.x = Math.sin(sf.idlePhase * 0.65) * 0.05;
  }

  if (sf.state === 'walking-to' || sf.state === 'walking-back') {
    const goal = sf.state === 'walking-to' ? sf.pending.worldPos : sf.home;
    const dx   = goal.x - sf.group.position.x;
    const dz   = goal.z - sf.group.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const step = SF_WALK_SPEED * dt;

    if (dist <= step + 0.02) {
      sf.group.position.x = goal.x;
      sf.group.position.z = goal.z;
      resetSFPose();

      if (sf.state === 'walking-to') {
        sf.state      = 'planting';
        sf.plantTimer = 0;
        sf.planted    = false;
      } else {
        sf.state = 'idle';
        if (sf.queued) {
          sf.pending = sf.queued;
          sf.queued  = null;
          sf.planted = false;
          sf.state   = 'walking-to';
        }
      }
    } else {
      const nx = dx / dist, nz = dz / dist;
      sf.group.position.x += nx * step;
      sf.group.position.z += nz * step;
      sf.group.rotation.y  = Math.atan2(nx, nz);

      sf.walkPhase += step * 3.8;
      const swing = Math.sin(sf.walkPhase) * 0.55;
      sf.leftLeg.rotation.x  =  swing;
      sf.rightLeg.rotation.x = -swing;
      // Left arm swings freely; right arm dampened while gripping the hoe
      sf.leftArm.rotation.x  = -swing * 0.5;
      sf.rightArm.rotation.x =  swing * 0.22;
      // Hoe tilts back slightly in carry position, sways gently with stride
      sf.hoePivot.rotation.x = -0.18 + Math.sin(sf.walkPhase + 1.2) * 0.07;
      // Light forward lean and clean foot-fall bounce
      sf.group.rotation.x    = -0.06;
      sf.group.position.y    = Math.abs(Math.sin(sf.walkPhase)) * 0.035 + 0.006;
    }
  }

  if (sf.state === 'planting') {
    sf.plantTimer += dt;
    const prog = sf.plantTimer / 1.0; // one hoe stroke over 1 second

    if (prog < 0.8) {
      const localT = prog / 0.8; // 0→1 within the single stroke

      // Wind-up (0→0.35): pull hoe back; Strike (0.35→0.65): snap forward; Recover (0.65→1.0)
      let hoeRot;
      if (localT < 0.35) {
        hoeRot = -(localT / 0.35) * 1.6;
      } else if (localT < 0.65) {
        const sp = (localT - 0.35) / 0.30;
        hoeRot = -1.6 + sp * sp * 2.8; // ease-in snap forward
      } else {
        hoeRot = 1.2 * (1 - (localT - 0.65) / 0.35);
      }
      sf.hoePivot.rotation.x = hoeRot;

      // Right arm participates slightly in the swing
      sf.rightArm.rotation.x = hoeRot * 0.18;

      // Left arm counterbalances: opposite the hoe
      sf.leftArm.rotation.x = -hoeRot * 0.35;

      // Body dips forward on the downswing
      sf.group.rotation.x = (localT > 0.35 && localT < 0.65)
        ? Math.sin((localT - 0.35) / 0.30 * Math.PI) * 0.45
        : 0;

      // Plant on the downswing
      if (localT >= 0.55 && !sf.planted) {
        sf.planted = true;
        const { r, c, plant } = sf.pending;
        setCell(r, c, plant);
        spawnParticles(r, c, COLORS[plant.type].base);
      }
    } else {
      // Straighten back up with a smooth ease-out
      const ease = Math.pow((prog - 0.8) / 0.2, 2);
      sf.hoePivot.rotation.x *= (1 - ease);
      sf.leftArm.rotation.x  *= (1 - ease);
      sf.rightArm.rotation.x *= (1 - ease);
      sf.group.rotation.x    *= (1 - ease);
    }

    if (prog >= 1.0) {
      resetSFPose();
      sf.state = 'walking-back';
    }
  }
}

function walkAndPlant(r, c, plant) {
  if (!sf) return;
  const worldPos = cellPos(r, c);
  const action   = { r, c, plant, worldPos };

  if (sf.state === 'planting') {
    sf.queued = action;
  } else {
    sf.pending = action;
    sf.planted = false;
    sf.state   = 'walking-to';
  }
}

// ── Waveform 2D Overlay ──────────────────────────────────────

const SIDEBAR_W = 230;

function initWaveCanvas() {
  waveCanvas = document.createElement('canvas');
  Object.assign(waveCanvas.style, {
    position:      'fixed',
    bottom:        '0',
    left:          `${SIDEBAR_W}px`,
    right:         `${SIDEBAR_W}px`,
    height:        '88px',
    pointerEvents: 'none',
    zIndex:        '100',
  });
  document.body.appendChild(waveCanvas);
  waveCtx2d = waveCanvas.getContext('2d');
  resizeWaveCanvas();
  window.addEventListener('resize', resizeWaveCanvas);
}

function resizeWaveCanvas() {
  if (!waveCanvas) return;
  waveCanvas.width  = Math.max(1, window.innerWidth - SIDEBAR_W * 2);
  waveCanvas.height = 88;
}

function drawWaveform2D() {
  if (!analyserNode || !analyserData || !waveCtx2d) return;

  analyserNode.getByteTimeDomainData(analyserData);

  const w = waveCanvas.width;
  const h = waveCanvas.height;

  waveCtx2d.clearRect(0, 0, w, h);

  const step = w / analyserData.length;
  const points = [];
  for (let i = 0; i < analyserData.length; i++) {
    const v = analyserData[i] / 128.0 - 1.0;
    points.push({
      x: i * step,
      y: h * 0.5 - v * h * 0.34,
    });
  }

  function traceSmoothWave() {
    if (points.length === 0) return;
    waveCtx2d.beginPath();
    waveCtx2d.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const xc = (points[i].x + points[i + 1].x) * 0.5;
      const yc = (points[i].y + points[i + 1].y) * 0.5;
      waveCtx2d.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
    }
    const last = points[points.length - 1];
    waveCtx2d.lineTo(last.x, last.y);
  }

  // Soft atmosphere behind the line
  const haze = waveCtx2d.createLinearGradient(0, 0, 0, h);
  haze.addColorStop(0, 'rgba(0, 0, 0, 0)');
  haze.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
  waveCtx2d.fillStyle = haze;
  waveCtx2d.fillRect(0, 0, w, h);

  // Glow pass
  traceSmoothWave();
  waveCtx2d.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  waveCtx2d.lineWidth = 8;
  waveCtx2d.lineCap = 'round';
  waveCtx2d.lineJoin = 'round';
  waveCtx2d.stroke();

  // Main wave line (garden green -> earth brown)
  const grad = waveCtx2d.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.00, '#121212');
  grad.addColorStop(0.45, '#1f1f1f');
  grad.addColorStop(1.00, '#2a2a2a');

  traceSmoothWave();
  waveCtx2d.strokeStyle = grad;
  waveCtx2d.lineWidth = 2.8;
  waveCtx2d.stroke();
}

// ── Particles ────────────────────────────────────────────────

const BURST_PARTICLE_COUNT = 16;

function initBurstPool() {
  for (let i = 0; i < 8; i++) {
    const posArr = new Float32Array(BURST_PARTICLE_COUNT * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const mat = new THREE.PointsMaterial({ size: 0.14, transparent: true, opacity: 1.0, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    const vel = Array.from({ length: BURST_PARTICLE_COUNT }, () => ({ x: 0, y: 0, z: 0 }));
    burstPool.push({ pts, geo, mat, vel, posArr, age: 0, active: false });
  }
}

function spawnParticles(r, c, colorHex) {
  const p = cellPos(r, c);

  let slot = burstPool.find(b => !b.active);
  if (!slot) {
    // Evict the oldest active burst
    slot = burstPool.reduce((oldest, b) => b.age > oldest.age ? b : oldest, burstPool[0]);
    scene.remove(slot.pts);
  }

  slot.age = 0;
  slot.active = true;
  slot.mat.color.setHex(colorHex);
  slot.mat.opacity = 1.0;

  for (let i = 0; i < BURST_PARTICLE_COUNT; i++) {
    slot.posArr[i * 3]     = p.x + (Math.random() - 0.5) * 0.5;
    slot.posArr[i * 3 + 1] = 0.3 + Math.random() * 0.6;
    slot.posArr[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.5;
    slot.vel[i].x = (Math.random() - 0.5) * 0.042;
    slot.vel[i].y = 0.042 + Math.random() * 0.055;
    slot.vel[i].z = (Math.random() - 0.5) * 0.042;
  }
  slot.geo.attributes.position.needsUpdate = true;
  scene.add(slot.pts);
}

// ── Public API ───────────────────────────────────────────────

function init(canvas) {
  // Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb4d0aa);
  scene.fog = new THREE.FogExp2(0xb4d0aa, 0.022);

  // Camera
  cameraBasePos = new THREE.Vector3(0, 10, 13);
  cameraTarget  = new THREE.Vector3(0, 0, 0);
  camera = new THREE.PerspectiveCamera(
    50, canvas.clientWidth / canvas.clientHeight, 0.1, 1000
  );
  camera.position.copy(cameraBasePos);
  camera.lookAt(cameraTarget);

  // Renderer
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  raycaster = new THREE.Raycaster();

  // ── Lighting ──
  scene.add(new THREE.AmbientLight(0xd0e8c8, 2.8));

  const sun = new THREE.DirectionalLight(0xfff8e8, 1.1);
  sun.position.set(6, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.width  = 2048;
  sun.shadow.mapSize.height = 2048;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far  = 80;
  sun.shadow.camera.left   = -14;
  sun.shadow.camera.right  =  14;
  sun.shadow.camera.top    =  14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.bias = -0.001;
  scene.add(sun);

  // Soft green fill from below (grass bounce)
  const grassBounce = new THREE.DirectionalLight(0x5aaa30, 0.45);
  grassBounce.position.set(0, -5, 0);
  scene.add(grassBounce);

  // Warm sky rim
  const rim = new THREE.DirectionalLight(0x88c890, 0.30);
  rim.position.set(-10, 5, -15);
  scene.add(rim);

  // ── Ground + Grass ──
  buildGround();

  // ── Stick Figure ──
  buildStickFigure();

  // ── Hit Boxes (invisible raycasting targets) ──
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(SPACING - 0.06, 0.25, SPACING - 0.06),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      const p = cellPos(r, c);
      box.position.set(p.x, 0.12, p.z);
      box.userData.row = r;
      box.userData.col = c;
      scene.add(box);
      hitBoxes.push(box);
    }
  }

  // ── Playhead ──
  const phGeo = new THREE.PlaneGeometry(ROWS * SPACING + 2.5, 5.5);
  const phMat = new THREE.MeshBasicMaterial({
    color: 0xff8800, transparent: true, opacity: 0.22,
    side: THREE.DoubleSide, depthWrite: false,
  });
  playheadMesh = new THREE.Mesh(phGeo, phMat);
  playheadMesh.rotation.y = Math.PI / 2;
  playheadMesh.position.y = 2.2;
  const initX = cellPos(0, 0).x;
  playheadMesh.position.x = initX;
  playheadTargetX = initX;
  scene.add(playheadMesh);

  // ── Particle burst pool ──
  initBurstPool();

  // ── Waveform overlay ──
  initWaveCanvas();

  // ── OrbitControls (drag to orbit, scroll to zoom) ──
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping    = true;
  controls.dampingFactor    = 0.08;
  controls.minDistance      = 5;
  controls.maxDistance      = 42;
  controls.maxPolarAngle    = Math.PI / 2.1; // don't go below ground
  controls.target.copy(cameraTarget);
  controls.update();

  // ── Events ──
  window.addEventListener('resize', onResize);

  // Click detection: distinguish click from drag
  canvas.addEventListener('mousedown', e => { mouseDownPos = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('mouseup',   e => {
    const dx = e.clientX - mouseDownPos.x;
    const dy = e.clientY - mouseDownPos.y;
    if (Math.hypot(dx, dy) < 5) onCanvasClick(e);
  });

  // Hover highlight (skip every other event to halve raycast frequency)
  let _hoverSkip = false;
  canvas.addEventListener('mousemove', e => {
    _hoverSkip = !_hoverSkip;
    if (_hoverSkip || !hoverMesh) return;
    const rect = canvas.getBoundingClientRect();
    const nx =  ((e.clientX - rect.left) / rect.width)  * 2 - 1;
    const ny = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.setFromCamera({ x: nx, y: ny }, camera);
    const hits = raycaster.intersectObjects(hitBoxes);
    if (hits.length > 0) {
      const { row, col } = hits[0].object.userData;
      const p = cellPos(row, col);
      hoverMesh.position.x = p.x;
      hoverMesh.position.z = p.z;
      hoverMesh.visible = true;
    } else {
      hoverMesh.visible = false;
    }
  });
  canvas.addEventListener('mouseleave', () => { if (hoverMesh) hoverMesh.visible = false; });

  animate();
}

function setCell(r, c, plant) {
  const key      = `${r},${c}`;
  const existing = plantMeshes[key];
  const newScale = stageScale(plant.age);

  if (existing && existing.type === plant.type) {
    existing.targetScale = newScale;
    const ei = 0.3 + plant.mutationLevel * 0.55;
    for (const m of existing.mats) m.emissiveIntensity = ei;
    return;
  }

  if (existing) {
    scene.remove(existing.group);
    disposeMeshGroup(existing.group);
    delete plantMeshes[key];
  }

  const p = cellPos(r, c);
  const { group, mats, rings } = createPlantMesh(plant.type, plant.mutationLevel);
  group.position.set(p.x, 0, p.z);

  const startS = plant.age === 0 ? 0.01 : newScale;
  group.scale.setScalar(startS);

  scene.add(group);

  plantMeshes[key] = {
    group, mats, rings,
    targetScale: newScale,
    currentScale: startS,
    type: plant.type,
    phaseOffset: r * COLS + c,
    triggerTime: null,
  };
}

function clearCell(r, c) {
  const key = `${r},${c}`;
  if (!plantMeshes[key]) return;
  const { group } = plantMeshes[key];
  scene.remove(group);
  disposeMeshGroup(group);
  delete plantMeshes[key];
}

function clearAll() {
  for (const key in plantMeshes) {
    const { group } = plantMeshes[key];
    scene.remove(group);
    disposeMeshGroup(group);
  }
  plantMeshes = {};
}

function setPlayhead(col) {
  playheadTargetX = cellPos(0, col).x;
  if (playheadMesh && Math.abs(playheadTargetX - playheadMesh.position.x) > SPACING * 2) {
    playheadMesh.position.x = playheadTargetX;
  }
}

function triggerCell(r, c) {
  const key = `${r},${c}`;
  const pm  = plantMeshes[key];
  if (!pm) return;
  pm.triggerTime = performance.now();
  spawnParticles(r, c, COLORS[pm.type].base);
}

function onCellClick(cb)      { cellClickCallback = cb; }

function connectAnalyser(node) {
  if (!node) return;
  analyserNode = node;
  analyserData = new Uint8Array(node.fftSize);
}

// ── Animation Loop ───────────────────────────────────────────

function animate() {
  requestAnimationFrame(animate);

  const dt = 1 / 60;
  const t  = Date.now() * 0.001;

  // Stick figure
  updateStickFigure(dt);

  // Playhead lerp
  if (playheadMesh) {
    playheadMesh.position.x += (playheadTargetX - playheadMesh.position.x) * 0.24;
  }

  // Plant updates
  for (const key in plantMeshes) {
    const pm = plantMeshes[key];

    // Scale grow lerp
    if (Math.abs(pm.currentScale - pm.targetScale) > 0.002) {
      pm.currentScale += (pm.targetScale - pm.currentScale) * 0.045;
      pm.group.scale.setScalar(pm.currentScale);
    }

    // Emissive trigger flash (replaces per-plant PointLight)
    if (pm.triggerTime !== null) {
      const elapsed = (performance.now() - pm.triggerTime) * 0.001;
      const flash = Math.max(0, 1 - elapsed / 0.5);
      const base = 0.3 + (pm.currentScale > 0.5 ? 0.3 : 0);
      const ei = base + flash * 2.0;
      for (const m of pm.mats) m.emissiveIntensity = ei;
      if (flash === 0) pm.triggerTime = null;
    }

    // Type-specific animations
    if (pm.type === 'glitchweed') {
      pm.group.rotation.y += 0.008;
    }
    if (pm.type === 'boombulb' && pm.rings) {
      for (let i = 0; i < pm.rings.length; i++) {
        pm.rings[i].scale.setScalar(1 + Math.sin(t * 1.8 + i) * 0.04);
      }
    }
    if (pm.targetScale >= 1.0) {
      // Mature plants: very subtle float with unique phase per cell
      pm.group.position.y = Math.sin(t * 0.9 + pm.phaseOffset) * 0.03;
    }
  }

  // Particles (pooled — no alloc/dispose per frame)
  for (const b of burstPool) {
    if (!b.active) continue;
    b.age += dt;
    if (b.age > 0.7) {
      b.active = false;
      scene.remove(b.pts);
      continue;
    }
    const posAttr = b.geo.attributes.position;
    for (let j = 0; j < BURST_PARTICLE_COUNT; j++) {
      const v = b.vel[j];
      posAttr.setX(j, posAttr.getX(j) + v.x);
      posAttr.setY(j, posAttr.getY(j) + v.y);
      posAttr.setZ(j, posAttr.getZ(j) + v.z);
      v.y -= 0.0014;
    }
    posAttr.needsUpdate = true;
    b.mat.opacity = 1.0 - b.age / 0.7;
  }

  // OrbitControls update (handles damping)
  controls.update();

  // 2D waveform overlay
  drawWaveform2D();

  renderer.render(scene, camera);
}

// ── Event Handlers ───────────────────────────────────────────

function onCanvasClick(event) {
  if (!cellClickCallback) return;
  const canvas = renderer.domElement;
  const rect   = canvas.getBoundingClientRect();
  const nx =  ((event.clientX - rect.left) / rect.width)  * 2 - 1;
  const ny = -((event.clientY - rect.top)  / rect.height) * 2 + 1;
  raycaster.setFromCamera({ x: nx, y: ny }, camera);
  const hits = raycaster.intersectObjects(hitBoxes);
  if (hits.length > 0) {
    const { row, col } = hits[0].object.userData;
    cellClickCallback(row, col);
  }
}

function onResize() {
  const canvas = renderer.domElement;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  resizeWaveCanvas();
}

// ── Export ───────────────────────────────────────────────────

export const Garden3D = {
  init,
  setCell,
  clearCell,
  clearAll,
  setPlayhead,
  triggerCell,
  onCellClick,
  connectAnalyser,
  walkAndPlant,
};
