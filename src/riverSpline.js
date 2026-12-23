import * as THREE from 'three';

// Shared deterministic noise helpers
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function smoothNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise2D(x * freq, z * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

export function smootherstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// ============================================================
// SHARED LANDMARK CONSTANTS
// ============================================================
export const ISLAND_Z_MIN = -7.15;
export const ISLAND_Z_MAX = 7.15;
export const ISLAND_HALF_Z = 7.15;

export const WF1_Z_BASE = -1.68;
export const WF2_Z_BASE = 1.20;
export const WF_HALF_LEN = 0.34;

export const RIVER_Z_MIN = -6.28;
export const RIVER_Z_MAX = 5.95;

// Exact centerline coordinates at key Z locations
export const WF1_CX = riverCenterX(WF1_Z_BASE);
export const WF2_CX = riverCenterX(WF2_Z_BASE);

export const WATERFALL1_IMPACT = new THREE.Vector3(WF1_CX, 1.35, WF1_Z_BASE + 0.52);
export const WATERFALL2_IMPACT = new THREE.Vector3(WF2_CX, 0.02, WF2_Z_BASE + 0.56);

// Iconic protruding split rock inside Waterfall 2 curtain
export const SPLIT_ROCK_POS = new THREE.Vector3(WF2_CX + 0.05, 0.76, WF2_Z_BASE + 0.14);

// ============================================================
// ISLAND SILHOUETTE (Pear / Teardrop Floating Island)
// ============================================================
export function islandHalfWidth(z) {
  const t = clamp((z - ISLAND_Z_MIN) / (ISLAND_Z_MAX - ISLAND_Z_MIN), 0.0, 1.0);
  // Base oval envelope
  const zn = (z / ISLAND_HALF_Z);
  const oval = Math.sqrt(Math.max(0.0, 1.0 - zn * zn));
  // Pear/teardrop widening towards the front lagoon (t ~ 0.72)
  const widthProfile = lerp(2.85, 5.05, smoothstep(0.04, 0.78, t));
  // Slight shoulder pinch near the middle falls for sculpted diorama silhouette
  const shoulder = 1.0 + 0.06 * Math.sin(t * Math.PI * 2.0 - 0.5) - 0.05 * Math.exp(-Math.pow((t - 0.36) / 0.14, 2));
  return Math.max(0.001, oval * widthProfile * shoulder);
}

/**
 * Maps a point on the squircle [-1, 1]^2 to a smooth pear-shaped island (x, z)
 * with organic sculpted perimeter ripple.
 */
export function mapSquircleToIsland(sx, sz) {
  // Elliptical grid mapping (square -> unit disc with uniform density)
  const dx = sx * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sz * sz));
  const dz = sz * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sx * sx));
  const rNorm = Math.min(1.0, Math.hypot(dx, dz));
  const angle = Math.atan2(dz, dx);

  // Subtle organic coastline undulation stronger near the rim
  const edgeWave =
    0.16 * Math.sin(angle * 3.0 + 0.55) +
    0.10 * Math.cos(angle * 5.0 - 0.90) +
    0.05 * Math.sin(angle * 7.0 + 1.40);
  const radialScale = 1.0 + edgeWave * 0.08 * smoothstep(0.2, 1.0, rNorm);

  const z = dz * ISLAND_HALF_Z * (1.0 + 0.018 * Math.cos(angle * 4.0) * smoothstep(0.25, 1.0, rNorm));
  const hw = islandHalfWidth(clamp(z, ISLAND_Z_MIN + 0.01, ISLAND_Z_MAX - 0.01));
  // For exact disc boundary mapping: dx^2 + dz^2 = rNorm^2 => normalize x by sqrt(1 - dz^2)
  const discHalfW = Math.sqrt(Math.max(1e-6, 1.0 - Math.min(0.99999, dz * dz)));
  const uNorm = dx / discHalfW;
  const x = uNorm * hw * radialScale + 0.14 * Math.sin(z * 0.35 + 0.4) * smoothstep(0.1, 0.9, rNorm);

  return { x, z, rNorm, angle, dx, dz };
}

/**
 * Estimates normalized radial distance [0..1+] for arbitrary (x, z)
 */
export function getIslandRNorm(x, z) {
  const zn = clamp(z / ISLAND_HALF_Z, -0.999, 0.999);
  const hw = Math.max(0.25, islandHalfWidth(z));
  const xn = x / hw;
  return Math.hypot(xn * Math.sqrt(Math.max(0.05, 1.0 - zn * zn)), zn);
}

// ============================================================
// RIVER CENTERLINE, WIDTH & WATERFALL LIPS
// ============================================================
export function riverCenterX(z) {
  // S-curve matching the reference video: upper-right -> mid-center -> slightly left -> wide front center
  const a = 0.68 * Math.exp(-Math.pow((z + 6.0) / 1.9, 2));
  const b = 0.24 * Math.sin((z + 3.4) * 0.72) * smoothstep(-6.2, -3.5, z) * (1.0 - smoothstep(1.2, 4.5, z));
  const c = -0.34 * Math.exp(-Math.pow((z - 1.15) / 1.65, 2));
  const d = 0.12 * Math.exp(-Math.pow((z - 3.65) / 2.2, 2));
  return a + b + c + d;
}

export function riverHalfWidth(z) {
  // Narrow upper stream -> medium pools -> wide lower lagoon -> closed rounded front
  const base =
    lerp(0.82, 1.18, smoothstep(-6.3, -2.5, z)) +
    0.44 * Math.exp(-Math.pow((z + 0.20) / 1.15, 2)) + // Middle pool bulge
    2.25 * Math.exp(-Math.pow((z - 3.65) / 1.65, 2));  // Wide lower lagoon

  // Slight organic pinch right at WF1 lip so water pours dramatically
  const wf1Pinch = 1.0 - 0.12 * Math.exp(-Math.pow((z - WF1_Z_BASE) / 0.55, 2));
  // Smooth front shore closure around z = 5.65
  const frontClose = 1.0 - smootherstep(4.55, 5.75, z);
  return Math.max(0.18, base * wf1Pinch * Math.max(0.0, frontClose));
}

export function waterfall1LipZ(x) {
  const hw = 1.35;
  const u = (x - WF1_CX) / hw;
  const bow = Math.max(0.0, 1.0 - u * u);
  return WF1_Z_BASE + 0.16 * bow;
}

export function waterfall2LipZ(x) {
  const hw = 1.80;
  const u = (x - WF2_CX) / hw;
  const bow = Math.max(0.0, 1.0 - u * u);
  return WF2_Z_BASE + 0.22 * bow;
}

// ============================================================
// 3-TIER WATER SURFACE ELEVATION
// ============================================================
export function getWaterHeight(x, z) {
  const zw1 = waterfall1LipZ(x);
  const zw2 = waterfall2LipZ(x);

  // Subtle slope along pools so streams feel alive
  const tier1 = lerp(2.86, 2.62, clamp((z - RIVER_Z_MIN) / Math.max(0.01, (zw1 - WF_HALF_LEN) - RIVER_Z_MIN), 0.0, 1.0));
  const tier2 = lerp(1.36, 1.28, clamp((z - (zw1 + WF_HALF_LEN)) / Math.max(0.01, (zw2 - WF_HALF_LEN) - (zw1 + WF_HALF_LEN)), 0.0, 1.0));
  const tier3 = 0.0;

  const drop1 = smootherstep(zw1 - WF_HALF_LEN, zw1 + WF_HALF_LEN, z);
  const drop2 = smootherstep(zw2 - WF_HALF_LEN, zw2 + WF_HALF_LEN, z);

  let y = lerp(tier1, tier2, drop1);
  y = lerp(y, tier3, drop2);
  return y;
}

// ============================================================
// TERRAIN ELEVATION & RIVERBED CARVING
// ============================================================
export function getTerrainHeight(x, z) {
  const cx = riverCenterX(z);
  const hw = riverHalfWidth(z);
  const distFromRiver = Math.abs(x - cx);
  const rNorm = getIslandRNorm(x, z);

  // Base terraced island profile (high at back hills, tapering to low beach at front)
  const backProgress = 1.0 - smoothstep(-6.2, 5.2, z);
  let baseY = lerp(0.32, 3.22, Math.pow(backProgress, 0.88));

  // Add subtle natural terrace steps to match the waterfall tiers
  const terrace1 = smootherstep(-2.4, -1.35, z);
  const terrace2 = smootherstep(0.55, 1.75, z);
  baseY = lerp(3.30, 2.15, terrace1);
  baseY = lerp(baseY, 0.42, terrace2);

  // Upper-left hero tree mound for scenic framing
  const treeMound = 0.85 * Math.exp(-(Math.pow((x + 2.15) / 1.8, 2) + Math.pow((z + 4.55) / 1.9, 2)));
  // Upper-right spring ridge flanking the cave mouth
  const springRidge = 0.65 * Math.exp(-(Math.pow((x - 2.10) / 1.5, 2) + Math.pow((z + 5.10) / 1.8, 2)));
  // Mid-left grassy bank behind monolith
  const midLeftBank = 0.48 * Math.exp(-(Math.pow((x + 2.45) / 1.5, 2) + Math.pow((z + 0.60) / 1.9, 2)));
  // Mid-right verdant terrace
  const midRightBank = 0.52 * Math.exp(-(Math.pow((x - 2.55) / 1.6, 2) + Math.pow((z + 0.15) / 2.2, 2)));
  // Front-left & front-right gentle gravelly lips around lagoon
  const frontLip = 0.12 * Math.exp(-(Math.pow((x) / 3.2, 2) + Math.pow((z - 6.0) / 1.1, 2)));

  // Organic rolling hill undulation
  const hillNoise = (fbm2D(x * 0.42 + 7.1, z * 0.42 + 3.4, 4) - 0.5) * 0.48;
  const fineNoise = (smoothNoise2D(x * 1.45 - 2.3, z * 1.45 + 5.7) - 0.5) * 0.11;

  baseY += treeMound + springRidge + midLeftBank + midRightBank + frontLip + hillNoise + fineNoise;

  // Keep back rim nicely elevated behind the spring head
  if (z < -5.8) {
    baseY += 0.35 * smoothstep(-5.8, -6.9, z);
  }

  // ---- RIVERBED CARVING ----
  // Shift the terrain waterfall step slightly BACKWARD (z + 0.28) so the rock ledge
  // sits cleanly behind both falling water sheets (zero clipping through the curtain!).
  const bedWaterRef = getWaterHeight(x, z + 0.28);

  // Also ensure the front lagoon closes cleanly into a curved oval basin
  const frontCutoff = smoothstep(4.55, 5.75, z);
  const lateralMask = 1.0 - smootherstep(hw - 0.18, hw + 0.88, distFromRiver);
  const springBackMask = smoothstep(-6.75, -6.05, z);
  const carveMask = lateralMask * (1.0 - frontCutoff * 0.96) * springBackMask;

  if (carveMask > 0.001) {
    // Organic bed depth profile matching each tier + sandbars in the lower lagoon
    const tier1Depth = 0.52;
    const tier2Depth = 0.90;
    const sandbarNoise = (fbm2D(x * 0.72 + 11.4, z * 0.72 - 4.2, 3) - 0.45) * 0.46;
    const lagoonCenterFactor = Math.exp(-Math.pow((x - 0.1) / 2.2, 2) - Math.pow((z - 3.35) / 1.7, 2));
    // Two distinct deep channels in lower lagoon for gorgeous Stage 3 depth contours
    const deepChannelA = 0.38 * Math.exp(-Math.pow((x + 0.85) / 1.05, 2) - Math.pow((z - 3.15) / 1.15, 2));
    const deepChannelB = 0.42 * Math.exp(-Math.pow((x - 0.95) / 1.10, 2) - Math.pow((z - 3.75) / 1.10, 2));
    const tier3Depth = clamp(0.18 + 0.58 * lagoonCenterFactor + deepChannelA + deepChannelB + sandbarNoise, 0.06, 1.18);

    // Subtle plunge pool bowls immediately beneath each waterfall
    const plunge1 = 0.32 * Math.exp(-Math.pow((x - WF1_CX) / 1.15, 2) - Math.pow((z - (WF1_Z_BASE + 0.65)) / 0.65, 2));
    const plunge2 = 0.36 * Math.exp(-Math.pow((x - WF2_CX) / 1.45, 2) - Math.pow((z - (WF2_Z_BASE + 0.72)) / 0.75, 2));

    const d1 = smootherstep(waterfall1LipZ(x) - 0.30, waterfall1LipZ(x) + 0.25, z + 0.28);
    const d2 = smootherstep(waterfall2LipZ(x) - 0.30, waterfall2LipZ(x) + 0.25, z + 0.28);
    let targetDepth = lerp(tier1Depth, tier2Depth, d1);
    targetDepth = lerp(targetDepth, tier3Depth, d2);
    targetDepth += plunge1 + plunge2;

    // Taper depth to zero smoothly near the banks so shoreline rises gently
    const shoreTaper = smootherstep(hw + 0.12, Math.max(0.05, hw - 0.95), distFromRiver);
    const edgeRipple = (smoothNoise2D(x * 1.1 + 4.1, z * 1.1 - 8.2) - 0.5) * 0.14;
    const carvedY = bedWaterRef - (targetDepth * (0.28 + 0.72 * shoreTaper)) + edgeRipple * shoreTaper;

    // Smoothly blend terrain down to carved riverbed (also ensure dry shoreline right outside water)
    baseY = lerp(baseY, Math.min(baseY, carvedY), smootherstep(0.0, 0.85, carveMask));
  }

  // Smooth beach floor around the lower lagoon rim so pebbles read clearly
  const beachRegion = smoothstep(2.0, 4.8, z) * (1.0 - smoothstep(hw + 1.9, hw + 3.2, distFromRiver));
  const beachLevel = 0.28 + (smoothNoise2D(x * 0.9, z * 0.9) - 0.5) * 0.08;
  if (z > 4.2 && baseY > beachLevel) {
    baseY = lerp(baseY, beachLevel, beachRegion * smoothstep(4.2, 5.6, z) * 0.75);
  }

  // Gentle outer rim bevel so top surface rolls cleanly into the cliff underside
  const rimBevel = smoothstep(0.86, 1.0, rNorm);
  baseY -= rimBevel * 0.22;

  return baseY;
}

export function getTerrainNormal(x, z, eps = 0.08) {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2.0 * eps, hD - hU).normalize();
}

/**
 * Returns normalized splat weights [grass, pebble, sand, rock] + wetness [0..1]
 */
export function getSplatWeights(x, z, y, normalY, rNorm) {
  const waterY = getWaterHeight(x, z);
  const cx = riverCenterX(z);
  const hw = riverHalfWidth(z);
  const distRiver = Math.abs(x - cx);
  const heightAboveWater = y - waterY;

  const isRiverZone = smoothstep(hw + 0.75, hw - 0.25, distRiver) * (1.0 - smoothstep(5.4, 6.2, z));
  const isFrontBeach = smoothstep(3.8, 5.4, z);

  // Noise for organic transitions between grass, sand, pebble, and rock
  const n = (fbm2D(x * 0.85 + 2.5, z * 0.85 - 1.9, 3) - 0.5) * 0.24;

  // Rock on steep slopes and outer cliff rim
  let rock = smoothstep(0.84, 0.52, normalY + n * 0.35);
  rock = Math.max(rock, smoothstep(0.90, 0.99, rNorm) * 0.85);

  // Wet pebbled riverbed & lower beach apron
  let pebble = 0.0;
  if (z < 5.95) {
    const inBed = isRiverZone * smoothstep(0.55, -0.05, heightAboveWater + n * 0.4);
    pebble = Math.max(inBed, isFrontBeach * smoothstep(0.75, 0.15, heightAboveWater));
  }

  // Warm sandy rim right around shoreline transitions & gravelly upper front
  let sand = smoothstep(0.45, 0.05, Math.abs(heightAboveWater - 0.12)) * (isRiverZone + isFrontBeach) * 0.75;
  sand += isFrontBeach * (0.45 + n * 0.4) * (1.0 - rock * 0.7);
  sand = clamp(sand, 0.0, 1.0);

  // Lush mossy grass everywhere else on flatter upper ground
  let grass = clamp(1.0 - Math.max(rock * 1.15, pebble * 1.1, sand * 0.65), 0.0, 1.0);

  // Normalize weights so they sum to 1.0
  const sum = Math.max(0.0001, grass + pebble + sand + rock);
  grass /= sum;
  pebble /= sum;
  sand /= sum;
  rock /= sum;

  // Wetness factor for darker glossy river stones & wet waterfall splash zone
  let wetness = smoothstep(0.28, -0.04, heightAboveWater) * isRiverZone;
  if (z > 4.6) wetness *= (1.0 - smoothstep(4.6, 5.9, z) * 0.75);
  wetness = clamp(wetness, 0.0, 1.0);

  return { grass, pebble, sand, rock, wetness };
}

// ============================================================
// ADAPTIVE WATER RIBBON GEOMETRY GENERATOR
// ============================================================
export function createWaterGeometry() {
  // Adaptive Z sampling proportional to 3D arc length so waterfalls get dense smooth rows
  const sampleCountFine = 900;
  const fineZ = [];
  const fineArc = [];
  let accumArc = 0;

  for (let i = 0; i <= sampleCountFine; i++) {
    const t = i / sampleCountFine;
    const z = lerp(RIVER_Z_MIN, RIVER_Z_MAX, t);
    const cx = riverCenterX(z);
    const y = getWaterHeight(cx, z);
    if (i > 0) {
      const pz = fineZ[i - 1];
      const pcx = riverCenterX(pz);
      const py = getWaterHeight(pcx, pz);
      const ds = Math.hypot(cx - pcx, y - py, z - pz);
      accumArc += ds;
    }
    fineZ.push(z);
    fineArc.push(accumArc);
  }

  const NZ = 172;
  const NU = 50;
  const totalArc = accumArc;
  const rowZ = new Float32Array(NZ + 1);
  const rowArc = new Float32Array(NZ + 1);

  let cursor = 0;
  for (let i = 0; i <= NZ; i++) {
    const targetArc = (i / NZ) * totalArc;
    while (cursor < sampleCountFine - 1 && fineArc[cursor + 1] < targetArc) {
      cursor++;
    }
    const a0 = fineArc[cursor];
    const a1 = fineArc[cursor + 1];
    const frac = a1 > a0 ? (targetArc - a0) / (a1 - a0) : 0;
    rowZ[i] = lerp(fineZ[cursor], fineZ[cursor + 1], frac);
    rowArc[i] = targetArc;
  }

  const vertCount = (NZ + 1) * (NU + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const flowUVs = new Float32Array(vertCount * 2);
  const progressArr = new Float32Array(vertCount);
  const splashArr = new Float32Array(vertCount);
  const lipArr = new Float32Array(vertCount);
  const poolDistArr = new Float32Array(vertCount * 2);

  const tileScale = 0.85;

  for (let i = 0; i <= NZ; i++) {
    const zBase = rowZ[i];
    const cx = riverCenterX(zBase);
    const arcY = rowArc[i];
    const prog = arcY / totalArc;

    // Expand slightly wider than riverbed so water tucks cleanly into sloped banks
    const hwBase = riverHalfWidth(zBase);
    const frontTuck = smoothstep(4.85, 5.95, zBase);
    const extraMargin = lerp(0.54, 0.08, frontTuck);
    const maxSafeHW = Math.max(0.25, islandHalfWidth(zBase) * 0.84);
    const hw = Math.min(maxSafeHW, hwBase + extraMargin);

    for (let j = 0; j <= NU; j++) {
      const u = j / NU; // 0..1 left-to-right
      const side = u * 2.0 - 1.0; // -1..+1
      const px = cx + side * hw;
      const pz = zBase;
      let py = getWaterHeight(px, pz);

      // Gentle downward tuck at the very far front rim so zero edge pokes above gravel
      if (pz > 5.45) {
        py -= smoothstep(5.45, 5.95, pz) * 0.22;
      }

      const idx = i * (NU + 1) + j;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = prog;

      // Distortion-free world-proportioned flow UVs (square checker tiles everywhere!)
      flowUVs[idx * 2] = (px - cx) / tileScale;
      flowUVs[idx * 2 + 1] = arcY / tileScale;

      progressArr[idx] = prog;

      // Curved waterfall lip distances for splash & lip foam attributes
      const zw1 = waterfall1LipZ(px);
      const zw2 = waterfall2LipZ(px);

      // Plunge pool splash intensity right beneath each waterfall drop
      const s1 = Math.exp(-Math.pow((pz - (zw1 + 0.56)) / 0.48, 2)) * (1.0 - smoothstep(1.1, 1.8, Math.abs(px - WF1_CX)));
      const s2 = Math.exp(-Math.pow((pz - (zw2 + 0.62)) / 0.54, 2)) * (1.0 - smoothstep(1.5, 2.3, Math.abs(px - WF2_CX)));
      splashArr[idx] = clamp(Math.max(s1, s2), 0.0, 1.0);

      // Upper lip crest glow/foam band right before rolling over each drop
      const l1 = Math.exp(-Math.pow((pz - (zw1 - 0.16)) / 0.22, 2)) * (1.0 - smoothstep(1.1, 1.7, Math.abs(px - WF1_CX)));
      const l2 = Math.exp(-Math.pow((pz - (zw2 - 0.16)) / 0.24, 2)) * (1.0 - smoothstep(1.5, 2.2, Math.abs(px - WF2_CX)));
      lipArr[idx] = clamp(Math.max(l1, l2), 0.0, 1.0);

      // Distances to plunge impact centers for concentric ripple rings
      poolDistArr[idx * 2] = Math.hypot(px - WATERFALL1_IMPACT.x, pz - WATERFALL1_IMPACT.z);
      poolDistArr[idx * 2 + 1] = Math.hypot(px - WATERFALL2_IMPACT.x, pz - WATERFALL2_IMPACT.z);
    }
  }

  // CRITICAL winding order: i increases back-to-front (+Z), j increases left-to-right (+X)
  // Triangles (a, b, d) and (b, c, d) yield +Y normals on pools and +Z outward normals on waterfalls!
  const indices = new Uint32Array(NZ * NU * 6);
  let ptr = 0;
  for (let i = 0; i < NZ; i++) {
    for (let j = 0; j < NU; j++) {
      const a = i * (NU + 1) + j;
      const b = (i + 1) * (NU + 1) + j;
      const c = (i + 1) * (NU + 1) + (j + 1);
      const d = i * (NU + 1) + (j + 1);
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aFlowUV', new THREE.BufferAttribute(flowUVs, 2));
  geometry.setAttribute('aProgress', new THREE.BufferAttribute(progressArr, 1));
  geometry.setAttribute('aSplash', new THREE.BufferAttribute(splashArr, 1));
  geometry.setAttribute('aLip', new THREE.BufferAttribute(lipArr, 1));
  geometry.setAttribute('aPoolDist', new THREE.BufferAttribute(poolDistArr, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  geometry.computeVertexNormals();

  // Store slope attribute computed directly from smooth vertex normals
  const normals = geometry.attributes.normal.array;
  const slopeArr = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    const ny = Math.max(0.0, normals[i * 3 + 1]);
    slopeArr[i] = smoothstep(0.16, 0.68, 1.0 - ny);
  }
  geometry.setAttribute('aSlope', new THREE.BufferAttribute(slopeArr, 1));

  return geometry;
}
