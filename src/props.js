import * as THREE from 'three';
import {
  getTerrainHeight,
  getTerrainNormal,
  getWaterHeight,
  riverCenterX,
  riverHalfWidth,
  getIslandRNorm,
  SPLIT_ROCK_POS,
  WF1_Z_BASE,
  WF2_Z_BASE,
  WF1_CX,
  WF2_CX,
  fbm2D,
} from './riverSpline.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================
// 1. STYLIZED ANGULAR MOSS-CAPPED ROCKS
// ============================================================
function createRockMaterial(textures) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockMap = { value: textures.rockMap };
    shader.uniforms.uGrassMap = { value: textures.grassMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 rwp = modelMatrix * vec4(transformed, 1.0);
        vRockWorldPos = rwp.xyz;
        vRockWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uRockMap;
        uniform sampler2D uGrassMap;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 nAbs = abs(vRockWorldNormal);
        vec3 tri = pow(nAbs, vec3(3.0));
        tri /= max(0.0001, tri.x + tri.y + tri.z);
        vec3 rX = texture2D(uRockMap, vRockWorldPos.zy * 0.42).rgb;
        vec3 rY = texture2D(uRockMap, vRockWorldPos.xz * 0.36).rgb;
        vec3 rZ = texture2D(uRockMap, vRockWorldPos.xy * 0.42).rgb;
        vec3 stoneCol = rX * tri.x + rY * tri.y + rZ * tri.z;

        // Warm ochre cliff tint matching reference video
        stoneCol *= mix(vec3(0.95, 0.84, 0.72), vec3(1.16, 0.96, 0.74), clamp(vRockWorldPos.y * 0.25, 0.0, 1.0));

        // Velvety lush moss cap on upward-facing ledges
        float mossNoise = sin(vRockWorldPos.x * 2.8 + vRockWorldPos.z * 2.3) * 0.09
                        + cos(vRockWorldPos.x * 5.2 - vRockWorldPos.z * 4.4) * 0.05;
        float mossMask = smoothstep(0.46, 0.72, vRockWorldNormal.y + mossNoise);
        vec3 mossCol = texture2D(uGrassMap, vRockWorldPos.xz * 0.55).rgb * vec3(1.04, 1.12, 0.78);

        // Crevice darkening on lower vertical parts
        float lowerShade = smoothstep(-0.3, 1.5, vRockWorldPos.y);
        vec3 finalRock = mix(stoneCol * mix(0.76, 1.0, lowerShade), mossCol, mossMask);

        // Slight green moss lip right under top cap overhang
        float mossEdge = smoothstep(0.32, 0.52, vRockWorldNormal.y + mossNoise) * (1.0 - mossMask);
        finalRock = mix(finalRock, vec3(0.32, 0.42, 0.14), mossEdge * 0.35);

        diffuseColor.rgb *= finalRock;`
      );
  };

  return mat;
}

function createStylizedRockGeometry(rx, ry, rz, seed, options = {}) {
  const { flatTop = true, wedgeBottom = false, detail = 2 } = options;
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;
  const rand = mulberry32(seed);

  // Random planar cuts for crisp painterly angular facets
  const planes = [];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    const limit = 0.70 + rand() * 0.28;
    planes.push({ d, limit });
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);

    // Organic angular displacement
    const n = fbm2D(v.x * 1.9 + seed * 0.37, v.z * 1.9 + v.y * 1.3 - seed * 0.21, 3);
    v.multiplyScalar(0.84 + n * 0.32);

    // Apply subtle planar bevel cuts
    for (const p of planes) {
      const proj = v.dot(p.d);
      if (proj > p.limit) {
        v.addScaledVector(p.d, (p.limit - proj) * 0.65);
      }
    }

    if (flatTop && v.y > 0.56) {
      v.y = 0.56 + (v.y - 0.56) * 0.28;
    }
    if (wedgeBottom) {
      // Sculpt inverted teardrop / prow for the iconic Waterfall 2 split rock!
      const taper = v.y < 0 ? Math.max(0.18, 1.0 + v.y * 0.78) : 1.0 - v.y * 0.14;
      v.x *= taper;
      v.z *= v.y < 0 ? taper * 0.92 : 1.0;
    } else if (v.y < -0.55) {
      v.y = -0.55 + (v.y + 0.55) * 0.4;
    }

    v.x *= rx;
    v.y *= ry;
    v.z *= rz;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildRocks(textures, occupiedCircles) {
  const rockGroup = new THREE.Group();
  rockGroup.name = 'StylizedRocks';
  const rockMat = createRockMaterial(textures);

  const addRock = (x, yOffset, z, rx, ry, rz, rotY, seed, opts = {}) => {
    const baseY = opts.absoluteY !== undefined ? opts.absoluteY : getTerrainHeight(x, z) + yOffset;
    const geo = createStylizedRockGeometry(rx, ry, rz, seed, opts);
    const mesh = new THREE.Mesh(geo, rockMat);
    mesh.position.set(x, baseY, z);
    mesh.rotation.set(opts.rotX || 0, rotY, opts.rotZ || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    rockGroup.add(mesh);
    occupiedCircles.push({ x, z, r: Math.max(rx, rz) * 0.92 });
    return mesh;
  };

  // --- Upper spring framing boulders (cave mouth) ---
  addRock(WF1_CX + 1.45, 0.35, -6.15, 0.95, 1.05, 0.92, 0.4, 101);
  addRock(WF1_CX - 0.92, 0.25, -6.05, 0.85, 0.88, 0.84, -0.5, 102);
  addRock(WF1_CX + 0.35, 0.85, -6.58, 1.25, 0.72, 0.78, 0.15, 103); // Overhead arch cap

  // --- Upper stream flanking boulders ---
  addRock(-1.28, 0.22, -4.35, 0.72, 0.62, 0.75, 0.8, 104);
  addRock(1.72, 0.26, -4.25, 0.82, 0.72, 0.80, -0.3, 105);
  addRock(1.55, 0.18, -3.15, 0.68, 0.56, 0.68, 1.1, 106);

  // --- ICONIC TALL LEFT MONOLITH beside Waterfall 1 & Middle Pool ---
  addRock(-1.75, 0.72, -1.62, 0.96, 1.38, 1.02, 0.28, 201);
  addRock(-2.55, 0.38, -2.05, 0.76, 0.78, 0.82, -0.6, 202);
  addRock(-1.95, 0.24, -0.52, 0.68, 0.62, 0.65, 1.4, 203);

  // --- Multi-tiered stepped RIGHT CLIFF WALL flanking WF1, Mid Pool & WF2 ---
  addRock(1.88, 0.62, -2.10, 0.92, 1.15, 0.96, -0.42, 301);
  addRock(2.45, 0.36, -0.95, 0.84, 0.82, 0.88, 0.75, 302);
  addRock(1.62, 0.32, 0.62, 0.88, 0.88, 0.94, 0.12, 303);
  addRock(2.45, 0.56, 1.05, 0.98, 1.18, 0.96, -0.35, 304);
  addRock(1.88, 0.30, 1.88, 0.86, 0.84, 0.82, 0.92, 305);
  addRock(2.75, 0.24, 2.38, 0.74, 0.64, 0.78, 1.5, 306);

  // --- Left cliff framing Waterfall 2 ---
  addRock(-2.05, 0.48, 0.88, 0.94, 1.08, 0.88, -0.25, 401);
  addRock(-2.72, 0.30, 1.62, 0.82, 0.72, 0.84, 0.65, 402);
  addRock(-1.62, 0.22, 1.95, 0.68, 0.54, 0.62, -0.8, 403);

  // --- ICONIC WATERFALL 2 PROTRUDING SPLIT ROCK ---
  addRock(SPLIT_ROCK_POS.x, 0, SPLIT_ROCK_POS.z, 0.52, 0.78, 0.66, 0.22, 555, {
    absoluteY: SPLIT_ROCK_POS.y,
    wedgeBottom: true,
    flatTop: true,
    detail: 2,
    rotX: 0.06,
  });

  // --- Partially submerged mossy foreground rock in Lower Lagoon ---
  addRock(-2.28, 0, 3.68, 0.68, 0.54, 0.58, 0.52, 601, {
    absoluteY: getWaterHeight(-2.28, 3.68) + 0.06,
  });
  addRock(2.78, 0, 4.18, 0.52, 0.42, 0.48, -0.7, 602, {
    absoluteY: getWaterHeight(2.78, 4.18) + 0.02,
  });

  // --- Submerged & half-submerged riverbed rocks (create crisp depth contours & foam!) ---
  const riverRocks = [
    [0.05, -4.85, 0.32, 0.24, 0.28, 0.02],
    [0.62, -3.15, 0.34, 0.22, 0.26, -0.05],
    [-0.45, -2.55, 0.28, 0.22, 0.24, 0.04],
    [0.75, -0.45, 0.36, 0.26, 0.30, -0.08],
    [-0.85, -0.15, 0.32, 0.24, 0.28, -0.03],
    [0.12, 0.35, 0.26, 0.18, 0.24, -0.18],
    [-1.45, 2.85, 0.38, 0.26, 0.34, -0.22],
    [1.48, 2.92, 0.42, 0.28, 0.38, -0.18],
    [0.52, 3.45, 0.30, 0.20, 0.26, -0.34],
    [-0.68, 3.92, 0.34, 0.22, 0.28, -0.26],
    [1.65, 4.35, 0.34, 0.22, 0.30, -0.06],
    [-1.42, 4.65, 0.30, 0.22, 0.26, -0.04],
  ];
  riverRocks.forEach(([x, z, rx, ry, rz, wyOff], i) => {
    addRock(x, 0, z, rx, ry, rz, i * 1.13, 700 + i, {
      absoluteY: getWaterHeight(x, z) + wyOff,
    });
  });

  // --- Scattered rim stones along the outer rocky edge of the island ---
  const rand = mulberry32(90210);
  for (let i = 0; i < 18; i++) {
    const z = -5.6 + (i / 17) * 11.4;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (Math.abs(riverCenterX(z)) + riverHalfWidth(z) + 0.95 + rand() * 0.9);
    const rNorm = getIslandRNorm(x, z);
    if (rNorm > 0.94 || rNorm < 0.25) continue;
    const s = 0.24 + rand() * 0.28;
    addRock(x, 0.04, z, s * 1.2, s * 0.72, s, rand() * Math.PI * 2, 800 + i);
  }

  return rockGroup;
}

// ============================================================
// 2. HERO DECIDUOUS TREE (Upper-Left Crest)
// ============================================================
function createHeroTree(textures, occupiedCircles) {
  const treeGroup = new THREE.Group();
  treeGroup.name = 'HeroDeciduousTree';

  const tx = -2.05;
  const tz = -4.65;
  const ty = getTerrainHeight(tx, tz) - 0.12;
  treeGroup.position.set(tx, ty, tz);
  occupiedCircles.push({ x: tx, z: tz, r: 1.05 });

  const barkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6b482c'),
    roughness: 0.94,
    metalness: 0.0,
    bumpMap: textures.rockBump,
    bumpScale: 0.03,
  });

  const buildBranch = (pts, rStart, rEnd, radialSegs = 8) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const segs = 16;
    const geo = new THREE.TubeGeometry(curve, segs, 1.0, radialSegs, false);
    const pos = geo.attributes.position;
    const ringSize = radialSegs + 1;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      curve.getPointAt(t, c);
      const radius = rStart + (rEnd - rStart) * Math.pow(t, 0.78);
      for (let j = 0; j <= radialSegs; j++) {
        const idx = i * ringSize + j;
        v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(radius).add(c);
        pos.setXYZ(idx, v.x, v.y, v.z);
      }
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, barkMat);
    m.castShadow = true;
    m.receiveShadow = true;
    treeGroup.add(m);
  };

  // Main gnarled curving trunk
  buildBranch(
    [
      new THREE.Vector3(0, -0.15, 0),
      new THREE.Vector3(0.08, 0.75, 0.06),
      new THREE.Vector3(-0.04, 1.65, 0.14),
      new THREE.Vector3(0.10, 2.35, 0.08),
    ],
    0.26,
    0.11,
    10
  );

  // Root flares
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35;
    buildBranch(
      [
        new THREE.Vector3(Math.cos(ang) * 0.14, 0.32, Math.sin(ang) * 0.14),
        new THREE.Vector3(Math.cos(ang) * 0.42, 0.08, Math.sin(ang) * 0.42),
        new THREE.Vector3(Math.cos(ang) * 0.65, -0.12, Math.sin(ang) * 0.65),
      ],
      0.11,
      0.035,
      6
    );
  }

  // Primary & secondary spreading branches
  const branchSpecs = [
    [[0.02, 1.55, 0.12], [-0.55, 2.05, 0.45], [-0.95, 2.48, 0.65]],
    [[0.04, 1.72, 0.10], [0.68, 2.18, 0.25], [1.18, 2.52, 0.32]],
    [[0.02, 1.85, 0.08], [0.22, 2.45, -0.58], [0.35, 2.88, -0.95]],
    [[-0.02, 1.62, 0.10], [-0.62, 2.22, -0.45], [-1.05, 2.66, -0.78]],
    [[0.08, 2.12, 0.08], [0.18, 2.75, 0.38], [0.28, 3.25, 0.55]],
  ];
  for (const pts of branchSpecs) {
    buildBranch(
      pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      0.105,
      0.03,
      6
    );
  }

  // Billowing canopy of ~230 instanced multi-tone leaf cluster cards with wind sway
  const clusterCount = 230;
  const cardGeo = new THREE.PlaneGeometry(0.92, 0.92);
  const foliageUniforms = { uTime: { value: 0 } };
  const foliageMat = new THREE.MeshStandardMaterial({
    map: textures.leafClusterMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
  });

  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = foliageUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float sway = sin(uTime * 1.45 + instPos.x * 1.8 + instPos.z * 1.3) * 0.055;
        transformed.x += sway * (0.4 + uv.y * 0.6);
        transformed.y += cos(uTime * 1.1 + instPos.z * 2.1) * 0.025;`
      );
  };

  const canopy = new THREE.InstancedMesh(cardGeo, foliageMat, clusterCount);
  canopy.castShadow = true;
  canopy.receiveShadow = true;

  const crownCenters = [
    new THREE.Vector3(0.05, 2.95, 0.05),
    new THREE.Vector3(-0.92, 2.55, 0.52),
    new THREE.Vector3(1.05, 2.58, 0.25),
    new THREE.Vector3(0.28, 2.88, -0.82),
    new THREE.Vector3(-0.92, 2.72, -0.62),
    new THREE.Vector3(0.22, 3.45, 0.20),
    new THREE.Vector3(-0.35, 3.25, -0.15),
    new THREE.Vector3(0.68, 3.12, -0.25),
  ];

  const rand = mulberry32(314159);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const cShadow = new THREE.Color('#235412');
  const cMid = new THREE.Color('#4c961b');
  const cSun = new THREE.Color('#90cc29');

  for (let i = 0; i < clusterCount; i++) {
    const center = crownCenters[Math.floor(rand() * crownCenters.length)];
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rad = Math.pow(rand(), 0.6) * 0.78;
    const lx = center.x + Math.sin(phi) * Math.cos(theta) * rad * 1.05;
    const ly = center.y + Math.cos(phi) * rad * 0.72;
    const lz = center.z + Math.sin(phi) * Math.sin(theta) * rad * 1.05;

    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const s = 0.72 + rand() * 0.68;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    canopy.setMatrixAt(i, dummy.matrix);

    // Sunlit warm golden-lime top, rich emerald mid, deep forest inner shade
    const heightNorm = Math.min(1, Math.max(0, (ly - 2.05) / 1.95));
    const sunSide = Math.min(1, Math.max(0, (lx + 0.9) / 2.2)) * 0.35;
    const lightAmt = Math.min(1, Math.max(0, heightNorm * 0.78 + sunSide + (rand() - 0.5) * 0.22));
    if (lightAmt < 0.45) {
      col.copy(cShadow).lerp(cMid, lightAmt / 0.45);
    } else {
      col.copy(cMid).lerp(cSun, (lightAmt - 0.45) / 0.55);
    }
    canopy.setColorAt(i, col);
  }
  canopy.instanceMatrix.needsUpdate = true;
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;

  treeGroup.add(canopy);
  return { treeGroup, foliageUniforms };
}

// ============================================================
// 3. ARCHED TROPICAL FERN ROSETTES
// ============================================================
function createFerns(textures) {
  const group = new THREE.Group();
  group.name = 'TropicalFerns';

  // Curved arched frond geometry
  const frondGeo = new THREE.PlaneGeometry(0.36, 0.78, 1, 6);
  frondGeo.translate(0, 0.39, 0);
  const fPos = frondGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const y = fPos.getY(i);
    const t = y / 0.78;
    // Outward natural fern arch
    fPos.setZ(i, Math.sin(t * Math.PI * 0.55) * 0.38);
    fPos.setY(i, y - t * t * 0.32);
  }
  frondGeo.computeVertexNormals();

  const fernMat = new THREE.MeshStandardMaterial({
    map: textures.fernMap,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.0,
  });

  const fernLocations = [
    [-1.42, -5.25, 0.95], [1.92, -5.12, 1.05], [-2.55, -3.45, 1.1], [2.45, -3.55, 0.98],
    [-2.48, -2.55, 0.88], [2.62, -2.25, 1.02], [-2.85, -0.78, 1.15], [2.42, -0.22, 0.95],
    [2.78, -0.15, 0.92], [-2.68, 0.25, 1.05], [3.05, 1.65, 1.08], [2.15, 2.38, 1.12],
    [-3.18, 2.32, 1.08], [-3.25, 2.95, 0.95], [3.38, 3.05, 0.98], [-3.48, 4.18, 1.05],
    [3.12, 4.55, 0.92], [-2.45, 5.25, 1.12], [2.25, 5.42, 0.95], [-1.35, -3.72, 0.82],
    [1.62, -1.02, 0.88], [-1.82, 1.22, 0.86], [2.92, 0.45, 0.92], [-3.12, -1.65, 0.94],
  ];

  const rand = mulberry32(424242);
  fernLocations.forEach(([x, z, scale]) => {
    const y = getTerrainHeight(x, z) - 0.03;
    const rosette = new THREE.Group();
    rosette.position.set(x, y, z);
    const frondCount = 7 + Math.floor(rand() * 3);
    for (let f = 0; f < frondCount; f++) {
      const m = new THREE.Mesh(frondGeo, fernMat);
      const ang = (f / frondCount) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      m.rotation.y = ang;
      m.rotation.x = 0.28 + rand() * 0.34;
      const fs = scale * (0.78 + rand() * 0.38);
      m.scale.set(fs, fs, fs);
      m.castShadow = true;
      m.receiveShadow = true;
      rosette.add(m);
    }
    group.add(rosette);
  });

  return group;
}

// ============================================================
// 4. INSTANCED SWAYING GRASS TUFTS
// ============================================================
function createGrassTufts(occupiedCircles) {
  const tuftGeo = new THREE.BufferGeometry();
  // 3 crossed curved blades per tuft
  const verts = [];
  const uvs = [];
  const bladeCount = 3;
  for (let b = 0; b < bladeCount; b++) {
    const ang = (b / bladeCount) * Math.PI;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const w = 0.055;
    const h = 0.24 + (b === 1 ? 0.06 : 0.0);
    const bend = 0.06;

    // Quad 1 (base -> mid)
    const p0 = [-dx * w, 0, -dz * w];
    const p1 = [dx * w, 0, dz * w];
    const p2 = [-dx * w * 0.55 + dz * bend * 0.4, h * 0.55, -dz * w * 0.55 - dx * bend * 0.4];
    const p3 = [dx * w * 0.55 + dz * bend * 0.4, h * 0.55, dz * w * 0.55 - dx * bend * 0.4];
    const pTip = [dz * bend, h, -dx * bend];

    verts.push(...p0, ...p1, ...p3, ...p0, ...p3, ...p2, ...p2, ...p3, ...pTip);
    uvs.push(0, 0, 1, 0, 1, 0.55, 0, 0, 1, 0.55, 0, 0.55, 0, 0.55, 1, 0.55, 0.5, 1);
  }
  tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  tuftGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  tuftGeo.computeVertexNormals();

  const grassUniforms = { uTime: { value: 0 } };
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = grassUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float gSway = sin(uTime * 1.9 + ip.x * 1.7 + ip.z * 1.4) * 0.055 * uv.y * uv.y;
        transformed.x += gSway;
        transformed.z += gSway * 0.5;`
      );
  };

  const maxCount = 380;
  const matrices = [];
  const colors = [];
  const rand = mulberry32(777555);
  const dummy = new THREE.Object3D();
  const cA = new THREE.Color('#5a981f');
  const cB = new THREE.Color('#97c934');
  const cC = new THREE.Color('#3f7815');

  for (let i = 0; i < 1600 && matrices.length < maxCount; i++) {
    const z = -6.2 + rand() * 10.6;
    const x = (rand() * 2 - 1) * 4.4;
    const rNorm = getIslandRNorm(x, z);
    if (rNorm > 0.90) continue;

    const cx = riverCenterX(z);
    const hw = riverHalfWidth(z);
    if (Math.abs(x - cx) < hw + 0.25 && z < 5.3) continue;

    const y = getTerrainHeight(x, z);
    const wy = getWaterHeight(x, z);
    if (y < wy + 0.14) continue;
    const n = getTerrainNormal(x, z);
    if (n.y < 0.72) continue;

    let insideRock = false;
    for (let k = 0; k < occupiedCircles.length; k++) {
      const c = occupiedCircles[k];
      if (Math.hypot(x - c.x, z - c.z) < c.r * 0.78) {
        insideRock = true;
        break;
      }
    }
    if (insideRock) continue;

    dummy.position.set(x, y - 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const sc = 0.75 + rand() * 0.75;
    dummy.scale.set(sc, sc * (0.85 + rand() * 0.45), sc);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());

    const t = rand();
    const col = t < 0.5 ? cA.clone().lerp(cB, t * 2) : cA.clone().lerp(cC, (t - 0.5) * 2);
    colors.push(col);
  }

  const mesh = new THREE.InstancedMesh(tuftGeo, grassMat, matrices.length);
  mesh.name = 'GrassTufts';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, colors[i]);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return { mesh, grassUniforms };
}

// ============================================================
// 5. INSTANCED 3D RIVER PEBBLES (Under water & dry shore!)
// ============================================================
function createRiverPebbles() {
  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  // Flatten into natural smooth water-worn pebble ellipsoid
  geo.scale(1.0, 0.48, 0.78);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.04,
  });

  const maxCount = 460;
  const matrices = [];
  const colors = [];
  const rand = mulberry32(123456);
  const dummy = new THREE.Object3D();

  const palette = [
    new THREE.Color('#c7b593'),
    new THREE.Color('#b09973'),
    new THREE.Color('#8e8573'),
    new THREE.Color('#6f7a74'),
    new THREE.Color('#5a6360'),
    new THREE.Color('#d2c4a8'),
    new THREE.Color('#9c7d5e'),
    new THREE.Color('#524c44'),
  ];

  for (let i = 0; i < 1800 && matrices.length < maxCount; i++) {
    // Bias pebbles toward lower lagoon, shorelines, and front gravel beach
    const inFront = rand() < 0.78;
    const z = inFront ? 1.4 + rand() * 5.2 : -5.6 + rand() * 7.2;
    const cx = riverCenterX(z);
    const hw = riverHalfWidth(z);
    const maxSpread = z > 4.2 ? 4.3 : hw + 0.55;
    const x = cx + (rand() * 2 - 1) * maxSpread;
    if (getIslandRNorm(x, z) > 0.90) continue;

    // Keep clear of waterfall vertical curtains
    if (Math.abs(z - WF1_Z_BASE) < 0.45 || Math.abs(z - WF2_Z_BASE) < 0.48) continue;

    const y = getTerrainHeight(x, z);
    const wy = getWaterHeight(x, z);
    // Avoid steep cliff banks
    const n = getTerrainNormal(x, z);
    if (n.y < 0.76) continue;

    const sx = 0.065 + rand() * 0.145;
    const sy = sx * (0.55 + rand() * 0.35);
    const sz = sx * (0.72 + rand() * 0.42);
    dummy.position.set(x, y + sy * 0.12, z);
    dummy.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());

    const baseCol = palette[Math.floor(rand() * palette.length)].clone();
    // Slightly darker if submerged underwater
    if (y < wy) baseCol.multiplyScalar(0.84);
    colors.push(baseCol);
  }

  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  mesh.name = 'RiverPebbles3D';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, colors[i]);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

export function createIslandProps(textures) {
  const group = new THREE.Group();
  group.name = 'IslandProps';

  const occupiedCircles = [];
  const rocks = buildRocks(textures, occupiedCircles);
  const { treeGroup, foliageUniforms } = createHeroTree(textures, occupiedCircles);
  const ferns = createFerns(textures);
  const { mesh: grassTufts, grassUniforms } = createGrassTufts(occupiedCircles);
  const pebbles = createRiverPebbles();

  group.add(rocks);
  group.add(treeGroup);
  group.add(ferns);
  group.add(grassTufts);
  group.add(pebbles);

  function update(time) {
    foliageUniforms.uTime.value = time;
    grassUniforms.uTime.value = time;
  }

  return { group, update };
}
