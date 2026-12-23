import * as THREE from 'three';
import { WATERFALL1_IMPACT, WATERFALL2_IMPACT, SPLIT_ROCK_POS } from './riverSpline.js';

/**
 * Lightweight rising mist/spray billboard puffs at Waterfall 1 & Waterfall 2 plunge bases.
 */
export function createWaterfallMist(mistTexture) {
  const count = 48;
  const positions = new Float32Array(count * 3);
  const meta = [];

  for (let i = 0; i < count; i++) {
    const isWF2 = i >= 18;
    const isSplit = i >= 38;
    const origin = isSplit ? SPLIT_ROCK_POS : isWF2 ? WATERFALL2_IMPACT : WATERFALL1_IMPACT;
    const spreadX = isSplit ? 0.55 : isWF2 ? 1.85 : 1.35;
    const seed = i * 1.6180339;
    meta.push({
      ox: origin.x + (Math.sin(seed * 7.13) * 0.5) * spreadX,
      oy: isSplit ? origin.y - 0.12 : origin.y + 0.04,
      oz: origin.z + (Math.cos(seed * 4.91) * 0.5) * 0.42,
      phase: (i * 0.37) % 1.0,
      speed: 0.32 + (i % 7) * 0.045,
      driftX: Math.sin(seed * 11.3) * 0.25,
      driftZ: 0.18 + Math.cos(seed * 5.7) * 0.14,
      rise: isSplit ? 0.42 : 0.65,
    });
    positions[i * 3] = origin.x;
    positions[i * 3 + 1] = origin.y;
    positions[i * 3 + 2] = origin.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    map: mistTexture,
    color: new THREE.Color('#eef9fc'),
    size: 1.08,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'WaterfallMist';
  points.renderOrder = 3;

  function update(time, opacityWeight) {
    mat.opacity = opacityWeight * 0.28;
    points.visible = mat.opacity > 0.008;
    if (!points.visible) return;

    const posAttr = geo.attributes.position;
    for (let i = 0; i < count; i++) {
      const m = meta[i];
      const life = (time * m.speed + m.phase) % 1.0;
      const sway = Math.sin(time * 1.4 + i) * 0.08 * life;
      posAttr.setXYZ(
        i,
        m.ox + m.driftX * life + sway,
        m.oy + m.rise * Math.sin(life * Math.PI * 0.65),
        m.oz + m.driftZ * life
      );
    }
    posAttr.needsUpdate = true;
  }

  return { points, update };
}
