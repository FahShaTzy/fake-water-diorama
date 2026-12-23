import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWaterGeometry } from './riverSpline.js';
import { createAllTextures } from './textures.js';
import { createFloatingIslandTerrain } from './terrain.js';
import { createIslandProps } from './props.js';
import { createWaterMaterial, BREAKDOWN_STAGES } from './waterShader.js';
import { createWaterfallMist } from './particles.js';

// ============================================================
// RENDERER & SCENE
// ============================================================
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();

// Studio radial vignette backdrop dome (matches viral video's clean warm-gray studio!)
const studioUniforms = {
  uInnerColor: { value: new THREE.Color('#e6e3dc') },
  uOuterColor: { value: new THREE.Color('#8c8881') },
};
const studioDome = new THREE.Mesh(
  new THREE.SphereGeometry(65, 32, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: studioUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec3 vDir;
      void main() {
        float grad = smoothstep(-0.35, 0.82, 1.0 - abs(vDir.y - 0.12));
        float vignette = smoothstep(0.0, 1.0, abs(vDir.y) * 0.85 + 0.15);
        vec3 col = mix(uInnerColor, uOuterColor, vignette * 0.82);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(studioDome);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 120);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.88;
controls.minDistance = 2.6;
controls.maxDistance = 30.0;

// ============================================================
// LIGHTING RIG (Warm Sunlight + Cool Sky Fill + Rim Light)
// ============================================================
const hemiLight = new THREE.HemisphereLight('#d7ecff', '#7a6242', 0.96);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff4dc', 2.65);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 2.0;
sunLight.shadow.camera.far = 36.0;
const d = 8.8;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
sunLight.shadow.bias = -0.0005;
sunLight.shadow.normalBias = 0.035;
scene.add(sunLight);

const rimLight = new THREE.DirectionalLight('#bae2ff', 0.58);
rimLight.position.set(-10, 7, -9);
scene.add(rimLight);

let sunAngleDeg = 42;
function updateSunAngle(deg) {
  sunAngleDeg = deg;
  const rad = THREE.MathUtils.degToRad(deg);
  const elev = 12.2;
  const radius = 10.5;
  sunLight.position.set(Math.cos(rad) * radius, elev, Math.sin(rad) * radius);
  if (waterMat) {
    waterMat.uniforms.uSunDir.value.copy(sunLight.position).normalize();
  }
}

// ============================================================
// OFFSCREEN OPAQUE PRE-PASS RENDER TARGET (Color + DepthTexture)
// ============================================================
const dbSize = new THREE.Vector2();
renderer.getDrawingBufferSize(dbSize);

const depthTexture = new THREE.DepthTexture(Math.max(1, dbSize.x), Math.max(1, dbSize.y));
depthTexture.type = THREE.UnsignedIntType;
depthTexture.format = THREE.DepthFormat;
depthTexture.minFilter = THREE.NearestFilter;
depthTexture.magFilter = THREE.NearestFilter;

const opaqueTarget = new THREE.WebGLRenderTarget(Math.max(1, dbSize.x), Math.max(1, dbSize.y), {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  format: THREE.RGBAFormat,
  type: THREE.HalfFloatType,
  depthBuffer: true,
  depthTexture,
  samples: 0,
});

// ============================================================
// BUILD SCENE ASSETS
// ============================================================
const textures = createAllTextures();

const terrain = createFloatingIslandTerrain(textures);
scene.add(terrain.group);

const props = createIslandProps(textures);
scene.add(props.group);

const waterGeo = createWaterGeometry();
const waterMat = createWaterMaterial(opaqueTarget, renderer);
const waterMesh = new THREE.Mesh(waterGeo, waterMat);
waterMesh.name = 'FakeWaterRibbon';
waterMesh.renderOrder = 2;
scene.add(waterMesh);

const mist = createWaterfallMist(textures.mistMap);
scene.add(mist.points);

updateSunAngle(sunAngleDeg);

// ============================================================
// STAGE STATE, SMOOTH LERPING & AUTO-PLAY TOUR
// ============================================================
const WEIGHT_KEYS = [
  'uRevealProgress',
  'uGridWeight',
  'uCheckerWeight',
  'uDepthVizWeight',
  'uWaterColorWeight',
  'uFlowNoiseWeight',
  'uFoamWeight',
  'uNormalDebugWeight',
  'uRippleVizWeight',
  'uRipplesWeight',
  'uCausticsWeight',
];

const targetWeights = {};
let targetMist = 1.0;
let currentMist = 1.0;

let activeStageIndex = 6; // Default Landing: Stage 7 ("no simulation" — full diorama!)
let isTourPlaying = false;
let tourElapsed = 0;
let tourStageDuration = 4.6;
let stageTime = 0; // Time elapsed within current stage (for reveal/normal-debug beats)

let isCameraAnimating = false;
const targetCamPos = new THREE.Vector3();
const targetCamLook = new THREE.Vector3();

// Immediately snap camera and weights to Stage 7 on load
function applyStage(index, { instant = false, moveCamera = true } = {}) {
  const stage = BREAKDOWN_STAGES[index];
  if (!stage) return;
  activeStageIndex = index;
  stageTime = 0;

  for (const k of WEIGHT_KEYS) {
    targetWeights[k] = stage.weights[k];
    if (instant) {
      waterMat.uniforms[k].value = stage.weights[k];
    }
  }
  targetMist = stage.weights.mist;
  if (instant) {
    currentMist = targetMist;
  }

  // Stage 1 starts with ribbon reveal animation from 0 -> 1 unless instant
  if (stage.id === 1 && !instant) {
    waterMat.uniforms.uRevealProgress.value = 0.0;
    targetWeights.uRevealProgress = 1.0;
  }

  if (moveCamera) {
    targetCamPos.set(...stage.cameraPos);
    targetCamLook.set(...stage.cameraTarget);
    if (instant) {
      camera.position.copy(targetCamPos);
      controls.target.copy(targetCamLook);
      controls.update();
      isCameraAnimating = false;
    } else {
      isCameraAnimating = true;
    }
  }

  syncUIState();
}

// Cancel camera transition immediately if the user drags/zooms!
controls.addEventListener('start', () => {
  isCameraAnimating = false;
});

// ============================================================
// UI WIRING
// ============================================================
const captionPill = document.getElementById('caption-pill');
const captionText = document.getElementById('caption-text');
const stageButtons = Array.from(document.querySelectorAll('.stage-btn'));
const tourBtn = document.getElementById('btn-tour');
const controlsToggleBtn = document.getElementById('btn-controls-toggle');
const controlsDrawer = document.getElementById('controls-drawer');
const controlsCloseBtn = document.getElementById('btn-controls-close');
const themeToggleBtn = document.getElementById('btn-theme');
const captionToggleChk = document.getElementById('chk-caption');

const layerCheckboxes = {
  uGridWeight: document.getElementById('lyr-grid'),
  uCheckerWeight: document.getElementById('lyr-checker'),
  uDepthVizWeight: document.getElementById('lyr-depthviz'),
  uWaterColorWeight: document.getElementById('lyr-watercolor'),
  uFlowNoiseWeight: document.getElementById('lyr-flow'),
  uFoamWeight: document.getElementById('lyr-foam'),
  uNormalDebugWeight: document.getElementById('lyr-normaldebug'),
  uRippleVizWeight: document.getElementById('lyr-rippleviz'),
  uRipplesWeight: document.getElementById('lyr-ripples'),
  uCausticsWeight: document.getElementById('lyr-caustics'),
  mist: document.getElementById('lyr-mist'),
};

function syncUIState() {
  const stage = BREAKDOWN_STAGES[activeStageIndex];
  captionText.textContent = stage.caption;

  stageButtons.forEach((btn, i) => {
    btn.classList.toggle('active', i === activeStageIndex);
  });

  Object.entries(layerCheckboxes).forEach(([key, el]) => {
    if (!el) return;
    if (key === 'mist') {
      el.checked = targetMist > 0.5;
    } else {
      el.checked = targetWeights[key] > 0.5;
    }
  });

  tourBtn.innerHTML = isTourPlaying ? '⏸ Jeda Breakdown' : '▶ Putar Breakdown';
  tourBtn.classList.toggle('playing', isTourPlaying);
}

// Stage buttons
stageButtons.forEach((btn, i) => {
  btn.addEventListener('click', () => {
    isTourPlaying = false;
    applyStage(i, { instant: false, moveCamera: true });
  });
});

// Auto-Play Tour toggle
tourBtn.addEventListener('click', () => {
  isTourPlaying = !isTourPlaying;
  if (isTourPlaying) {
    tourElapsed = 0;
    applyStage(0, { instant: false, moveCamera: true });
  } else {
    syncUIState();
  }
});

// Collapsible right inspector drawer
function setDrawerOpen(open) {
  controlsDrawer.classList.toggle('open', open);
  controlsToggleBtn.classList.toggle('active', open);
}
controlsToggleBtn.addEventListener('click', () => {
  setDrawerOpen(!controlsDrawer.classList.contains('open'));
});
controlsCloseBtn.addEventListener('click', () => setDrawerOpen(false));

// Manual layer toggles (override active stage preset)
Object.entries(layerCheckboxes).forEach(([key, el]) => {
  if (!el) return;
  el.addEventListener('change', () => {
    isTourPlaying = false;
    syncUIState();
    if (key === 'mist') {
      targetMist = el.checked ? 1.0 : 0.0;
    } else {
      targetWeights[key] = el.checked ? 1.0 : 0.0;
    }
  });
});

// Sliders
function bindSlider(id, valId, cb, fmt = (v) => v.toFixed(2)) {
  const input = document.getElementById(id);
  const label = document.getElementById(valId);
  if (!input) return;
  const update = () => {
    const num = parseFloat(input.value);
    if (label) label.textContent = fmt(num);
    cb(num);
  };
  input.addEventListener('input', update);
  update();
}

bindSlider('sld-speed', 'val-speed', (v) => { waterMat.uniforms.uFlowSpeed.value = v; }, (v) => `${v.toFixed(2)}×`);
bindSlider('sld-clarity', 'val-clarity', (v) => { waterMat.uniforms.uDepthClarity.value = v; });
bindSlider('sld-foam', 'val-foam', (v) => { waterMat.uniforms.uFoamIntensity.value = v; });
bindSlider('sld-caustics', 'val-caustics', (v) => { waterMat.uniforms.uCausticsIntensity.value = v; });
bindSlider('sld-ripples', 'val-ripples', (v) => { waterMat.uniforms.uRippleStrength.value = v; });
bindSlider('sld-sun', 'val-sun', (v) => { updateSunAngle(v); }, (v) => `${Math.round(v)}°`);

// Caption pill visibility toggle
captionToggleChk.addEventListener('change', () => {
  captionPill.classList.toggle('hidden', !captionToggleChk.checked);
});

// Light Studio / Dark Showcase backdrop theme toggle
let isDarkTheme = false;
function applyBackdropTheme(dark) {
  isDarkTheme = dark;
  document.body.classList.toggle('theme-dark', dark);
  themeToggleBtn.textContent = dark ? '☀ Studio Terang' : '☾ Mode Gelap';

  if (dark) {
    studioUniforms.uInnerColor.value.set('#1b2a34');
    studioUniforms.uOuterColor.value.set('#0a0f14');
    waterMat.uniforms.uStudioSkyColor.value.set('#2b4658');
    waterMat.uniforms.uStudioHorizonColor.value.set('#142029');
    hemiLight.color.set('#a8d0ee');
    hemiLight.groundColor.set('#2e251a');
    hemiLight.intensity = 0.72;
    sunLight.intensity = 2.45;
  } else {
    studioUniforms.uInnerColor.value.set('#e6e3dc');
    studioUniforms.uOuterColor.value.set('#8c8881');
    waterMat.uniforms.uStudioSkyColor.value.set('#dfdcd5');
    waterMat.uniforms.uStudioHorizonColor.value.set('#9c9891');
    hemiLight.color.set('#d7ecff');
    hemiLight.groundColor.set('#7a6242');
    hemiLight.intensity = 0.96;
    sunLight.intensity = 2.65;
  }
}
themeToggleBtn.addEventListener('click', () => applyBackdropTheme(!isDarkTheme));

// Camera Presets
const CAMERA_PRESETS = {
  hero: { pos: [0.35, 11.4, 18.2], target: [0.0, 1.9, -0.55] },
  wf1: { pos: [0.85, 4.95, 3.15], target: [0.15, 1.75, -1.55] },
  wf2: { pos: [0.22, 3.85, 5.15], target: [-0.22, 0.58, 1.45] },
  top: { pos: [0.0, 17.5, 3.6], target: [0.0, 0.6, 0.15] },
  side: { pos: [13.2, 4.8, 5.8], target: [0.0, 1.2, 0.0] },
};
document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const p = CAMERA_PRESETS[btn.dataset.cam];
    if (!p) return;
    targetCamPos.set(...p.pos);
    targetCamLook.set(...p.target);
    isCameraAnimating = true;
  });
});

// Keyboard shortcuts (1-7 stages, Space play/pause, R reset camera)
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key >= '1' && e.key <= '7') {
    isTourPlaying = false;
    applyStage(parseInt(e.key, 10) - 1, { instant: false, moveCamera: true });
  } else if (e.code === 'Space') {
    e.preventDefault();
    tourBtn.click();
  } else if (e.key.toLowerCase() === 'r') {
    targetCamPos.set(...CAMERA_PRESETS.hero.pos);
    targetCamLook.set(...CAMERA_PRESETS.hero.target);
    isCameraAnimating = true;
  }
});

// Resize handler keeping opaque pre-pass target & drawing buffer resolution exact
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);

  const sz = new THREE.Vector2();
  renderer.getDrawingBufferSize(sz);
  const rw = Math.max(1, sz.x);
  const rh = Math.max(1, sz.y);
  opaqueTarget.setSize(rw, rh);
  waterMat.uniforms.uResolution.value.set(rw, rh);
}
window.addEventListener('resize', onResize);

// Initial landing on Stage 7 ("no simulation" — Full Final Diorama!)
applyStage(6, { instant: true, moveCamera: true });
applyBackdropTheme(false);

// ============================================================
// MAIN RENDER LOOP
// ============================================================
const clock = new THREE.Clock();
let totalTime = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  totalTime += dt;
  stageTime += dt;

  // Auto-play tour progression with signature video beats
  if (isTourPlaying) {
    tourElapsed += dt;
    const stageIdx = activeStageIndex;
    const stage = BREAKDOWN_STAGES[stageIdx];

    // Stage 3 auto-transitions from contour depth map -> clear depth-colored water mid-shot
    if (stage.id === 3) {
      targetWeights.uDepthVizWeight = stageTime < 2.2 ? 1.0 : 0.0;
    }
    // Stage 5 includes the iconic brief glossy black normal-debug beat (video 00:16–00:17)
    if (stage.id === 5) {
      const inBlackBeat = stageTime > 1.35 && stageTime < 2.55;
      targetWeights.uNormalDebugWeight = inBlackBeat ? 1.0 : 0.0;
    }
    // Stage 6 transitions from coral/cyan ripple rings -> full natural shimmering caustics
    if (stage.id === 6) {
      targetWeights.uRippleVizWeight = stageTime < 2.3 ? 0.92 : 0.0;
    }

    const duration = stage.id === 7 ? 5.6 : stage.id === 5 ? 5.2 : tourStageDuration;
    if (tourElapsed >= duration) {
      tourElapsed = 0;
      const next = (activeStageIndex + 1) % BREAKDOWN_STAGES.length;
      if (next === 0) {
        // Loop cleanly or pause? Keep playing smoothly from Stage 1
        applyStage(0, { instant: false, moveCamera: true });
      } else {
        applyStage(next, { instant: false, moveCamera: true });
      }
    }
  }

  // Smoothly lerp water shader uniforms toward targets
  const lerpRate = 1.0 - Math.exp(-dt * 4.8);
  for (const k of WEIGHT_KEYS) {
    if (k === 'uRevealProgress') {
      // Smooth steady reveal across the ribbon in Stage 1 (~1.6s)
      const cur = waterMat.uniforms[k].value;
      const tgt = targetWeights[k];
      if (cur < tgt) {
        waterMat.uniforms[k].value = Math.min(tgt, cur + dt * 0.62);
      } else {
        waterMat.uniforms[k].value = tgt;
      }
    } else {
      waterMat.uniforms[k].value += (targetWeights[k] - waterMat.uniforms[k].value) * lerpRate;
    }
  }
  currentMist += (targetMist - currentMist) * lerpRate;

  // Smooth camera choreography (instantly yields on user drag)
  if (isCameraAnimating) {
    const camLerp = 1.0 - Math.exp(-dt * 3.0);
    camera.position.lerp(targetCamPos, camLerp);
    controls.target.lerp(targetCamLook, camLerp);
    if (camera.position.distanceTo(targetCamPos) < 0.03 && controls.target.distanceTo(targetCamLook) < 0.02) {
      isCameraAnimating = false;
    }
  }
  controls.update();

  // Animate foliage sway, grass tufts, and waterfall mist
  props.update(totalTime);
  mist.update(totalTime, currentMist);

  // Update water uniforms
  waterMat.uniforms.uTime.value = totalTime;
  waterMat.uniforms.uCameraNear.value = camera.near;
  waterMat.uniforms.uCameraFar.value = camera.far;
  waterMat.uniforms.uInvProjectionMatrix.value.copy(camera.projectionMatrixInverse);
  waterMat.uniforms.uCameraMatrixWorld.value.copy(camera.matrixWorld);

  // ---- PASS 1: Render opaque terrain, rocks, tree, pebbles & studio backdrop ----
  waterMesh.visible = false;
  mist.points.visible = false;
  renderer.setRenderTarget(opaqueTarget);
  renderer.clear();
  renderer.render(scene, camera);

  // ---- PASS 2: Render full scene with refracting unified water shader & mist ----
  renderer.setRenderTarget(null);
  waterMesh.visible = true;
  mist.points.visible = currentMist > 0.01;
  renderer.render(scene, camera);
}

// Hide loader cleanly once first frame renders
const loader = document.getElementById('loader');
animate();
requestAnimationFrame(() => {
  if (loader) loader.classList.add('hidden');
});
