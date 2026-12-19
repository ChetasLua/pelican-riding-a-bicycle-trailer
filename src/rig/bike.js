// Hero bicycles for PELICAN RIDING A BICYCLE. createBike({ kind: 'kid'|'gold'|'trike'|'unicycle', seed, basket, paint })
// Pure code: every mesh and texture is generated at runtime. Bike faces +Z, left = +X, origin = ground point under the
// middle of the wheelbase. See the bottom of this file for the full API (set / anchors / parts / detach / update / dispose).
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mulberry32 } from '../phys/prng.js'
import { roundnessToN, radialAt } from '../phys/wheelshape.js'
import { Rope } from '../phys/verlet.js'

const { Vector3: V3, Matrix4, Quaternion, Color } = THREE
const v = (x, y, z) => new V3(x, y, z)
const TAU = Math.PI * 2
const clamp01 = (x) => Math.min(1, Math.max(0, x))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x) }
const Y = v(0, 1, 0)

// ====================================================================== canvas textures
function canvasTex(w, h, draw, { repeat = null, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d'); draw(g, w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = aniso
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]) }
  return t
}
function noiseFill(g, w, h, rnd, n, alpha, light) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = 0.5 + rnd() * 1.6
    const l = light ? 255 : 0
    g.fillStyle = `rgba(${l},${l},${l},${alpha * rnd()})`
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill()
  }
}
function wornPaintTex(base, rnd, { chips = 40, rust = '#8a4a2a', steel = '#b9bcbc', scratches = 26 } = {}) {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h)
    // sun fade + vertical tonal drift
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
    noiseFill(g, w, h, rnd, 2600, 0.12, true); noiseFill(g, w, h, rnd, 2600, 0.12, false)
    // grime streaks
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(40,30,20,${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * w, 0, 2 + rnd() * 6, h) }
    // scratches
    g.lineWidth = 0.8
    for (let i = 0; i < scratches; i++) { g.strokeStyle = `rgba(235,235,225,${0.25 + rnd() * 0.35})`; g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 12); g.stroke() }
    // chips down to steel, with a rust halo
    for (let i = 0; i < chips; i++) {
      const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 3.2
      g.fillStyle = rust + '88'; g.beginPath(); g.arc(x, y, r + 1.4, 0, TAU); g.fill()
      g.fillStyle = steel; g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, TAU); g.fill()
    }
  }, { repeat: [2, 2] })
}
function carbonTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, w, h)
    const s = 16
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
      const a = ((x / s + y / s) & 1)
      g.fillStyle = a ? '#1c1d21' : '#111215'
      g.fillRect(x, y, s, s)
      g.strokeStyle = 'rgba(70,72,80,0.45)'; g.lineWidth = 1
      for (let k = 0; k < s; k += 3) { g.beginPath(); if (a) { g.moveTo(x + k, y); g.lineTo(x + k, y + s) } else { g.moveTo(x, y + k); g.lineTo(x + s, y + k) } g.stroke() }
    }
  }, { repeat: [2, 4] })
}
function leatherTex(rnd, base = '#5a3a24') {
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h)
    noiseFill(g, w, h, rnd, 5000, 0.18, true); noiseFill(g, w, h, rnd, 5000, 0.2, false)
    // worn shine patch
    const gr = g.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.45); gr.addColorStop(0, 'rgba(210,170,120,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
    // stitched seam near both long edges (u along x)
    g.strokeStyle = '#d8c9a8'; g.lineWidth = 1.6; g.setLineDash([5, 4])
    for (const y of [h * 0.12, h * 0.88]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }
  })
  const bump = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 9000; i++) { const x = rnd() * w, y = rnd() * h; g.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},0.07)`; g.fillRect(x, y, 1.5, 1.5) }
  }, { srgb: false })
  return { map, bump }
}
function tyreTex(rnd, { tread = true, stripe = '#777b7a', clean = false } = {}) {
  const map = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#17171a'; g.fillRect(0, 0, w, h)
    if (!clean) noiseFill(g, w, h, rnd, 1400, 0.1, true)
    g.fillStyle = stripe; g.globalAlpha = 0.8; g.fillRect(0, h * 0.12, w, 2); g.fillRect(0, h * 0.88 - 2, w, 2); g.globalAlpha = 1
  }, { repeat: [1, 1] })
  const bump = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#707070'; g.fillRect(0, 0, w, h)
    if (!tread) return
    g.fillStyle = '#e8e8e8'
    for (let i = 0; i < 64; i++) { const x = (i / 64) * w; g.fillRect(x, h * 0.28, w / 128, h * 0.18); g.fillRect(x + w / 128, h * 0.54, w / 128, h * 0.18) }
    g.fillRect(0, h * 0.47, w, 3)
  }, { srgb: false })
  return { map, bump }
}
function decalTex(text, sub, { fg = '#f4ead0', bg = null, accent = '#e0793a', w = 256, h = 64 } = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h) }
    g.fillStyle = fg; g.font = `bold ${h * 0.5}px Arial Black, Impact, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'left'
    g.fillText(text, 6, h * 0.42)
    g.fillStyle = accent; g.fillRect(6, h * 0.74, w * 0.55, 3)
    g.font = `${h * 0.2}px Arial, sans-serif`; g.fillStyle = fg; g.fillText(sub || '', 6, h * 0.9)
    // tiny star + stripes
    g.fillStyle = accent
    g.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU - Math.PI / 2, r = i & 1 ? 5 : 11; g.lineTo(w - 22 + Math.cos(a) * r, h * 0.45 + Math.sin(a) * r) } g.closePath(); g.fill()
  })
}
function badgeTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e9d9a8'; g.beginPath(); g.arc(64, 64, 58, 0, TAU); g.fill()
    g.strokeStyle = '#8a3b2a'; g.lineWidth = 5; g.stroke()
    // tiny pelican silhouette: body, neck, big beak
    g.fillStyle = '#2a2a30'; g.beginPath(); g.ellipse(58, 72, 26, 17, -0.15, 0, TAU); g.fill()
    g.beginPath(); g.moveTo(76, 62); g.quadraticCurveTo(92, 40, 82, 30); g.lineTo(80, 36); g.quadraticCurveTo(84, 48, 70, 62); g.fill()
    g.fillStyle = '#d98a2b'; g.beginPath(); g.moveTo(82, 30); g.lineTo(112, 38); g.lineTo(100, 46); g.lineTo(82, 40); g.closePath(); g.fill()
    g.fillStyle = '#2a2a30'; g.fillRect(48, 86, 3, 14); g.fillRect(62, 86, 3, 14)
  })
}
function roughNoise(rnd, lo = 0.2, hi = 0.55) {
  return canvasTex(256, 256, (g, w, h) => {
    const base = Math.floor(lerp(lo, hi, 0.4) * 255); g.fillStyle = `rgb(${base},${base},${base})`; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 1800; i++) { const t = Math.floor(lerp(lo, hi, rnd()) * 255); g.fillStyle = `rgba(${t},${t},${t},0.35)`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 2 + rnd() * 10, 1 + rnd() * 3, rnd() * 3, 0, TAU); g.fill() }
  }, { srgb: false, repeat: [2, 2] })
}

// ====================================================================== geometry helpers
const _a = new V3(), _b = new V3(), _c = new V3(), _m4 = new Matrix4(), _q = new Quaternion()
function finish(geo) { if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2)); return geo }
function merge(list) {
  list = list.filter(Boolean).map((g) => { if (g.attributes.color) g.deleteAttribute('color'); return finish(g) })
  if (list.length === 1) return list[0]
  const mixed = list.some((g) => !g.index) && list.some((g) => g.index)
  if (mixed) list = list.map((g) => (g.index ? g.toNonIndexed() : g))
  const out = mergeGeometries(list, false)
  if (!out) throw Error('bike merge failed: ' + list.map((g) => Object.keys(g.attributes).join('+') + (g.index ? 'i' : 'n')).join(' | '))
  return out
}
function at(geo, m) { geo.applyMatrix4(m); return geo }
function placeBetween(geo, a, b, up = null) { // geo has its long axis along +Y, unit height centred at origin -> stretch to span a..b
  const d = _a.copy(b).sub(a), L = d.length()
  _q.setFromUnitVectors(Y, d.normalize())
  _m4.compose(_b.copy(a).add(b).multiplyScalar(0.5), _q, _c.set(1, L, 1))
  return at(geo, _m4)
}
function cyl(a, b, r0, r1 = r0, seg = 12, cap = true) { return placeBetween(finish(new THREE.CylinderGeometry(r1, r0, 1, seg, 1, !cap)), a, b) }
function ballAt(p, r, seg = 12) { return at(finish(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1))), new Matrix4().makeTranslation(p.x, p.y, p.z)) }
function boxAt(p, sx, sy, sz, q = null) { const g = finish(new THREE.BoxGeometry(sx, sy, sz)); return at(g, new Matrix4().compose(p, q || new Quaternion(), v(1, 1, 1))) }
function rbox(w, h, d, r, seg = 3) { // rounded box via extruded rounded rect
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y)
  const g = new THREE.ExtrudeGeometry(s, { depth: d - r * 2, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: seg, curveSegments: 4 })
  g.translate(0, 0, -(d - r * 2) / 2); return finish(g)
}
// straight tube with optional true mitre cuts. mit0 / mit1: unit direction of the neighbouring tube leaving the joint (or null)
function tube(p0, p1, r0, r1 = r0, { seg = 12, mit0 = null, mit1 = null, vscale = 4 } = {}) {
  const dA = _a.copy(p1).sub(p0), L = dA.length(); dA.normalize()
  const ref = Math.abs(dA.y) < 0.95 ? Y : v(1, 0, 0)
  const u = new V3().crossVectors(dA, ref).normalize(), w = new V3().crossVectors(dA, u)
  const pos = [], nor = [], uv = [], idx = []
  for (let e = 0; e < 2; e++) {
    const P = e ? p1 : p0, r = e ? r1 : r0, dir = e ? dA.clone().negate() : dA.clone(), mit = e ? mit1 : mit0
    let n = null, den = 1
    if (mit) { n = dir.clone().sub(mit); if (n.lengthSq() > 1e-8) { n.normalize(); den = dir.dot(n) } else n = null }
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, ex = Math.cos(a), ey = Math.sin(a)
      const off = u.clone().multiplyScalar(ex * r).addScaledVector(w, ey * r)
      let q = P.clone().add(off)
      if (n && Math.abs(den) > 0.02) { const t = -off.dot(n) / den; q.addScaledVector(dir, t) }
      pos.push(q.x, q.y, q.z)
      const nn = u.clone().multiplyScalar(ex).addScaledVector(w, ey)
      nor.push(nn.x, nn.y, nn.z); uv.push(j / seg, e * L * vscale)
    }
  }
  for (let j = 0; j < seg; j++) { const a = j, b = (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  // outward winding check: first triangle normal should agree with vertex normal
  g.setIndex(idx)
  return g
}
// tapered tube along a curve with parallel-transport frames. radiusFn(t) -> r
function curveTube(points, radiusFn, { seg = 10, steps = 24, closed = false, vscale = 3 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal')
  const frames = curve.computeFrenetFrames(steps, closed)
  const pos = [], nor = [], uv = [], idx = []
  const len = curve.getLength()
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, P = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i], r = typeof radiusFn === 'function' ? radiusFn(t) : radiusFn
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, c = Math.cos(a), s = Math.sin(a)
      const n = N.clone().multiplyScalar(c).addScaledVector(B, s)
      pos.push(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r); nor.push(n.x, n.y, n.z); uv.push(j / seg, t * len * vscale)
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg, c = a + seg, d = b + seg; idx.push(a, b, c, b, d, c) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}
// weld bead: rippled torus around a tube end
function weldBead(P, dir, r, tubeR = 0.0032, ripple = 0.0009, seg = 20) {
  const g = new THREE.TorusGeometry(r, tubeR, 6, seg)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getY(i), pos.getX(i)); const k = 1 + ripple / tubeR * Math.sin(a * 11) * 0.8; pos.setX(i, pos.getX(i) * (1 + (k - 1) * 0.3)); pos.setY(i, pos.getY(i) * (1 + (k - 1) * 0.3)) }
  g.computeVertexNormals()
  const q = new Quaternion().setFromUnitVectors(v(0, 0, 1), dir.clone().normalize())
  return at(finish(g), new Matrix4().compose(P, q, v(1, 1, 1)))
}
function countTris(obj) {
  let n = 0
  obj.traverse((o) => {
    if (!o.geometry) return
    const g = o.geometry
    const t = g.index ? g.index.count / 3 : g.attributes.position.count / 3
    n += t * (o.isInstancedMesh ? o.count : 1)
  })
  return Math.round(n)
}
function meshOf(geom, mat, name, shadow = true) { const m = new THREE.Mesh(geom, mat); m.name = name || ''; m.castShadow = shadow; m.receiveShadow = true; return m }

// ====================================================================== materials
function makeMaterials(kind, rnd, paintKind) {
  const M = {}
  const gold = (kind === 'gold') || (kind === 'unicycle' && paintKind === 'gold')
  const trike = kind === 'trike'
  const tex = []
  const T = (t) => { tex.push(t); return t }
  if (gold) {
    M.paint = new THREE.MeshPhysicalMaterial({ map: T(carbonTex()), color: 0xffffff, roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 })
  } else if (trike) {
    M.paint = new THREE.MeshPhysicalMaterial({ color: 0xf0685c, roughness: 0.34, metalness: 0.02, clearcoat: 0.8, clearcoatRoughness: 0.15 })
  } else {
    M.paint = new THREE.MeshPhysicalMaterial({ map: T(wornPaintTex('#3b9a94', rnd)), color: 0xffffff, roughness: 0.52, metalness: 0.12, clearcoat: 0.28, clearcoatRoughness: 0.55 })
    M.paint.roughnessMap = T(roughNoise(rnd, 0.35, 0.8))
  }
  M.cream = new THREE.MeshPhysicalMaterial({ color: trike ? 0xfff2cf : 0xe9dfbf, roughness: 0.5, clearcoat: 0.3 })
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xd2d6da, metalness: 1, roughness: gold ? 0.12 : 0.3, roughnessMap: gold ? null : T(roughNoise(rnd, 0.2, 0.55)) })
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.85, roughness: 0.38 })
  M.steel = new THREE.MeshStandardMaterial({ color: 0x8e9296, metalness: 1, roughness: 0.42 })
  M.gold = new THREE.MeshStandardMaterial({ color: 0xffc233, metalness: 1, roughness: 0.14 })
  M.goldDull = new THREE.MeshStandardMaterial({ color: 0xd9a628, metalness: 1, roughness: 0.35 })
  M.rubber = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.88, metalness: 0 })
  const grip = trike ? 0xfff2cf : 0x151517
  M.grip = new THREE.MeshStandardMaterial({ color: grip, roughness: 0.8 })
  const ty = tyreTex(rnd, { tread: !gold, stripe: gold ? '#d9a628' : '#808582', clean: gold }); tex.push(ty.map, ty.bump)
  M.tyre = new THREE.MeshStandardMaterial({ map: ty.map, bumpMap: ty.bump, bumpScale: 1.2, color: 0xffffff, roughness: 0.92 })
  const lt = leatherTex(rnd, trike ? '#e8d6a8' : '#5a3a24'); tex.push(lt.map, lt.bump)
  M.saddle = new THREE.MeshStandardMaterial({ map: lt.map, bumpMap: lt.bump, bumpScale: 0.8, roughness: 0.62 })
  M.plastic = new THREE.MeshStandardMaterial({ color: trike ? 0xffd45e : 0x202226, roughness: 0.55 })
  M.reflO = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.25, emissive: 0x7a2a00, emissiveIntensity: 0.6 })
  M.reflR = new THREE.MeshStandardMaterial({ color: 0xe02020, roughness: 0.25, emissive: 0x600000, emissiveIntensity: 0.6 })
  M.reflW = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.2, emissive: 0x555a60, emissiveIntensity: 0.4 })
  M.chain = new THREE.MeshStandardMaterial({ color: gold ? 0xffc233 : 0x9a9da3, metalness: 1, roughness: gold ? 0.16 : 0.38 })
  M.spoke = new THREE.MeshStandardMaterial({ color: gold ? 0x2a2a2e : 0xc2c6ca, metalness: 1, roughness: 0.25 })
  M.rim = new THREE.MeshStandardMaterial({ color: gold ? 0xffc233 : 0xc9ced2, metalness: 1, roughness: gold ? 0.1 : 0.32 })
  M.cable = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6 })
  M.wire = new THREE.MeshStandardMaterial({ color: 0xcfd3d6, metalness: 1, roughness: 0.3 })
  M.bellMat = new THREE.MeshStandardMaterial({ color: gold ? 0xffc233 : 0xd9b84a, metalness: 1, roughness: 0.2 })
  M._tex = tex
  return M
}

// ====================================================================== wheels (axle along local Z; spin about local Z)
function createWheel(spec, M, rnd) {
  const { R, rt, rtw = rt * 1.05, hr = 0.010, hz = 0.0125, rimMat = M.rim } = spec
  const NA = spec.na || 120, NS = 14, NR = 10
  const nSp = spec.spokes
  const group = new THREE.Group(); const spin = new THREE.Group(); group.add(spin)
  const P = new Float32Array(NA * 2), N = new Float32Array(NA * 2)
  let curN = 2
  const geoms = []
  function curve(round) {
    curN = roundnessToN(round)
    for (let i = 0; i < NA; i++) { const a = (i / NA) * TAU, r = radialAt(a, curN, R); P[i * 2] = r * Math.cos(a); P[i * 2 + 1] = r * Math.sin(a) }
    for (let i = 0; i < NA; i++) {
      const i0 = (i + NA - 1) % NA, i1 = (i + 1) % NA
      const tx = P[i1 * 2] - P[i0 * 2], ty = P[i1 * 2 + 1] - P[i0 * 2 + 1], l = Math.hypot(tx, ty) || 1
      N[i * 2] = ty / l; N[i * 2 + 1] = -tx / l
    }
  }
  function ring(nSeg, count) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NA * nSeg * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(NA * nSeg * 3), 3))
    const uv = new Float32Array(NA * nSeg * 2), idx = []
    for (let i = 0; i < NA; i++) for (let j = 0; j < nSeg; j++) { uv[(i * nSeg + j) * 2] = (i / NA) * 1; uv[(i * nSeg + j) * 2 + 1] = j / nSeg }
    for (let i = 0; i < NA; i++) for (let j = 0; j < nSeg; j++) { const a = i * nSeg + j, b = i * nSeg + (j + 1) % nSeg, c = ((i + 1) % NA) * nSeg + j, d = ((i + 1) % NA) * nSeg + (j + 1) % nSeg; idx.push(a, c, b, b, c, d) }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); geoms.push(g)
    return g
  }
  const tyreG = ring(NS), rimG = ring(NR)
  const tyre = meshOf(tyreG, M.tyre, 'tyre'), rim = meshOf(rimG, rimMat, 'rim')
  spin.add(tyre, rim)
  const Rc = R - rt, Rr = R - 2 * rt - hr, lugN = spec.lugs ?? 0
  function fill(round) {
    curve(round)
    const tp = tyreG.attributes.position.array, rp = rimG.attributes.position.array
    const sc = Rc / R, sr = Rr / R
    for (let i = 0; i < NA; i++) {
      const a = (i / NA) * TAU, nx = N[i * 2], ny = N[i * 2 + 1]
      const lugPhase = lugN ? Math.sin(a * lugN) : 0
      for (let j = 0; j < NS; j++) {
        const f = (j / NS) * TAU, cp = Math.cos(f), sp = Math.sin(f)
        let rad = rt * cp
        if (lugN && cp > 0.15) { const side = sp > 0 ? 1 : -1; const lug = 0.5 + 0.5 * Math.tanh(4 * Math.sin(a * lugN + (side > 0 ? 0 : 1.6))); rad += 0.0016 * lug * smooth((cp - 0.15) / 0.5) }
        const k = (i * NS + j) * 3
        tp[k] = P[i * 2] * sc + nx * rad; tp[k + 1] = P[i * 2 + 1] * sc + ny * rad; tp[k + 2] = rtw * sp
      }
      for (let j = 0; j < NR; j++) {
        const f = (j / NR) * TAU, cp = Math.cos(f), sp = Math.sin(f)
        // slightly squared section for a real rim profile
        const e = 0.75, rr = hr * Math.sign(cp) * Math.pow(Math.abs(cp), e), zz = hz * Math.sign(sp) * Math.pow(Math.abs(sp), e)
        const k = (i * NR + j) * 3
        rp[k] = P[i * 2] * sr + nx * rr; rp[k + 1] = P[i * 2 + 1] * sr + ny * rr; rp[k + 2] = zz
      }
    }
    for (const g of [tyreG, rimG]) { g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox() }
    updateSpokes(round)
    updateValve(round)
  }
  // ---- hub ----
  const hubParts = []
  const fl = spec.flangeZ ?? 0.027, fr = spec.flangeR ?? 0.024
  hubParts.push(at(finish(new THREE.CylinderGeometry(0.0165, 0.0165, fl * 2, 16)), new Matrix4().makeRotationX(Math.PI / 2)))
  for (const s of [-1, 1]) hubParts.push(at(finish(new THREE.CylinderGeometry(fr, fr, 0.0035, 20)), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, s * fl)))
  const hubMesh = meshOf(merge(hubParts), spec.hubMat || M.chrome, 'hub'); spin.add(hubMesh)
  // axle + nuts + QR sit on the fixed side (do not spin but invisible difference; keep in spin for simplicity)
  const axleParts = [at(finish(new THREE.CylinderGeometry(0.0048, 0.0048, spec.axleLen ?? 0.13, 10)), new Matrix4().makeRotationX(Math.PI / 2))]
  const nutZ = (spec.axleLen ?? 0.13) / 2 - 0.006
  for (const s of [-1, 1]) {
    axleParts.push(at(finish(new THREE.CylinderGeometry(0.0095, 0.0095, 0.008, 6)), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, s * nutZ)))
    axleParts.push(at(finish(new THREE.CylinderGeometry(0.014, 0.014, 0.0016, 16)), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, s * (nutZ - 0.0055))))
  }
  if (spec.qr) { // cam lever on +Z (bike left) side
    axleParts.push(boxAt(v(0.012, 0.0, nutZ + 0.012), 0.032, 0.006, 0.008)); axleParts.push(at(finish(new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 10)), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, nutZ + 0.006)))
  }
  const axle = meshOf(merge(axleParts), spec.axleMat || M.steel, 'axle'); group.add(axle) // axle stays out of the spin
  // ---- spokes (instanced) ----
  const spokeGeo = finish(new THREE.CylinderGeometry(0.00075, 0.00075, 1, 5)); geoms.push(spokeGeo)
  const spokes = new THREE.InstancedMesh(spokeGeo, M.spoke, nSp); spokes.castShadow = true; spokes.frustumCulled = false; spokes.name = 'spokes'; spin.add(spokes)
  const sm = new Matrix4(), sq = new Quaternion(), sp0 = new V3(), sp1 = new V3(), sc3 = new V3()
  function updateSpokes(round) {
    const half = nSp / 2, step = TAU / half, cross = (half >= 12 ? 3 : 2) * step
    const rIn = Rr - hr * 0.8
    let n = 0
    for (const side of [1, -1]) for (let k = 0; k < half; k++) {
      const beta = k * step + (side < 0 ? step / 2 : 0)
      const dir = ((k + (side < 0 ? 1 : 0)) & 1) ? -1 : 1
      const al = beta + dir * cross
      sp0.set(Math.cos(beta) * fr * 0.95, Math.sin(beta) * fr * 0.95, side * fl)
      const rr = radialAt(al, curN, R) * (rIn / R)
      sp1.set(Math.cos(al) * rr, Math.sin(al) * rr, side * hz * 0.38)
      const d = sc3.copy(sp1).sub(sp0), L = d.length()
      sq.setFromUnitVectors(Y, d.normalize())
      sm.compose(sp0.clone().add(sp1).multiplyScalar(0.5), sq, v(1, L, 1))
      spokes.setMatrixAt(n++, sm)
    }
    spokes.instanceMatrix.needsUpdate = true
  }
  // ---- valve ----
  const valve = meshOf(merge([cyl(v(0, 0, 0), v(0, 0.026, 0), 0.0028, 0.0028, 8), cyl(v(0, 0.026, 0), v(0, 0.032, 0), 0.0036, 0.0036, 8)]), M.chrome, 'valve'); spin.add(valve)
  function updateValve(round) {
    const a = 1.9, r = radialAt(a, curN, R) * ((Rr - hr) / R)
    valve.position.set(Math.cos(a) * r, Math.sin(a) * r, 0)
    valve.quaternion.setFromUnitVectors(Y, v(-Math.cos(a), -Math.sin(a), 0))
  }
  // spoke reflectors (kid)
  if (spec.spokeReflectors) {
    const rg = merge([boxAt(v(0, 0, 0), 0.034, 0.012, 0.0045)])
    for (let i = 0; i < 3; i++) { const a = 0.4 + i * TAU / 3, m = meshOf(rg, M.reflO, 'spokeRefl', false); const r = 0.115; m.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.0); m.rotation.z = a; spin.add(m) }
  }
  fill(1)
  const api = {
    group, spin, tyre, rim, spokes, axle, R, rt, geoms,
    setRoundness(r) { if (Math.abs(r - (api._r ?? -9)) > 1e-4) { api._r = r; fill(r) } },
    setSpin(a) { spin.rotation.z = a },
  }
  return api
}

// ====================================================================== drivetrain parts
function toothedShape(teeth, Rp, innerHole) {
  const s = new THREE.Shape(), step = TAU / teeth, Rroot = Rp - 0.0037, Rtip = Rp + 0.0028
  const pts = []
  for (let i = 0; i < teeth; i++) {
    const c = (i + 0.5) * step
    pts.push([c - 0.31 * step, Rroot], [c - 0.12 * step, Rtip], [c + 0.12 * step, Rtip], [c + 0.31 * step, Rroot], [c + 0.5 * step, Rroot - 0.0004])
  }
  pts.forEach(([a, r], i) => { const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y) })
  s.closePath()
  if (innerHole) { const h = new THREE.Path(); h.absarc(0, 0, innerHole, 0, TAU, true); s.holes.push(h) }
  return s
}
// extrude shape (shape x -> bike z, shape y -> bike y) and extrude toward -X, starting at xStart
function extrudeSprocket(shape, depth, xStart) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 })
  at(g, new Matrix4().makeRotationY(-Math.PI / 2)); g.translate(xStart, 0, 0)
  g.computeVertexNormals()
  return finish(g)
}
function spiderGeo(armLen, rIn, thick, xStart) {
  const parts = []
  const s = new THREE.Shape()
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU, w0 = 0.0085, w1 = 0.0055
    const dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx
    const pts = [[dx * 0.012 + px * w0, dy * 0.012 + py * w0], [dx * armLen + px * w1, dy * armLen + py * w1], [dx * armLen - px * w1, dy * armLen - py * w1], [dx * 0.012 - px * w0, dy * 0.012 - py * w0]]
    const sh = new THREE.Shape(); pts.forEach(([x, y], k) => (k ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath()
    parts.push(extrudeSprocket(sh, thick, xStart))
  }
  const hub = new THREE.Shape(); hub.absarc(0, 0, 0.02, 0, TAU, false); parts.push(extrudeSprocket(hub, thick * 1.2, xStart))
  return merge(parts)
}

// chain path in the (z,y) plane. C1 = chainring centre, C2 = cog centre. Travels clockwise (top run -> +z).
function chainPath(c1, r1, c2, r2) {
  // all 2D points as {z,y}
  const d = Math.hypot(c1.z - c2.z, c1.y - c2.y), ux = (c1.z - c2.z) / d, uy = (c1.y - c2.y) / d
  const sinB = (r1 - r2) / d, cosB = Math.sqrt(1 - sinB * sinB)
  // normal candidates n = -sinB*u + cosB*perp(u), perp = (-uy, ux)  (and the mirrored one)
  const mk = (sgn) => { const px = -uy * sgn, py = ux * sgn; return { z: -sinB * ux + cosB * px, y: -sinB * uy + cosB * py } }
  let nt = mk(1), nb = mk(-1)
  if (nt.y < nb.y) [nt, nb] = [nb, nt]
  const Lt = Math.sqrt(d * d - (r1 - r2) ** 2)
  const a = (n) => Math.atan2(n.y, n.z)
  const aTopRing = a(nt), aBotRing = a(nb)
  const dec = (from, to) => { let x = from - to; while (x < 0) x += TAU; while (x >= TAU) x -= TAU; return x } // clockwise sweep (angle decreases)
  const arcRing = dec(aTopRing, aBotRing), arcCog = dec(aBotRing, aTopRing) // same normals, at the cog
  const P = 2 * Lt + r1 * arcRing + r2 * arcCog
  const tdir = (n) => ({ z: n.y, y: -n.z }) // clockwise tangent of a circle point with normal n
  function at_(s) {
    s = ((s % P) + P) % P
    if (s < Lt) { // top run: from cog top tangent to ring top tangent
      const p0 = { z: c2.z + r2 * nt.z, y: c2.y + r2 * nt.y }, t = tdir(nt); return { z: p0.z + t.z * s, y: p0.y + t.y * s, a: Math.atan2(t.y, t.z) }
    }
    s -= Lt
    if (s < r1 * arcRing) { const ang = aTopRing - s / r1; return { z: c1.z + r1 * Math.cos(ang), y: c1.y + r1 * Math.sin(ang), a: ang - Math.PI / 2 } }
    s -= r1 * arcRing
    if (s < Lt) { // bottom run: ring bottom tangent -> cog bottom tangent
      const p0 = { z: c1.z + r1 * nb.z, y: c1.y + r1 * nb.y }, t = tdir(nb); return { z: p0.z + t.z * s, y: p0.y + t.y * s, a: Math.atan2(t.y, t.z) }
    }
    s -= Lt
    const ang = aBotRing - s / r2; return { z: c2.z + r2 * Math.cos(ang), y: c2.y + r2 * Math.sin(ang), a: ang - Math.PI / 2 }
  }
  return { at: at_, P, Lt, aTopRing, aBotRing, arcRing, arcCog, r1, r2, c1, c2, nt, nb }
}
function chainLinkGeo(pitch) {
  // long axis = bike Z, plates separated along X, so one instance rotation about X orients it along the chain
  const L = pitch + 0.0085, Wd = 0.0098
  const s = new THREE.Shape()
  s.moveTo(-L / 2 + Wd / 2, -Wd / 2); s.lineTo(L / 2 - Wd / 2, -Wd / 2); s.absarc(L / 2 - Wd / 2, 0, Wd / 2, -Math.PI / 2, Math.PI / 2, false)
  s.lineTo(-L / 2 + Wd / 2, Wd / 2); s.absarc(-L / 2 + Wd / 2, 0, Wd / 2, Math.PI / 2, Math.PI * 1.5, false)
  for (const sx of [-1, 1]) { const h = new THREE.Path(); h.absarc(sx * pitch / 2, 0, 0.0025, 0, TAU, true); s.holes.push(h) }
  const plate = new THREE.ExtrudeGeometry(s, { depth: 0.0011, bevelEnabled: false, curveSegments: 6 })
  at(plate, new Matrix4().makeRotationY(-Math.PI / 2)) // extrudes toward -X
  const parts = []
  for (const x of [-1, 1]) parts.push(finish(plate.clone().translate(x * 0.0041 + 0.00055, 0, 0)))
  for (const sx of [-1, 1]) parts.push(at(finish(new THREE.CylinderGeometry(0.0033, 0.0033, 0.0075, 8)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0, sx * pitch / 2)))
  return merge(parts)
}
function crankArmGeo(len, side, xo = 0.052) {
  const x = side * xo
  return merge([
    at(finish(new THREE.CylinderGeometry(0.0145, 0.0145, 0.014, 14)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, 0, 0)),
    tube(v(x, 0, 0), v(x, 0, len), 0.0105, 0.0072, { seg: 10 }),
    at(finish(new THREE.CylinderGeometry(0.0085, 0.0085, 0.016, 12)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(x + side * 0.0045, 0, len)),
  ])
}
function pedalGeo(rnd, M) {
  const parts = [rbox(0.1, 0.02, 0.098, 0.004)]
  const pins = []
  for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) for (const sy of [-1, 1]) pins.push(cyl(v(-0.035 + i * 0.035, sy * 0.0095, -0.036 + k * 0.024), v(-0.035 + i * 0.035, sy * 0.0135, -0.036 + k * 0.024), 0.0017, 0.0013, 5))
  return { body: merge(parts), pins: merge(pins), spindle: merge([cyl(v(-0.055, 0, 0), v(0.055, 0, 0), 0.005, 0.005, 8)]) }
}
function buildChainRing() { return null }

// ====================================================================== small parts
function placeFrom(geo, a, b) { // geo spans y 0..L along +Y; rotate Y->(b-a) and put origin at a
  const d = _a.copy(b).sub(a)
  _q.setFromUnitVectors(Y, d.normalize())
  return at(geo, _m4.compose(a, _q, v(1, 1, 1)))
}
function gripGeo(len, r, ribs = 7) {
  const pts = [new THREE.Vector2(0.002, 0), new THREE.Vector2(r * 0.9, 0), new THREE.Vector2(r * 1.0, 0.003)]
  const n = ribs
  for (let i = 0; i < n; i++) { const y0 = len * (0.1 + 0.62 * i / n); pts.push(new THREE.Vector2(r * 0.97, y0), new THREE.Vector2(r * 1.04, y0 + len * 0.025), new THREE.Vector2(r * 0.97, y0 + len * 0.05)) }
  pts.push(new THREE.Vector2(r * 1.0, len * 0.84), new THREE.Vector2(r * 1.16, len * 0.9), new THREE.Vector2(r * 1.14, len * 0.97), new THREE.Vector2(r * 0.8, len), new THREE.Vector2(0.001, len))
  return finish(new THREE.LatheGeometry(pts, 14))
}
function saddleGeo(len, wRear, wFront, th, rnd, kick = 1) {
  const NU = 26, NV = 22
  const pos = [], nor = [], uv = [], idx = []
  const wAt = (u) => lerp(wFront, wRear, Math.pow(smooth(u * 1.0), 0.8) * 0.85 + u * 0.15)
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, z = len * (0.5 - u), w = wAt(u)
    const h = th * (0.38 + 0.85 * Math.pow(u, 0.9))
    const rise = ((1 - u) * 0.012 + Math.pow(Math.max(0, u - 0.8) / 0.2, 2) * 0.012) * kick // nose lift, tail kick
    for (let j = 0; j < NV; j++) {
      const f = (j / NV) * TAU, c = Math.cos(f), s = Math.sin(f)
      const e = 2 / 2.5
      const x = w * Math.sign(c) * Math.pow(Math.abs(c), e)
      let y = h * Math.sign(s) * Math.pow(Math.abs(s), e) * (s > 0 ? 1 : 0.62)
      pos.push(x, y + rise, z); uv.push(u * 1.4, j / NV)
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * NV + j, b = i * NV + (j + 1) % NV, c = a + NV, d = b + NV; idx.push(a, b, c, b, d, c) }
  // end caps
  for (const [ring, flip] of [[0, false], [NU, true]]) {
    const cIdx = pos.length / 3; let cx = 0, cy = 0, cz = 0
    for (let j = 0; j < NV; j++) { cx += pos[(ring * NV + j) * 3]; cy += pos[(ring * NV + j) * 3 + 1]; cz += pos[(ring * NV + j) * 3 + 2] }
    pos.push(cx / NV, cy / NV, cz / NV); uv.push(0.5, 0.5)
    for (let j = 0; j < NV; j++) { const a = ring * NV + j, b = ring * NV + (j + 1) % NV; flip ? idx.push(a, cIdx, b) : idx.push(a, b, cIdx) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
function bellGeo() {
  const pts = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.026, 0.0), new THREE.Vector2(0.027, 0.004), new THREE.Vector2(0.024, 0.013), new THREE.Vector2(0.016, 0.02), new THREE.Vector2(0.006, 0.0235), new THREE.Vector2(0.0, 0.0245)]
  return finish(new THREE.LatheGeometry(pts, 18))
}
// basket (wire). returns merged geometries for wire + rim
function basketGeo(W = 0.30, D = 0.24, H = 0.15) {
  const wires = [], rimP = []
  const r = 0.0026
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2
  // bottom grid
  for (let i = 0; i <= 6; i++) { const x = lerp(x0, x1, i / 6); wires.push(cyl(v(x, 0, z0), v(x, 0, z1), r, r, 5)) }
  for (let i = 0; i <= 4; i++) { const z = lerp(z0, z1, i / 4); wires.push(cyl(v(x0, 0, z), v(x1, 0, z), r, r, 5)) }
  // uprights (flare outwards)
  const flare = 0.025
  const posts = []
  for (let i = 0; i <= 6; i++) { const x = lerp(x0, x1, i / 6); posts.push([x, z0], [x, z1]) }
  for (let i = 1; i <= 3; i++) { const z = lerp(z0, z1, i / 4); posts.push([x0, z], [x1, z]) }
  for (const [x, z] of posts) {
    const fx = (x === x0 ? -1 : x === x1 ? 1 : 0), fz = (z === z0 ? -1 : z === z1 ? 1 : 0)
    wires.push(cyl(v(x, 0, z), v(x + fx * flare, H, z + fz * flare), r, r, 5))
  }
  // mid hoop
  const hoop = (hh, rad, f) => {
    const hx0 = x0 - flare * f, hx1 = x1 + flare * f, hz0 = z0 - flare * f, hz1 = z1 + flare * f
    const pts = [v(hx0, hh, hz0), v(hx1, hh, hz0), v(hx1, hh, hz1), v(hx0, hh, hz1)]
    for (let k = 0; k < 4; k++) wires.push(cyl(pts[k], pts[(k + 1) % 4], rad, rad, 6))
    for (const p of pts) wires.push(ballAt(p, rad * 1.05, 6))
  }
  hoop(H * 0.5, r, 0.5); hoop(H, 0.0042, 1)
  return merge(wires)
}

// ====================================================================== bicycle builder (kid | gold)
const CHAIN_X = -0.04125
function buildBicycle(kind, o, M, rnd) {
  const gold = kind === 'gold'
  const root = new THREE.Group(); root.name = 'bike-' + kind
  const frame = new THREE.Group(); frame.name = 'frame'
  const frontAsm = new THREE.Group(); frontAsm.name = 'frontAssembly'; frontAsm.matrixAutoUpdate = false
  const frameFront = new THREE.Group(); frameFront.name = 'frameFront'
  const fork = new THREE.Group(); fork.name = 'fork'; fork.matrixAutoUpdate = false
  const rearG = new THREE.Group(); rearG.name = 'rearWheel'
  const frontG = new THREE.Group(); frontG.name = 'frontWheel'
  const crank = new THREE.Group(); crank.name = 'crank'
  const chainG = new THREE.Group(); chainG.name = 'chain'
  const seat = new THREE.Group(); seat.name = 'seat'
  const bars = new THREE.Group(); bars.name = 'bars'
  root.add(frame, frontAsm, rearG, crank, chainG); frontAsm.add(frameFront, fork); fork.add(frontG, bars); frame.add(seat)
  const geoms = []
  const add = (grp, list, mat, name, shadow = true) => { const g = Array.isArray(list) ? merge(list) : list; geoms.push(g); const m = meshOf(g, mat, name, shadow); grp.add(m); return m }

  // ---- key points ----
  const R = 0.25, WB = 0.85
  const BB = v(0, 0.27, -0.095), sd = v(0, 0.956, -0.292).normalize()
  const axis = v(0, 0.94, -0.342).normalize(), A0 = v(0, 0.238, 0.392)
  const hp = (t) => A0.clone().addScaledVector(axis, t)
  const stTop = BB.clone().addScaledVector(sd, 0.24)
  const dtF = hp(0.31), topF = hp(0.372), topR = BB.clone().addScaledVector(sd, 0.215)
  const dtMid = BB.clone().lerp(dtF, 0.52)
  const dtDir = dtF.clone().sub(BB).normalize()
  const rAxle = v(0, 0.25, -WB / 2), fAxle = v(0, 0.25, WB / 2)
  const r_seat = gold ? 0.0185 : 0.0165, r_top = gold ? 0.0175 : 0.0155, r_down = gold ? 0.0205 : 0.0178, r_head = gold ? 0.0235 : 0.0225
  const Mf = M.paint

  // ---- rear triangle ----
  const rearTubes = []
  rearTubes.push(tube(BB, stTop, r_seat * 1.03, r_seat, { mit0: dtDir }))
  rearTubes.push(tube(BB, dtMid, r_down, r_down, { mit0: sd.clone(), vscale: 6 }))
  for (const s of [-1, 1]) {
    const cs0 = BB.clone().add(v(s * 0.03, 0, 0)), cs1 = rAxle.clone().add(v(s * 0.058, 0, 0))
    rearTubes.push(tube(cs0, cs1, 0.0115, 0.0078, { seg: 10 }))
    const ss0 = BB.clone().addScaledVector(sd, 0.225).add(v(s * 0.014, 0, 0))
    rearTubes.push(tube(ss0, cs1, 0.0092, 0.0072, { seg: 10 }))
    // dropout plate
    rearTubes.push(rbox(0.0065, 0.044, 0.034, 0.0022).translate(s * 0.0585, 0.25 + 0.002, -WB / 2 - 0.004))
  }
  rearTubes.push(cyl(v(0.0238, 0.4326, -0.22), v(-0.0238, 0.4326, -0.22), 0.0062, 0.0062, 8)) // seat-stay brace, above the tyre
  add(frame, rearTubes, Mf, 'rearTubes')
  // BB shell + cups
  add(frame, [at(finish(new THREE.CylinderGeometry(0.0235, 0.0235, 0.07, 18)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(BB.x, BB.y, BB.z))], gold ? M.gold : Mf, 'bbShell')
  add(frame, [at(finish(new THREE.CylinderGeometry(0.0185, 0.0185, 0.082, 16)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(BB.x, BB.y, BB.z))], M.chrome, 'bbCups')
  // weld beads (kid) / gold lugs
  const beads = [], lugs = []
  const bead = (P, d, r) => beads.push(weldBead(P, d, r))
  bead(stTop.clone().addScaledVector(sd, -0.0), sd, r_seat * 1.12)
  bead(dtMid.clone(), dtDir, r_down * 1.0 + 0.001)
  bead(BB.clone().addScaledVector(sd, r_down + 0.002), sd, r_seat * 1.12)
  for (const s of [-1, 1]) { bead(BB.clone().add(v(s * 0.03, 0, 0)).addScaledVector(rAxle.clone().sub(BB).normalize(), 0.025), rAxle.clone().sub(BB).normalize(), 0.0125) }
  add(frame, beads, Mf, 'welds')
  if (gold) {
    const lg = []
    const sleeve = (P, d, r, L) => lg.push(cyl(P.clone().addScaledVector(d, -L / 2), P.clone().addScaledVector(d, L / 2), r + 0.0032, r + 0.0032, 18))
    sleeve(stTop.clone().addScaledVector(sd, -0.014), sd, r_seat, 0.03); sleeve(BB.clone().addScaledVector(sd, 0.05), sd, r_seat, 0.016)
    for (const s of [-1, 1]) sleeve(rAxle.clone().add(v(s * 0.058, 0, 0)).addScaledVector(v(0, 0.2, 0.98).normalize(), 0.035), v(0, -0.04, -1).normalize(), 0.009, 0.05)
    add(frame, lg.filter((g) => g.attributes.position.count), M.gold, 'lugs')
  }
  // ---- seat post, saddle ----
  const postTop = BB.clone().addScaledVector(sd, 0.318)
  add(frame, [cyl(stTop.clone().addScaledVector(sd, -0.04), postTop, 0.0128, 0.0128, 14)], gold ? M.gold : M.chrome, 'seatPost')
  add(frame, [cyl(stTop.clone().addScaledVector(sd, -0.004), stTop.clone().addScaledVector(sd, 0.012), r_seat * 1.12, r_seat * 1.12, 16), boxAt(stTop.clone().addScaledVector(sd, 0.004).add(v(0, 0, r_seat * 1.12 + 0.004)), 0.01, 0.014, 0.02)], M.dark, 'seatCollar')
  // seat group: saddle shell, rails, stitches
  const sg = saddleGeo(gold ? 0.245 : 0.225, gold ? 0.062 : 0.072, 0.017, 0.031, rnd, 0.7)
  const saddleMesh = add(seat, [sg], gold ? new THREE.MeshPhysicalMaterial({ color: 0x0c0c0e, roughness: 0.38, clearcoat: 0.7 }) : M.saddle, 'saddle')
  const railPts = (sx) => [v(sx * 0.012, -0.01, 0.1), v(sx * 0.03, -0.017, 0.04), v(sx * 0.034, -0.02, -0.04), v(sx * 0.03, -0.016, -0.09), v(sx * 0.012, -0.012, -0.105)]
  const rails = [curveTube(railPts(1), 0.0026, { seg: 6, steps: 14 }), curveTube(railPts(-1), 0.0026, { seg: 6, steps: 14 }), cyl(v(0.034, -0.02, -0.02), v(-0.034, -0.02, -0.02), 0.0034, 0.0034, 6), rbox(0.05, 0.012, 0.03, 0.003).translate(0, -0.024, -0.03)]
  add(seat, rails, M.chrome, 'saddleRails')
  // welt (piped edge) around the widest part
  const weltPts = []
  const wA = (u) => lerp(0.017, gold ? 0.062 : 0.072, Math.pow(smooth(u), 0.8) * 0.85 + u * 0.15)
  const len = gold ? 0.245 : 0.225
  for (let i = 0; i <= 12; i++) { const u = i / 12; weltPts.push(v(wA(u), -0.001 + (1 - u) * 0.012 + Math.pow(Math.max(0, u - 0.8) / 0.2, 2) * 0.012, len * (0.5 - u))) }
  for (let i = 11; i >= 1; i--) { const u = i / 12; weltPts.push(v(-wA(u), -0.001 + (1 - u) * 0.012 + Math.pow(Math.max(0, u - 0.8) / 0.2, 2) * 0.012, len * (0.5 - u))) }
  add(seat, [curveTube(weltPts, 0.0032, { seg: 6, steps: 60, closed: true })], gold ? M.dark : new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.7 }), 'welt')
  seat.position.copy(postTop).add(v(0, 0.027, -0.004)); seat.rotation.x = -0.05 // nose slightly up (rot about x negative => nose up)
  // rear reflector + brake-light bracket
  add(frame, [boxAt(stTop.clone().add(v(0, -0.07, -0.05)), 0.036, 0.05, 0.007, new Quaternion().setFromAxisAngle(v(1, 0, 0), 0.3))], M.reflR, 'reflector')

  // ---- front half frame ----
  const front = []
  front.push(tube(dtMid, dtF, r_down, r_down * 1.0, { vscale: 6 }))
  front.push(tube(topF, topR, r_top, r_top))
  front.push(tube(hp(0.285), hp(0.4), r_head, r_head, { seg: 18, vscale: 8 }))
  front.push(weldBead(dtF.clone().addScaledVector(dtDir.clone().negate(), r_head), dtDir, r_down + 0.0012))
  add(frameFront, front, Mf, 'frontTubes')
  add(frameFront, [weldBead(topF.clone().addScaledVector(topR.clone().sub(topF).normalize(), r_head), topR.clone().sub(topF).normalize(), r_top + 0.001), weldBead(topR.clone().addScaledVector(topF.clone().sub(topR).normalize(), r_seat), topF.clone().sub(topR).normalize(), r_top + 0.001)], Mf, 'frontWelds')
  // head tube band (cream / gold)
  add(frameFront, [cyl(hp(0.322), hp(0.345), r_head + 0.0006, r_head + 0.0006, 20, false), cyl(hp(0.352), hp(0.362), r_head + 0.0006, r_head + 0.0006, 20, false)], gold ? M.gold : M.cream, 'headBand')
  // head badge
  const badge = new THREE.Mesh(finish(new THREE.CircleGeometry(0.0175, 24)), new THREE.MeshStandardMaterial({ map: badgeTex(), roughness: 0.4, metalness: 0.4, polygonOffsetFactor: -2, polygonOffset: true }))
  const nf = v(0, 0.342, 0.94).normalize()
  badge.position.copy(hp(0.343)).addScaledVector(nf, r_head + 0.0007); badge.quaternion.setFromUnitVectors(v(0, 0, 1), nf); frameFront.add(badge)
  // decals on down tube (both sides)
  if (!gold) {
    const dec = decalTex('PEL-20', 'THE LEARNING CO.', { fg: '#f6efd6', accent: '#e8863a', w: 256, h: 64 })
    for (const s of [1, -1]) {
      const g = new THREE.CylinderGeometry(r_down + 0.0005, r_down + 0.0005, 1, 20, 1, true, s > 0 ? Math.PI / 2 - 0.75 : -Math.PI / 2 - 0.75, 1.5)
      const uvA = g.attributes.uv; for (let i = 0; i < uvA.count; i++) { const u = uvA.getX(i), vv = uvA.getY(i); uvA.setXY(i, s > 0 ? vv : 1 - vv, s > 0 ? 1 - u : u) }
      const a = dtMid.clone().lerp(dtF, 0.1), b = dtMid.clone().lerp(dtF, 0.9)
      placeBetween(g, a, b)
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: dec, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }))
      m.name = 'decal'; frameFront.add(m); geoms.push(g)
    }
  }
  if (gold) { // gold head tube collars + logo band
    add(frameFront, [cyl(hp(0.285), hp(0.299), r_head + 0.0016, r_head + 0.0016, 24), cyl(hp(0.386), hp(0.4), r_head + 0.0016, r_head + 0.0016, 24)], M.gold, 'headLugs')
  }

  // ---- fork group (steers about axis through A0) ----
  const crown = hp(0.268)
  const legs = []
  for (const s of [-1, 1]) {
    const pts = [crown.clone().add(v(s * 0.046, -0.004, 0.006)), v(s * 0.049, 0.42, 0.318), v(s * 0.0525, 0.33, 0.386), v(s * 0.0555, 0.265, 0.422), fAxle.clone().add(v(s * 0.0555, 0.0, 0.0))]
    legs.push(curveTube(pts, (t) => lerp(0.0118, 0.0078, t), { seg: 12, steps: 22 }))
    legs.push(rbox(0.0065, 0.044, 0.034, 0.0022).translate(s * 0.0585, 0.25 + 0.003, WB / 2 + 0.003))
  }
  legs.push(at(finish(new THREE.CylinderGeometry(0.0138, 0.0138, 0.112, 18)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(crown.x, crown.y - 0.002, crown.z + 0.002)))
  add(fork, legs, gold ? M.paint : Mf, 'forkLegs')
  if (gold) add(fork, [at(finish(new THREE.CylinderGeometry(0.0155, 0.0155, 0.1, 18)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(crown.x, crown.y - 0.002, crown.z + 0.002))], M.gold, 'forkCrown')
  const steerTop = hp(0.52)
  add(fork, [cyl(hp(0.262), steerTop, 0.0124, 0.0124, 14), cyl(hp(0.2705), hp(0.285), 0.0262, 0.0262, 20), cyl(hp(0.4), hp(0.4135), 0.0262, 0.0262, 20), cyl(hp(0.4135), hp(0.43), 0.0225, 0.0225, 20)], gold ? M.gold : M.chrome, 'headset')
  // stem + bars
  const BC = v(0, 0.755, 0.238)
  add(bars, [cyl(hp(0.44), hp(0.505), 0.0145, 0.0145, 14), tube(hp(0.505), BC, 0.0125, 0.0125), at(finish(new THREE.CylinderGeometry(0.0158, 0.0158, 0.05, 18)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(BC.x, BC.y, BC.z))], gold ? M.gold : M.chrome, 'stem')
  // build the bar as one left-to-right curve
  const L2R = [[0.236, 0.859, 0.172], [0.205, 0.822, 0.188], [0.15, 0.783, 0.213], [0.08, 0.762, 0.231], [0, 0.755, 0.238], [-0.08, 0.762, 0.231], [-0.15, 0.783, 0.213], [-0.205, 0.822, 0.188], [-0.236, 0.859, 0.172]].map(([x, y, z]) => v(x, y, z))
  add(bars, [curveTube(L2R, 0.0098, { seg: 12, steps: 40 })], gold ? M.paint : M.chrome, 'handlebar')
  const gripDirL = v(0.036, 0.04, -0.018).normalize(), gripDirR = v(-0.036, 0.04, -0.018).normalize()
  const gripL0 = v(0.21, 0.826, 0.186), gripR0 = v(-0.21, 0.826, 0.186)
  const gl = placeFrom(gripGeo(0.105, 0.0148), gripL0, gripL0.clone().add(gripDirL)), gr = placeFrom(gripGeo(0.105, 0.0148), gripR0, gripR0.clone().add(gripDirR))
  add(bars, [gl, gr], M.grip, 'grips')
  // levers + perches
  const lever = (sx) => [curveTube([v(sx * 0.204, 0.805, 0.208), v(sx * 0.225, 0.8, 0.245), v(sx * 0.248, 0.805, 0.275), v(sx * 0.262, 0.82, 0.292)], 0.0042, { seg: 8, steps: 12 }), boxAt(v(sx * 0.2, 0.808, 0.196), 0.026, 0.018, 0.03)]
  add(bars, [...lever(1), ...lever(-1)], gold ? M.gold : M.dark, 'levers')
  // bell (left)
  const bellG = bellGeo(); bellG.translate(0, 0.0, 0); bellG.applyMatrix4(new Matrix4().makeTranslation(0.105, 0.775, 0.232))
  add(bars, [bellG, boxAt(v(0.105, 0.766, 0.232), 0.03, 0.006, 0.014)], M.bellMat, 'bell')
  add(bars, [cyl(v(0.105, 0.7975, 0.232), v(0.105, 0.806, 0.232), 0.003, 0.003, 6), boxAt(v(0.12, 0.783, 0.222), 0.014, 0.008, 0.018)], M.dark, 'bellThumb')
  // front brake (V style) + yoke
  const brake = []
  for (const s of [-1, 1]) {
    brake.push(curveTube([v(s * 0.056, 0.405, 0.322), v(s * 0.05, 0.45, 0.34), v(s * 0.044, 0.5, 0.372)], 0.0052, { seg: 8, steps: 8 }))
    brake.push(cyl(v(s * 0.046, 0.447, 0.355), v(s * 0.0135, 0.447, 0.392), 0.0042, 0.0042, 7)); brake.push(boxAt(v(s * 0.0135, 0.447, 0.395), 0.007, 0.014, 0.034))
    brake.push(ballAt(v(s * 0.056, 0.405, 0.322), 0.0075, 8))
  }
  brake.push(curveTube([v(-0.044, 0.5, 0.372), v(-0.022, 0.535, 0.376), v(0, 0.545, 0.377), v(0.022, 0.535, 0.376), v(0.044, 0.5, 0.372)], 0.0028, { seg: 6, steps: 12 }))
  add(fork, brake, gold ? M.gold : M.dark, 'brake')
  // basket
  let basketGroup = null
  if (o.basket) {
    basketGroup = new THREE.Group(); basketGroup.name = 'basket'
    const bg = basketGeo(0.31, 0.25, 0.17)
    const bm = meshOf(bg, M.wire, 'basketWire'); geoms.push(bg); basketGroup.add(bm)
    basketGroup.position.set(0, 0.572, 0.43); fork.add(basketGroup)
    add(fork, [cyl(v(0.1, 0.572, 0.318), v(0.03, 0.74, 0.255), 0.0042, 0.0042, 6), cyl(v(-0.1, 0.572, 0.318), v(-0.03, 0.74, 0.255), 0.0042, 0.0042, 6), cyl(v(0.06, 0.572, 0.318), hp(0.34).add(v(0.012, 0, 0.02)), 0.0042, 0.0042, 6), cyl(v(-0.06, 0.572, 0.318), hp(0.34).add(v(-0.012, 0, 0.02)), 0.0042, 0.0042, 6)], M.wire, 'basketBrackets')
  }
  // ---- wheels ----
  const wspec = gold ?
    { R, rt: 0.021, rtw: 0.0225, hr: 0.021, hz: 0.0165, spokes: 28, lugs: 0, rimMat: M.rim, hubMat: M.gold, axleMat: M.gold, flangeZ: 0.03, qr: false, na: 140 } :
    { R, rt: 0.026, rtw: 0.0275, hr: 0.010, hz: 0.0125, spokes: 32, lugs: 44, rimMat: M.rim, hubMat: M.chrome, qr: false, spokeReflectors: true }
  const wF = createWheel({ ...wspec, qr: !gold }, M, rnd), wR = createWheel(wspec, M, rnd)
  for (const [w, g, ax] of [[wF, frontG, fAxle], [wR, rearG, rAxle]]) { w.group.rotation.y = Math.PI / 2; g.position.copy(ax); g.add(w.group); geoms.push(...w.geoms) }
  // ---- crank set ----
  const crankMat = gold ? M.gold : M.chrome
  const armR = crankArmGeo(0.13, -1), armL = crankArmGeo(0.13, 1).applyMatrix4(new Matrix4().makeRotationX(Math.PI))
  const spind = cyl(v(-0.06, 0, 0), v(0.06, 0, 0), 0.0085, 0.0085, 10)
  add(crank, [armR, armL, spind], crankMat, 'crankArms')
  // chainring (+ spider) with a rotating valley phase so the chain pins sit in the teeth
  const ringG = new THREE.Group(); crank.add(ringG)
  const ringShape = toothedShape(32, 0.0648, 0.043)
  add(ringG, [extrudeSprocket(ringShape, 0.0035, -0.0395)], gold ? M.gold : M.steel, 'chainring')
  add(ringG, [spiderGeo(0.047, 0.04, 0.0045, -0.0395)], gold ? M.goldDull : M.steel, 'spider')
  const bolts = []; for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.31; bolts.push(cyl(v(-0.0375, Math.sin(a) * 0.036, Math.cos(a) * 0.036), v(-0.0465, Math.sin(a) * 0.036, Math.cos(a) * 0.036), 0.0046, 0.0046, 6)) }
  add(ringG, bolts, M.chrome, 'ringBolts')
  // pedals
  const pg = pedalGeo(rnd, M)
  const pedals = []
  for (const s of [-1, 1]) {
    const pd = new THREE.Group(); pd.name = s < 0 ? 'pedalR' : 'pedalL'
    add(pd, [pg.body], M.plastic, 'pedalBody'); add(pd, [pg.pins], M.steel, 'pedalPins'); add(pd, [pg.spindle], M.steel, 'pedalSpindle')
    add(pd, [boxAt(v(0, 0, 0.0525), 0.05, 0.012, 0.004), boxAt(v(0, 0, -0.0525), 0.05, 0.012, 0.004)], M.reflO, 'pedalRefl')
    pd.position.set(s * 0.115 + (s < 0 ? 0 : 0), 0, s < 0 ? 0.13 : -0.13)
    crank.add(pd); pedals.push(pd)
  }
  crank.position.copy(BB)
  // ---- chain + cog ----
  const c1 = { z: BB.z, y: BB.y }, c2 = { z: rAxle.z, y: rAxle.y }
  const cp = chainPath(c1, 0.0648, c2, 0.0326)
  const pitch0 = 0.0127, NL = 2 * Math.round(cp.P / (2 * pitch0)), pitch = cp.P / NL
  const linkG = chainLinkGeo(pitch); geoms.push(linkG)
  const links = new THREE.InstancedMesh(linkG, M.chain, NL); links.frustumCulled = false; links.castShadow = true; links.name = 'links'
  links.position.x = CHAIN_X; chainG.add(links)
  const cogG = new THREE.Group(); cogG.position.copy(rAxle); chainG.add(cogG)
  add(cogG, [extrudeSprocket(toothedShape(16, 0.0326, 0.0), 0.0035, -0.0395)], gold ? M.gold : M.steel, 'cog')
  // alignment phases
  const step1 = TAU / 32, step2 = TAU / 16
  const off0 = ((cp.Lt % pitch) * -1 + pitch * 4) % pitch // pins on the ring arc start at s = Lt + k*pitch
  const mod = (x, m) => ((x % m) + m) % m
  ringG.rotation.x = mod(-cp.aTopRing, step1) // valley sits at the arc start at crank = 0
  {
    const sc = 2 * cp.Lt + cp.r1 * cp.arcRing
    const first = Math.ceil((sc - off0) / pitch - 1e-6) * pitch + off0
    const ang = cp.aBotRing - (first - sc) / cp.r2
    cogG.rotation.x = mod(-ang, step2)
    cogG.userData.phase = cogG.rotation.x
  }
  // kickstand
  const ks = new THREE.Group(); ks.position.set(0.05, 0.262, -0.318); frame.add(ks)
  add(ks, [cyl(v(0, 0, 0), v(0, -0.27, 0), 0.0058, 0.0058, 8), boxAt(v(0, -0.275, 0), 0.02, 0.008, 0.03)], M.dark, 'kickstand')
  // front cable (verlet) from left lever barrel to brake yoke
  const cableA = v(0.205, 0.806, 0.212), cableB = v(0, 0.552, 0.378)
  const cableLen = cableA.distanceTo(cableB) * 1.09
  const rope = new Rope(9, cableLen / 8, cableA, cableB.clone().sub(cableA), { radius: 0.002, damping: 5, iterations: 14 })
  { const d = cableB.clone().sub(cableA), side = v(0.6, 0, 0.8).normalize(); for (let i = 0; i < rope.n; i++) { const t = i / (rope.n - 1), bulge = Math.sin(t * Math.PI) * 0.045; rope.p[i * 3] = cableA.x + d.x * t + side.x * bulge; rope.p[i * 3 + 1] = cableA.y + d.y * t; rope.p[i * 3 + 2] = cableA.z + d.z * t + side.z * bulge } rope.q.set(rope.p) }
  const cableGeo = new THREE.BufferGeometry(); cableGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 6 * 3 * 4), 3))
  const cableMesh = meshOf(cableGeo, M.cable, 'cable', false); cableMesh.frustumCulled = false; root.add(cableMesh)

  // ---- state application ----
  const _t1 = new Matrix4(), _t2 = new Matrix4(), _t3 = new Matrix4()
  const snapP = dtMid.clone()
  // fracture
  const frac = new THREE.Group(); frac.name = 'fracture'; frac.visible = false
  {
    const mats = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 1, roughness: 0.28, side: THREE.DoubleSide })
    for (const sgn of [1, -1]) {
      const parts = []
      const dir = dtDir.clone().multiplyScalar(sgn)
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * TAU + rnd() * 0.3, rr = r_down * 0.88
        const h = 0.004 + rnd() * 0.02
        const cone = new THREE.ConeGeometry(0.0042 + rnd() * 0.002, h, 5)
        const base = snapP.clone()
        const u = new V3().crossVectors(dir, Y).normalize(), w = new V3().crossVectors(dir, u)
        const p = base.clone().addScaledVector(u, Math.cos(a) * rr).addScaledVector(w, Math.sin(a) * rr)
        parts.push(placeFrom(cone.translate(0, h / 2, 0), p, p.clone().add(dir)))
      }
      const ringg = new THREE.RingGeometry(r_down * 0.82, r_down, 20); const rq = new Quaternion().setFromUnitVectors(v(0, 0, 1), dir)
      parts.push(at(ringg, new Matrix4().compose(snapP, rq, v(1, 1, 1))))
      const mesh = meshOf(merge(parts.map(finish)), mats, 'fracture' + sgn); (sgn > 0 ? frame : frameFront).add(mesh); mesh.visible = false; mesh.userData.frac = true
    }
  }
  const rig = {
    root, groups: { frame, frameFront, frontAsm, fork, bars, crank, seat, chain: chainG, frontWheel: frontG, rearWheel: rearG, basket: basketGroup },
    wheels: { F: wF, R: wR }, geoms, pedals, ks, links, cogG, ringG, cp, NL, pitch, off0, BB, A0, axis, snapP, dtDir,
    rope, cableMesh, cableGeo, cableLocalA: cableA, cableLocalB: cableB,
    anchors: {
      seat: [seat, v(0, 0.026, -0.0)], pedalL: [pedals[1], v(0, 0, 0)], pedalR: [pedals[0], v(0, 0, 0)],
      gripL: [fork, v(0.241, 0.8495, 0.1725)], gripR: [fork, v(-0.241, 0.8495, 0.1725)], basket: [fork, v(0, 0.66, 0.43)], bbCenter: [root, BB.clone()],
      wheelF: [root, v(0, 0, WB / 2)], wheelR: [root, v(0, 0, -WB / 2)],
    },
    steerMatrix(angle, out) { _t1.makeTranslation(A0.x, A0.y, A0.z); _t2.makeRotationAxis(axis, angle); _t3.makeTranslation(-A0.x, -A0.y, -A0.z); return out.copy(_t1).multiply(_t2).multiply(_t3) },
    snapMatrix(s, out) {
      const m = new Matrix4().makeTranslation(snapP.x, snapP.y, snapP.z).multiply(new Matrix4().makeRotationX(0.62 * s)).multiply(new Matrix4().makeRotationZ(0.12 * s)).multiply(new Matrix4().makeTranslation(-snapP.x, -snapP.y, -snapP.z))
      return out.makeTranslation(dtDir.x * 0.045 * s, dtDir.y * 0.045 * s - 0.0 * s, dtDir.z * 0.045 * s).multiply(m)
    },
    wheelFrontRadius: R, wheelRearRadius: R, drive: { fixed: false },
  }
  return rig
}

// ====================================================================== shared pieces for trike / unicycle
function groupsCommon() {
  const root = new THREE.Group(), frame = new THREE.Group(), frontAsm = new THREE.Group(), frameFront = new THREE.Group(), fork = new THREE.Group()
  const rearG = new THREE.Group(), frontG = new THREE.Group(), crank = new THREE.Group(), chainG = new THREE.Group(), seat = new THREE.Group(), bars = new THREE.Group()
  frame.name = 'frame'; frontAsm.name = 'frontAssembly'; frameFront.name = 'frameFront'; fork.name = 'fork'; rearG.name = 'rearWheel'; frontG.name = 'frontWheel'; crank.name = 'crank'; chainG.name = 'chain'; seat.name = 'seat'; bars.name = 'bars'
  frontAsm.matrixAutoUpdate = false; fork.matrixAutoUpdate = false
  return { root, frame, frontAsm, frameFront, fork, rearG, frontG, crank, chainG, seat, bars }
}
function pedalPair(parent, M, rnd, xo, len, scale, geoms) {
  const pg = pedalGeo(rnd, M), pedals = []
  for (const s of [-1, 1]) {
    const pd = new THREE.Group(); pd.name = s < 0 ? 'pedalR' : 'pedalL'
    for (const [g, mat, nm] of [[pg.body, M.plastic, 'pedalBody'], [pg.pins, M.steel, 'pedalPins'], [pg.spindle, M.steel, 'pedalSpindle']]) { const m = meshOf(g, mat, nm); pd.add(m); geoms.push(g) }
    pd.position.set(s * (xo + 0.0085 + 0.05 * scale), 0, s < 0 ? len : -len); pd.scale.setScalar(scale)
    parent.add(pd); pedals.push(pd)
  }
  return pedals
}
function simpleFlatSteer(A0, axis) {
  const t1 = new Matrix4(), t2 = new Matrix4(), t3 = new Matrix4()
  return (angle, out) => { t1.makeTranslation(A0.x, A0.y, A0.z); t2.makeRotationAxis(axis, angle); t3.makeTranslation(-A0.x, -A0.y, -A0.z); return out.copy(t1).multiply(t2).multiply(t3) }
}

// ====================================================================== tricycle (NANO)
function buildTrike(o, M, rnd) {
  const G = groupsCommon(), { root, frame, frontAsm, frameFront, fork, rearG, frontG, crank, chainG, seat, bars } = G
  root.name = 'bike-trike'
  root.add(frame, frontAsm, rearG, chainG)
  frontAsm.add(frameFront, fork); fork.add(frontG, bars, crank); frame.add(seat)
  const geoms = []
  const add = (grp, list, mat, name, shadow = true) => { const g = Array.isArray(list) ? merge(list) : list; geoms.push(g); const m = meshOf(g, mat, name, shadow); grp.add(m); return m }
  const fAxle = v(0, 0.15, 0.265), axis = v(0, 0.978, -0.208).normalize(), A0 = fAxle.clone().add(v(0, -0.208 * 0.02, -0.978 * 0.02))
  const hp = (t) => A0.clone().addScaledVector(axis, t)
  const rAxleY = 0.1, rAxleZ = -0.185, half = 0.17
  const P = M.paint
  // frame
  const headLow = hp(0.2), rearTop = v(0, 0.135, -0.17)
  add(frame, [tube(headLow.clone().add(v(0, 0.0, 0)), rearTop, 0.0145, 0.0135, { seg: 14 }), cyl(v(-half - 0.04, rAxleY, rAxleZ), v(half + 0.04, rAxleY, rAxleZ), 0.0078, 0.0078, 10),
    tube(v(0, 0.162, -0.12), v(half, rAxleY, rAxleZ), 0.0072, 0.0072, { seg: 8 }), tube(v(0, 0.162, -0.12), v(-half, rAxleY, rAxleZ), 0.0072, 0.0072, { seg: 8 }),
    cyl(v(0, 0.178, -0.095), v(0, 0.315, -0.105), 0.0105, 0.0105, 10)], P, 'trikeFrame')
  add(frameFront, [cyl(hp(0.19), hp(0.3), 0.0172, 0.0172, 18), cyl(hp(0.17), hp(0.19), 0.0205, 0.0205, 18), cyl(hp(0.3), hp(0.318), 0.0205, 0.0205, 18)], P, 'headTube')
  // fork
  const crown = hp(0.158)
  const legs = []
  for (const s of [-1, 1]) { legs.push(tube(crown.clone().add(v(s * 0.04, 0, 0)), fAxle.clone().add(v(s * 0.0425, 0, 0)), 0.009, 0.0072, { seg: 10 })); legs.push(rbox(0.005, 0.03, 0.022, 0.0016).translate(s * 0.0455, 0.153, 0.265)) }
  legs.push(cyl(v(-0.04, crown.y, crown.z), v(0.04, crown.y, crown.z), 0.011, 0.011, 12))
  add(fork, legs, P, 'forkLegs')
  const sTop = hp(0.42)
  add(fork, [cyl(hp(0.15), sTop, 0.0095, 0.0095, 12)], M.chrome, 'steerer')
  const BC = sTop.clone().add(v(0, 0.012, 0.016))
  add(bars, [tube(sTop, BC, 0.0105, 0.0105), at(finish(new THREE.CylinderGeometry(0.013, 0.013, 0.04, 14)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(BC.x, BC.y, BC.z))], M.chrome, 'stem')
  const L2R = [[0.14, 0.64, 0.088], [0.125, 0.605, 0.122], [0.06, 0.578, 0.158], [0, 0.572, 0.168], [-0.06, 0.578, 0.158], [-0.125, 0.605, 0.122], [-0.14, 0.64, 0.088]].map(([x, y, z]) => v(x, y, z))
  add(bars, [curveTube(L2R, 0.0085, { seg: 10, steps: 30 })], M.chrome, 'handlebar')
  const gdir = v(0.2, 0.5, -0.45).normalize()
  const gripEnds = []
  const grips = []
  for (const s of [1, -1]) { const g0 = v(s * 0.123, 0.603, 0.124); grips.push(placeFrom(gripGeo(0.075, 0.0125, 4), g0, g0.clone().add(v(s * gdir.x, gdir.y, gdir.z)))); gripEnds.push(g0.clone().addScaledVector(v(s * gdir.x, gdir.y, gdir.z), 0.078)) }
  add(bars, grips, M.grip, 'grips')
  // bell-like cap at bar centre + front basket-less
  add(bars, [ballAt(v(0, 0.575, 0.168), 0.0125, 10)], M.plastic, 'barCap')
  // wheels
  const wF = createWheel({ R: 0.15, rt: 0.02, rtw: 0.021, hr: 0.0075, hz: 0.0105, spokes: 20, lugs: 28, flangeZ: 0.02, flangeR: 0.017, axleLen: 0.1, hubMat: M.chrome }, M, rnd)
  const wR = createWheel({ R: 0.1, rt: 0.017, rtw: 0.0175, hr: 0.006, hz: 0.0085, spokes: 16, lugs: 22, flangeZ: 0.016, flangeR: 0.013, axleLen: 0.06, hubMat: M.chrome, na: 80 }, M, rnd)
  const wR2 = createWheel({ R: 0.1, rt: 0.017, rtw: 0.0175, hr: 0.006, hz: 0.0085, spokes: 16, lugs: 22, flangeZ: 0.016, flangeR: 0.013, axleLen: 0.06, hubMat: M.chrome, na: 80 }, M, rnd)
  wF.group.rotation.y = Math.PI / 2; frontG.position.copy(fAxle); frontG.add(wF.group)
  for (const [w, x] of [[wR, -half], [wR2, half]]) { w.group.rotation.y = Math.PI / 2; w.group.position.set(x, rAxleY, rAxleZ); rearG.add(w.group) }
  geoms.push(...wF.geoms, ...wR.geoms, ...wR2.geoms)
  // saddle + bucket
  const sg = saddleGeo(0.15, 0.056, 0.016, 0.036, rnd, 0.35)
  add(seat, [sg], M.saddle, 'saddle'); seat.position.set(0, 0.332, -0.105)
  const bucket = []
  const bw = 0.2, bh = 0.12, bd = 0.15, bt = 0.005, by = 0.125, bz = -0.315
  bucket.push(boxAt(v(0, by, bz), bw, bt, bd)); bucket.push(boxAt(v(0, by + bh / 2, bz - bd / 2), bw, bh, bt)); bucket.push(boxAt(v(0, by + bh / 2, bz + bd / 2), bw, bh * 0.8, bt))
  for (const s of [-1, 1]) bucket.push(boxAt(v(s * bw / 2, by + bh / 2, bz), bt, bh, bd))
  add(frame, bucket, M.plastic, 'bucket')
  add(frame, [cyl(v(0, 0.16, -0.17), v(0, 0.14, -0.26), 0.007, 0.007, 8), cyl(v(0.08, 0.125, -0.24), v(0.08, 0.125, -0.32), 0.006, 0.006, 6), cyl(v(-0.08, 0.125, -0.24), v(-0.08, 0.125, -0.32), 0.006, 0.006, 6)], P, 'bucketStays')
  // cranks on the front hub
  const armR = crankArmGeo(0.075, -1, 0.061), armL = crankArmGeo(0.075, 1, 0.061).applyMatrix4(new Matrix4().makeRotationX(Math.PI))
  add(crank, [armR, armL], M.chrome, 'crankArms'); crank.position.set(0, 0, 0)
  crank.position.copy(fAxle)
  const pedals = pedalPair(crank, M, rnd, 0.061, 0.075, 0.72, geoms)
  // kick plate + tassels
  const tassels = []
  const tcols = [0xffd45e, 0xff9fb8, 0x9fd6ff, 0xfff2cf]
  const pend = new V3()
  for (let si = 0; si < 2; si++) for (let k = 0; k < 3; k++) {
    const s = si ? -1 : 1
    const rope = new Rope(7, 0.026, gripEnds[si], v(s * 0.3 + (k - 1) * 0.35, -1, 0.1 * (k - 1)), { radius: 0.002, damping: 2.2, iterations: 6 })
    const mat = new THREE.MeshStandardMaterial({ color: tcols[(si * 3 + k) % 4], side: THREE.DoubleSide, roughness: 0.6 })
    const rib = createRibbonMesh2(rope, 0.016, 0.01, mat); root.add(rib)
    tassels.push({ rope, rib, grip: gripEnds[si], pin: new V3() })
  }
  const rig = {
    root, groups: { frame, frameFront, frontAsm, fork, bars, crank, seat, chain: chainG, frontWheel: frontG, rearWheel: rearG, basket: null },
    wheels: { F: wF, R: wR, R2: wR2 }, geoms, pedals, ks: null, links: null, cogG: null, ringG: null, cp: null,
    BB: fAxle.clone(), A0, axis, snapP: v(0, 0.2, 0), dtDir: v(0, 0, 1), tassels, trike: true, wb: 0.45,
    anchors: { seat: [seat, v(0, 0.022, 0)], pedalL: [pedals[1], v(0, 0, 0)], pedalR: [pedals[0], v(0, 0, 0)], gripL: [fork, gripEnds[0].clone().add(v(0, -0.02, 0.01))], gripR: [fork, gripEnds[1].clone().add(v(0, -0.02, 0.01))], basket: [root, v(0, 0.2, -0.315)], bbCenter: [fork, fAxle.clone()], wheelF: [root, v(0, 0, 0.265)], wheelR: [root, v(0, 0, -0.185)] },
    steerMatrix: simpleFlatSteer(A0, axis), snapMatrix(s, out) { return out.identity() }, drive: { fixed: true, crankOffset: 0 },
    wheelFrontRadius: 0.15, wheelRearRadius: 0.1,
    update(dt, g) { for (const t of tassels) { pend.copy(t.grip).applyMatrix4(fork.matrix); t.rope.pin(0, pend); t.rope.gravity.copy(g); t.rope.advance(dt); t.rib.userData.update() } },
  }
  for (const t of tassels) { t.pin = new V3().copy(t.grip); t.rope.pin(0, t.pin) }
  return rig
}
function createRibbonMesh2(rope, width, tip, mat) {
  const n = rope.n, g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 6), 3))
  const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  g.setIndex(idx)
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.castShadow = true
  const a = new V3(), b = new V3(), t = new V3(), sd = new V3(), X = new V3(1, 0, 0)
  m.userData.update = () => {
    const Pp = g.attributes.position.array, Nn = g.attributes.normal.array
    for (let i = 0; i < n; i++) {
      rope.get(Math.max(0, i - 1), a); rope.get(Math.min(n - 1, i + 1), b); t.copy(b).sub(a).normalize()
      sd.crossVectors(t, X); if (sd.lengthSq() < 1e-4) sd.set(0, 0, 1); sd.normalize()
      const w = lerp(width, tip, i / (n - 1)) * 0.5
      rope.get(i, a)
      Pp[i * 6] = a.x - sd.x * w; Pp[i * 6 + 1] = a.y - sd.y * w; Pp[i * 6 + 2] = a.z - sd.z * w; Pp[i * 6 + 3] = a.x + sd.x * w; Pp[i * 6 + 4] = a.y + sd.y * w; Pp[i * 6 + 5] = a.z + sd.z * w
      const nx = t.y * sd.z - t.z * sd.y, ny = t.z * sd.x - t.x * sd.z, nz = t.x * sd.y - t.y * sd.x
      Nn[i * 6] = Nn[i * 6 + 3] = nx; Nn[i * 6 + 1] = Nn[i * 6 + 4] = ny; Nn[i * 6 + 2] = Nn[i * 6 + 5] = nz
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true
  }
  m.userData.update()
  return m
}

// ====================================================================== unicycle
function buildUnicycle(o, M, rnd) {
  const G = groupsCommon(), { root, frame, frontAsm, frameFront, fork, rearG, frontG, crank, chainG, seat, bars } = G
  root.name = 'bike-unicycle'
  root.add(frame, frontAsm, rearG, crank, chainG); frontAsm.add(frameFront, fork); fork.add(frontG, bars); frame.add(seat)
  const geoms = []
  const add = (grp, list, mat, name, shadow = true) => { const g = Array.isArray(list) ? merge(list) : list; geoms.push(g); const m = meshOf(g, mat, name, shadow); grp.add(m); return m }
  const hub = v(0, 0.25, 0), P = M.paint, gold = o.paint === 'gold'
  const crownY = 0.545
  const legs = []
  for (const s of [-1, 1]) { legs.push(tube(v(s * 0.05, crownY, 0), v(s * 0.056, 0.255, 0), 0.0125, 0.0095, { seg: 12 })); legs.push(at(finish(new THREE.CylinderGeometry(0.014, 0.014, 0.018, 14)), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * 0.058, 0.25, 0))) }
  legs.push(cyl(v(-0.056, crownY, 0), v(0.056, crownY, 0), 0.0155, 0.0155, 14))
  add(frame, legs, P, 'forkLegs')
  add(frame, [cyl(v(0, crownY, 0), v(0, 0.6, -0.002), 0.0135, 0.0135, 14)], gold ? M.gold : M.chrome, 'seatPost')
  add(frame, [cyl(v(0, 0.532, 0), v(0, 0.562, 0), 0.02, 0.02, 14)], M.dark, 'seatClamp')
  const sg = saddleGeo(gold ? 0.245 : 0.225, gold ? 0.062 : 0.07, 0.017, 0.024, rnd)
  add(seat, [sg], gold ? new THREE.MeshPhysicalMaterial({ color: 0x0c0c0e, roughness: 0.38, clearcoat: 0.7 }) : M.saddle, 'saddle')
  add(seat, [curveTube([v(0.012, -0.016, 0.1), v(0.03, -0.024, 0.04), v(0.034, -0.026, -0.04), v(0.03, -0.02, -0.09), v(0.012, -0.016, -0.105)], 0.0026, { seg: 6, steps: 12 }), curveTube([v(-0.012, -0.016, 0.1), v(-0.03, -0.024, 0.04), v(-0.034, -0.026, -0.04), v(-0.03, -0.02, -0.09), v(-0.012, -0.016, -0.105)], 0.0026, { seg: 6, steps: 12 })], M.chrome, 'saddleRails')
  seat.position.set(0, 0.634, -0.005)
  // grab handle at the saddle nose
  add(seat, [curveTube([v(0.01, 0.0, 0.11), v(0.0, 0.03, 0.14), v(-0.01, 0.0, 0.11)], 0.004, { seg: 6, steps: 8 })], M.grip, 'grabHandle')
  const wspec = gold ? { R: 0.25, rt: 0.021, rtw: 0.0225, hr: 0.021, hz: 0.0165, spokes: 36, lugs: 0, rimMat: M.rim, hubMat: M.gold, axleMat: M.gold, flangeZ: 0.03, na: 140, axleLen: 0.14 } : { R: 0.25, rt: 0.028, rtw: 0.03, hr: 0.01, hz: 0.0125, spokes: 36, lugs: 44, rimMat: M.rim, hubMat: M.chrome, axleLen: 0.14 }
  const wF = createWheel(wspec, M, rnd)
  wF.group.rotation.y = Math.PI / 2; frontG.position.copy(hub); frontG.add(wF.group); geoms.push(...wF.geoms)
  const armR = crankArmGeo(0.115, -1, 0.07), armL = crankArmGeo(0.115, 1, 0.07).applyMatrix4(new Matrix4().makeRotationX(Math.PI))
  add(crank, [armR, armL], gold ? M.gold : M.chrome, 'crankArms'); crank.position.copy(hub)
  const pedals = pedalPair(crank, M, rnd, 0.07, 0.115, 1, geoms)
  const rig = {
    root, groups: { frame, frameFront, frontAsm, fork, bars, crank, seat, chain: chainG, frontWheel: frontG, rearWheel: rearG, basket: null },
    wheels: { F: wF, R: null }, geoms, pedals, ks: null, links: null, cogG: null, ringG: null, cp: null,
    BB: hub.clone(), A0: hub.clone(), axis: v(0, 1, 0), snapP: v(0, 0.4, 0), dtDir: v(0, 1, 0), unicycle: true, wb: 0,
    anchors: { seat: [seat, v(0, 0.026, 0)], pedalL: [pedals[1], v(0, 0, 0)], pedalR: [pedals[0], v(0, 0, 0)], gripL: [seat, v(0.01, 0.03, 0.14)], gripR: [seat, v(-0.01, 0.03, 0.14)], basket: [root, v(0, 0.7, 0)], bbCenter: [root, hub.clone()], wheelF: [root, v(0, 0, 0)], wheelR: [root, v(0, 0, 0)] },
    steerMatrix(a, out) { return out.identity() }, snapMatrix(s, out) { return out.identity() }, drive: { fixed: true }, wheelFrontRadius: 0.25, wheelRearRadius: 0.25,
  }
  return rig
}

// ====================================================================== flat "crude SVG" drawing
function createFlatDrawing(seed) {
  const rnd = mulberry32(seed * 977 + 5)
  const g = new THREE.Group(); g.name = 'flatDrawing'
  const ink = new THREE.MeshBasicMaterial({ color: 0x15110d, side: THREE.DoubleSide, transparent: true, depthWrite: false })
  const fillT = new THREE.MeshBasicMaterial({ color: 0x4aa8a0, side: THREE.DoubleSide, transparent: true, depthWrite: false })
  const fillW = new THREE.MeshBasicMaterial({ color: 0xd9d4c4, side: THREE.DoubleSide, transparent: true, depthWrite: false })
  const items = []
  const circle = (cz, cy, r, n, wob) => { const pts = []; const ph = rnd() * 6; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; const rr = r * (1 + wob * Math.sin(a * 2 + ph) + wob * 0.6 * Math.sin(a * 3 + ph * 2)); pts.push([cz + Math.cos(a) * rr, cy + Math.sin(a) * rr * (1 - wob)]) } return pts }
  const addLine = (pts, closed, w = 0.0125) => { const phs = pts.map(() => rnd() * 6.28); items.push({ pts, closed, w, phs, kind: 'line' }) }
  const addFill = (pts, mat) => { items.push({ pts, kind: 'fill', mat, phs: pts.map(() => rnd() * 6.28) }) }
  const wr = circle(-0.425, 0.25, 0.235, 44, 0.05), wf = circle(0.43, 0.25, 0.25, 44, 0.07)
  addFill(wr, fillW); addFill(wf, fillW)
  addLine(wr, true); addLine(wf, true)
  const tri = [[-0.22, 0.56], [0.02, 0.2], [0.37, 0.58]]
  addFill(tri, fillT); addLine(tri, true, 0.016)
  addLine([[-0.425, 0.25], [0.02, 0.2]], false); addLine([[-0.425, 0.25], [-0.22, 0.56]], false); addLine([[0.43, 0.25], [0.37, 0.58]], false)
  addLine([[0.37, 0.58], [0.33, 0.7], [0.42, 0.72], [0.5, 0.7]], false, 0.011) // bars
  addLine([[-0.3, 0.6], [-0.2, 0.62], [-0.12, 0.59], [-0.2, 0.575], [-0.3, 0.6]], false, 0.012) // seat scribble
  addLine(circle(0.26, 0.4, 0.045, 14, 0.12), true, 0.009); addLine(circle(-0.08, 0.11, 0.04, 14, 0.12), true, 0.009) // floating pedals
  const meshes = []
  for (const it of items) {
    const n = it.pts.length
    const geo = new THREE.BufferGeometry()
    if (it.kind === 'line') {
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3))
      const idx = []; const segs = it.closed ? n : n - 1
      for (let i = 0; i < segs; i++) { const a = i * 2, b = ((i + 1) % n) * 2; idx.push(a, b, a + 1, a + 1, b, b + 1) }
      geo.setIndex(idx)
    } else {
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3))
      const idx = []; for (let i = 0; i < n; i++) idx.push(n, i, (i + 1) % n); geo.setIndex(idx)
    }
    const m = new THREE.Mesh(geo, it.kind === 'line' ? ink : it.mat); m.frustumCulled = false; m.renderOrder = it.kind === 'line' ? 2 : 1
    g.add(m); meshes.push(m); it.mesh = m
  }
  const tmp = []
  function update(time, amount) {
    const amp = 0.006 * amount
    for (const it of items) {
      const n = it.pts.length, P = it.mesh.geometry.attributes.position.array
      const wp = it.pts.map((p, i) => [p[0] + Math.sin(time * 3.1 + it.phs[i]) * amp, p[1] + Math.cos(time * 2.7 + it.phs[i] * 1.3) * amp])
      if (it.kind === 'line') {
        for (let i = 0; i < n; i++) {
          const a = wp[(i + n - 1) % n], b = wp[(i + 1) % n], c = wp[i]
          const pa = it.closed || i > 0 ? a : c, pb = it.closed || i < n - 1 ? b : c
          let tx = pb[0] - pa[0], ty = pb[1] - pa[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l
          const w = it.w * 0.5
          // plane x = 0.003: (x, y, z) with drawing coords (z, y)
          P[i * 6] = 0.003; P[i * 6 + 1] = c[1] + tx * w; P[i * 6 + 2] = c[0] - ty * w
          P[i * 6 + 3] = 0.003; P[i * 6 + 4] = c[1] - tx * w; P[i * 6 + 5] = c[0] + ty * w
        }
      } else {
        let cx = 0, cy = 0
        for (let i = 0; i < n; i++) { P[i * 3] = 0.002; P[i * 3 + 1] = wp[i][1]; P[i * 3 + 2] = wp[i][0]; cx += wp[i][0]; cy += wp[i][1] }
        P[n * 3] = 0.002; P[n * 3 + 1] = cy / n; P[n * 3 + 2] = cx / n
      }
      it.mesh.geometry.attributes.position.needsUpdate = true
    }
  }
  update(0, 1)
  return { group: g, update, materials: [ink, fillT, fillW], dispose() { meshes.forEach((m) => m.geometry.dispose()); ink.dispose(); fillT.dispose(); fillW.dispose() } }
}

// ====================================================================== public API
export function createBike(options = {}) {
  const kind = options.kind || 'kid'
  const seed = options.seed ?? 1
  const rnd = mulberry32(seed * 2654435761 + 11)
  const M = makeMaterials(kind, rnd, options.paint || 'kid')
  const rig = kind === 'trike' ? buildTrike(options, M, rnd) : kind === 'unicycle' ? buildUnicycle(options, M, rnd) : buildBicycle(kind === 'gold' ? 'gold' : 'kid', options, M, rnd)
  const root = rig.root, G = rig.groups
  // wrap 3D parts into `shell` so the flat drawing can swap in
  const shell = new THREE.Group(); shell.name = 'shell3d'
  while (root.children.length) shell.add(root.children[0])
  root.add(shell)
  const flat = createFlatDrawing(seed); root.add(flat.group); flat.group.visible = false
  const st = { crank: 0, steer: 0, wheelF: 0, wheelR: 0, wheelRoundness: 1, chainLinks: 1, pedalAttach: 1, snap: 0, flat: 0, kickstand: 0, time: 0 }
  const tmpM = new Matrix4(), mHide = new Matrix4().makeScale(0, 0, 0), qx = new Quaternion(), pv = new V3(), sv = new V3(), ax = v(1, 0, 0)
  const wheelsAll = [rig.wheels.F, rig.wheels.R, rig.wheels.R2].filter(Boolean)
  const isBicycle = !!rig.links
  const bbPos = rig.BB.clone()
  let flatDirty = true
  rig.fixedCrank = rig.trike || rig.unicycle
  let chainDirtyKey = ''
  const fracMeshes = []; shell.traverse((o) => { if (o.userData.frac) fracMeshes.push(o) })
  const origParent = new Map(); for (const o of [G.frame, G.frontAsm, G.fork, G.frontWheel, G.rearWheel, G.crank, G.chain, G.bars, G.frameFront]) origParent.set(o, o.parent)
  function applyChain() {
    const key = st.crank.toFixed(5) + '|' + st.chainLinks.toFixed(4)
    if (key === chainDirtyKey) return
    chainDirtyKey = key
    const { cp, NL, pitch, off0 } = rig
    const n = Math.min(NL, Math.floor(st.chainLinks * NL + 1e-6))
    const sm = smooth((st.chainLinks - 0.96) / 0.04)
    const off = off0 + st.crank * cp.r1 * sm
    for (let i = 0; i < NL; i++) {
      if (i >= n) { rig.links.setMatrixAt(i, mHide); continue }
      const s0 = i * pitch + off
      const p0 = cp.at(s0), p1 = cp.at(s0 + pitch)
      const ang = Math.atan2(p1.y - p0.y, p1.z - p0.z)
      qx.setFromAxisAngle(ax, ang)
      pv.set(0, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2)
      sv.set(i & 1 ? 0.78 : 1, 1, 1)
      tmpM.compose(pv, qx, sv); rig.links.setMatrixAt(i, tmpM)
    }
    rig.links.instanceMatrix.needsUpdate = true
    rig.cogG.rotation.x = rig.cogG.userData.phase + st.crank * (cp.r1 / cp.r2) * sm
  }
  function apply() {
    for (const w of wheelsAll) w.setRoundness(st.wheelRoundness)
    rig.wheels.F.setSpin(st.wheelF)
    if (rig.wheels.R) rig.wheels.R.setSpin(st.wheelR); if (rig.wheels.R2) rig.wheels.R2.setSpin(st.wheelR)
    rig.steerMatrix(st.steer, G.fork.matrix); G.fork.matrixWorldNeedsUpdate = true
    rig.snapMatrix(st.snap, G.frontAsm.matrix); G.frontAsm.matrixWorldNeedsUpdate = true
    const ca = rig.fixedCrank ? st.wheelF : st.crank
    const a = smooth(st.pedalAttach), fl = 1 - a
    G.crank.position.copy(bbPos)
    if (isBicycle) {
      G.crank.position.x += -0.46 * fl; G.crank.position.y += (0.2 + Math.sin(st.time * 1.7) * 0.03) * fl; G.crank.position.z += 0.16 * fl
      G.crank.rotation.set(ca + 0.5 * fl, 0.35 * fl, 0.9 * fl + Math.sin(st.time * 1.3) * 0.18 * fl)
    } else G.crank.rotation.set(ca, 0, 0)
    for (const p of rig.pedals) p.rotation.set(-G.crank.rotation.x, 0, 0)
    if (isBicycle) {
      // pedals counter-rotate in the crank's own frame only when attached; when floating they just dangle with the arms
      for (const p of rig.pedals) p.rotation.set(-ca * a, 0, 0)
      applyChain()
      rig.ks.rotation.x = lerp(-1.47, 0.35, st.kickstand)
      for (const f of fracMeshes) f.visible = st.snap > 0.02
    }
    // flat <-> 3D
    const f = st.flat
    shell.visible = f < 0.995
    shell.scale.set(lerp(1, 0.012, smooth(f)), 1, 1)
    flat.group.visible = f > 0.001
    if (f > 0.001) { flat.update(st.time, f); const op = clamp01(f * 1.6); flat.materials.forEach((m) => (m.opacity = op)) }
  }
  const api = {
    kind, object: root, userData: {}, state: st,
    set(o) { for (const k in o) if (k in st) st[k] = o[k]; apply(); return api },
    anchors(out = {}) {
      root.updateWorldMatrix(true, true)
      for (const k in rig.anchors) { const [obj, lp] = rig.anchors[k]; (out[k] ||= new V3()).copy(lp).applyMatrix4(obj.matrixWorld) }
      return out
    },
    parts() {
      return { frame: G.frame, frameFront: G.frameFront, front: G.frontAsm, frontWheel: G.frontWheel, rearWheel: G.rearWheel, fork: G.fork, bars: G.bars, crank: G.crank, seat: G.seat, chain: G.chain, basket: G.basket, root: shell }
    },
    // detach the four rigid chunks into `scene`; returns holders whose origin = bike origin at this instant (use with sim.toRigid)
    detach(scene) {
      root.updateWorldMatrix(true, true)
      const mk = (name) => { const h = new THREE.Group(); h.name = 'bike-' + name; root.matrixWorld.decompose(h.position, h.quaternion, h.scale); h.scale.set(1, 1, 1); scene.add(h); h.updateMatrixWorld(true); return h }
      const rear = mk('rear'), front = mk('front'), wheelF = mk('wheelF'), wheelR = mk('wheelR')
      wheelF.attach(G.frontWheel)
      if (rig.trike) { wheelR.attach(G.rearWheel) } else wheelR.attach(G.rearWheel)
      front.attach(G.frontAsm)
      rear.attach(G.frame); if (G.crank.parent) rear.attach(G.crank); rear.attach(G.chain)
      if (rig.cableMesh) { rear.attach(rig.cableMesh); rig.cableMesh.visible = false }
      api._holders = { rear, front, wheelF, wheelR }
      return api._holders
    },
    reattach() {
      const h = api._holders; if (!h) return
      for (const [o, p] of origParent) p.add(o)
      if (rig.cableMesh) { shell.add(rig.cableMesh); rig.cableMesh.visible = true }
      for (const k in h) h[k].parent && h[k].parent.remove(h[k])
      api._holders = null
    },
    update(dt) {
      st.time += dt
      root.updateWorldMatrix(true, false)
      // gravity expressed in bike-local space (so cables and tassels hang correctly while the bike leans)
      _g.set(0, -9.81, 0).applyQuaternion(_qi.setFromRotationMatrix(root.matrixWorld).invert())
      if (rig.rope) {
        // pseudo-force from the bike's own acceleration
        root.getWorldPosition(_wp)
        if (api._lastPos) { _vel.copy(_wp).sub(api._lastPos).multiplyScalar(1 / Math.max(dt, 1e-4)); if (api._lastVel) { _acc.copy(_vel).sub(api._lastVel).multiplyScalar(1 / Math.max(dt, 1e-4)).clampLength(0, 25); _acc.applyQuaternion(_qi); _g.sub(_acc) } api._lastVel = (api._lastVel || new V3()).copy(_vel) }
        api._lastPos = (api._lastPos || new V3()).copy(_wp)
        const fm = G.fork.matrix
        _pa.copy(rig.cableLocalA).applyMatrix4(G.frontAsm.matrix).applyMatrix4(fm); _pb.copy(rig.cableLocalB).applyMatrix4(G.frontAsm.matrix).applyMatrix4(fm)
        rig.rope.pin(0, _pa); rig.rope.pin(rig.rope.n - 1, _pb)
        rig.rope.gravity.copy(_g); rig.rope.advance(dt)
        const pts = []; for (let i = 0; i < rig.rope.n; i++) pts.push(rig.rope.get(i))
        const ng = curveTube(pts, 0.0022, { seg: 6, steps: 20 })
        rig.cableMesh.geometry.dispose(); rig.cableMesh.geometry = ng
        if (rig.cableMesh.parent !== shell && rig.cableMesh.parent !== null && api._holders) { /* detached: keep as is */ }
      }
      if (rig.update) rig.update(dt, _g)
      if (st.flat > 0.001) flat.update(st.time, st.flat)
      if (st.pedalAttach < 0.999) apply()
    },
    triangles: 0,
    dispose() {
      root.parent && root.parent.remove(root)
      rig.geoms.forEach((g) => g.dispose && g.dispose())
      shell.traverse((o) => { if (o.geometry) o.geometry.dispose() })
      Object.values(M).forEach((m) => { if (m && m.dispose && !Array.isArray(m)) m.dispose() })
      M._tex.forEach((t) => t.dispose())
      flat.dispose()
    },
  }
  api.rig = rig
  if (rig.rope) { rig.rope.advance(0.9); const pts = []; for (let i = 0; i < rig.rope.n; i++) pts.push(rig.rope.get(i)); rig.cableMesh.geometry.dispose(); rig.cableMesh.geometry = curveTube(pts, 0.0022, { seg: 6, steps: 20 }) }
  if (rig.tassels) for (const t of rig.tassels) t.rope.advance(0.5)
  apply()
  api.triangles = countTris(root)
  return api
}
const _g = new V3(), _qi = new Quaternion(), _wp = new V3(), _vel = new V3(), _acc = new V3(), _pa = new V3(), _pb = new V3()
