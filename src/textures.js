import * as THREE from 'three';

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

function finalizeTexture(canvas, isColor = true, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================
// 1. RIVER PEBBLES (1024x1024 tileable albedo + bump)
// ============================================================
function createPebbleTextures() {
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  // Dark warm sandy base between pebbles
  ctx.fillStyle = '#5a4e3e';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(202612);

  // Subtle base sand speckles
  for (let i = 0; i < 6000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 2.2;
    const v = 70 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgb(${v + 18}, ${v + 8}, ${v - 10})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const palette = [
    [186, 169, 138], // warm cream tan
    [166, 146, 114], // ochre pebble
    [142, 134, 118], // taupe gray
    [122, 128, 120], // olive slate
    [98, 106, 104],  // cool river slate
    [198, 185, 158], // light river quartz
    [152, 122, 92],  // warm sandstone
    [82, 79, 73],    // dark basalt
    [134, 122, 102], // pebble brown
  ];

  // Draw wrapped stones in two passes: big foundation stones, then medium & tiny filler stones
  const drawStone = (cx, cy, rx, ry, rot, baseRgb, brightness) => {
    const drawAt = (ox, oy) => {
      // Soft contact shadow in color map
      ctx.save();
      ctx.translate(ox + 2.5, oy + 3.0);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(28, 22, 15, 0.36)';
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 1.03, ry * 1.03, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Dome-shaded pebble albedo
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(rot);
      const rCol = Math.min(255, Math.max(0, Math.round(baseRgb[0] * brightness)));
      const gCol = Math.min(255, Math.max(0, Math.round(baseRgb[1] * brightness)));
      const bCol = Math.min(255, Math.max(0, Math.round(baseRgb[2] * brightness)));
      const hiR = Math.min(255, rCol + 34);
      const hiG = Math.min(255, gCol + 30);
      const hiB = Math.min(255, bCol + 24);
      const loR = Math.max(0, rCol - 44);
      const loG = Math.max(0, gCol - 40);
      const loB = Math.max(0, bCol - 34);

      const grad = ctx.createRadialGradient(-rx * 0.25, -ry * 0.25, rx * 0.08, 0, 0, Math.max(rx, ry));
      grad.addColorStop(0.0, `rgb(${hiR},${hiG},${hiB})`);
      grad.addColorStop(0.65, `rgb(${rCol},${gCol},${bCol})`);
      grad.addColorStop(1.0, `rgb(${loR},${loG},${loB})`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tiny subtle mineral grain
      ctx.fillStyle = 'rgba(255,250,235,0.08)';
      ctx.beginPath();
      ctx.ellipse(-rx * 0.22, -ry * 0.22, rx * 0.35, ry * 0.25, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Matching dome height in bump map
      bCtx.save();
      bCtx.translate(ox, oy);
      bCtx.rotate(rot);
      const bGrad = bCtx.createRadialGradient(0, 0, rx * 0.05, 0, 0, Math.max(rx, ry));
      bGrad.addColorStop(0.0, '#f2f2f2');
      bGrad.addColorStop(0.75, '#a8a8a8');
      bGrad.addColorStop(1.0, '#222222');
      bCtx.fillStyle = bGrad;
      bCtx.beginPath();
      bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.restore();
    };

    for (let wx = -1; wx <= 1; wx++) {
      for (let wy = -1; wy <= 1; wy++) {
        const ox = cx + wx * size;
        const oy = cy + wy * size;
        if (ox + rx * 1.3 >= 0 && ox - rx * 1.3 <= size && oy + ry * 1.3 >= 0 && oy - ry * 1.3 <= size) {
          drawAt(ox, oy);
        }
      }
    }
  };

  const placed = [];
  const tryPlace = (count, minR, maxR, allowOverlap = false) => {
    for (let i = 0; i < count; i++) {
      const rx = minR + rand() * (maxR - minR);
      const ry = rx * (0.64 + rand() * 0.34);
      const cx = rand() * size;
      const cy = rand() * size;
      if (!allowOverlap) {
        let ok = true;
        const rCheck = Math.max(rx, ry) * 0.92;
        for (let k = 0; k < placed.length; k++) {
          const p = placed[k];
          let dx = Math.abs(cx - p.x);
          let dy = Math.abs(cy - p.y);
          if (dx > size * 0.5) dx = size - dx;
          if (dy > size * 0.5) dy = size - dy;
          if (dx * dx + dy * dy < Math.pow(rCheck + p.r * 0.85, 2)) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        placed.push({ x: cx, y: cy, r: Math.max(rx, ry) });
      }
      const rot = rand() * Math.PI;
      const col = palette[Math.floor(rand() * palette.length)];
      const brightness = 0.84 + rand() * 0.32;
      drawStone(cx, cy, rx, ry, rot, col, brightness);
    }
  };

  tryPlace(900, 22, 46, false);
  tryPlace(2200, 12, 24, false);
  tryPlace(1400, 6, 13, true);

  return {
    map: finalizeTexture(colorCanvas, true),
    bump: finalizeTexture(bumpCanvas, false),
  };
}

// ============================================================
// 2. MOSSY GRASS (512x512 tileable albedo + bump)
// ============================================================
function createGrassTextures() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  ctx.fillStyle = '#5a8f1f';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(88317);

  // Painterly mossy patches
  const colors = ['#74ab24', '#86b82a', '#4f8119', '#99c433', '#3e6e14', '#699e22'];
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 44;
    const col = colors[Math.floor(rand() * colors.length)];
    for (let wx = -1; wx <= 1; wx++) {
      for (let wy = -1; wy <= 1; wy++) {
        const g = ctx.createRadialGradient(x + wx * size, y + wy * size, 2, x + wx * size, y + wy * size, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(90,143,31,0)');
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + wx * size, y + wy * size, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1.0;

  // Fine grassy tuft strokes
  for (let i = 0; i < 4500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 7;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 0.85;
    const light = rand() > 0.45;
    ctx.strokeStyle = light ? 'rgba(176, 214, 70, 0.38)' : 'rgba(42, 74, 15, 0.35)';
    ctx.lineWidth = 1.1 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();

    bCtx.strokeStyle = light ? 'rgba(220,220,220,0.28)' : 'rgba(40,40,40,0.28)';
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(canvas, true),
    bump: finalizeTexture(bCanvas, false),
  };
}

// ============================================================
// 3. WARM STRATIFIED CLIFF ROCK (512x512 tileable albedo + bump)
// ============================================================
function createRockTextures() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  ctx.fillStyle = '#a87c50';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(44921);

  // Horizontal warm sandstone strata bands
  const strataColors = ['#c99e6b', '#b58452', '#94673d', '#7c5532', '#cfa776', '#8a623c'];
  for (let i = 0; i < 110; i++) {
    const y = rand() * size;
    const h = 6 + rand() * 24;
    const col = strataColors[Math.floor(rand() * strataColors.length)];
    ctx.globalAlpha = 0.28 + rand() * 0.28;
    ctx.fillStyle = col;
    ctx.fillRect(0, y, size, h);
    if (y + h > size) ctx.fillRect(0, y - size, size, h);

    const bv = 80 + Math.floor(rand() * 115);
    bCtx.globalAlpha = 0.3;
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, size, h);
  }
  ctx.globalAlpha = 1.0;
  bCtx.globalAlpha = 1.0;

  // Painterly faceted block shading
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 68;
    const h = 12 + rand() * 44;
    const shade = rand() > 0.5 ? 'rgba(232,196,145,0.16)' : 'rgba(68,42,22,0.20)';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, w, h);
    if (x + w > size) ctx.fillRect(x - size, y, w, h);
    if (y + h > size) ctx.fillRect(x, y - size, w, h);
  }

  // Subtle vertical rock fractures
  for (let i = 0; i < 55; i++) {
    let x = rand() * size;
    let y = rand() * size;
    ctx.strokeStyle = 'rgba(54, 34, 18, 0.38)';
    ctx.lineWidth = 1 + rand() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    bCtx.strokeStyle = 'rgba(25,25,25,0.5)';
    bCtx.lineWidth = 2.0;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    const steps = 4 + Math.floor(rand() * 6);
    for (let s = 0; s < steps; s++) {
      x += (rand() - 0.5) * 18;
      y += 12 + rand() * 20;
      ctx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Fine stone speckling
  for (let i = 0; i < 3500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.0;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(245,220,180,0.16)' : 'rgba(72,48,26,0.18)';
    ctx.fillRect(x, y, r, r);
  }

  return {
    map: finalizeTexture(canvas, true),
    bump: finalizeTexture(bCanvas, false),
  };
}

// ============================================================
// 4. SANDY GRAVEL (512x512 tileable albedo + bump)
// ============================================================
function createSandTextures() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  ctx.fillStyle = '#c8af84';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(55109);
  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 16 + rand() * 38;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const col = rand() > 0.5 ? 'rgba(218,195,152,0.22)' : 'rgba(154,126,88,0.20)';
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(200,175,132,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.8;
    const v = rand();
    ctx.fillStyle = v > 0.65 ? 'rgba(242,228,198,0.55)' : v > 0.3 ? 'rgba(148,124,90,0.45)' : 'rgba(98,82,60,0.45)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    bCtx.fillStyle = v > 0.5 ? 'rgba(200,200,200,0.4)' : 'rgba(65,65,65,0.4)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  return {
    map: finalizeTexture(canvas, true),
    bump: finalizeTexture(bCanvas, false),
  };
}

// ============================================================
// 5. FERN FROND ALPHA CARD (256x512)
// ============================================================
function createFernTexture() {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Center stem
  const stemGrad = ctx.createLinearGradient(0, h, 0, 0);
  stemGrad.addColorStop(0, '#2e5914');
  stemGrad.addColorStop(1, '#78b82e');
  ctx.strokeStyle = stemGrad;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w / 2, h - 10);
  ctx.quadraticCurveTo(w / 2 + 5, h * 0.45, w / 2, 16);
  ctx.stroke();

  // Pairs of serrated pinnae leaflets
  const pairs = 19;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h - 38 - t * (h - 72);
    const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const len = 16 + envelope * 94;
    const width = 8 + envelope * 11;

    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(w / 2, y);
      ctx.rotate(side * (0.98 - t * 0.25));
      const leafGrad = ctx.createLinearGradient(0, 0, 0, -len);
      leafGrad.addColorStop(0, '#326316');
      leafGrad.addColorStop(0.55, '#599d21');
      leafGrad.addColorStop(1, '#84c530');
      ctx.fillStyle = leafGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * width, -len * 0.35, 0, -len);
      ctx.quadraticCurveTo(-side * width * 0.75, -len * 0.38, 0, 0);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================
// 6. DECIDUOUS LEAF CLUSTER CARD (256x256)
// ============================================================
function createLeafClusterTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(918273);
  const cx = size * 0.5;
  const cy = size * 0.5;

  for (let i = 0; i < 42; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 78;
    const lx = cx + Math.cos(ang) * dist;
    const ly = cy + Math.sin(ang) * dist;
    const lr = 18 + rand() * 18;
    const rot = rand() * Math.PI * 2;
    const v = 0.78 + rand() * 0.42;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    // Bright white-ish tinted green so instanceColor smoothly modulates sun/shade tones!
    const r = Math.min(255, Math.round(188 * v));
    const g = Math.min(255, Math.round(224 * v));
    const b = Math.min(255, Math.round(145 * v));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, lr * 1.15, lr * 0.74, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================
// 7. SOFT MIST PUFF (128x128)
// ============================================================
function createMistTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0.0, 'rgba(244, 252, 255, 0.85)');
  grad.addColorStop(0.35, 'rgba(228, 246, 252, 0.42)');
  grad.addColorStop(0.70, 'rgba(210, 238, 248, 0.10)');
  grad.addColorStop(1.0, 'rgba(210, 238, 248, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createAllTextures() {
  const pebble = createPebbleTextures();
  const grass = createGrassTextures();
  const rock = createRockTextures();
  const sand = createSandTextures();
  return {
    pebbleMap: pebble.map,
    pebbleBump: pebble.bump,
    grassMap: grass.map,
    grassBump: grass.bump,
    rockMap: rock.map,
    rockBump: rock.bump,
    sandMap: sand.map,
    sandBump: sand.bump,
    fernMap: createFernTexture(),
    leafClusterMap: createLeafClusterTexture(),
    mistMap: createMistTexture(),
  };
}
