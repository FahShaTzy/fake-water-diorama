import * as THREE from 'three';
import { SPLIT_ROCK_POS } from './riverSpline.js';

const VERTEX_SHADER = /* glsl */ `
  attribute vec2 aFlowUV;
  attribute float aProgress;
  attribute float aSlope;
  attribute float aSplash;
  attribute float aLip;
  attribute vec2 aPoolDist;

  uniform float uTime;
  uniform float uWaveAmp;
  uniform float uFlowSpeed;
  uniform float uRipplesWeight;
  uniform float uDepthVizWeight;
  uniform float uGridWeight;
  uniform float uCheckerWeight;

  varying vec2 vUv;
  varying vec2 vFlowUV;
  varying float vProgress;
  varying float vSlope;
  varying float vSplash;
  varying float vLip;
  varying vec2 vPoolDist;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec4 vClipPos;

  void main() {
    vUv = uv;
    vFlowUV = aFlowUV;
    vProgress = aProgress;
    vSlope = aSlope;
    vSplash = aSplash;
    vLip = aLip;
    vPoolDist = aPoolDist;

    vec3 pos = position;

    // Gentle living surface undulation (suppressed in flat grid/checker/depth viz stages)
    float waveMask = (1.0 - max(max(uGridWeight, uCheckerWeight), uDepthVizWeight)) * (1.0 - aSlope * 0.72);
    float w1 = sin(pos.x * 2.2 + pos.z * 1.9 - uTime * (1.6 * uFlowSpeed)) * 0.012;
    float w2 = cos(aPoolDist.y * 5.8 - uTime * (3.2 * uFlowSpeed)) * exp(-aPoolDist.y * 0.68) * 0.022;
    float w3 = sin(aPoolDist.x * 6.5 - uTime * (3.6 * uFlowSpeed)) * exp(-aPoolDist.x * 0.95) * 0.018;
    pos.y += (w1 + (w2 + w3) * uRipplesWeight) * uWaveAmp * waveMask;

    // Subtle outward flutter along vertical waterfall curtain
    float fallFlutter = sin(aFlowUV.x * 8.0) * sin(aFlowUV.y * 7.0 - uTime * 9.5 * uFlowSpeed) * 0.014;
    pos.z += fallFlutter * aSlope * waveMask;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);

    vClipPos = projectionMatrix * viewMatrix * worldPos;
    gl_Position = vClipPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uSceneColor;
  uniform sampler2D uSceneDepth;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform mat4 uInvProjectionMatrix;
  uniform mat4 uCameraMatrixWorld;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSplitRockPos;
  uniform vec3 uStudioSkyColor;
  uniform vec3 uStudioHorizonColor;

  // Stage / Layer weights (0..1)
  uniform float uRevealProgress;
  uniform float uGridWeight;
  uniform float uCheckerWeight;
  uniform float uDepthVizWeight;
  uniform float uWaterColorWeight;
  uniform float uFlowNoiseWeight;
  uniform float uFoamWeight;
  uniform float uNormalDebugWeight;
  uniform float uRippleVizWeight;
  uniform float uRipplesWeight;
  uniform float uCausticsWeight;

  // Live parameters
  uniform float uFlowSpeed;
  uniform float uDepthClarity;
  uniform float uFoamIntensity;
  uniform float uCausticsIntensity;
  uniform float uRippleStrength;

  varying vec2 vUv;
  varying vec2 vFlowUV;
  varying float vProgress;
  varying float vSlope;
  varying float vSplash;
  varying float vLip;
  varying vec2 vPoolDist;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec4 vClipPos;

  // ============================================================
  // HASH, NOISE, FBM & VORONOI
  // ============================================================
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * valueNoise(p);
      p = rot * p * 2.03 + vec2(11.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  // Returns (F1 distance, F2 - F1 edge distance)
  vec2 voronoi(vec2 x, float phase) {
    vec2 n = floor(x);
    vec2 f = fract(x);
    float md1 = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        o = 0.5 + 0.45 * sin(phase + 6.28318 * o);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md1) {
          md2 = md1;
          md1 = d;
        } else if (d < md2) {
          md2 = d;
        }
      }
    }
    float d1 = sqrt(md1);
    float d2 = sqrt(md2);
    return vec2(d1, d2 - d1);
  }

  // Sharp luminous caustic web from Voronoi cell borders
  float causticPattern(vec2 p, float t) {
    vec2 v1 = voronoi(p * 1.45 + vec2(t * 0.22, -t * 0.34), t * 1.15);
    vec2 v2 = voronoi(p * 2.15 + vec2(-t * 0.28, t * 0.19) + vec2(4.7, 2.1), -t * 0.95);
    float c1 = pow(clamp(1.0 - v1.y * 2.15, 0.0, 1.0), 2.6);
    float c2 = pow(clamp(1.0 - v2.y * 2.35, 0.0, 1.0), 2.8);
    return clamp(c1 * 0.85 + c2 * 0.65, 0.0, 1.5);
  }

  // ============================================================
  // LINEAR DEPTH & WORLD POSITION RECONSTRUCTION
  // ============================================================
  float getViewZ(float rawDepth) {
    float z_ndc = rawDepth * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) /
           (uCameraFar + uCameraNear - z_ndc * (uCameraFar - uCameraNear));
  }

  vec3 reconstructWorldPos(vec2 screenUV, float rawDepth) {
    vec4 ndc = vec4(screenUV * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
    vec4 viewPos = uInvProjectionMatrix * ndc;
    viewPos /= max(0.00001, viewPos.w);
    return (uCameraMatrixWorld * viewPos).xyz;
  }

  // ============================================================
  // PROCEDURAL NORMAL PERTURBATION
  // ============================================================
  vec3 computeWaterNormal(vec2 flowUV, float slope, float time, vec2 poolDist, float rippleWeight, float flowWeight) {
    float speed = uFlowSpeed;
    // Base scrolling wave height field
    float h = 0.0;
    vec2 uvA = flowUV * vec2(2.6, 2.2) - vec2(0.0, time * 0.95 * speed);
    vec2 uvB = flowUV * vec2(4.4, 3.8) + vec2(time * 0.35 * speed, -time * 1.45 * speed);
    h += (fbm(uvA) - 0.5) * 0.065;
    h += (fbm(uvB) - 0.5) * 0.042;

    // Stretched vertical waves on waterfall curtains
    float fallWave = fbm(vec2(flowUV.x * 7.5, flowUV.y * 1.6 - time * 3.8 * speed));
    h += (fallWave - 0.5) * 0.14 * slope * flowWeight;

    // Expanding concentric ripples radiating from Waterfall 1 & Waterfall 2 impacts
    float r1 = sin(poolDist.x * 11.5 - time * 5.8 * speed) * exp(-poolDist.x * 0.95);
    float r2 = sin(poolDist.y * 9.8 - time * 5.0 * speed) * exp(-poolDist.y * 0.48);
    float ripples = (r1 * 0.85 + r2 * 1.0) * 0.075 * rippleWeight * uRippleStrength * (1.0 - slope);
    h += ripples;

    vec3 dpdx = dFdx(vWorldPos);
    vec3 dpdy = dFdy(vWorldPos);
    float dhdx = dFdx(h);
    float dhdy = dFdy(h);

    vec3 N = normalize(vWorldNormal);
    vec3 r1v = cross(dpdy, N);
    vec3 r2v = cross(N, dpdx);
    float det = dot(dpdx, r1v);
    vec3 surfGrad = sign(det) * (dhdx * r1v + dhdy * r2v);
    vec3 perturbed = normalize(abs(det) * N - surfGrad * 1.65);

    if (length(perturbed) < 0.01 || abs(det) < 1e-6) return N;
    return perturbed;
  }

  void main() {
    // Stage 1 progressive reveal animation down the riverbed
    if (vProgress > uRevealProgress) discard;

    vec2 screenUV = gl_FragCoord.xy / uResolution;
    float rawSceneDepth = texture2D(uSceneDepth, screenUV).r;
    float sceneViewZ = getViewZ(rawSceneDepth);
    float waterViewZ = getViewZ(gl_FragCoord.z);

    vec3 bedWorldPos = reconstructWorldPos(screenUV, rawSceneDepth);
    float verticalDepth = max(0.0, vWorldPos.y - bedWorldPos.y);
    float rayDepth = max(0.0, sceneViewZ - waterViewZ);

    // On vertical waterfalls, use ray depth smoothly so waterfall curtains stay luminous
    float effectiveDepth = mix(verticalDepth, min(rayDepth, 1.35), vSlope * 0.85);

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Compute wave-perturbed normal
    vec3 N = computeWaterNormal(
      vFlowUV,
      vSlope,
      uTime,
      vPoolDist,
      max(uRipplesWeight, uNormalDebugWeight),
      max(uFlowNoiseWeight, uNormalDebugWeight)
    );

    // ---- 1. ARTIFACT-FREE SCREEN-SPACE REFRACTION ----
    float refractStrength = 0.016 * clamp(rayDepth * 1.35, 0.0, 1.0) * (0.28 + 0.72 * uRipplesWeight) * (1.0 - vSlope * 0.55);
    vec2 refractUV = clamp(screenUV + N.xz * refractStrength, 0.001, 0.999);
    float refrRawDepth = texture2D(uSceneDepth, refractUV).r;
    float refrViewZ = getViewZ(refrRawDepth);
    // Reject samples hitting foreground rocks/banks closer than the water surface
    if (refrViewZ < waterViewZ - 0.025) {
      refractUV = screenUV;
      refrRawDepth = rawSceneDepth;
    }
    vec3 refractedScene = texture2D(uSceneColor, refractUV).rgb;
    vec3 refractedBedPos = reconstructWorldPos(refractUV, refrRawDepth);
    float refrVertDepth = max(0.0, vWorldPos.y - refractedBedPos.y);
    float shoreSoft = smoothstep(0.0, 0.038, mix(refrVertDepth, rayDepth, vSlope * 0.7));

    // ---- 2. OPTICAL DEPTH ABSORPTION & WATER COLOR ----
    float clarityScale = mix(1.45, 0.42, clamp(uDepthClarity, 0.0, 1.0));
    float depthFactor = 1.0 - exp(-effectiveDepth * 1.85 * clarityScale);
    vec3 shallowTint = vec3(0.24, 0.74, 0.74); // Luminous crystal aqua
    vec3 midTint = vec3(0.08, 0.48, 0.56);     // Rich turquoise teal
    vec3 deepTint = vec3(0.03, 0.24, 0.34);    // Deep ocean teal

    vec3 waterBodyCol = mix(shallowTint, midTint, smoothstep(0.05, 0.45, depthFactor));
    waterBodyCol = mix(waterBodyCol, deepTint, smoothstep(0.45, 0.95, depthFactor));

    // Beer-Lambert tinted refraction over the real 3D pebbled riverbed
    vec3 absorb = exp(-vec3(1.18, 0.42, 0.28) * effectiveDepth * 1.55 * clarityScale);
    vec3 tintedRefract = refractedScene * mix(vec3(1.0), absorb, 0.78);
    vec3 waterBase = mix(tintedRefract, waterBodyCol, clamp(depthFactor * 0.54 + 0.06, 0.0, 0.72));

    // Extra luminous cyan wash on vertical waterfall sheets
    vec3 waterfallBase = mix(refractedScene * 0.72, vec3(0.16, 0.64, 0.74), 0.52);
    waterBase = mix(waterBase, waterfallBase, vSlope * 0.62);

    // ---- 3. SHIMMERING DUAL VORONOI CAUSTICS (Reconstructed on 3D Bed!) ----
    vec2 caustCoord = refractedBedPos.xz * 0.95 + N.xz * 0.22;
    float cR = causticPattern(caustCoord + vec2(0.018, 0.008), uTime * 0.95 * uFlowSpeed);
    float cG = causticPattern(caustCoord, uTime * 0.95 * uFlowSpeed);
    float cB = causticPattern(caustCoord - vec2(0.018, 0.008), uTime * 0.95 * uFlowSpeed);
    vec3 caustCol = vec3(cR * 0.92, cG * 1.0, cB * 1.08) * vec3(0.86, 0.98, 1.0);
    float caustMask = smoothstep(0.015, 0.14, refrVertDepth)
                    * exp(-refrVertDepth * 0.72)
                    * (1.0 - vSlope * 0.88)
                    * uCausticsWeight
                    * uCausticsIntensity;
    waterBase += caustCol * caustMask * 0.52;

    // ---- 4. SCROLLING ANISOTROPIC FLOW STREAKS & WATERFALL CURTAIN ----
    float spd = uFlowSpeed;
    // Distance from iconic protruding Waterfall 2 split rock (creates bright parting wake!)
    float dSplit = length((vWorldPos.xz - uSplitRockPos.xz) * vec2(1.15, 0.95));
    float splitPartMask = smoothstep(0.32, 0.78, dSplit);
    float splitWake = exp(-pow((dSplit - 0.42) / 0.18, 2.0)) * smoothstep(uSplitRockPos.y + 0.55, uSplitRockPos.y - 0.65, vWorldPos.y);

    // Delicate silky flow lines on pools
    float fStreak1 = fbm(vec2(vFlowUV.x * 5.2, vFlowUV.y * 0.92 - uTime * 0.92 * spd));
    float fStreak2 = fbm(vec2(vFlowUV.x * 9.8 + 3.1, vFlowUV.y * 1.45 - uTime * 1.38 * spd));
    float poolStreaks = smoothstep(0.60, 0.86, fStreak1 * 0.6 + fStreak2 * 0.4);
    float poolStreakCrisp = smoothstep(0.73, 0.91, fStreak2) * 0.65;

    // High-velocity vertical white-cyan curtain strands on waterfalls
    float wFall1 = fbm(vec2(vFlowUV.x * 9.5 + sin(vFlowUV.y * 2.2) * 0.15, vFlowUV.y * 0.65 - uTime * 2.55 * spd));
    float wFall2 = valueNoise(vec2(vFlowUV.x * 20.0 + 1.7, vFlowUV.y * 1.05 - uTime * 3.85 * spd));
    float fallStreaks = smoothstep(0.36, 0.82, wFall1 * 0.62 + wFall2 * 0.38);
    float fallBrightness = mix(0.28, 1.0, fallStreaks) * splitPartMask;

    float flowLineAmt = mix(poolStreaks * 0.24 + poolStreakCrisp * 0.22, fallBrightness * 0.82, vSlope);
    // Boost flow streaks slightly near upper waterfall lips
    flowLineAmt += vLip * smoothstep(0.45, 0.85, wFall1) * 0.38;

    vec3 streakColor = mix(vec3(0.72, 0.93, 0.98), vec3(0.96, 0.99, 1.0), vSlope * 0.72 + poolStreakCrisp * 0.5);
    vec3 afterFlow = mix(waterBase, streakColor, clamp(flowLineAmt * uFlowNoiseWeight, 0.0, 0.88));

    // ---- 5. CELLULAR / VORONOI FOAM HIDING THE SEAMS ----
    vec2 foamUV = vFlowUV * 2.6 - vec2(0.0, uTime * 0.55 * spd);
    float foamCell = voronoi(foamUV * 1.5, uTime * 0.9).x;
    float foamNoise = fbm(vFlowUV * 4.2 - vec2(0.0, uTime * 0.85 * spd));
    float lacyBreakup = clamp(foamNoise * 0.78 + (1.0 - foamCell) * 0.42, 0.0, 1.0);

    // Shoreline contact foam hugging terrain edges & submerged boulders
    float shoreBand = 1.0 - smoothstep(0.01, 0.23, refrVertDepth);
    float shoreCrisp = (1.0 - smoothstep(0.0, 0.055, refrVertDepth)) * 0.85;
    float shoreFoam = smoothstep(0.28, 0.74, shoreBand * 1.18 + lacyBreakup * 0.38 - 0.18) * shoreBand;
    shoreFoam = max(shoreFoam, shoreCrisp);

    // Suppress harsh shore ring on vertical dry walls behind waterfall
    shoreFoam *= (1.0 - vSlope * 0.65);

    // Plunge-pool boiling foam right beneath Waterfall 1 & Waterfall 2 seams
    float splashNoise = fbm(vFlowUV * 3.8 - vec2(0.0, uTime * 1.65 * spd));
    float plungeFoam = smoothstep(0.18, 0.72, vSplash * (0.75 + splashNoise * 0.65)) * vSplash * 1.45;
    // Also add bright solid core right at plunge base seam
    plungeFoam += pow(vSplash, 2.2) * 0.68;

    // Upper crest lip foam right as water spills over each cliff ledge
    float lipFoam = smoothstep(0.22, 0.78, vLip * (0.55 + foamNoise * 0.75)) * vLip * 0.85;

    // Trailing cellular foam veil flowing down from the waterfall plunge
    float wakeNoise = fbm(vec2(vFlowUV.x * 3.5, vFlowUV.y * 1.5 - uTime * 1.35 * spd));
    float poolWake = (exp(-pow((vPoolDist.x - 0.45) / 0.52, 2.0)) + exp(-pow((vPoolDist.y - 0.55) / 0.78, 2.0)))
                   * smoothstep(0.56, 0.86, wakeNoise) * 0.52 * (1.0 - vSlope);

    // Bright spray foam wrapping Waterfall 2 split rock
    float splitRockFoam = clamp(splitWake * 1.15, 0.0, 1.0);

    float totalFoam = clamp((shoreFoam * 0.88 + plungeFoam + lipFoam + poolWake + splitRockFoam) * uFoamIntensity, 0.0, 1.0);
    // Subtle translucent blue-white edge under foam for painterly depth
    vec3 foamColor = mix(vec3(0.84, 0.96, 0.99), vec3(0.99, 1.0, 1.0), smoothstep(0.25, 0.85, totalFoam));

    // ---- 6. FRESNEL REFLECTIONS, SPECULAR SPARKLE & RIPPLE HIGHLIGHTS ----
    float NdotV = max(0.001, dot(N, V));
    float fresnel = pow(1.0 - NdotV, 4.0) * 0.68 + 0.04;
    vec3 R = reflect(-V, N);
    float skyGrad = clamp(R.y * 0.65 + 0.35, 0.0, 1.0);
    vec3 envRefl = mix(uStudioHorizonColor, uStudioSkyColor, skyGrad);

    vec3 H = normalize(L + V);
    float specTight = pow(max(0.0, dot(N, H)), 140.0) * 1.35;
    float specSoft = pow(max(0.0, dot(N, H)), 24.0) * 0.22;
    vec3 sunSpec = vec3(1.0, 0.97, 0.90) * (specTight + specSoft);

    // Subtle bright concentric ripple crest shimmer
    float rippleWave1 = sin(vPoolDist.x * 11.5 - uTime * 5.8 * spd);
    float rippleWave2 = sin(vPoolDist.y * 9.8 - uTime * 5.0 * spd);
    float rCrest1 = smoothstep(0.84, 0.98, rippleWave1) * exp(-vPoolDist.x * 0.88);
    float rCrest2 = smoothstep(0.86, 0.985, rippleWave2) * exp(-vPoolDist.y * 0.44);
    float rippleShimmer = (rCrest1 * 0.35 + rCrest2 * 0.38) * (1.0 - vSlope) * uRipplesWeight * uRippleStrength;

    // Combine full physically-inspired stylized water
    vec3 finalWater = afterFlow;
    finalWater = mix(finalWater, envRefl, fresnel * (0.28 + 0.55 * uRipplesWeight) * shoreSoft);
    finalWater += sunSpec * (0.22 + 0.78 * uRipplesWeight) * shoreSoft;
    finalWater += vec3(0.85, 0.97, 1.0) * rippleShimmer;
    finalWater = mix(finalWater, foamColor, totalFoam * uFoamWeight);

    // Soft shoreline merge right where water meets dry ground
    finalWater = mix(refractedScene, finalWater, mix(0.38, 1.0, shoreSoft));

    // When uWaterColorWeight < 1 (e.g. raw flow/grid), blend smoothly over raw refracted bed
    vec3 color = mix(refractedScene, finalWater, uWaterColorWeight);

    // ============================================================
    // BREAKDOWN VISUALIZATION OVERLAYS (Stages 1, 2, 3, 5b, 6a)
    // ============================================================

    // --- STAGE 1: Gray Quad Grid Mesh ("the best game water is fake") ---
    if (uGridWeight > 0.001) {
      vec2 g = abs(fract(vFlowUV - 0.5) - 0.5) / max(vec2(0.0001), fwidth(vFlowUV));
      float line = 1.0 - min(min(g.x, g.y), 1.0);
      float ndl = 0.55 + 0.45 * max(0.0, dot(vWorldNormal, L));
      vec3 gridFill = vec3(0.64, 0.67, 0.70) * ndl;
      vec3 gridCol = mix(gridFill, vec3(0.14, 0.17, 0.20), line * 0.85);
      color = mix(color, gridCol, uGridWeight);
    }

    // --- STAGE 2: Sliding Black & White Checkerboard ("just a sliding texture") ---
    if (uCheckerWeight > 0.001) {
      vec2 slideUV = vFlowUV - vec2(0.0, uTime * 0.95 * uFlowSpeed);
      vec2 fw = max(vec2(0.0005), fwidth(slideUV));
      vec2 sq = floor(slideUV);
      float checker = mod(sq.x + sq.y, 2.0);
      // Soft anti-aliasing along square transitions
      vec2 fracS = abs(fract(slideUV) - 0.5);
      float aaX = smoothstep(0.5 - fw.x, 0.5, fracS.x);
      float aaY = smoothstep(0.5 - fw.y, 0.5, fracS.y);
      float aaEdge = max(aaX, aaY);
      checker = mix(checker, 0.5, aaEdge * 0.5);

      float ndl = 0.62 + 0.38 * max(0.0, dot(vWorldNormal, L));
      vec3 chkCol = mix(vec3(0.16, 0.17, 0.19), vec3(0.92, 0.93, 0.94), checker) * ndl;
      // Blend smoothly with slight transparency so riverbed silhouette hints through
      vec3 chkFinal = mix(refractedScene, chkCol, 0.88);
      color = mix(color, chkFinal, uCheckerWeight);
    }

    // --- STAGE 3: Depth Contour Color Map ("depth picks the water color") ---
    if (uDepthVizWeight > 0.001) {
      float d = effectiveDepth;
      vec3 cSand = vec3(0.96, 0.60, 0.08);     // Rich golden yellow shallow contour (ACES-safe)
      vec3 cMid  = vec3(0.02, 0.64, 0.62);     // Vivid turquoise band
      vec3 cDeep = vec3(0.01, 0.20, 0.24);     // Deep teal trough
      vec3 dCol = cSand;
      dCol = mix(dCol, cMid, smoothstep(0.06, 0.12, d));
      dCol = mix(dCol, cDeep, smoothstep(0.42, 0.52, d));

      // Crisp anti-aliased contour isolines matching video frames 00:08–00:09
      float fwD = max(0.002, fwidth(d));
      float iso0 = 1.0 - smoothstep(0.0, fwD * 2.4, abs(d - 0.09));
      float iso1 = 1.0 - smoothstep(0.0, fwD * 2.2, abs(d - 0.26));
      float iso2 = 1.0 - smoothstep(0.0, fwD * 2.4, abs(d - 0.46));
      float iso3 = 1.0 - smoothstep(0.0, fwD * 2.2, abs(d - 0.74));
      float isoLine = clamp(iso0 + iso1 * 0.55 + iso2 + iso3 * 0.65, 0.0, 1.0);
      dCol = mix(dCol, vec3(0.01, 0.12, 0.14), isoLine * 0.85);
      color = mix(color, dCol, uDepthVizWeight);
    }

    // --- STAGE 5b: Glossy Black Specular Normal Debug Beat (Video 00:16–00:17) ---
    if (uNormalDebugWeight > 0.001) {
      vec3 specSharp = vec3(1.0) * (
        pow(max(0.0, dot(N, H)), 180.0) * 2.8 +
        pow(max(0.0, dot(N, H)), 42.0) * 0.55 +
        pow(1.0 - NdotV, 3.8) * 0.42
      );
      vec3 blackGloss = vec3(0.012, 0.014, 0.018) + specSharp * 0.92;
      color = mix(color, blackGloss, uNormalDebugWeight);
    }

    // --- STAGE 6a: Expanding Coral-Orange & Electric-Cyan Ripple Contour Overlay (Video 00:19–00:21) ---
    if (uRippleVizWeight > 0.001) {
      float phase2 = fract((vPoolDist.y * 0.55) - uTime * 0.42 * uFlowSpeed);
      float distLine2 = abs(phase2 - 0.5) * 2.0;
      float fwR2 = max(0.055, fwidth(vPoolDist.y * 0.55) * 3.8);
      float ring2 = (1.0 - smoothstep(0.0, fwR2, 1.0 - distLine2)) * (1.0 - vSlope * 0.85) * smoothstep(0.0, 0.20, vPoolDist.y) * (1.0 - smoothstep(3.2, 4.4, vPoolDist.y));

      float phase1 = fract((vPoolDist.x * 0.75) - uTime * 0.48 * uFlowSpeed);
      float distLine1 = abs(phase1 - 0.5) * 2.0;
      float fwR1 = max(0.055, fwidth(vPoolDist.x * 0.75) * 3.8);
      float ring1 = (1.0 - smoothstep(0.0, fwR1, 1.0 - distLine1)) * (1.0 - vSlope * 0.85) * (1.0 - smoothstep(1.3, 2.0, vPoolDist.x));

      // Vivid coral-orange right beneath waterfall plunge, electric cyan outward!
      vec3 rCol2 = mix(vec3(1.0, 0.20, 0.08), vec3(0.06, 0.84, 1.0), smoothstep(0.95, 1.85, vPoolDist.y));
      vec3 rCol1 = mix(vec3(1.0, 0.22, 0.09), vec3(0.06, 0.84, 1.0), smoothstep(0.65, 1.25, vPoolDist.x));

      color = mix(color, rCol2, clamp(ring2 * uRippleVizWeight * 0.96, 0.0, 1.0));
      color = mix(color, rCol1, clamp(ring1 * uRippleVizWeight * 0.96, 0.0, 1.0));
    }

    gl_FragColor = vec4(color, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createWaterMaterial(opaqueTarget, renderer) {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);

  const uniforms = {
    uSceneColor: { value: opaqueTarget.texture },
    uSceneDepth: { value: opaqueTarget.depthTexture },
    uResolution: { value: size.clone() },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 120.0 },
    uInvProjectionMatrix: { value: new THREE.Matrix4() },
    uCameraMatrixWorld: { value: new THREE.Matrix4() },

    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uSplitRockPos: { value: SPLIT_ROCK_POS.clone() },
    uStudioSkyColor: { value: new THREE.Color('#dfdcd5') },
    uStudioHorizonColor: { value: new THREE.Color('#9c9891') },

    // Stage/Layer weights
    uRevealProgress: { value: 1.0 },
    uGridWeight: { value: 0.0 },
    uCheckerWeight: { value: 0.0 },
    uDepthVizWeight: { value: 0.0 },
    uWaterColorWeight: { value: 1.0 },
    uFlowNoiseWeight: { value: 1.0 },
    uFoamWeight: { value: 1.0 },
    uNormalDebugWeight: { value: 0.0 },
    uRippleVizWeight: { value: 0.0 },
    uRipplesWeight: { value: 1.0 },
    uCausticsWeight: { value: 1.0 },

    // Live interactive sliders
    uFlowSpeed: { value: 1.0 },
    uDepthClarity: { value: 0.62 },
    uFoamIntensity: { value: 1.0 },
    uCausticsIntensity: { value: 1.0 },
    uRippleStrength: { value: 1.0 },
    uWaveAmp: { value: 1.0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    side: THREE.FrontSide,
    transparent: false,
    depthWrite: true,
    toneMapped: true,
    extensions: {
      derivatives: true,
    },
  });

  return material;
}

// ============================================================
// 7-STAGE BREAKDOWN PRESETS (Matching the Viral Video!)
// ============================================================
export const BREAKDOWN_STAGES = [
  {
    id: 1,
    shortLabel: 'Grid Mesh',
    caption: 'the best game water is fake',
    cameraPos: [0.55, 12.2, 17.6],
    cameraTarget: [0.0, 1.85, -0.55],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 1.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 0.0,
      uFlowNoiseWeight: 0.0,
      uFoamWeight: 0.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 0.0,
      uCausticsWeight: 0.0,
      mist: 0.0,
    },
  },
  {
    id: 2,
    shortLabel: 'Sliding UV',
    caption: 'just a sliding texture',
    cameraPos: [0.45, 5.25, 3.05],
    cameraTarget: [0.18, 1.85, -1.65],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 1.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 0.0,
      uFlowNoiseWeight: 0.0,
      uFoamWeight: 0.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 0.0,
      uCausticsWeight: 0.0,
      mist: 0.0,
    },
  },
  {
    id: 3,
    shortLabel: 'Depth Color',
    caption: 'depth picks the water color',
    cameraPos: [0.6, 7.6, 8.2],
    cameraTarget: [0.05, 0.0, 3.35],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 1.0,
      uWaterColorWeight: 1.0,
      uFlowNoiseWeight: 0.0,
      uFoamWeight: 0.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 0.0,
      uCausticsWeight: 0.0,
      mist: 0.0,
    },
  },
  {
    id: 4,
    shortLabel: 'Flow Noise',
    caption: 'scrolling noise fakes flow',
    cameraPos: [0.95, 4.95, 3.35],
    cameraTarget: [0.15, 1.72, -1.35],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 1.0,
      uFlowNoiseWeight: 1.0,
      uFoamWeight: 0.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 0.25,
      uCausticsWeight: 0.0,
      mist: 0.0,
    },
  },
  {
    id: 5,
    shortLabel: 'Foam Seams',
    caption: 'foam hides the seams',
    cameraPos: [0.35, 3.75, 5.25],
    cameraTarget: [-0.22, 0.55, 1.55],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 1.0,
      uFlowNoiseWeight: 1.0,
      uFoamWeight: 1.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 0.55,
      uCausticsWeight: 0.2,
      mist: 0.55,
    },
  },
  {
    id: 6,
    shortLabel: 'Ripples & Caustics',
    caption: 'fake ripples and caustics',
    cameraPos: [0.15, 4.65, 6.25],
    cameraTarget: [-0.15, 0.32, 2.35],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 1.0,
      uFlowNoiseWeight: 1.0,
      uFoamWeight: 1.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.92,
      uRipplesWeight: 1.0,
      uCausticsWeight: 1.0,
      mist: 0.75,
    },
  },
  {
    id: 7,
    shortLabel: 'Final',
    caption: 'no simulation',
    cameraPos: [0.35, 11.4, 18.2],
    cameraTarget: [0.0, 1.9, -0.55],
    weights: {
      uRevealProgress: 1.0,
      uGridWeight: 0.0,
      uCheckerWeight: 0.0,
      uDepthVizWeight: 0.0,
      uWaterColorWeight: 1.0,
      uFlowNoiseWeight: 1.0,
      uFoamWeight: 1.0,
      uNormalDebugWeight: 0.0,
      uRippleVizWeight: 0.0,
      uRipplesWeight: 1.0,
      uCausticsWeight: 1.0,
      mist: 1.0,
    },
  },
];
