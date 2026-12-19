// PELICAN rig: great white pelican (hero), OVERFIT (obsidian chrome twin) and NANO (downy chick). Pure three.js, no assets.
//
// API (as requested; additions marked +):
//   const pel = createPelican({ variant: 'hero'|'overfit'|'chick', seed })
//   pel.object                       THREE.Group, origin = ground between the feet, faces +Z
//   pel.reset()                      clear springs / time / blink state
//   pel.update(dt, state)            see CONTRACT in the task: action, actionMix, phase, emotion, look, blink, lids, bill,
//                                    pouch, pouchStretch, wing{L,R:{spread,raise,flap}}, ride{seat,pedalL,pedalR,gripL,gripR},
//                                    feet{L,R}, lean, crouch.
//                                    + wing.flap is a signed beat position -1..1 (+ = up). 'push' uses ride.gripL/gripR only.
//                                    + state.fluff 0..1 (raise feathers), state.tail {pitch, spread}.
//   pel.socket(name)                 'pouch','billTip','head','wingTipL','wingTipR','back','chest' (+ 'tail','footL','footR')
//   pel.setBandage({ wingL, head })  white wrap + loose tail end
//   pel.setGlitch(v)                 overfit: 0..1 slice/jitter + gold wire flicker (no-op otherwise)
//   + pel.setPouchGlow(v)            overfit stolen-fish glow in the pouch (0..1)
//   + pel.stats()                    { triangles }
//   pel.dispose()
import * as THREE from 'three'
import { mulberry32, clamp, lerp, sstep, TAU, Springs, featherTextures, irisTexture, scaleBump, makeCurve } from './pelican-util.js'
import {
  featherGeometry, featherOutlineGeometry, torsoGeometry, torsoPoint, makeHeadShape, headGeometry, ramusPath, footGeometry, boneTube,
} from './pelican-geo.js'
import { featherMatrix, FeatherSet, buildEye, Pouch } from './pelican-parts.js'

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4
const C = (h) => new THREE.Color(h)

const CFG = {
  hero: { kind: 'hero', scale: 1, billLen: 0.40, billW: 1, billH: 1, sharp: 0, neckK: 1.1, neckW: 1.12, headK: 1.1, eyeK: 1.3, bodyW: 1.12, bodyH: 1.08, footK: 1.25, legK: 1, fk: 1, wingK: 1, down: false, nTorso: 2900, nNeck: 1500 },
  overfit: { kind: 'overfit', scale: 1.08, billLen: 0.43, billW: 0.92, billH: 0.92, sharp: 1, neckK: 1.05, neckW: 0.95, headK: 0.97, eyeK: 1, bodyW: 0.97, bodyH: 1.0, footK: 1.2, legK: 1.03, fk: 1, wingK: 1.04, down: false, nTorso: 2900, nNeck: 1500 },
  chick: { kind: 'chick', scale: 0.45, billLen: 0.20, billW: 1.4, billH: 1.55, sharp: 0, neckK: 0.62, neckW: 1.25, headK: 1.5, eyeK: 1.75, bodyW: 1.14, bodyH: 1.14, footK: 0.95, legK: 0.8, fk: 0.55, wingK: 0.6, down: true, nTorso: 2300, nNeck: 520 },
}
const PAL = {
  hero: { feather: C(0xf3efea), skin: C(0xefa08a), skin2: C(0xf6b86c), billBase: C(0xf0a070), billTop: C(0xf6d29c), roof: C(0xe27c58), nail: C(0xc82c16), pouch: C(0xf59a1e), pouchFull: C(0xfac040), toe: C(0xf08a5a), web: C(0xf4a56e), claw: C(0x4a3a30), tintBase: C(0xfbf9f5), tintWarm: C(0xf8c4b2), lid: C(0xeaa088) },
  overfit: { feather: C(0x0a0a0e), skin: C(0x15151b), skin2: C(0x1d1d26), billBase: C(0x121218), billTop: C(0x1a1a22), roof: C(0x0e0e12), nail: C(0x2c2c34), pouch: C(0x2a1c10), pouchFull: C(0x7a4c12), toe: C(0x14141a), web: C(0x1c1c24), claw: C(0x050506), tintBase: C(0x0b0b10), tintWarm: C(0x101018), lid: C(0x1a1a22) },
  chick: { feather: C(0xdedcda), skin: C(0xd9a9a0), skin2: C(0xe7bfa8), billBase: C(0xd9a9a0), billTop: C(0xe6c4b4), roof: C(0xd08a80), nail: C(0xb9877e), pouch: C(0xe39a7c), pouchFull: C(0xeeb090), toe: C(0xe6a898), web: C(0xeab6a8), claw: C(0x6b5a58), tintBase: C(0xe4e2e0), tintWarm: C(0xefe2dc), lid: C(0xdba89c) },
}

// ------------------------------------------------------------------ pose channels
const CH = ['by', 'bz', 'bx', 'pitch', 'roll', 'yaw', 'reach', 'npitch', 'nbow', 'nyaw', 'hp', 'hy', 'hr', 'jaw', 'fill', 'stretch',
  'Lsp', 'Lra', 'Lfl', 'Lfw', 'Rsp', 'Rra', 'Rfl', 'Rfw', 'tailP', 'tailS', 'crest', 'fluff', 'puff', 'brL', 'brT', 'brA', 'upOpen', 'lowUp', 'sq', 'lidT',
  'LfX', 'LfY', 'LfZ', 'LfP', 'RfX', 'RfY', 'RfZ', 'RfP']
const I = {}; CH.forEach((n, i) => (I[n] = i))
const NCH = CH.length
const DEF = new Float32Array(NCH)
const setDef = (o) => { for (const k in o) DEF[I[k]] = o[k] }
setDef({ tailS: 0.25, crest: 0.15, upOpen: 0.74, LfX: 0.115, LfZ: 0.03, RfX: -0.115, RfZ: 0.03 })
const ACT_T = {
  stand: {},
  sit: { by: -0.285, pitch: -0.2, reach: -0.15, tailP: -0.25, LfX: 0.17, LfZ: 0.36, LfP: -0.25, RfX: -0.17, RfZ: 0.36, RfP: -0.25 },
  ride: { pitch: 0.10, reach: 0.25, hp: -0.12, tailP: 0.15, Lsp: 0.1, Rsp: 0.1 },
  walk: { pitch: 0.05, reach: 0.12 },
  push: { pitch: 0.2, reach: 0.45, hp: -0.22, Lsp: 0.1, Rsp: 0.1 },
  flap: { by: 0.05, pitch: -0.14, reach: 0.15, Lsp: 1, Rsp: 1, tailS: 0.8, tailP: -0.1, hp: -0.1 },
  scream: { pitch: -0.35, npitch: -0.45, hp: -0.5, reach: -0.2, jaw: 1, stretch: 1, fill: 0.25, Lsp: 0.7, Rsp: 0.7, Lra: 0.3, Rra: 0.3, tailP: 0.35, tailS: 0.7, fluff: 0.35, upOpen: 0.6, sq: 0.15, brT: 0.8, puff: 0.5, crest: 0.8, by: 0.03 },
  tumble: { Lsp: 0.8, Rsp: 0.8, reach: 0.2 },
  lie: { by: -0.325, pitch: 0.12, reach: 0.9, nbow: -0.6, hp: 0.45, npitch: 0.5, Lsp: 0.55, Rsp: 0.55, Lra: -0.4, Rra: -0.4, tailP: 0.3, sq: 0.55, LfX: 0.1, LfY: 0.05, LfZ: -0.48, LfP: 0.5, RfX: -0.1, RfY: 0.05, RfZ: -0.48, RfP: 0.5 },
  hop: {},
}
const ACTV = {}
for (const a in ACT_T) { ACTV[a] = DEF.slice(); for (const k in ACT_T[a]) ACTV[a][I[k]] = ACT_T[a][k] }
const EMO = {
  joy: { upOpen: 0.26, brL: 0.35, jaw: 0.14, hp: -0.16, npitch: -0.1, tailP: 0.2, crest: 0.3, Lra: 0.12, Rra: 0.12, puff: 0.25, lowUp: 0.2 },
  anger: { brT: 1.0, brL: -0.5, upOpen: -0.26, lowUp: 0.42, hp: 0.22, reach: 0.3, npitch: 0.22, fluff: 0.45, crest: 0.8, jaw: 0.06, lidT: 0.55, pitch: 0.06 },
  sad: { brT: -1.0, brL: 0.2, upOpen: -0.2, hp: 0.5, npitch: 0.16, nbow: 0.25, pitch: 0.1, by: -0.04, fill: -0.15, crest: -0.2, tailP: -0.3, lidT: -0.45, lowUp: 0.15 },
  fear: { upOpen: 0.32, brL: 0.7, brT: -0.35, reach: -0.35, nbow: 0.2, hp: -0.08, by: -0.07, pitch: 0.05, tailP: -0.3, crest: 0.2 },
  pain: { sq: 0.85, brT: -0.7, brL: -0.1, jaw: 0.3, hp: 0.15, reach: -0.2, fluff: 0.1, nbow: 0.1, upOpen: -0.3, lowUp: 0.4 },
  hunger: { upOpen: 0.15, brL: 0.2, brT: -0.2, jaw: 0.22, reach: 0.4, hp: 0.15, fill: 0.1 },
  desire: { upOpen: 0.22, brL: 0.45, brT: -0.25, hp: -0.38, npitch: -0.2, Lra: 0.22, Rra: 0.22, Lsp: 0.12, Rsp: 0.12, crest: 0.2, reach: 0.1 },
  smug: { upOpen: -0.3, hp: -0.16, hr: 0.2, brL: 0.2, brT: 0.3, brA: 0.8, fill: 0.1, npitch: -0.06, lowUp: 0.2 },
  shock: { upOpen: 0.46, brL: 1.0, jaw: 0.3, reach: -0.32, fluff: 0.85, hp: -0.05, Lsp: 0.25, Rsp: 0.25, Lra: 0.3, Rra: 0.3, nbow: 0.1, crest: 0.85 },
  tired: { upOpen: -0.38, brT: -0.3, hp: 0.4, npitch: 0.1, nbow: 0.2, by: -0.04, tailP: -0.3, brL: -0.1, lowUp: 0.2 },
}
const EMO_V = {}
for (const e in EMO) { EMO_V[e] = new Float32Array(NCH); for (const k in EMO[e]) EMO_V[e][I[k]] = EMO[e][k] }
const OVERFIT_FACE = new Float32Array(NCH); { const o = { upOpen: -0.3, brT: 0.55, brL: -0.25, lowUp: 0.3, hp: -0.1, crest: 0.4, lidT: 0.3 }; for (const k in o) OVERFIT_FACE[I[k]] = o[k] }

const sin = Math.sin, cos = Math.cos, PI = Math.PI
const DYN = {
  walk(p, ph, t, k = 1) {
    p[I.LfZ] += 0.15 * k * cos(ph); p[I.LfY] += 0.075 * Math.max(0, -sin(ph)); p[I.LfP] += 0.25 * Math.max(0, -sin(ph))
    p[I.RfZ] += 0.15 * k * cos(ph + PI); p[I.RfY] += 0.075 * Math.max(0, -sin(ph + PI)); p[I.RfP] += 0.25 * Math.max(0, -sin(ph + PI))
    p[I.by] += 0.02 * cos(2 * ph); p[I.roll] += 0.05 * sin(ph); p[I.yaw] += 0.06 * sin(ph); p[I.npitch] += 0.05 * sin(2 * ph)
    p[I.Lfw] += 0.1 * sin(ph); p[I.Rfw] -= 0.1 * sin(ph)
  },
  hop(p, ph) {
    const u = sin(ph), h = Math.max(0, u)
    p[I.by] += 0.17 * h - 0.07 * Math.max(0, -u); p[I.pitch] += 0.1 * Math.max(0, -u) - 0.1 * h
    p[I.LfY] += 0.16 * h; p[I.RfY] += 0.16 * h; p[I.LfZ] -= 0.05 * h; p[I.RfZ] -= 0.05 * h
    p[I.Lra] += 0.25 * h; p[I.Rra] += 0.25 * h; p[I.Lsp] += 0.2 * h; p[I.Rsp] += 0.2 * h
  },
  flap(p, ph) {
    const f = sin(ph); p[I.Lfl] += f; p[I.Rfl] += f; p[I.by] += 0.035 * Math.max(0, f); p[I.pitch] += 0.05 * f
    p[I.LfY] += 0.05 * Math.max(0, f); p[I.RfY] += 0.05 * Math.max(0, f)
  },
  tumble(p, ph, t) {
    const f = (a, b) => sin(t * a + b)
    p[I.Lfl] += f(6.1, 0); p[I.Rfl] += f(5.3, 1.7); p[I.Lfw] += 0.3 * f(4.1, 2); p[I.Rfw] += 0.3 * f(3.7, 0.4)
    p[I.LfX] = 0.22 + 0.2 * f(3.1, 0); p[I.LfY] = 0.2 + 0.2 * f(2.3, 1); p[I.LfZ] = 0.1 + 0.25 * f(2.9, 2)
    p[I.RfX] = -0.22 + 0.2 * f(2.7, 1.3); p[I.RfY] = 0.2 + 0.2 * f(3.3, 0.2); p[I.RfZ] = 0.1 + 0.25 * f(3.9, 1.1)
    p[I.LfP] = 0.5 * f(5, 0); p[I.RfP] = 0.5 * f(4.4, 1)
  },
  scream(p, ph, t) { p[I.hy] += 0.012 * sin(t * 47); p[I.puff] += 0.2 * sin(t * 31) },
}

// ------------------------------------------------------------------ materials
function buildMaterials(cfg, pal, glitchU) {
  const ft = featherTextures()
  const over = cfg.kind === 'overfit', chick = cfg.kind === 'chick'
  const M = {}
  const feat = { map: ft.map, normalMap: ft.normal, normalScale: new THREE.Vector2(0.75, 0.75), vertexColors: true, side: THREE.DoubleSide }
  if (over) {
    M.feather = new THREE.MeshPhysicalMaterial({ ...feat, color: 0x3a3a42, metalness: 1, roughness: 0.2, envMapIntensity: 1.0, clearcoat: 0.4, clearcoatRoughness: 0.15 })
    M.flight = M.feather.clone()
    M.skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.22, envMapIntensity: 1.4 })
    M.bill = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.18, clearcoat: 0.6, envMapIntensity: 1.5 })
    M.pouch = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.3, emissive: new THREE.Color(1.0, 0.55, 0.1), emissiveIntensity: 0, envMapIntensity: 1.2 })
    M.leg = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.25, envMapIntensity: 1.3 })
    M.gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.15, 0.1), side: THREE.DoubleSide })
  } else {
    M.feather = new THREE.MeshPhysicalMaterial({ ...feat, color: 0xffffff, roughness: chick ? 0.9 : 0.7, sheen: 1, sheenColor: new THREE.Color(1, 0.97, 0.95), sheenRoughness: 0.5 })
    M.flight = new THREE.MeshPhysicalMaterial({ ...feat, color: chick ? 0x9a9aa0 : 0x1b1b20, roughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color(0.4, 0.42, 0.5), sheenRoughness: 0.4 })
    M.skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.75, sheen: 0.6, sheenColor: new THREE.Color(1, 0.95, 0.93), sheenRoughness: 0.6 })
    M.bill = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.35, sheen: 0.3, sheenColor: new THREE.Color(1, 0.7, 0.4) })
    M.pouch = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4, sheen: 1, sheenColor: new THREE.Color(1, 0.55, 0.1), sheenRoughness: 0.3, emissive: new THREE.Color(0.9, 0.38, 0.04), emissiveIntensity: 0.3 })
    M.leg = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.2, bumpMap: scaleBump(), bumpScale: 0.6, side: THREE.DoubleSide })
  }
  M.sclera = new THREE.MeshStandardMaterial({ color: over ? 0x1a1208 : chick ? 0x2a1a14 : 0x5a4030, roughness: 0.4 })
  M.iris = over ? new THREE.MeshBasicMaterial({ map: irisTexture('overfit'), toneMapped: false })
    : new THREE.MeshStandardMaterial({ map: irisTexture(chick ? 'chick' : 'hero'), roughness: 0.25, metalness: 0 })
  if (over) M.iris.color = new THREE.Color(3.2, 2.4, 1.0)
  M.cornea = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.5, depthWrite: false })
  M.spec = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.8, 1.8), toneMapped: false })
  M.lid = new THREE.MeshPhysicalMaterial({ color: pal.lid, roughness: over ? 0.35 : 0.6, side: THREE.DoubleSide, sheen: over ? 0 : 0.4, sheenColor: new THREE.Color(1, 0.8, 0.7), metalness: over ? 0.7 : 0 })
  M.eyering = new THREE.MeshPhysicalMaterial({ color: over ? 0x15151b : pal.skin, roughness: 0.6, metalness: over ? 1 : 0 })
  M.brow = new THREE.MeshPhysicalMaterial({ color: over ? 0x15151b : 0xb86c5a, roughness: 0.65, metalness: over ? 1 : 0 })
  M.bandage = new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.95, side: THREE.DoubleSide })
  if (over) for (const k of ['feather', 'flight', 'skin', 'bill', 'pouch', 'leg', 'gold', 'lid', 'eyering', 'brow', 'iris']) patchGlitch(M[k], glitchU)
  return M
}
function patchGlitch(mat, U) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uG = U.uG; sh.uniforms.uT = U.uT; sh.uniforms.uY0 = U.uY0
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uG;uniform float uT;uniform float uY0;\nfloat gh(float n){return fract(sin(n*91.345+17.17)*43758.5453);}')
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 gwp = modelMatrix * mvPosition;
        float gb = floor((gwp.y - uY0) * 20.0);
        float gt = floor(uT * 14.0);
        float gon = step(1.0 - 0.5 * uG, gh(gb * 1.37 + gt * 7.13));
        float gs = (gh(gb + gt * 3.1) - 0.5) * 0.55 * uG;
        mvPosition = modelViewMatrix * mvPosition;
        mvPosition.x += gon * gs;
        mvPosition.z += gon * (gh(gb * 2.3 + gt) - 0.5) * 0.12 * uG;
        gl_Position = projectionMatrix * mvPosition;`)
  }
  mat.customProgramCacheKey = () => 'pelglitch'
}

// ------------------------------------------------------------------ wing feather specs
function wingSpecs(chick) {
  const S = []
  const jr = mulberry32(777)
  const add = (o) => { const e = Object.assign({ b: 0, xb: 0, yo: 0, zo: 0, L: 0.1, W: 0.05, pS: 0, pF: 0, lift: 0.05, dark: false, fx: 0, fz: 0, fy: 0 }, o); const j = (jr() - 0.5); e.fx += j * 0.012; e.fz += (jr() - 0.5) * 0.03; e.L *= 1 + (jr() - 0.5) * 0.22; e.pF += (jr() - 0.5) * 0.09; e.lift += (jr() - 0.5) * 0.1; e.W *= 1 + (jr() - 0.5) * 0.2; S.push(e) }
  const wk = chick ? 1.35 : 1
  // scapulars (white, long, drape over the back)
  for (let i = 0; i < 6; i++) { const t = i / 5; add({ b: 0, xb: 0.03 + 0.25 * t, yo: 0.034, zo: 0.0, L: 0.27 - 0.03 * t, W: 0.072 * wk, pS: 0.08 - 0.1 * t, pF: -0.1 + 0.02 * i, lift: 0.12, fx: -0.02 + 0.012 * i, fz: 0.03 - 0.05 * i, fy: 0.036 }) }
  // tertials (dark)
  for (let i = 0; i < 5; i++) { const t = i / 4; add({ b: 0, xb: 0.06 + 0.21 * t, yo: 0.0, zo: 0.06, L: 0.27 + 0.03 * t, W: 0.06 * wk, pS: 0.12 - 0.12 * t, pF: 0.02 * i, lift: 0.05, dark: true, fx: 0.035 + 0.017 * i, fz: -0.02 - 0.035 * i, fy: 0.002 }) }
  // secondaries (dark)
  for (let i = 0; i < 12; i++) { const t = i / 11; add({ b: 1, xb: 0.02 + 0.29 * t, yo: 0.0, L: 0.56 - 0.07 * t, W: 0.11 * wk, pS: -0.2 + 0.26 * t, pF: 0.012 * i, lift: 0.04 + 0.08 * t, dark: true, fx: 0.085 + 0.018 * i, fz: -0.1 - 0.01 * i, fy: 0.0 }) }
  // primaries (dark)
  const PL = [0.6, 0.65, 0.69, 0.7, 0.7, 0.69, 0.65, 0.6, 0.52, 0.43]
  for (let i = 0; i < 10; i++) { const t = i / 9; add({ b: 2, xb: 0.02 + 0.3 * t, yo: 0.0, L: PL[i], W: 0.1 * wk, pS: 0.03 + 0.8 * t, pF: 0.02 * i, lift: 0.03 + 0.1 * t, dark: true, fx: 0.165 + 0.012 * i, fz: -0.15 - 0.016 * i, fy: 0.0 }) }
  // primary coverts (white)
  for (let i = 0; i < 8; i++) { const t = i / 7; add({ b: 2, xb: 0.04 + 0.26 * t, yo: 0.01, zo: 0.0, L: 0.14, W: 0.09 * wk, pS: 0.05 + 0.8 * t, pF: 0.02 * i, lift: 0.07 + 0.1 * t, fx: 0.16 + 0.013 * i, fz: -0.12 - 0.015 * i, fy: 0.012 }) }
  // greater coverts (white)
  for (let i = 0; i < 11; i++) { const t = i / 10; add({ b: 1, xb: 0.02 + 0.29 * t, yo: 0.008, L: 0.15, W: 0.1 * wk, pS: -0.2 + 0.26 * t, pF: 0.015 * i, lift: 0.07 + 0.06 * t, fx: 0.07 + 0.022 * i, fz: -0.05 - 0.011 * i, fy: 0.014 }) }
  // lattice of covert scales (roof tiles; tips point back)
  for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) {
    const st = (i % 2) * 0.034, bi = i < 3 ? 0 : i < 6 ? 1 : 2, bs = bi === 0 ? 0 : bi === 1 ? 3 : 6
    add({ b: bi, xb: 0.03 + ((i - bs) / 2) * 0.25, zo: -0.012 + 0.032 * j + st * 0.3, yo: 0.02 - 0.002 * j, L: 0.15 - 0.005 * j, W: 0.09 * wk, pS: -0.1 + 0.04 * (i - 4), pF: 0.01 * (i - 3.5), lift: 0.12 + 0.025 * j, fx: 0.03 * i, fz: 0.035 - 0.07 * j - st, fy: 0.03 - 0.003 * j })
  }
  return S
}
function colored(g, c) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g }
// ------------------------------------------------------------------ the rig
export function createPelican({ variant = 'hero', seed = 1 } = {}) {
  const cfg = CFG[variant] || CFG.hero, pal = PAL[variant] || PAL.hero
  const over = cfg.kind === 'overfit', chick = cfg.kind === 'chick'
  const rnd = mulberry32(seed * 7919 + 13)
  const glitchU = { uG: { value: 0 }, uT: { value: 0 }, uY0: { value: 0 } }
  const mats = buildMaterials(cfg, pal, glitchU)
  const object = new THREE.Group(); object.name = 'pelican-' + variant
  const rig = new THREE.Group(); rig.scale.setScalar(cfg.scale); object.add(rig)
  const body = new THREE.Group(); rig.add(body)
  const REST_Y = 0.43
  const torsoG = new THREE.Group(); body.add(torsoG)

  // ---- geometry cache for disposal
  const owned = []
  const keep = (g) => (owned.push(g), g)

  const goldOutline = over ? { geo: keep(featherOutlineGeometry({ pointy: 1, curl: 0.1, w: 0.07 })), mat: mats.gold } : null
  const fGeo = keep(featherGeometry({ rows: 6, pointy: over ? 1 : chick ? 0 : 0.15, curl: chick ? 0.3 : 0.1 }))
  const fGeoW = keep(featherGeometry({ rows: 6, pointy: over ? 1 : 0.1, curl: 0.05, ridge: 0.015 }))
  const fGeoL = keep(featherGeometry({ rows: 9, pointy: over ? 1 : 0.0, curl: 0.04, ridge: 0.012, aoBase: 0.75 }))

  // ---- torso base
  const tint = { base: pal.tintBase, warm: pal.tintWarm }
  const torso = new THREE.Mesh(keep(torsoGeometry(cfg, tint)), mats.skin); torso.castShadow = torso.receiveShadow = true; torsoG.add(torso)
  let wireTorso = null, wireHead = null
  const wireMat = over ? new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.5), wireframe: true, transparent: true, opacity: 0.9, depthTest: true }) : null
  if (over) { wireTorso = new THREE.Mesh(torso.geometry, wireMat); wireTorso.scale.setScalar(1.012); wireTorso.visible = false; torsoG.add(wireTorso) }

  // torso feathers (shingled rows following the body flow)
  const tcol = new THREE.Color(), pt = new V3(), nm = new V3(), fl = new V3()
  const TF = []
  {
    const nRows = 40, circ = []; let tot = 0
    for (let r = 0; r < nRows; r++) { const s = 0.02 + 0.96 * (r + 0.5) / nRows; const p = torsoPoint(cfg, s, 0, pt); circ.push(0.0001 + (cfg.bodyW * 0.19 + cfg.bodyH * 0.2) * Math.sin(PI * Math.pow(s, 1.25))); tot += circ[r] }
    for (let r = 0; r < nRows; r++) {
      const cnt = Math.max(5, Math.round(cfg.nTorso * circ[r] / tot))
      for (let j = 0; j < cnt; j++) {
        const s = clamp(0.02 + 0.96 * (r + rnd() * 0.9) / nRows, 0.01, 0.985), phi = ((j + rnd() * 0.85) / cnt) * TAU
        torsoPoint(cfg, s, phi, pt, nm)
        fl.set(0, -0.28, -1); fl.addScaledVector(nm, -fl.dot(nm)).normalize()
        const lat = Math.sin(phi) * 0.18; fl.x += lat; fl.addScaledVector(nm, -fl.dot(nm)).normalize()
        const Lb = (chick ? 0.075 : 0.092) * (0.85 + rnd() * 0.35) * (1 - 0.25 * Math.abs(Math.cos(phi)) * 0)
        TF.push({ p: pt.clone(), f: fl.clone(), n: nm.clone(), L: Lb, W: Lb * (chick ? 0.9 : 0.55) * (0.9 + rnd() * 0.25), lift: chick ? 0.1 + rnd() * 0.3 : 0.03 + rnd() * 0.1 + (s < 0.2 ? 0.08 : 0), roll: (rnd() - 0.5) * 0.4, s, phi, jx: rnd() })
      }
    }
  }
  const torsoSet = new FeatherSet(fGeo, mats.feather, TF.length, goldOutline)
  const WARM = new THREE.Color()
  const featColor = (i, set, s, phi, r1) => {
    const belly = clamp(sstep(0.0, 1.0, -Math.cos(phi)) * 0.5 + sstep(0.5, 1.0, s) * 0.8, 0, 1)
    const b = (0.9 + r1 * 0.12)
    if (over) { tcol.setRGB(b, b, b * 1.04) } else {
      tcol.copy(pal.tintBase).lerp(pal.tintWarm, clamp(belly * (0.6 + r1 * 0.4), 0, 1)).multiplyScalar(b)
      if (chick) tcol.multiplyScalar(0.92 + 0.12 * r1)
    }
    set.color(i, tcol)
  }
  TF.forEach((f, i) => featColor(i, torsoSet, f.s, f.phi, f.jx))
  torsoSet.colorsDone(); torsoSet.addTo(torsoG)
  const _m = new M4()
  let fluffApplied = -1
  function writeTorsoFeathers(fluff, wind) {
    for (let i = 0; i < TF.length; i++) {
      const f = TF[i]
      featherMatrix(_m, f.p.x, f.p.y, f.p.z, f.f.x, f.f.y, f.f.z, f.n.x, f.n.y, f.n.z, f.L, f.W, f.lift + fluff * (0.45 + 0.35 * f.jx), f.roll)
      torsoSet.set(i, _m)
    }
    torsoSet.commit()
  }
  writeTorsoFeathers(0)
  fluffApplied = 0

  // ---- neck
  const NJ = 10, NR = 48, NM = 16
  const SEG = 0.05 * cfg.neckK
  const neckBase = new V3(0, 0.105, 0.265)
  const REST = [42, 22, 0, -28, -42, -36, -12, 16, 34, 30].map((d) => d * PI / 180)
  const EXT = [64, -2, -4, -6, -4, 0, 2, 4, 6, 6].map((d) => d * PI / 180)
  const rad = makeCurve([0, 0.12, 0.35, 0.65, 0.88, 1], [0.112, 0.094, 0.066, 0.05, 0.043, 0.045])
  const nPos = new Float32Array(NR * NM * 3), nCol = new Float32Array(NR * NM * 3)
  for (let r = 0; r < NR; r++) for (let m = 0; m < NM; m++) {
    const u = r / (NR - 1), th = (m / NM) * TAU; const k = (r * NM + m) * 3
    const back = 0.5 + 0.5 * Math.cos(th) // 1 = back of neck
    tcol.copy(pal.tintBase).lerp(pal.tintWarm, 0.12 * (1 - back)).multiplyScalar(0.95)
    nCol[k] = tcol.r; nCol[k + 1] = tcol.g; nCol[k + 2] = tcol.b
  }
  const neckGeo = keep((() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(nPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nPos.length), 3)); g.setAttribute('color', new THREE.BufferAttribute(nCol, 3)); const idx = []; for (let r = 0; r < NR - 1; r++) for (let m = 0; m < NM; m++) { const a = r * NM + m, b = r * NM + ((m + 1) % NM), c = (r + 1) * NM + m, d = (r + 1) * NM + ((m + 1) % NM); idx.push(a, c, b, b, c, d) } g.setIndex(idx); return g })())
  const neckMesh = new THREE.Mesh(neckGeo, mats.skin); neckMesh.frustumCulled = false; neckMesh.castShadow = neckMesh.receiveShadow = true; body.add(neckMesh)
  const rC = new Float32Array(NR * 3), rT = new Float32Array(NR * 3), rN = new Float32Array(NR * 3), rB = new Float32Array(NR * 3), rR = new Float32Array(NR)
  const jp = new Float32Array((NJ + 1) * 3), jq = [], jqCum = []
  for (let i = 0; i <= NJ; i++) { jq.push(new Q4()); jqCum.push(new Q4()) }
  const NF = []
  for (let i = 0; i < cfg.nNeck; i++) {
    const u = 0.01 + 0.99 * Math.pow(rnd(), 0.9)
    NF.push({ u, th: rnd() * TAU, L: (chick ? 0.06 : 0.075) * lerp(1.05, 0.85, u) * (0.8 + rnd() * 0.45), lift: chick ? 0.15 + rnd() * 0.3 : 0.04 + rnd() * 0.12, roll: (rnd() - 0.5) * 0.3, j: rnd() })
  }
  for (const f of NF) f.W = f.L * (chick ? 0.95 : 0.45) * (0.9 + 0.3 * f.j)
  const neckSet = new FeatherSet(fGeo, mats.feather, NF.length, goldOutline)
  NF.forEach((f, i) => featColor(i, neckSet, 0.8, Math.cos(f.th) > 0 ? PI : 0, f.j)); neckSet.colorsDone(); neckSet.addTo(body)

  // ---- head
  const head = new THREE.Group(); body.add(head); head.scale.setScalar(cfg.headK)
  const shape = makeHeadShape(cfg)
  const headMesh = new THREE.Mesh(keep(headGeometry(cfg, shape, pal)), mats.bill); headMesh.castShadow = headMesh.receiveShadow = true; head.add(headMesh)
  if (over) { wireHead = new THREE.Mesh(headMesh.geometry, wireMat); wireHead.scale.setScalar(1.015); wireHead.visible = false; head.add(wireHead) }
  const hinge = new V3(0, shape.bot(-0.015) - 0.009, -0.015)
  const ramiL = ramusPath(shape, 16, 1, hinge), ramiR = ramusPath(shape, 16, -1, hinge)
  // lower mandible (two thin rami) in jaw frame
  const jaw = new THREE.Group(); jaw.position.copy(hinge); head.add(jaw)
  const ramusTube = (pts) => keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().sub(hinge))), 28, 0.0065, 7, false))
  const rGeo = [ramusTube(ramiL), ramusTube(ramiR)]
  const ramusMat = mats.bill
  for (const g of rGeo) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = pal.billTop.r; a[i * 3 + 1] = pal.billTop.g; a[i * 3 + 2] = pal.billTop.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); const m = new THREE.Mesh(g, ramusMat); m.castShadow = true; jaw.add(m) }
  const pouch = new Pouch(ramiL, hinge, mats.pouch, pal, cfg); head.add(pouch.mesh)
  keep(pouch.geo)
  // lower mandible tip hook
  const tipGeo = keep(new THREE.SphereGeometry(0.0085, 8, 6)); { const n = tipGeo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = pal.nail.r; a[i * 3 + 1] = pal.nail.g; a[i * 3 + 2] = pal.nail.b } tipGeo.setAttribute('color', new THREE.BufferAttribute(a, 3)) }
  const tipM = new THREE.Mesh(tipGeo, ramusMat); tipM.position.copy(ramiL[0]).sub(hinge); tipM.position.x = 0; jaw.add(tipM)

  // eyes + brows
  const eyeR = 0.027 * cfg.eyeK
  const eyes = [buildEye(eyeR, mats, 1), buildEye(eyeR, mats, -1)]
  const eyeX = 0.04 + 0.013 * (cfg.eyeK - 1), eyeYaw = 0.74
  eyes.forEach((e, i) => { const s = i === 0 ? 1 : -1; e.mount.position.set(s * eyeX, 0.012 + 0.006 * (cfg.eyeK - 1), 0.024); e.mount.rotation.y = s * eyeYaw; head.add(e.mount) })
  const bsz = chick ? 0.55 : 1
  const browGeo = keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(-0.036 * cfg.eyeK, -0.002, -0.004), new V3(-0.015 * cfg.eyeK, 0.004, 0.003), new V3(0.012 * cfg.eyeK, 0.0035, 0.0), new V3(0.036 * cfg.eyeK, -0.006, -0.012)]), 14, 0.0085 * cfg.eyeK * bsz, 8, false))
  const browTuft = keep(featherGeometry({ rows: 4, pointy: 0.7, curl: 0.2 }))
  const brows = eyes.map((e) => {
    const g = new THREE.Group(); g.position.set(0, eyeR * 1.2, eyeR * 0.1); e.brow.add(g)
    const ridge = new THREE.Mesh(browGeo, mats.brow); ridge.castShadow = true; g.add(ridge)
    const set = new FeatherSet(browTuft, mats.feather, 7, goldOutline)
    for (let i = 0; i < 7; i++) {
      const t = i / 6, x = lerp(-0.034, 0.034, t) * cfg.eyeK
      featherMatrix(_m, x, 0.004 - 0.008 * t * t + 0.004 * Math.sin(t * PI), 0.002, 0.8, 0.28, -0.3, -0.15, 0.55, 0.8, 0.04 * cfg.eyeK * (chick ? 0.5 : 1), 0.022 * cfg.eyeK * bsz, 0.35, 0)
      set.set(i, _m); set.color(i, new THREE.Color(1, 1, 1).multiplyScalar(over ? 1 : 0.62))
    }
    set.colorsDone(); set.commit(); set.addTo(g)
    return { g, set }
  })

  // crown tufts + crest strands
  const crown = []
  for (let i = 0; i < (chick ? 90 : 70); i++) {
    const z = lerp(-0.078, 0.012, Math.pow(rnd(), 0.8)), th = (rnd() - 0.5) * 2 * 1.35 + (rnd() < 0.5 ? 0 : 0), cy = Math.cos(th), sx = Math.sin(th)
    const w = shape.w(z), yt = shape.top(z), yb = shape.bot(z), yc = (yt + yb) / 2, hh = (yt - yb) / 2
    const p = new V3(w * sx, yc + hh * cy, z), n = new V3(sx / w, cy / hh, 0.05 * (z + 0.02) / 0.05).normalize()
    const f = new V3(0, -0.15, -1); f.addScaledVector(n, -f.dot(n)).normalize()
    crown.push({ p, n, f, L: (chick ? 0.026 : 0.03) * (0.8 + rnd() * 0.5), j: rnd() })
  }
  const crownSet = new FeatherSet(fGeo, mats.feather, crown.length, goldOutline)
  crown.forEach((c, i) => { featherMatrix(_m, c.p.x, c.p.y, c.p.z, c.f.x, c.f.y, c.f.z, c.n.x, c.n.y, c.n.z, c.L, c.L * (chick ? 0.9 : 0.5), 0.2 + c.j * 0.3, (c.j - 0.5) * 0.5); crownSet.set(i, _m); const b = over ? 1 : 0.92 + 0.1 * c.j; crownSet.color(i, new THREE.Color(b, b, b)) })
  crownSet.colorsDone(); crownSet.commit(); crownSet.addTo(head)
  const NC = chick ? 10 : 15
  const crestD = [], crestSet = new FeatherSet(fGeoW, mats.feather, NC, goldOutline)
  for (let i = 0; i < NC; i++) {
    const t = i / (NC - 1) - 0.5
    crestD.push({ p: new V3(t * 0.05, 0.043 - 0.012 * Math.abs(t) * 6 * 0.3, -0.066 - 0.008 * (i % 3)), d: new V3(t * 0.9, 0.12 - Math.abs(t) * 0.1, -1).normalize(), L: (chick ? 0.03 : 0.05) * (0.8 + rnd() * 0.4), j: rnd() })
    crestSet.color(i, new THREE.Color(1, 1, 1))
  }
  crestSet.colorsDone(); crestSet.addTo(head)
  const crestSpr = new Springs(NC * 2, 120, 0.22, 0.9); const crestF = new Float32Array(NC * 2)
  crestD.forEach((c, i) => { crestSpr.setK(i * 2, 70 + 90 * c.j, 0.22); crestSpr.setK(i * 2 + 1, 70 + 90 * c.j, 0.22) })

  // sockets
  const sockets = {}
  const mkSock = (name, parent, x, y, z) => { const o = new THREE.Object3D(); o.name = 'sock-' + name; o.position.set(x, y, z); parent.add(o); sockets[name] = o; return o }
  mkSock('head', head, 0, 0, 0); mkSock('billTip', head, 0, shape.top(shape.tipZ - 0.01), shape.tipZ); mkSock('pouch', head, 0, -0.1, 0.2)
  mkSock('back', body, 0, 0.21, -0.05); mkSock('chest', body, 0, 0.0, 0.3)

  // ---- tail
  const tail = new THREE.Group(); tail.position.set(0, -0.006, -0.36); body.add(tail); mkSock('tail', tail, 0, 0, -0.2)
  const NT = 13, tailSet = new FeatherSet(fGeoL, over ? mats.feather : mats.feather, NT, goldOutline), tailD = []
  for (let i = 0; i < NT; i++) {
    const t = i / (NT - 1) * 2 - 1, layer = i % 2
    tailD.push({ t, L: (chick ? 0.1 : 0.255) * (1 - 0.22 * Math.abs(t)) * (layer ? 0.9 : 1), W: chick ? 0.07 : 0.062, yo: layer * 0.006, j: rnd() })
    tailSet.color(i, new THREE.Color(0.94 + 0.06 * rnd(), 0.94, 0.93)); if (over) tailSet.color(i, new THREE.Color(1, 1, 1))
  }
  tailSet.colorsDone(); tailSet.addTo(tail)
  const tailSpr = new Springs(3 + NT, 90, 0.3, 0.7), tailF = new Float32Array(3 + NT)
  tailD.forEach((d, i) => tailSpr.setK(3 + i, 60 + 100 * d.j, 0.25))

  // ---- wings
  const WL = [0.30, 0.32, 0.32].map((l) => l * cfg.wingK)
  const specs = wingSpecs(chick)
  const wings = [1, -1].map((side) => {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.205, 0.1, 0.15); pivot.scale.set(side * cfg.wingK, cfg.wingK, cfg.wingK); body.add(pivot)
    const root = new THREE.Group(); root.rotation.order = 'ZXY'; pivot.add(root)
    const bones = []
    let parent = root
    const armCol = pal.tintBase.clone().multiplyScalar(0.8)
    for (let b = 0; b < 3; b++) {
      const g = new THREE.Group(); if (b > 0) g.position.x = [0.30, 0.32, 0.32][b - 1]; parent.add(g); parent = g
      const L = [0.30, 0.32, 0.32][b], r0 = [0.012, 0.01, 0.008][b], r1 = [0.01, 0.008, 0.005][b]
      const tg = keep(new THREE.CylinderGeometry(r1, r0, L, 8, 1)); tg.rotateZ(-PI / 2); tg.translate(L / 2, 0, 0)
      const nn = tg.attributes.position.count, a = new Float32Array(nn * 3); for (let i = 0; i < nn; i++) { a[i * 3] = armCol.r; a[i * 3 + 1] = armCol.g; a[i * 3 + 2] = armCol.b } tg.setAttribute('color', new THREE.BufferAttribute(a, 3))
      const tm = new THREE.Mesh(tg, mats.skin); tm.castShadow = true; tm.visible = false; g.add(tm)
      bones.push(g)
    }
    const tipObj = new THREE.Object3D(); tipObj.position.x = 0.32; bones[2].add(tipObj)
    sockets[side > 0 ? 'wingTipL' : 'wingTipR'] = tipObj
    const dark = specs.filter((s) => s.dark), white = specs.filter((s) => !s.dark)
    const setW = new FeatherSet(fGeoW, mats.feather, white.length, goldOutline), setD = new FeatherSet(fGeoL, mats.flight, dark.length, goldOutline)
    white.forEach((s, i) => { const b = 0.9 + rnd() * 0.12; setW.color(i, over ? new THREE.Color(1, 1, 1) : pal.tintBase.clone().multiplyScalar(b)) })
    dark.forEach((s, i) => { const b = 0.85 + rnd() * 0.25; setD.color(i, new THREE.Color(b, b, b)) })
    setW.colorsDone(); setD.colorsDone(); setW.addTo(root); setD.addTo(root)
    const nF = specs.length
    const spr = new Springs(nF * 2, 100, 0.25, 0.6)
    const order = [...dark, ...white]
    order.forEach((s, i) => { s.k = 55 + 200 * (1 - clamp(s.L / 0.5, 0, 1)) + rnd() * 30; spr.setK(i * 2, s.k, 0.22); spr.setK(i * 2 + 1, s.k * 1.2, 0.3) })
    return { side, pivot, root, bones, setW, setD, dark, white, spr, f: new Float32Array(nF * 2), tip: tipObj, rollP: 0, rollV: 0, rollA: 0, ik: false, bandage: null, bm: [new M4(), new M4(), new M4()] }
  })

  // ---- legs
  const L1 = 0.18 * cfg.legK, L2 = 0.2 * cfg.legK, ANK = 0.055
  const footPal = { toe: pal.toe, web: pal.web, claw: pal.claw }
  const legs = [1, -1].map((side) => {
    const hip = new V3(side * 0.105, -0.115, -0.03)
    const thigh = new THREE.Group(), shank = new THREE.Group(), foot = new THREE.Group()
    const tG = keep(boneTube(0.075, 0.052, L1, 10, pal.tintBase.clone().multiplyScalar(0.85)))
    const thm = new THREE.Mesh(tG, mats.skin); thm.castShadow = true; thigh.add(thm)
    const kneeM = new THREE.Mesh(keep(colored(new THREE.SphereGeometry(0.056, 12, 10), pal.tintBase.clone().multiplyScalar(0.85))), mats.skin); kneeM.position.y = -L1; thigh.add(kneeM)
    const sh1 = new THREE.Mesh(keep(boneTube(0.052, 0.046, L2 * 0.42, 10, pal.tintBase.clone().multiplyScalar(0.85))), mats.skin); shank.add(sh1)
    const cuff = new THREE.Mesh(keep(colored(new THREE.TorusGeometry(0.047, 0.012, 6, 12), pal.tintBase.clone().multiplyScalar(0.9))), mats.skin); cuff.rotation.x = PI / 2; cuff.position.y = -L2 * 0.42; shank.add(cuff)
    const sh2g = keep(boneTube(0.036, 0.029, L2 * 0.6, 9, pal.toe)); sh2g.translate(0, -L2 * 0.4, 0)
    const sh2 = new THREE.Mesh(sh2g, mats.leg); sh2.castShadow = true; shank.add(sh2)
    const footM = new THREE.Mesh(keep(footGeometry(cfg.footK, footPal)), mats.leg); footM.castShadow = footM.receiveShadow = true; foot.add(footM)
    const legFeathers = (parentG, y0, y1, r0, r1, n, L) => {
      const set = new FeatherSet(fGeoW, mats.feather, n, goldOutline)
      for (let i = 0; i < n; i++) {
        const t = (i + rnd() * 0.8) / n, y = lerp(y0, y1, Math.pow(t, 0.85)), th = ((i * 2.399) % TAU) + rnd() * 0.5, r = lerp(r0, r1, t)
        const nx = Math.cos(th), nz = Math.sin(th), l = L * (0.85 + rnd() * 0.4) * (1 - 0.25 * t)
        featherMatrix(_m, nx * r, y, nz * r, 0, -1, 0, nx, 0, nz, l, l * 0.5, 0.18 + rnd() * 0.25, (rnd() - 0.5) * 0.4)
        set.set(i, _m); const b = over ? 1 : 0.9 + rnd() * 0.12; set.color(i, tcol.setRGB(b, b, b))
      }
      set.colorsDone(); set.commit(); set.addTo(parentG)
    }
    legFeathers(thigh, -0.02, -L1 - 0.02, 0.066, 0.052, chick ? 22 : 36, chick ? 0.05 : 0.075)
    legFeathers(shank, -0.02, -L2 * 0.42, 0.05, 0.044, chick ? 8 : 14, chick ? 0.04 : 0.06)
    body.add(thigh, shank, foot)
    return { side, hip, thigh, shank, foot, thm, sh1, sh2, cuff, kneeM, s: 1 }
  })
  mkSock('footL', legs[0].foot, 0, 0, 0); mkSock('footR', legs[1].foot, 0, 0, 0)

  // ---- state
  const P = new Float32Array(NCH), T = new Float32Array(NCH)
  const nS = new Springs(NJ + 1, 140, 0.3, 0.9), nR2 = new Springs(NJ + 1, 140, 0.3, 0.9)
  const nF1 = new Float32Array(NJ + 1), nF2 = new Float32Array(NJ + 1)
  for (let i = 0; i <= NJ; i++) { const k = 190 - 11 * i - (i === NJ ? 20 : 0); nS.setK(i, k, 0.3); nR2.setK(i, k, 0.3) }
  const belly = new Springs(2, 90, 0.3, 0.8)
  let time = 0, hasPrev = false, blinkT = 0, nextBlink = 1.5, blinkPhase = -1
  const pPrev = new V3(), vPrev = new V3(), qPrev = new Q4(), omPrev = new V3(), aW = new V3(), omega = new V3(), alpha = new V3(), aLoc = new V3()
  const eyeGaze = [{ y: 0, p: 0 }, { y: 0, p: 0 }]
  const headPrev = new V3(0, 0.9, 0.3)
  let glitch = 0, glow = 0
  const face = { upOpen: 0.74, lowUp: 0, sq: 0, brL: 0, brT: 0, brA: 0, lidT: 0, init: false }
  let stats = { triangles: 0 }

  // scratch
  const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _q1 = new Q4(), _q2 = new Q4(), _q3 = new Q4(), _m4 = new M4(), _m5 = new M4()
  const _e1 = new THREE.Euler()
  const aEff = new V3(), rr = new V3(), aHead = new V3(), aTail = new V3(), aWing = new V3()
  const inertial = (r, out) => {
    out.copy(aLoc)
    out.x += alpha.y * r.z - alpha.z * r.y; out.y += alpha.z * r.x - alpha.x * r.z; out.z += alpha.x * r.y - alpha.y * r.x
    const wx = omega.y * r.z - omega.z * r.y, wy = omega.z * r.x - omega.x * r.z, wz = omega.x * r.y - omega.y * r.x
    out.x += omega.y * wz - omega.z * wy; out.y += omega.z * wx - omega.x * wz; out.z += omega.x * wy - omega.y * wx
    return out
  }

  // ---- neck forward kinematics (body-local). Writes jp, jq, jqCum.
  const ang = new Float32Array(NJ), yawA = new Float32Array(NJ)
  function neckFK() {
    _q1.identity(); _v1.copy(neckBase)
    jp[0] = _v1.x; jp[1] = _v1.y; jp[2] = _v1.z
    for (let i = 0; i < NJ; i++) {
      _e1.set(ang[i] + nS.x[i], yawA[i], nR2.x[i], 'YXZ'); _q2.setFromEuler(_e1)
      _q1.multiply(_q2); jqCum[i].copy(_q1)
      _v2.set(0, SEG, 0).applyQuaternion(_q1); _v1.add(_v2)
      jp[(i + 1) * 3] = _v1.x; jp[(i + 1) * 3 + 1] = _v1.y; jp[(i + 1) * 3 + 2] = _v1.z
    }
  }
  const cr = (p0, p1, p2, p3, t, o) => {
    const t2 = t * t, t3 = t2 * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  }
  const crd = (p0, p1, p2, p3, t) => {
    const t2 = t * t
    return 0.5 * ((-p0 + p2) + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t + 3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t2)
  }
  const cps = [new Float32Array(3), new Float32Array(3), new Float32Array(3), new Float32Array(3)]
  const cpt = (i, o) => { // clamped control point with end extrapolation, written into o
    if (i < 0) { o[0] = 2 * jp[0] - jp[3]; o[1] = 2 * jp[1] - jp[4]; o[2] = 2 * jp[2] - jp[5] }
    else if (i > NJ) { o[0] = 2 * jp[NJ * 3] - jp[(NJ - 1) * 3]; o[1] = 2 * jp[NJ * 3 + 1] - jp[(NJ - 1) * 3 + 1]; o[2] = 2 * jp[NJ * 3 + 2] - jp[(NJ - 1) * 3 + 2] }
    else { o[0] = jp[i * 3]; o[1] = jp[i * 3 + 1]; o[2] = jp[i * 3 + 2] }
    return o
  }
  function rebuildNeck() {
    let nx = 1, ny = 0, nz = 0
    for (let r = 0; r < NR; r++) {
      const uu = (r / (NR - 1)) * NJ, i = Math.min(NJ - 1, Math.floor(uu)), t = uu - i
      const a = cpt(i - 1, cps[0]), b = cpt(i, cps[1]), c = cpt(i + 1, cps[2]), d = cpt(i + 2, cps[3])
      const cx = cr(a[0], b[0], c[0], d[0], t), cy = cr(a[1], b[1], c[1], d[1], t), cz = cr(a[2], b[2], c[2], d[2], t)
      let tx = crd(a[0], b[0], c[0], d[0], t), ty = crd(a[1], b[1], c[1], d[1], t), tz = crd(a[2], b[2], c[2], d[2], t)
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl
      const dn = nx * tx + ny * ty + nz * tz; nx -= tx * dn; ny -= ty * dn; nz -= tz * dn
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx
      const rad_ = rad(r / (NR - 1)) * cfg.neckW
      const o = r * 3; rC[o] = cx; rC[o + 1] = cy; rC[o + 2] = cz; rT[o] = tx; rT[o + 1] = ty; rT[o + 2] = tz; rN[o] = nx; rN[o + 1] = ny; rN[o + 2] = nz; rB[o] = bx; rB[o + 1] = by; rB[o + 2] = bz; rR[r] = rad_
      for (let m = 0; m < NM; m++) {
        const th = (m / NM) * TAU, s = Math.sin(th) * 0.96 * rad_, k = Math.cos(th) * rad_, q = (r * NM + m) * 3
        nPos[q] = cx + nx * s + bx * k; nPos[q + 1] = cy + ny * s + by * k; nPos[q + 2] = cz + nz * s + bz * k
      }
    }
    neckGeo.attributes.position.needsUpdate = true; neckGeo.computeVertexNormals()
    for (let i = 0; i < NF.length; i++) {
      const f = NF[i], fr = f.u * (NR - 1), r0 = Math.min(NR - 2, Math.floor(fr)), a = fr - r0, o0 = r0 * 3, o1 = o0 + 3
      const L = (k, o) => lerp(k[o0 + o], k[o1 + o], a)
      const sT = Math.sin(f.th), cT = Math.cos(f.th), rd = lerp(rR[r0], rR[r0 + 1], a)
      const NX = L(rN, 0), NY = L(rN, 1), NZ = L(rN, 2), BX = L(rB, 0), BY = L(rB, 1), BZ = L(rB, 2)
      const on_x = sT * NX + cT * BX, on_y = sT * NY + cT * BY, on_z = sT * NZ + cT * BZ
      featherMatrix(_m, L(rC, 0) + on_x * rd * 0.985, L(rC, 1) + on_y * rd * 0.985, L(rC, 2) + on_z * rd * 0.985, -L(rT, 0), -L(rT, 1), -L(rT, 2), on_x, on_y, on_z, f.L, f.W, f.lift + curFluff * 0.5, f.roll)
      neckSet.set(i, _m)
    }
    neckSet.commit()
  }
  let curFluff = 0

  // ---- IK helpers
  const ikLeg = (leg, target, footQ, out) => {
    // all vectors body-local. target = sole point; returns knee + ankle.
    const ankle = _v3.set(0, ANK, 0).applyQuaternion(footQ).add(target)
    const D = _v4.subVectors(ankle, leg.hip), d0 = D.length()
    const reach = L1 + L2
    let s = 1
    if (d0 > reach * 0.999) s = Math.min(d0 / (reach * 0.999), 1.14)
    const l1 = L1 * s, l2 = L2 * s, dm = Math.min(d0, (l1 + l2) * 0.999), dmin = Math.abs(l1 - l2) + 0.01
    const d = Math.max(dm, dmin)
    D.multiplyScalar(1 / (d0 || 1))
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), A = Math.acos(ca)
    const pole = _v1.set(leg.side * 0.4, 0.05, 1).normalize()
    pole.addScaledVector(D, -pole.dot(D)).normalize()
    const knee = out.knee.copy(D).multiplyScalar(Math.cos(A) * l1).addScaledVector(pole, Math.sin(A) * l1).add(leg.hip)
    out.ankle.copy(D).multiplyScalar(d).add(leg.hip)
    out.l1 = l1; out.l2 = l2
  }
  const legOut = { knee: new V3(), ankle: new V3(), l1: 0, l2: 0 }
  const Yn = new V3(0, -1, 0)
  function applyLeg(leg, targetBody, footQBody) {
    ikLeg(leg, targetBody, footQBody, legOut)
    leg.thigh.position.copy(leg.hip); _v1.subVectors(legOut.knee, leg.hip).normalize(); leg.thigh.quaternion.setFromUnitVectors(Yn, _v1); leg.thigh.scale.y = legOut.l1 / L1
    leg.shank.position.copy(legOut.knee); _v2.subVectors(legOut.ankle, legOut.knee).normalize(); leg.shank.quaternion.setFromUnitVectors(Yn, _v2); leg.shank.scale.y = legOut.l2 / L2
    _v3.set(0, ANK, 0).applyQuaternion(footQBody); leg.foot.position.copy(legOut.ankle).sub(_v3); leg.foot.quaternion.copy(footQBody)
  }
  const aimQ = new Q4(), qBW = new Q4(), _dn = new V3(), _yA = new V3(), _bs = [0, 0], _mix = {}
  function wingIK(w, targetBody) {
    const wk = cfg.wingK
    _v1.subVectors(targetBody, w.pivot.position); _v1.set(_v1.x / (w.side * wk), _v1.y / wk, _v1.z / wk)
    const l1 = WL[0] / wk, l2 = WL[1] / wk
    let d = _v1.length(); const dc = clamp(d, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995)
    _v2.copy(_v1).divideScalar(d || 1)
    const pole = _v3.set(0.5, -0.3, -0.85); pole.addScaledVector(_v2, -pole.dot(_v2)).normalize()
    const zA = _v4.copy(pole).negate(), yA = _yA.crossVectors(zA, _v2)
    _m4.makeBasis(_v2, yA, zA); aimQ.setFromRotationMatrix(_m4)
    const alp = Math.acos(clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1)), gam = Math.acos(clamp((l2 * l2 + dc * dc - l1 * l1) / (2 * l2 * dc), -1, 1))
    w.root.quaternion.copy(aimQ)
    w.ys = alp; w.ye = -(alp + gam); w.yw = 2.65; w.ik = true; w.reach = dc
  }

  const pose = { sp: 0 }
  const feetT = [new V3(), new V3()], footQ = [new Q4(), new Q4()]
  const tgt = new V3(), tgt2 = new V3()
  const wingPoseBuf = [{}, {}]

  // ------------------------------------------------------------ update
  function update(dt, st = {}) {
    if (!(dt > 0)) dt = 1e-4
    time += dt
    glitchU.uT.value = time
    // ---- blend actions
    let mix = st.actionMix; if (!mix) { for (const k in _mix) delete _mix[k]; _mix[st.action || 'stand'] = 1; mix = _mix }
    T.fill(0); let wsum = 0
    for (const a in mix) {
      const w = mix[a]; if (!(w > 0) || !ACTV[a]) continue
      P.set(ACTV[a]); const ph = (st.phase || 0)
      if (a === 'walk') DYN.walk(P, ph, time); else if (a === 'push') DYN.walk(P, ph, time, 0.85); else if (DYN[a]) DYN[a](P, ph, time)
      for (let i = 0; i < NCH; i++) T[i] += P[i] * w
      wsum += w
    }
    if (wsum === 0) { T.set(ACTV.stand); wsum = 1 }
    const iw = 1 / wsum; for (let i = 0; i < NCH; i++) T[i] *= iw
    const wgt = (a) => ((mix[a] || 0) * iw)
    const wRide = clamp(wgt('ride'), 0, 1), wPush = clamp(wgt('push'), 0, 1), wLoose = clamp(wgt('tumble') + 0.5 * wgt('lie'), 0, 1)
    // emotions
    const em = st.emotion || {}
    if (over) for (let i = 0; i < NCH; i++) T[i] += OVERFIT_FACE[i]
    for (const e in em) { const v = em[e]; if (!(v > 0) || !EMO_V[e]) continue; const ev = EMO_V[e]; for (let i = 0; i < NCH; i++) T[i] += ev[i] * v }
    // explicit state overrides
    if (st.bill !== undefined) T[I.jaw] = st.bill
    if (st.pouch !== undefined) T[I.fill] = st.pouch
    if (st.pouchStretch !== undefined) T[I.stretch] = st.pouchStretch
    if (st.lean !== undefined) T[I.pitch] += st.lean
    if (st.crouch !== undefined) T[I.by] -= st.crouch * 0.13
    if (st.fluff !== undefined) T[I.fluff] = st.fluff
    if (st.tail) { if (st.tail.pitch !== undefined) T[I.tailP] = st.tail.pitch; if (st.tail.spread !== undefined) T[I.tailS] = st.tail.spread }
    if (st.wing) for (const s of ['L', 'R']) { const w = st.wing[s]; if (!w) continue; if (w.spread !== undefined) T[I[s + 'sp']] = w.spread; if (w.raise !== undefined) T[I[s + 'ra']] = w.raise; if (w.flap !== undefined) T[I[s + 'fl']] = w.flap }
    if (st.lids) { T[I.upOpen] -= st.lids * 0.6; T[I.lowUp] += st.lids * 0.4 }
    if (st.headPose) for (const c of ['hp', 'hy', 'hr', 'npitch', 'nbow', 'nyaw', 'reach']) if (st.headPose[c] !== undefined) T[I[c]] = st.headPose[c]
    // face smoothing (so cuts between emotions glide in 0.06 s)
    const fk = face.init ? 1 - Math.exp(-dt / 0.055) : 1; face.init = true
    face.upOpen += (T[I.upOpen] - face.upOpen) * fk; face.lowUp += (T[I.lowUp] - face.lowUp) * fk; face.sq += (T[I.sq] - face.sq) * fk
    face.brL += (T[I.brL] - face.brL) * fk; face.brT += (T[I.brT] - face.brT) * fk; face.brA += (T[I.brA] - face.brA) * fk; face.lidT += (T[I.lidT] - face.lidT) * fk

    // ---- body transform
    object.updateMatrixWorld(true)
    const bodyPos = _v1.set(T[I.bx], REST_Y + T[I.by], T[I.bz])
    let bpitch = T[I.pitch], broll = T[I.roll], byaw = T[I.yaw]
    const rideOK = st.ride && st.ride.seat && wRide > 0
    if (rideOK) {
      tgt.copy(st.ride.seat); rig.worldToLocal(tgt); tgt.y += 0.205 + 0.0; tgt.z -= 0.03
      bodyPos.lerp(tgt, wRide)
    }
    body.position.copy(bodyPos); _e1.set(bpitch, byaw, broll, 'YXZ'); body.quaternion.setFromEuler(_e1)
    const breath = 1 + 0.011 * Math.sin(time * 2.7) + 0.05 * T[I.puff]
    body.updateMatrixWorld(true)

    // ---- inertia from world motion of the body
    body.getWorldPosition(_v2); body.getWorldQuaternion(qBW)
    if (!hasPrev) { pPrev.copy(_v2); vPrev.set(0, 0, 0); qPrev.copy(qBW); omPrev.set(0, 0, 0); aW.set(0, 0, 0); omega.set(0, 0, 0); alpha.set(0, 0, 0); hasPrev = true }
    else {
      _v3.subVectors(_v2, pPrev).divideScalar(dt); aW.subVectors(_v3, vPrev).divideScalar(dt); if (aW.length() > 80) aW.setLength(80)
      vPrev.copy(_v3); pPrev.copy(_v2)
      _q2.copy(qPrev).invert().multiply(qBW); if (_q2.w < 0) { _q2.x = -_q2.x; _q2.y = -_q2.y; _q2.z = -_q2.z; _q2.w = -_q2.w }
      const an = 2 * Math.acos(clamp(_q2.w, -1, 1)), sn = Math.sqrt(Math.max(1e-12, 1 - _q2.w * _q2.w))
      omega.set(_q2.x / sn, _q2.y / sn, _q2.z / sn).multiplyScalar(an / dt); if (omega.length() > 40) omega.setLength(40)
      alpha.subVectors(omega, omPrev).divideScalar(dt); if (alpha.length() > 900) alpha.setLength(900)
      omPrev.copy(omega); qPrev.copy(qBW)
    }
    aLoc.copy(aW).applyQuaternion(_q2.copy(qBW).invert())
    if (aLoc.length() > 80) aLoc.setLength(80)

    // ---- neck pose angles
    const reach = T[I.reach], nbow = T[I.nbow]
    const re = Math.max(0, reach), rt = Math.min(0, reach)
    for (let i = 0; i < NJ; i++) {
      let a = lerp(REST[i] * (1 + nbow), EXT[i], re) * (1 - rt * 0.35)
      if (i === 0) a += T[I.npitch] * 0.55; if (i === 1) a += T[I.npitch] * 0.3; if (i === 2) a += T[I.npitch] * 0.15
      ang[i] = a; yawA[i] = i >= 3 ? T[I.nyaw] / 7 : 0
    }
    // gaze: first pass with look yaw/pitch distribution
    let lookYaw = 0, lookPitch = 0
    const look = st.look
    // neck spring input (inertial accel of the head tip)
    rr.copy(headPrev); inertial(rr, aHead)
    const looseK = 1 - 0.75 * wLoose, gainK = 1 + 1.5 * wLoose
    for (let i = 0; i <= NJ; i++) {
      const w = 0.25 + 0.75 * (i / NJ)
      nF1[i] = clamp(-aHead.z * 3.6 * w * gainK + aHead.y * 0.5 * w * (i % 2 ? 1 : -1), -400, 400)
      nF2[i] = clamp(aHead.x * 3.6 * w * gainK, -400, 400)
      const k = (190 - 11 * i - (i === NJ ? 20 : 0)) * looseK; nS.k[i] = nR2.k[i] = k; nS.c[i] = nR2.c[i] = 2 * 0.3 * Math.sqrt(k)
    }
    nS.step(dt, nF1); nR2.step(dt, nF2)
    if (look) {
      neckFK()
      const hp0 = _v2.set(jp[NJ * 3], jp[NJ * 3 + 1], jp[NJ * 3 + 2])
      _v3.copy(look); body.worldToLocal(_v3); _v3.sub(hp0)
      lookYaw = Math.atan2(_v3.x, _v3.z); lookPitch = Math.atan2(-_v3.y, Math.hypot(_v3.x, _v3.z))
      lookYaw = clamp(lookYaw, -1.4, 1.4); lookPitch = clamp(lookPitch, -0.9, 0.9)
      const cy = clamp(lookYaw * 0.62, -0.95, 0.95)
      for (let i = 3; i < NJ; i++) yawA[i] += cy / 7
      for (let i = 4; i < NJ; i++) ang[i] += clamp(lookPitch * 0.35, -0.35, 0.35) / 6 * 0
    }
    neckFK(); rebuildNeck()
    // head frame
    const hq = jqCum[NJ - 1]
    _e1.set(T[I.hp] + nS.x[NJ] + (look ? clamp(lookPitch * 0.5, -0.5, 0.5) : 0), T[I.hy] + (look ? clamp(lookYaw * 0.3, -0.5, 0.5) : 0), T[I.hr] + nR2.x[NJ], 'YXZ')
    head.quaternion.copy(hq).multiply(_q2.setFromEuler(_e1))
    _v2.set(0, 0.03, 0.0).applyQuaternion(hq); head.position.set(jp[NJ * 3] + _v2.x, jp[NJ * 3 + 1] + _v2.y, jp[NJ * 3 + 2] + _v2.z)
    headPrev.copy(head.position)
    head.updateMatrixWorld(true)
    // gravity direction in head-local
    _v3.set(0, -1, 0).applyQuaternion(_q3.copy(qBW).multiply(head.quaternion).invert()) // world down in head frame (rig scale ignored)
    const downH = _dn.copy(_v3)
    inertial(head.position, aHead); aHead.applyQuaternion(_q2.copy(head.quaternion).invert())
    // pouch
    const open = clamp(T[I.jaw], 0, 1.15) * 1.22 + (st.bill === undefined ? 0 : 0)
    jaw.rotation.x = open
    const twitch = 0.05 * Math.sin(time * 19) * clamp(em.hunger || 0, 0, 1)
    pouch.update(dt, open, clamp(T[I.fill] + twitch, -0.2, 1.15), clamp(T[I.stretch], 0, 1), downH, aHead, time, 0)
    sockets.pouch.position.copy(pouch.low)

    // ---- eyes
    // blink
    let blink = 0
    if (st.blink !== undefined) blink = st.blink
    else {
      if (blinkPhase < 0 && time >= nextBlink) { blinkPhase = 0 }
      if (blinkPhase >= 0) { blinkPhase += dt; const u = blinkPhase / 0.17; blink = u < 0.4 ? u / 0.4 : Math.max(0, 1 - (u - 0.4) / 0.6); if (u >= 1) { blinkPhase = -1; blink = 0; nextBlink = time + 1.8 + rnd() * 3.2 } }
    }
    const clos = Math.max(blink, clamp(face.sq, 0, 1))
    const up = clamp(face.upOpen, 0, 1.15) * (1 - clos), low = clamp(face.lowUp, 0, 1)
    const upElev = lerp(0.02, 1.5, up), lowElev = lerp(0.95, 0.0, clamp(low + clos * (1 - low), 0, 1)) * (1 - 0.0)
    const eyeAim = [0, 0]
    for (let i = 0; i < 2; i++) {
      const e = eyes[i], s = i === 0 ? 1 : -1
      e.upper.rotation.x = -upElev; e.lower.rotation.x = lowElev * (1 - clos * 0.0)
      e.upper.rotation.z = face.lidT * 0.62; e.lower.rotation.z = -face.lidT * 0.14
      // gaze
      let gy = 0, gp = 0
      if (look) {
        _v3.copy(look); e.mount.parent.updateMatrixWorld(); e.mount.updateMatrixWorld(); e.mount.worldToLocal(_v3)
        gy = Math.atan2(_v3.x, _v3.z); gp = Math.atan2(-_v3.y, Math.hypot(_v3.x, _v3.z)) * -1
        gy = clamp(gy, -0.62, 0.62); gp = clamp(gp, -0.5, 0.5)
      } else { gy = -0.35 + 0.04 * Math.sin(time * 0.7 + i); gp = 0.02 * Math.sin(time * 0.9 + i * 2) }
      const gk = 1 - Math.exp(-dt / 0.04)
      eyeGaze[i].y += (gy - eyeGaze[i].y) * gk; eyeGaze[i].p += (gp - eyeGaze[i].p) * gk
      e.ball.rotation.set(-eyeGaze[i].p, eyeGaze[i].y, 0, 'YXZ')
      // brows
      const b = brows[i], asym = i === 0 ? face.brA : 0
      const lift = (face.brL + asym * 0.6) * 0.016, tilt = face.brT
      b.g.position.set(0, eyeR * 1.2 + lift, eyeR * 0.1 - Math.max(0, face.brT) * 0.003)
      b.g.rotation.set(0, 0, tilt * 0.75 + asym * 0.2)
      b.g.rotation.x = -clamp(face.brL, -1, 1) * 0.0 + Math.max(0, tilt) * 0.1
      b.g.scale.set(1, 1 + 0.15 * Math.max(0, tilt), 1)
    }

    // ---- crest
    for (let i = 0; i < NC; i++) { crestF[i * 2] = clamp(-aHead.y * 0.9 + aHead.z * 1.1, -60, 60); crestF[i * 2 + 1] = clamp(-aHead.x * 1.0, -60, 60) }
    crestSpr.step(dt, crestF)
    const cl = T[I.crest]
    for (let i = 0; i < NC; i++) {
      const c = crestD[i], sp = crestSpr.x[i * 2], sy = crestSpr.x[i * 2 + 1]
      _v1.set(c.d.x + sy * 0.9, c.d.y + cl * 0.3 + sp * 0.9, c.d.z + (cl > 0 ? 0 : 0) - sp * 0.0).normalize()
      _v2.set(0, 1, 0).addScaledVector(_v1, -_v1.y).normalize(); if (_v2.lengthSq() < 0.1) _v2.set(0, 0, 1)
      featherMatrix(_m, c.p.x, c.p.y, c.p.z, _v1.x, _v1.y, _v1.z, _v2.x, _v2.y, _v2.z, c.L * (1 + 0.25 * cl), c.L * (chick ? 0.5 : 0.3), 0.1, 0)
      crestSet.set(i, _m)
    }
    crestSet.commit()

    // ---- torso fluff + belly
    const fl = clamp(T[I.fluff], 0, 1)
    if (Math.abs(fl - fluffApplied) > 0.01) { writeTorsoFeathers(fl * 0.8); fluffApplied = fl }
    curFluff = fl
    _bs[0] = clamp(aLoc.y * 0.5, -30, 30); belly.step(dt, _bs)
    torsoG.scale.set(1 + 0.04 * belly.x[0] * 0 + (breath - 1) * 0.6, 1 + (breath - 1) * 0.5 - 0.1 * belly.x[0], 1 + (breath - 1) * 0.3)

    // ---- tail
    inertial(_v1.set(0, 0, -0.4), aTail)
    tailF.fill(0)
    tailF[0] = clamp(-aTail.y * 1.4, -80, 80); tailF[1] = clamp(aTail.x * 1.2, -60, 60)
    for (let i = 0; i < NT; i++) tailF[3 + i] = clamp(-aTail.y * 0.9 + aTail.z * 0.5, -60, 60) * (0.5 + tailD[i].j)
    tailSpr.step(dt, tailF)
    tail.rotation.set(T[I.tailP] + tailSpr.x[0], tailSpr.x[1] * 0.6, 0, 'YXZ')
    const spread = clamp(T[I.tailS], 0, 1)
    for (let i = 0; i < NT; i++) {
      const d = tailD[i], a = d.t * (0.1 + 0.62 * spread) + tailSpr.x[3 + i] * 0.12
      _v1.set(Math.sin(a), 0.1 + 0.05 * Math.abs(d.t), -Math.cos(a)).normalize()
      featherMatrix(_m, d.t * 0.03, d.yo, 0.02, _v1.x, _v1.y, _v1.z, 0, 1, 0, d.L, d.W, 0.05 + 0.1 * Math.abs(d.t) + tailSpr.x[3 + i] * 0.4, 0)
      tailSet.set(i, _m)
    }
    tailSet.commit()

    // ---- wings
    inertial(_v1.set(0.3, 0.1, 0.0), aWing)
    for (let wi = 0; wi < 2; wi++) {
      const w = wings[wi], sd = wi === 0 ? 'L' : 'R'
      const sp = clamp(T[I[sd + 'sp']], 0, 1.1), ra = T[I[sd + 'ra']], fl_ = T[I[sd + 'fl']], fw = T[I[sd + 'fw']]
      const gripKey = wi === 0 ? 'gripL' : 'gripR'
      const useIK = st.ride && st.ride[gripKey] && (wRide + wPush) > 0
      let ys, ye, yw, roll, tw = 0
      w.ik = false; w.reach = 0.3
      const amp = Math.max(sp, 0.3)
      roll = lerp(-1.32, 0.04, Math.min(sp, 1)) + ra * 1.15 + fl_ * 0.78 * amp
      ys = lerp(1.62, 0.34, sp) + fw
      ye = lerp(-2.9, -0.2, sp) - Math.abs(fl_) * 0 - (fl_ > 0 ? fl_ * 0.0 : 0) + fl_ * 0.28 * Math.min(1, sp * 1.2)
      yw = lerp(2.8, 0.12, sp) - fl_ * 0.45 * Math.min(1, sp * 1.2)
      if (!w.rollInit) { w.rollInit = true; w.rollP = roll; w.rollV = 0 }
      const rv = (roll - w.rollP) / dt; w.rollA = (rv - w.rollV) / dt; w.rollV = rv; w.rollP = roll
      w.root.rotation.set(tw, 0, roll)
      w.pivot.position.x = w.side * lerp(0.255, 0.2, Math.min(1, sp * 1.5))
      let fsp = Math.min(1, sp)
      if (useIK) {
        tgt.copy(st.ride[gripKey]); body.worldToLocal(tgt)
        const kk = (wRide + wPush > 1 ? 1 : wRide + wPush)
        // blend IK over the pose by rotating towards the aim quaternion
        _q3.copy(w.root.quaternion)
        wingIK(w, tgt); // sets root.quaternion, w.ys.. (full IK)
        if (kk < 1) { w.root.quaternion.slerp(_q3, 1 - kk); w.ys = lerp(ys, w.ys, kk); w.ye = lerp(ye, w.ye, kk); w.yw = lerp(yw, w.yw, kk) }
        ys = w.ys; ye = w.ye; yw = w.yw; fsp = lerp(fsp, 0.05, kk)
      }
      w.bones[0].rotation.y = ys; w.bones[1].rotation.y = ye; w.bones[2].rotation.y = yw
      // bone matrices in root space
      w.bm[0].makeRotationY(ys)
      w.bm[1].copy(w.bm[0]).multiply(_m4.makeTranslation(0.30, 0, 0)).multiply(_m5.makeRotationY(ye))
      w.bm[2].copy(w.bm[1]).multiply(_m4.makeTranslation(0.32, 0, 0)).multiply(_m5.makeRotationY(yw))
      // feather flutter springs
      const nF = w.dark.length + w.white.length
      for (let i = 0; i < nF; i++) { w.f[i * 2] = clamp(-w.rollA * 0.012 - aWing.y * 0.06 + aWing.z * 0.02, -3, 3); w.f[i * 2 + 1] = clamp(-aWing.x * 0.03 + aWing.z * 0.03, -3, 3) }
      w.spr.step(dt, w.f)
      const kb = sstep(0.04, 0.7, fsp), stretch = w.ik ? clamp(w.reach / 0.28, 1, 2.0) : 1
      const putSet = (set, arr, off) => {
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i], gi = off + i
          // spread position on the bone chain, folded position on the flank layout
          _v1.set(s.xb, s.yo, -s.zo).applyMatrix4(w.bm[s.b])
          const px = lerp(s.fx * stretch, _v1.x, kb), py = lerp(s.fy, _v1.y, kb), pz = lerp(s.fz * (w.ik ? stretch * 0.6 : 1), _v1.z, kb)
          const phi = lerp(s.pF, s.pS, kb) + w.spr.x[gi * 2 + 1] * 0.5
          const lift = s.lift + kb * (s.dark ? 0.34 : 0.18) + w.spr.x[gi * 2] * 1.0
          featherMatrix(_m, px, py, pz, Math.sin(phi), 0, -Math.cos(phi), 0, 1, 0, s.L, s.W, lift, 0)
          set.set(i, _m)
        }
        set.commit()
      }
      putSet(w.setD, w.dark, 0); putSet(w.setW, w.white, w.dark.length)
      if (w.bandage) w.bandage.update(dt, aWing)
    }
    // ---- legs
    const feetRig = [tgt, tgt2]
    for (let li = 0; li < 2; li++) {
      const leg = legs[li], sd = li === 0 ? 'L' : 'R'
      feetRig[li].set(T[I[sd + 'fX']], T[I[sd + 'fY']], T[I[sd + 'fZ']])
      rig.localToWorld(feetRig[li])
      let pitchF = T[I[sd + 'fP']]
      if (st.feet && st.feet[sd]) feetRig[li].copy(st.feet[sd])
      if (rideOK) {
        const pk = li === 0 ? st.ride.pedalL : st.ride.pedalR
        if (pk) { feetRig[li].lerp(pk, wRide); pitchF *= (1 - wRide) }
      }
      body.worldToLocal(feetRig[li])
      // level in rig space -> body-local
      _e1.set(-pitchF, 0, 0, 'YXZ'); _q2.setFromEuler(_e1)
      footQ[li].copy(body.quaternion).invert().multiply(_q2)
      applyLeg(leg, feetRig[li], footQ[li])
    }
    // ---- update socket for wing + bandage handled; glitch
    glitch = clamp(glitch, 0, 1)
    if (over) {
      object.getWorldPosition(_v1); glitchU.uY0.value = _v1.y
      glitchU.uG.value = glitch
      const fl2 = glitch > 0.2 && ((Math.floor(time * 24) * 2654435761 >>> 0) % 100) < 40 + glitch * 50
      wireTorso.visible = wireHead.visible = fl2
      if (glitch > 0.05) { const j = Math.floor(time * 18); const h = (n) => { const x = Math.sin(j * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x) - 0.5 }; rig.position.x = h(1) * 0.05 * glitch; rig.position.z = h(2) * 0.03 * glitch; head.position.x += h(3) * 0.03 * glitch } else { rig.position.x = rig.position.z = 0 }
      mats.pouch.emissiveIntensity = glow * 1.6
    }
  }

  // ------------------------------------------------------------ bandage
  function makeBandage(parent, kind) {
    const g = new THREE.Group(); parent.add(g)
    const turns = kind === 'wing' ? 5 : 3, seg = 20, len = kind === 'wing' ? 0.22 : 0.06, r = kind === 'wing' ? 0.062 : 0.064, wdt = kind === 'wing' ? 0.05 : 0.035
    const pos = [], idx = []
    for (let i = 0; i <= turns * seg; i++) {
      const t = i / (turns * seg), th = t * TAU * turns, x = t * len
      const rr_ = r * (1 - (kind === 'wing' ? 0.2 * t : 0) + 0.04 * Math.sin(th * 3))
      for (const e of [-0.5, 0.5]) { const xx = x + e * wdt; pos.push(xx, Math.cos(th) * rr_, Math.sin(th) * rr_) }
    }
    for (let i = 0; i < turns * seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    const geo = keep(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals()
    const wrap = new THREE.Mesh(geo, mats.bandage); wrap.castShadow = wrap.receiveShadow = true; g.add(wrap)
    // loose tail: verlet chain in group space
    const N = 7, seg_ = 0.034, pts = [], prev = []
    for (let i = 0; i < N; i++) { pts.push(new V3(0, 0, 0)); prev.push(new V3(0, 0, 0)) }
    const tpos = new Float32Array(N * 2 * 3), tidx = []
    for (let i = 0; i < N - 1; i++) { const a = i * 2; tidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    const tg = keep(new THREE.BufferGeometry()); tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3).setUsage(THREE.DynamicDrawUsage)); tg.setIndex(tidx)
    tg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3))
    const tm = new THREE.Mesh(tg, mats.bandage); tm.frustumCulled = false; tm.castShadow = true; tm.visible = false; g.add(tm)
    const anchor = new V3(len, r * 1.0, 0)
    if (kind === 'head') anchor.set(0.035, 0.0, 0).set(0.0, 0.05, -0.02)
    let inited = false
    const parentQ = new Q4(), gq = new Q4(), force = new V3()
    return {
      group: g, wrap,
      update(dt, aw) {
        g.updateWorldMatrix(true, false); g.getWorldQuaternion(gq); const sc = new V3(); const gp = new V3(); g.matrixWorld.decompose(gp, parentQ, sc)
        if (!inited) { for (let i = 0; i < N; i++) { pts[i].copy(anchor).add(_v1.set(0, -seg_ * i, 0)); prev[i].copy(pts[i]) } inited = true }
        // gravity + inertial in group-local: world down rotated into the group frame
        force.set(0, -9.8, 0).applyQuaternion(_q1.copy(gq).invert()).multiplyScalar(0.0016 * 0.5)
        force.addScaledVector(aw, -0.0016 * 0.12)
        pts[0].copy(anchor); prev[0].copy(anchor)
        const n = Math.max(1, Math.ceil(dt * 120)); const h = dt / n
        for (let s = 0; s < n; s++) {
          for (let i = 1; i < N; i++) { _v2.subVectors(pts[i], prev[i]).multiplyScalar(0.96); prev[i].copy(pts[i]); pts[i].add(_v2).addScaledVector(force, (h * 120) * (h * 120)) }
          for (let it = 0; it < 4; it++) for (let i = 1; i < N; i++) { _v2.subVectors(pts[i], pts[i - 1]); const d = _v2.length() || 1e-6; pts[i].addScaledVector(_v2, -(d - seg_) / d * (i === 1 ? 1 : 0.5)); if (i > 1) pts[i - 1].addScaledVector(_v2, (d - seg_) / d * 0.5) }
        }
        for (let i = 0; i < N; i++) {
          const wdt2 = wdt * 0.9 * (1 - 0.15 * i / N)
          tpos[i * 6] = pts[i].x; tpos[i * 6 + 1] = pts[i].y; tpos[i * 6 + 2] = pts[i].z - wdt2 * 0.5
          tpos[i * 6 + 3] = pts[i].x; tpos[i * 6 + 4] = pts[i].y; tpos[i * 6 + 5] = pts[i].z + wdt2 * 0.5
        }
        tg.attributes.position.needsUpdate = true; tg.computeVertexNormals()
      },
    }
  }
  const bandages = { wingL: null, head: null }
  function setBandage({ wingL, head: hd } = {}) {
    if (wingL && !bandages.wingL) { const b = makeBandage(wings[0].bones[1], 'wing'); b.group.position.x = 0.04; bandages.wingL = b; wings[0].bandage = b }
    if (!wingL && bandages.wingL) { bandages.wingL.group.removeFromParent(); bandages.wingL = null; wings[0].bandage = null }
    if (hd && !bandages.head) { const b = makeBandage(head, 'head'); b.group.position.set(0, 0.04, -0.028); b.group.rotation.set(0, 0, PI / 2); bandages.head = b; headBand = b }
    if (!hd && bandages.head) { bandages.head.group.removeFromParent(); bandages.head = null; headBand = null }
  }
  let headBand = null

  // initial pose so the object is valid before the first update
  update(1 / 60, {})
  hasPrev = false; time = 0
  nS.reset(); nR2.reset(); pouch.reset(); crestSpr.reset(); tailSpr.reset(); belly.reset(); wings.forEach((w) => w.spr.reset())

  const api = {
    object, variant, cfg, _dbg: { eyes, wings, tailSet, jaw, pouch, head, nS, nR2, tailSpr, aLoc, aW, aHead, nF1 },
    reset() {
      time = 0; hasPrev = false; blinkPhase = -1; nextBlink = 1.2 + (seed % 5) * 0.2
      nS.reset(); nR2.reset(); pouch.reset(); crestSpr.reset(); tailSpr.reset(); belly.reset()
      for (const w of wings) { w.spr.reset(); w.rollInit = false }
      face.init = false; eyeGaze[0].y = eyeGaze[1].y = 0; eyeGaze[0].p = eyeGaze[1].p = 0
      headPrev.set(0, 0.9, 0.3); glitch = 0; glow = 0
    },
    update(dt, state) { update(dt, state || {}); if (headBand) headBand.update(dt, aWing) },
    socket(name) { return sockets[name] || null },
    setBandage,
    setGlitch(v) { if (over) glitch = clamp(v, 0, 1); },
    setPouchGlow(v) { glow = clamp(v, 0, 1) },
    stats() {
      let tri = 0
      object.traverse((o) => { if (!o.isMesh || !o.geometry) return; const g = o.geometry, n = g.index ? g.index.count / 3 : g.attributes.position.count / 3; tri += n * (o.isInstancedMesh ? o.count : 1) })
      return { triangles: Math.round(tri) }
    },
    dispose() {
      object.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose?.() })
      for (const g of owned) g.dispose()
      for (const k in mats) mats[k].dispose?.()
      object.removeFromParent()
    },
  }
  return api
}
