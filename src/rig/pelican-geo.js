// Geometry builders for the pelican rig (all procedural).
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, lerp, sstep, makeCurve, TAU } from './pelican-util.js'

/** Indexed ring loft. pos/col: Float32Array(nR*M*3). Rings run along +z (tail->head), ring angle 0 = top, +x side. */
export function loftGeometry(pos, col, nR, M) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length), 3))
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const idx = []
  for (let r = 0; r < nR - 1; r++) for (let m = 0; m < M; m++) {
    const a = r * M + m, b = r * M + ((m + 1) % M), c = (r + 1) * M + m, d = (r + 1) * M + ((m + 1) % M)
    idx.push(a, c, b, b, c, d)
  }
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// ---------------------------------------------------------------- feathers
function featherHW(v, pointy) {
  const e = 0.5 + 0.55 * pointy
  return 0.5 * Math.pow(Math.max(0, Math.sin(Math.PI * (0.07 + 0.93 * Math.pow(v, 0.8)))), e)
}
/** Unit feather: base at origin, length along +Y (0..1), width along X (about +-0.5), outward normal +Z (in length units). */
export function featherGeometry({ rows = 6, pointy = 0, curl = 0.1, ridge = 0.02, aoBase = 0.5, aoEdge = 0.92 } = {}) {
  const pos = [], uv = [], col = [], idx = []
  for (let r = 0; r <= rows; r++) {
    const v = r / rows, hw = featherHW(v, pointy)
    for (let k = 0; k < 3; k++) {
      const x = (k - 1) * hw
      const z = -curl * v * v + (k === 1 ? ridge * (1 - 0.6 * v) : 0) - (k !== 1 ? 0.012 * (hw * 2) : 0)
      pos.push(x, v, z); uv.push(k * 0.5, v)
      const ao = lerp(aoBase, 1, sstep(0, 0.55, v)) * (k === 1 ? 1 : aoEdge)
      col.push(ao, ao, ao)
    }
  }
  for (let r = 0; r < rows; r++) for (let k = 0; k < 2; k++) {
    const a = r * 3 + k, b = a + 1, c = a + 3, d = a + 4
    idx.push(a, b, c, b, d, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}
/** Thin vector-style border strip for a feather (used for the OVERFIT gold lines). */
export function featherOutlineGeometry({ rows = 6, pointy = 0, curl = 0.1, w = 0.05 } = {}) {
  const pos = [], idx = []
  const zAt = (v) => -curl * v * v + 0.012
  const strip = (fx) => { // fx(v) -> [xo, xi]
    const base = pos.length / 3
    for (let r = 0; r <= rows; r++) { const v = r / rows, [xo, xi] = fx(v); pos.push(xo, v, zAt(v), xi, v, zAt(v)) }
    for (let r = 0; r < rows; r++) { const a = base + r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  strip((v) => { const h = featherHW(v, pointy); return [h, Math.max(0, h - w)] })
  strip((v) => { const h = featherHW(v, pointy); return [-h, -Math.max(0, h - w)] })
  strip((v) => [0.014, -0.014])
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3))
  return g
}

// ---------------------------------------------------------------- torso
const Z0 = -0.40, Z1 = 0.38
export function torsoProfile(cfg, s) {
  const sp = Math.pow(clamp(s, 0, 1), 1.25), q = 2 * sp - 1
  const prof = Math.sqrt(Math.max(0, 1 - q * q))
  return { w: 0.19 * prof * cfg.bodyW, h: 0.205 * prof * cfg.bodyH, c: -0.03 * (1 - s) + 0.012 * s, z: lerp(Z0, Z1, s) }
}
export function torsoPoint(cfg, s, phi, out, nrm) {
  const f = (ss, pp, o) => { const t = torsoProfile(cfg, ss); o.set(t.w * Math.sin(pp), t.c + t.h * Math.cos(pp), t.z) }
  f(s, phi, out)
  if (nrm) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3()
    f(clamp(s + 0.004, 0, 1), phi, a); f(clamp(s - 0.004, 0, 1), phi, b)
    f(s, phi + 0.01, c); f(s, phi - 0.01, d)
    a.sub(b); c.sub(d)
    nrm.copy(a).cross(c).normalize()
    const o = new THREE.Vector3(out.x, out.y - torsoProfile(cfg, s).c, 0)
    if (nrm.dot(o) < 0) nrm.negate()
    if (nrm.lengthSq() < 0.5) nrm.set(Math.sin(phi), Math.cos(phi), 0)
  }
  return out
}
export function torsoGeometry(cfg, tint) {
  const nR = 34, M = 28, pos = new Float32Array(nR * M * 3), col = new Float32Array(nR * M * 3)
  const p = new THREE.Vector3(), c = new THREE.Color()
  for (let r = 0; r < nR; r++) for (let m = 0; m < M; m++) {
    const s = r / (nR - 1), phi = (m / M) * TAU
    torsoPoint(cfg, s, phi, p)
    const i = (r * M + m) * 3; pos[i] = p.x; pos[i + 1] = p.y; pos[i + 2] = p.z
    const belly = sstep(0.2, 1.0, -Math.cos(phi)) * 0.5 + sstep(0.2, 0.9, s) * 0.3
    c.copy(tint.base).lerp(tint.warm, clamp(belly, 0, 1)).multiplyScalar(0.9)
    col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b
  }
  return loftGeometry(pos, col, nR, M)
}

// ---------------------------------------------------------------- head + upper bill
const HZ = [-0.085, -0.075, -0.05, -0.02, 0.01, 0.04, 0.07, 0.15, 0.25, 0.35, 0.42, 0.455, 0.47]
const HW = [0.004, 0.030, 0.046, 0.052, 0.050, 0.046, 0.040, 0.0365, 0.0325, 0.0268, 0.018, 0.008, 0.0]
const HT = [0.008, 0.034, 0.055, 0.062, 0.060, 0.054, 0.044, 0.036, 0.028, 0.019, 0.008, -0.010, -0.018]
const HB = [-0.008, -0.030, -0.048, -0.052, -0.045, -0.030, -0.012, 0.004, 0.010, 0.008, -0.004, -0.018, -0.020]
export function makeHeadShape(cfg) {
  const bk = cfg.billLen / 0.40
  const cw = makeCurve(HZ, HW), ct = makeCurve(HZ, HT), cb = makeCurve(HZ, HB)
  const map = (z) => (z > 0.07 ? 0.07 + (z - 0.07) / bk : z)
  const tipZ = 0.07 + 0.40 * bk
  const bw = (z) => (z > 0.05 ? lerp(1, cfg.billW, sstep(0.05, 0.14, z)) : 1)
  return {
    tipZ,
    w: (z) => cw(map(z)) * bw(z) * (z > 0.07 ? 1 - 0.1 * cfg.sharp : 1),
    top: (z) => { const zz = map(z); const t = ct(zz); return z > 0.06 ? 0.044 + (t - 0.044) * cfg.billH * (zz > 0.4 ? 1 + 0.5 * cfg.sharp : 1) : t },
    bot: (z) => { const zz = map(z); const b = cb(zz); return z > 0.06 ? lerp(-0.012, -0.012, 0) + (b + 0.012) * cfg.billH * (zz > 0.4 ? 1 + 0.5 * cfg.sharp : 1) : b },
  }
}
export function headGeometry(cfg, shape, pal) {
  const bk = cfg.billLen / 0.40
  const base = [-0.085, -0.082, -0.075, -0.065, -0.05, -0.035, -0.02, -0.005, 0.01, 0.025, 0.04, 0.055, 0.07, 0.09, 0.12, 0.16, 0.2, 0.24, 0.28, 0.32, 0.36, 0.39, 0.42, 0.44, 0.455, 0.465, 0.47]
  const ZS = base.map((z) => (z > 0.07 ? 0.07 + (z - 0.07) * bk : z))
  const nR = ZS.length, M = 22, pos = new Float32Array(nR * M * 3), col = new Float32Array(nR * M * 3)
  const c = new THREE.Color(), tmp = new THREE.Color()
  for (let r = 0; r < nR; r++) {
    const z = ZS[r], w = shape.w(z), yt = shape.top(z), yb = shape.bot(z), yc = (yt + yb) / 2, hh = Math.max(0.0005, (yt - yb) / 2)
    const pw = z < 0.04 ? 1 : lerp(1, 0.62, sstep(0.04, 0.12, z))
    for (let m = 0; m < M; m++) {
      const th = (m / M) * TAU, sx = Math.sin(th), cy = Math.cos(th)
      let x = w * Math.sign(sx) * Math.pow(Math.abs(sx), pw)
      let y = yc + hh * Math.sign(cy) * Math.pow(Math.abs(cy), pw)
      if (cy > 0 && z > 0.07) y += 0.0035 * Math.exp(-((x / 0.0085) ** 2)) * sstep(0.07, 0.15, z) * (1 - sstep(0.38, 0.45, z))
      const i = (r * M + m) * 3; pos[i] = x; pos[i + 1] = y; pos[i + 2] = z
      // colours
      const fz = sstep(-0.045, 0.012, z - 0.05 * Math.max(0, cy - 0.25))
      c.copy(pal.feather).lerp(pal.skin, fz)
      const eyeBand = Math.exp(-(((z - 0.03) / 0.05) ** 2)) * (1 - Math.abs(cy))
      c.lerp(pal.skin2, eyeBand * 0.55)
      const bt = sstep(0.05, 0.13, z)
      tmp.copy(pal.billBase).lerp(pal.billTop, sstep(0.07, 0.28, z))
      if (cy < -0.3) tmp.lerp(pal.roof, 0.5 + 0.5 * -cy)
      tmp.lerp(pal.billTop, 0.0)
      c.lerp(tmp, bt)
      const nail = sstep(0.405 * 1, 0.445, 0.07 + (z - 0.07) / bk)
      c.lerp(pal.nail, nail * (z > 0.07 ? 1 : 0))
      if (cy > 0.7 && z > 0.1) c.multiplyScalar(1 + 0.12 * Math.exp(-((x / 0.008) ** 2)))
      col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b
    }
  }
  return loftGeometry(pos, col, nR, M)
}
/** Closed-position path of one lower ramus (tip -> hinge), head-local. */
export function ramusPath(shape, n = 16, sign = 1, hinge) {
  const out = []
  const zT = shape.tipZ - 0.032, zH = hinge.z
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), z = lerp(zT, zH, t)
    const w = shape.w(z)
    const x = sign * Math.max(0.004, w * lerp(0.35, 0.86, sstep(0, 0.55, t)))
    const y = shape.bot(z) - 0.009
    out.push(new THREE.Vector3(x, y, z))
  }
  return out
}

// ---------------------------------------------------------------- webbed foot
export function footGeometry(k = 1, pal) {
  const parts = []
  const yaw = [-0.78, -0.27, 0.27, 0.78], len = [0.115, 0.165, 0.17, 0.125].map((l) => l * k)
  const toeC = pal.toe, webC = pal.web
  const colorize = (g, c) => {
    const n = g.attributes.position.count, a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g
  }
  const tips = []
  for (let i = 0; i < 4; i++) {
    const L = len[i], r = 0.0125 * Math.sqrt(k)
    const g = new THREE.CylinderGeometry(r * 0.78, r, L, 7, 1); g.translate(0, L / 2, 0); g.rotateX(Math.PI / 2) // along +Z
    g.scale(1, 0.62, 1)
    g.rotateY(yaw[i]); g.translate(0, 0.0105, 0)
    parts.push(colorize(g, toeC))
    const kn = new THREE.SphereGeometry(r * 0.95, 8, 6); kn.scale(1, 0.62, 1.1); kn.translate(Math.sin(yaw[i]) * L, 0.0105, Math.cos(yaw[i]) * L)
    parts.push(colorize(kn, toeC))
    const cl = new THREE.ConeGeometry(r * 0.55, 0.026 * k, 6); cl.rotateX(Math.PI / 2 + 0.25); cl.scale(1, 0.7, 1); cl.rotateY(yaw[i]);
    cl.translate(Math.sin(yaw[i]) * (L + 0.02 * k), 0.007, Math.cos(yaw[i]) * (L + 0.02 * k))
    parts.push(colorize(cl, pal.claw))
    tips.push(new THREE.Vector3(Math.sin(yaw[i]) * L, 0.006, Math.cos(yaw[i]) * L))
  }
  // webs: scalloped fans between toes
  const wp = [], wi = []
  const heel = new THREE.Vector3(0, 0.007, 0.0)
  for (let i = 0; i < 3; i++) {
    const a = tips[i], b = tips[i + 1], mid = a.clone().add(b).multiplyScalar(0.5).multiplyScalar(0.74)
    mid.y = 0.003
    const o = wp.length / 3
    wp.push(heel.x, heel.y, heel.z, a.x * 0.97, a.y, a.z * 0.97, mid.x, mid.y, mid.z, b.x * 0.97, b.y, b.z * 0.97)
    wi.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 2, o + 1, o, o + 3, o + 2)
  }
  const wg = new THREE.BufferGeometry()
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setIndex(wi); wg.computeVertexNormals()
  colorize(wg, webC)
  const ug = new THREE.BufferGeometry(); ug.setAttribute('position', wg.attributes.position)
  parts.push(wg)
  const heelPad = new THREE.SphereGeometry(0.03 * Math.sqrt(k), 10, 8); heelPad.scale(1, 0.55, 1.2); heelPad.translate(0, 0.016, -0.01)
  parts.push(colorize(heelPad, toeC))
  const norm = parts.map((g) => { const n = g.toNonIndexed ? g : g; if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); return n })
  const merged = mergeGeometries(norm.map((g) => (g.index ? g : g)), false)
  merged.computeVertexNormals()
  return merged
}

/** Tapered cylinder along -Y (length L): r0 at the top (origin), r1 at the bottom. */
export function boneTube(r0, r1, L, seg = 10, color) {
  const g = new THREE.CylinderGeometry(r0, r1, L, seg, 1, false); g.translate(0, -L / 2, 0)
  if (color) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = color.r; a[i * 3 + 1] = color.g; a[i * 3 + 2] = color.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)) }
  return g
}
