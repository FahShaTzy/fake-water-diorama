# Fake Game Water Diorama — Three.js

Rekreasi interaktif **Three.js** (tanpa build / ES Modules) dari diorama pulau melayang dengan air terjun 3 tingkat dan breakdown shader **7 tahap** ("The Best Game Water Is Fake — No Simulation").

## Fitur Utama
- **Unified GLSL Water Shader** berbasis pre-pass `WebGLRenderTarget` + `DepthTexture`:
  - Screen-space refraction dengan penolakan artefak tepi
  - Absorpsi warna berbasis kedalaman (dangkal turquoise → dalam teal)
  - Scrolling anisotropic flow streaks & tirai air terjun yang terbelah oleh *split rock*
  - Cellular / Voronoi foam di tepi pantai, bibir air terjun, dan area jatuh (*plunge pool*)
  - Expanding concentric ripples & dual-layer Voronoi chromatic caustics
  - Fresnel sky reflection & highlight spekular matahari
- **7-Stage Breakdown Interaktif + Auto-Play Tour** (`▶ Putar Breakdown` + `1 Grid` s.d. `7 Final`)
- **Pulau Melayang Prosedural** dengan tekstur kanvas prosedural, batu bersudut berlapis lumut, pohon rindang bergoyang angin, pakis tropis, rumput instanced, ~460 kerikil 3D, dan kabut air terjun
- **Mode Studio Terang / Mode Gelap**, panel **Controls** collapsible (toggle tiap layer, kecepatan arus, kejernihan, foam, caustics, ripples, sudut matahari, preset kamera)

## Struktur File
- `index.html` — Layout viewport, importmap `three@0.170.0`, UI dock 7-stage & Controls drawer
- `src/riverSpline.js` — Matematika pulau, kurva sungai, air terjun, kedalaman dasar, & ribbon air adaptif
- `src/textures.js` — Tekstur prosedural HTML5 Canvas (pebbles, grass, rock, sand, fern, leaf cluster, mist)
- `src/terrain.js` — Mesh pulau melayang & shader splat triplanar
- `src/props.js` — Batu/tebing lumut, *split rock* Air Terjun 2, pohon utama, pakis, rumput, & kerikil 3D
- `src/waterShader.js` — Custom GLSL water shader & preset stage 1–7
- `src/particles.js` — Partikel kabut/spray di dasar air terjun
- `src/main.js` — Setup renderer ACES Filmic, lighting, pre-pass kedalaman, OrbitControls, & UI
- `buka_viewer.bat` — Launcher lokal Windows (`http://127.0.0.1:8766`)

## Cara Menjalankan
- **Windows (sekali klik):** jalankan `buka_viewer.bat`
- **Manual (semua OS):**
  ```bash
  python -m http.server 8766 --bind 127.0.0.1
  ```
  Lalu buka `http://127.0.0.1:8766` di browser.

## Kontrol Keyboard
- `1`–`7`: Lompat ke tahap breakdown 1–7
- `Space`: Play / jeda auto-play breakdown tour
- `R`: Reset kamera ke sudut hero
