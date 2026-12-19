// Helpers for the pelican rig: seeded PRNG, spring banks, procedural textures. Pure code, no assets.
import * as THREE from 'three'

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
export const lerp = (a, b, t) => a + (b - a) * t
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
export const TAU = Math.PI * 2

/** Bank of damped springs x'' = -k x - c x' + f, sub-stepped at 120 Hz so any dt is stable and deterministic. */
export class Springs {
  constructor(n, k = 120, zeta = 0.35, lim = 1.2) {
    this.n = n
    this.x = new Float32Array(n); this.v = new Float32Array(n)
    this.k = new Float32Array(n).fill(k)
    this.c = new Float32Array(n).fill(2 * zeta * Math.sqrt(k))
    this.lim = lim
  }
  setK(i, k, zeta = 0.35) { this.k[i] = k; this.c[i] = 2 * zeta * Math.sqrt(k) }
  reset() { this.x.fill(0); this.v.fill(0) }
  step(dt, f) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, lim = this.lim
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < this.n; i++) {
        const a = -this.k[i] * this.x[i] - this.c[i] * this.v[i] + f[i]
        this.v[i] += a * h
        let x = this.x[i] + this.v[i] * h
        if (x > lim) { x = lim; this.v[i] *= 0.3 } else if (x < -lim) { x = -lim; this.v[i] *= 0.3 }
        this.x[i] = x
      }
    }
  }
}

/** Smooth 1-D curve through (xs, ys) with Catmull-Rom (finite-difference tangents), clamped at the ends. */
export function makeCurve(xs, ys) {
  const n = xs.length
  const m = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1)
    m[i] = (ys[b] - ys[a]) / (xs[b] - xs[a] || 1)
  }
  return (x) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}

let _feather = null
/** Feather barb textures (colour striation + tangent-space normal), shared by every pelican. */
export function featherTextures() {
  if (_feather) return _feather
  const W = 128, H = 256
  const h = new Float32Array(W * H)
  const rnd = mulberry32(4242)
  const gaps = new Float32Array(H)
  for (let y = 0; y < H; y++) gaps[y] = rnd()
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1)
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1), a = Math.abs(u - 0.5) * 2
      const rachis = Math.exp(-((a / 0.05) ** 2)) * 1.0
      const ph = v * 62 - a * 17 + (gaps[(y * 3) % H] - 0.5) * 0.35
      const barb = Math.sin(ph * TAU) * 0.5 + 0.5
      const vane = sstep(0.05, 0.22, a)
      h[y * W + x] = rachis + vane * barb * 0.42 * (1 - 0.5 * a)
    }
  }
  const nor = new Uint8Array(W * H * 4), col = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const xl = h[y * W + Math.max(0, x - 1)], xr = h[y * W + Math.min(W - 1, x + 1)]
      const yd = h[Math.max(0, y - 1) * W + x], yu = h[Math.min(H - 1, y + 1) * W + x]
      let nx = (xl - xr) * 2.2, ny = (yd - yu) * 2.2, nz = 1
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l
      const i = (y * W + x) * 4
      nor[i] = (nx * 0.5 + 0.5) * 255; nor[i + 1] = (ny * 0.5 + 0.5) * 255; nor[i + 2] = (nz * 0.5 + 0.5) * 255; nor[i + 3] = 255
      const g = 0.80 + 0.2 * clamp(h[y * W + x] * 0.9, 0, 1)
      const c = Math.round(g * 255)
      col[i] = c; col[i + 1] = c; col[i + 2] = c; col[i + 3] = 255
    }
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat)
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
    return t
  }
  _feather = { map: mk(col, true), normal: mk(nor, false) }
  return _feather
}

const _iris = {}
/** Iris texture with pupil, collarette, radial streaks and a limbal ring. */
export function irisTexture(kind = 'hero') {
  if (_iris[kind]) return _iris[kind]
  const S = 128, d = new Uint8Array(S * S * 4), rnd = mulberry32(99)
  const P = {
    hero: { inner: [0.55, 0.20, 0.07], outer: [0.20, 0.06, 0.03], pupil: 0.30, glow: 1 },
    overfit: { inner: [1.0, 0.78, 0.18], outer: [0.95, 0.42, 0.04], pupil: 0.22, glow: 1.6 },
    chick: { inner: [0.30, 0.15, 0.07], outer: [0.08, 0.04, 0.025], pupil: 0.46, glow: 1 },
  }[kind]
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6]
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = (x / (S - 1)) * 2 - 1, py = (y / (S - 1)) * 2 - 1, r = Math.hypot(px, py), a = Math.atan2(py, px)
    const streak = 0.6 + 0.25 * Math.sin(a * 23 + ph[0]) + 0.15 * Math.sin(a * 57 + ph[1]) + 0.1 * Math.sin(a * 9 + ph[2])
    const k = sstep(P.pupil, 1, r)
    let rr = lerp(P.inner[0], P.outer[0], k), gg = lerp(P.inner[1], P.outer[1], k), bb = lerp(P.inner[2], P.outer[2], k)
    const col = 1 + 0.5 * Math.exp(-(((r - P.pupil - 0.1) / 0.09) ** 2))
    const limb = lerp(1, 0.25, sstep(0.82, 1.0, r))
    const m = streak * col * limb * P.glow
    rr *= m; gg *= m; bb *= m
    const pu = 1 - sstep(P.pupil - 0.03, P.pupil + 0.02, r)
    rr = lerp(rr, 0.005, pu); gg = lerp(gg, 0.005, pu); bb = lerp(bb, 0.005, pu)
    const i = (y * S + x) * 4
    d[i] = clamp(rr, 0, 1) * 255; d[i + 1] = clamp(gg, 0, 1) * 255; d[i + 2] = clamp(bb, 0, 1) * 255; d[i + 3] = 255
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.needsUpdate = true
  return (_iris[kind] = t)
}

let _scale = null
/** Reptile-like scale bump for tarsus and toes. */
export function scaleBump() {
  if (_scale) return _scale
  const S = 64, d = new Uint8Array(S * S * 4)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S + ((Math.floor(x / (S / 4)) % 2) * 0.125)
    const a = Math.abs(Math.sin(u * Math.PI * 4)), b = Math.abs(Math.sin(v * Math.PI * 4))
    const g = Math.pow(Math.min(a, b), 0.5)
    const i = (y * S + x) * 4; const c = g * 255
    d[i] = d[i + 1] = d[i + 2] = c; d[i + 3] = 255
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.needsUpdate = true
  return (_scale = t)
}
