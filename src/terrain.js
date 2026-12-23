import * as THREE from 'three';
import {
  mapSquircleToIsland,
  getTerrainHeight,
  getTerrainNormal,
  getSplatWeights,
  fbm2D,
  smoothstep,
} from './riverSpline.js';

function buildTopTerrainGeometry(gridN = 148) {
  const vertsPerSide = gridN + 1;
  const vertCount = vertsPerSide * vertsPerSide;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const splats = new Float32Array(vertCount * 4);
  const wetnessArr = new Float32Array(vertCount);
  const aoArr = new Float32Array(vertCount);

  for (let iz = 0; iz <= gridN; iz++) {
    const sz = (iz / gridN) * 2.0 - 1.0; // -1 (back) .. +1 (front)
    for (let ix = 0; ix <= gridN; ix++) {
      const sx = (ix / gridN) * 2.0 - 1.0; // -1 (left) .. +1 (right)
      const { x, z, rNorm } = mapSquircleToIsland(sx, sz);
      const y = getTerrainHeight(x, z);
      const n = getTerrainNormal(x, z, 0.09);
      const sw = getSplatWeights(x, z, y, n.y, rNorm);

      const idx = iz * vertsPerSide + ix;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = x * 0.25;
      uvs[idx * 2 + 1] = z * 0.25;

      splats[idx * 4] = sw.grass;
      splats[idx * 4 + 1] = sw.pebble;
      splats[idx * 4 + 2] = sw.sand;
      splats[idx * 4 + 3] = sw.rock;

      wetnessArr[idx] = sw.wetness;
      aoArr[idx] = 1.0 - smoothstep(0.92, 1.0, rNorm) * 0.2;
    }
  }

  // CCW winding when viewed from +Y: iz increases (+Z), ix increases (+X)
  const indices = new Uint32Array(gridN * gridN * 6);
  let ptr = 0;
  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = iz * vertsPerSide + ix;
      const b = (iz + 1) * vertsPerSide + ix;
      const c = (iz + 1) * vertsPerSide + (ix + 1);
      const d = iz * vertsPerSide + (ix + 1);
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splats, 4));
  geo.setAttribute('aWetness', new THREE.BufferAttribute(wetnessArr, 1));
  geo.setAttribute('aAO', new THREE.BufferAttribute(aoArr, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  // Extract ordered clockwise perimeter ring (looking from +Y) so cliff extrudes outward
  const perimeter = [];
  // Top edge (iz = 0): ix 0 -> gridN
  for (let ix = 0; ix < gridN; ix++) {
    const idx = ix;
    perimeter.push([positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]]);
  }
  // Right edge (ix = gridN): iz 0 -> gridN
  for (let iz = 0; iz < gridN; iz++) {
    const idx = iz * vertsPerSide + gridN;
    perimeter.push([positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]]);
  }
  // Bottom edge (iz = gridN): ix gridN -> 0
  for (let ix = gridN; ix > 0; ix--) {
    const idx = gridN * vertsPerSide + ix;
    perimeter.push([positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]]);
  }
  // Left edge (ix = 0): iz gridN -> 0
  for (let iz = gridN; iz > 0; iz--) {
    const idx = iz * vertsPerSide;
    perimeter.push([positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]]);
  }

  return { geometry: geo, perimeter };
}

function buildUndersideCliffGeometry(perimeter) {
  const segCount = perimeter.length;
  const rings = 8; // 0 = exact rim matching top mesh, rings = tapered bottom keel
  const cols = segCount + 1; // Duplicate last point to close ring cleanly
  const vertCount = (rings + 1) * cols + 1; // +1 bottom center vertex

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const splats = new Float32Array(vertCount * 4);
  const wetnessArr = new Float32Array(vertCount);
  const aoArr = new Float32Array(vertCount);

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 at top rim, 1 at bottom cap edge
    const taper = 1.0 - Math.pow(t, 1.55) * 0.72;

    for (let c = 0; c <= segCount; c++) {
      const p = perimeter[c % segCount];
      const baseX = p[0];
      const baseY = p[1];
      const baseZ = p[2];

      // Deeper sculpted rock keel under tall back hills, shallower under front beach
      const backDepthBias = smoothstep(5.5, -5.5, baseZ) * 1.4;
      const totalDepth = 1.95 + backDepthBias;

      // Craggy horizontal ledge wobble stronger in middle rings
      const cragEnv = Math.sin(t * Math.PI);
      const n1 = (fbm2D(baseX * 0.85 + r * 0.45, baseZ * 0.85 - r * 0.35, 3) - 0.5);
      const cragRadial = 1.0 + n1 * 0.14 * cragEnv;
      const cragY = n1 * 0.32 * cragEnv;

      // Slight shelf bevel right below the grass rim
      const yDrop = Math.pow(t, 1.12) * totalDepth;
      const px = baseX * taper * cragRadial;
      const pz = baseZ * taper * cragRadial;
      const py = baseY - yDrop + cragY;

      const idx = r * cols + c;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;

      uvs[idx * 2] = (c / segCount) * 8.0;
      uvs[idx * 2 + 1] = t * 2.0;

      // Top rim blends softly from warm earthy rock into full cliff strata
      const rimGrass = (1.0 - smoothstep(0.0, 0.24, t)) * (baseZ > 4.2 ? 0.0 : 0.42);
      const rimSand = (1.0 - smoothstep(0.0, 0.22, t)) * (baseZ > 4.2 ? 0.45 : 0.0);
      const rock = 1.0 - rimGrass - rimSand;
      splats[idx * 4] = rimGrass;
      splats[idx * 4 + 1] = 0.0;
      splats[idx * 4 + 2] = rimSand;
      splats[idx * 4 + 3] = rock;

      wetnessArr[idx] = 0.0;
      // Rich underside ambient occlusion gradient
      aoArr[idx] = 1.0 - Math.pow(t, 0.9) * 0.62;
    }
  }

  // Bottom center cap vertex
  const centerIdx = (rings + 1) * cols;
  positions[centerIdx * 3] = 0.0;
  positions[centerIdx * 3 + 1] = -2.25;
  positions[centerIdx * 3 + 2] = -0.35;
  uvs[centerIdx * 2] = 0.0;
  uvs[centerIdx * 2 + 1] = 0.0;
  splats[centerIdx * 4] = 0.0;
  splats[centerIdx * 4 + 1] = 0.0;
  splats[centerIdx * 4 + 2] = 0.0;
  splats[centerIdx * 4 + 3] = 1.0;
  wetnessArr[centerIdx] = 0.0;
  aoArr[centerIdx] = 0.30;

  // Triangle winding: perimeter is ordered CW viewed from +Y, so going down (r -> r+1)
  // outward normals use (a, d, b) and (b, d, c)
  const triCount = rings * segCount * 2 + segCount;
  const indices = new Uint32Array(triCount * 3);
  let ptr = 0;

  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < segCount; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = e;
    }
  }

  // Close bottom keel cap facing downward (-Y)
  for (let c = 0; c < segCount; c++) {
    const d = rings * cols + c;
    const e = rings * cols + (c + 1);
    indices[ptr++] = d;
    indices[ptr++] = centerIdx;
    indices[ptr++] = e;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splats, 4));
  geo.setAttribute('aWetness', new THREE.BufferAttribute(wetnessArr, 1));
  geo.setAttribute('aAO', new THREE.BufferAttribute(aoArr, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

function createTerrainMaterial(textures) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassMap = { value: textures.grassMap };
    shader.uniforms.uPebbleMap = { value: textures.pebbleMap };
    shader.uniforms.uSandMap = { value: textures.sandMap };
    shader.uniforms.uRockMap = { value: textures.rockMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aSplat;
        attribute float aWetness;
        attribute float aAO;
        varying vec4 vSplat;
        varying float vWetness;
        varying float vAO;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSplat = aSplat;
        vWetness = aWetness;
        vAO = aAO;
        vec4 tWorldPos = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = tWorldPos.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uGrassMap;
        uniform sampler2D uPebbleMap;
        uniform sampler2D uSandMap;
        uniform sampler2D uRockMap;
        varying vec4 vSplat;
        varying float vWetness;
        varying float vAO;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 uvGrass = vTerrainWorldPos.xz * 0.34;
        vec2 uvPebble = vTerrainWorldPos.xz * 0.56;
        vec2 uvSand = vTerrainWorldPos.xz * 0.42;

        // Triplanar projection on steep rocks / floating island underside
        vec3 absN = abs(vTerrainWorldNormal);
        vec3 triW = pow(absN, vec3(3.0));
        triW /= max(0.0001, triW.x + triW.y + triW.z);
        vec3 rockX = texture2D(uRockMap, vTerrainWorldPos.zy * 0.28).rgb;
        vec3 rockY = texture2D(uRockMap, vTerrainWorldPos.xz * 0.26).rgb;
        vec3 rockZ = texture2D(uRockMap, vTerrainWorldPos.xy * 0.28).rgb;
        vec3 rockCol = rockX * triW.x + rockY * triW.y + rockZ * triW.z;

        vec3 grassCol = texture2D(uGrassMap, uvGrass).rgb;
        // Subtle painterly macro hue shift across mossy slopes
        float macroG = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.55 + vTerrainWorldPos.z * 0.38);
        grassCol *= mix(vec3(0.88, 0.94, 0.80), vec3(1.10, 1.06, 0.82), macroG);

        vec3 pebbleCol = texture2D(uPebbleMap, uvPebble).rgb;
        vec3 sandCol = texture2D(uSandMap, uvSand).rgb;

        vec4 sw = max(vSplat, vec4(0.0));
        float swSum = max(0.0001, sw.x + sw.y + sw.z + sw.w);
        sw /= swSum;

        vec3 blended = grassCol * sw.x + pebbleCol * sw.y + sandCol * sw.z + rockCol * sw.w;

        // Darker saturated look for wet submerged & shoreline riverbed stones
        blended = mix(blended, blended * vec3(0.66, 0.71, 0.70), vWetness * 0.65);

        // Warm underside cliff shading & ambient occlusion
        blended *= vAO;
        diffuseColor.rgb *= blended;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.24, vWetness * 0.75);`
      );
  };

  return mat;
}

export function createFloatingIslandTerrain(textures) {
  const group = new THREE.Group();
  group.name = 'FloatingIslandTerrain';

  const { geometry: topGeo, perimeter } = buildTopTerrainGeometry(148);
  const undersideGeo = buildUndersideCliffGeometry(perimeter);
  const material = createTerrainMaterial(textures);

  const topMesh = new THREE.Mesh(topGeo, material);
  topMesh.name = 'IslandTop';
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  group.add(topMesh);

  const undersideMesh = new THREE.Mesh(undersideGeo, material);
  undersideMesh.name = 'IslandUnderside';
  undersideMesh.castShadow = true;
  undersideMesh.receiveShadow = true;
  group.add(undersideMesh);

  return { group, topMesh, undersideMesh, material };
}
