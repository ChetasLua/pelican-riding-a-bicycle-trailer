# Contract for every builder

Project root: `/Users/chetaslua/Downloads/pelican-riding-a-bicycle`. Read `docs/STORY.md` first.

## Rules
- **Pure code.** Only `three` (0.187.0, in node_modules) may be imported. No images, models, fonts or
  textures from disk or the web. Every mesh, texture and noise map is generated at runtime (canvas,
  DataTexture, BufferGeometry). The silverscreen backdrops are handled by the lead, not by you.
- ES modules. Import three as `import * as THREE from 'three'`; addons as `'three/addons/...'`.
  Lab pages use this import map:
  `<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>`
- Units: metres, seconds. **+Y up, characters and bikes face +Z**, so their own left is +X. Origin of a
  character or bike = the ground point under it.
- **Deterministic.** No `Math.random()` and no wall-clock time inside rigs or physics: use a seeded PRNG
  (`mulberry32(seed)`), and every update takes `dt` explicitly. The film seeks by resetting and replaying
  from a shot's start, so the same calls must give the same pixels.
- Materials: `MeshStandardMaterial` / `MeshPhysicalMaterial` lit by the scene's lights and
  `scene.environment` (the lead supplies an env map from the backdrop). Values in linear HDR. Cast and
  receive shadows on hero parts (`castShadow=true`).
- Performance: one hero character ≤ ~250k triangles all in; use InstancedMesh for feathers, spokes,
  chain links. Allocate nothing per frame in hot paths (reuse vectors).
- Each module exports a `dispose()` on its objects.
- Own only your files. Do not edit `src/core/*`, `src/shots/*` or other builders' files.

## QA tools (light on this Mac: max 1280x720, few shots, one at a time)
- `node tools/serve.mjs` serves the root on http://127.0.0.1:8710
- `node tools/snap.mjs lab/your-page.html?args out.jpg 1280 720 "optional js"` — headless Chrome
  screenshot. Your page sets `window.__READY = true` once drawn, or `window.__ERR = msg` on failure.
  Console logs and exceptions are printed. Look at every screenshot you take (Read the image).
- Never run long renders, encodes or loops on this Mac.
