// Verlet ropes / chains / strands / cloth. Deterministic: fixed sub-step 1/240, explicit dt.
// Rope: points p[i], optional pins, sphere colliders, ground function. Cloth: grid with structural + shear constraints.
import * as THREE from 'three'
import { mulberry32 } from './prng.js'
const { Vector3 } = THREE
export const VERLET_DT = 1 / 240

export class VerletBody {
  constructor() {
    this.n = 0
    this.gravity = new Vector3(0, -9.81, 0)
    this.wind = new Vector3()
    this.damping = 0.6 // per second velocity loss
    this.iterations = 6
    this.ground = null // (x,z) -> {y}
    this.groundOffset = 0.01
    this.spheres = [] // {c:Vector3,r}
    this.acc = 0
    this.time = 0
    this.groundFriction = 0.6
  }
  _alloc(n) {
    this.n = n; this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.invM = new Float32Array(n).fill(1)
    this.cons = [] // [i,j,rest,stiffness]
    this.pinned = new Map() // index -> Vector3 (target position, updated by user)
    this.radius = 0.01
  }
  pin(i, target) { this.pinned.set(i, target); this.invM[i] = 0; this.p[i * 3] = target.x; this.p[i * 3 + 1] = target.y; this.p[i * 3 + 2] = target.z; this.q.copyWithin(i * 3, i * 3, i * 3 + 3); this.q[i * 3] = target.x; this.q[i * 3 + 1] = target.y; this.q[i * 3 + 2] = target.z }
  unpin(i) { this.pinned.delete(i); this.invM[i] = 1 }
  addSphere(c, r) { const s = { c, r }; this.spheres.push(s); return s }
  advance(frameDt) { this.acc += frameDt; let n = 0; while (this.acc >= VERLET_DT - 1e-9) { this.step(VERLET_DT); this.acc -= VERLET_DT; n++ } return n }
  step(dt = VERLET_DT) {
    const { p, q, n, invM } = this
    this.time += dt
    const dmp = Math.max(0, 1 - this.damping * dt)
    const gx = this.gravity.x * dt * dt, gy = this.gravity.y * dt * dt, gz = this.gravity.z * dt * dt
    const wx = this.wind.x * dt * dt, wy = this.wind.y * dt * dt, wz = this.wind.z * dt * dt
    for (let i = 0; i < n; i++) {
      const k = i * 3
      if (invM[i] === 0) { const t = this.pinned.get(i); if (t) { q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2]; p[k] = t.x; p[k + 1] = t.y; p[k + 2] = t.z } continue }
      const vx = (p[k] - q[k]) * dmp, vy = (p[k + 1] - q[k + 1]) * dmp, vz = (p[k + 2] - q[k + 2]) * dmp
      q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2]
      // wind with a little per-point flutter so cloth/strands don't move as a plank
      const fl = 0.6 + 0.4 * Math.sin(this.time * 9 + i * 1.7)
      p[k] += vx + gx + wx * fl; p[k + 1] += vy + gy + wy * fl; p[k + 2] += vz + gz + wz * fl
    }
    for (let it = 0; it < this.iterations; it++) {
      for (const c of this.cons) {
        const i = c[0] * 3, j = c[1] * 3
        const dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2]
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9
        const wi = invM[c[0]], wj = invM[c[1]], ws = wi + wj
        if (ws === 0) continue
        const f = ((d - c[2]) / d) * c[3] / ws
        p[i] += dx * f * wi; p[i + 1] += dy * f * wi; p[i + 2] += dz * f * wi
        p[j] -= dx * f * wj; p[j + 1] -= dy * f * wj; p[j + 2] -= dz * f * wj
      }
      this._collide()
    }
  }
  _collide() {
    const { p, n, invM } = this
    const r0 = this.radius + this.groundOffset
    for (let i = 0; i < n; i++) {
      if (invM[i] === 0) continue
      const k = i * 3
      if (this.ground) {
        const g = this.ground(p[k], p[k + 2])
        const y = g.y + r0
        if (p[k + 1] < y) {
          p[k + 1] = y
          // ground friction on the verlet velocity
          p[k] += (this.q[k] - p[k]) * this.groundFriction * 0.5; p[k + 2] += (this.q[k + 2] - p[k + 2]) * this.groundFriction * 0.5
        }
      }
      for (const s of this.spheres) {
        const dx = p[k] - s.c.x, dy = p[k + 1] - s.c.y, dz = p[k + 2] - s.c.z
        const rr = s.r + this.radius
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 < rr * rr) { const d = Math.sqrt(d2) || 1e-9, f = rr / d; p[k] = s.c.x + dx * f; p[k + 1] = s.c.y + dy * f; p[k + 2] = s.c.z + dz * f }
      }
    }
  }
  dispose() { this.cons.length = 0; this.pinned.clear(); this.spheres.length = 0 }
  get(i, out = new Vector3()) { return out.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]) }
  // impulse (velocity kick) to point i
  kick(i, v) { const k = i * 3; this.q[k] -= v.x * VERLET_DT; this.q[k + 1] -= v.y * VERLET_DT; this.q[k + 2] -= v.z * VERLET_DT }
}

export class Rope extends VerletBody {
  // n points, segLen between them, laid out from `start` along `dir`
  constructor(n, segLen, start = new Vector3(), dir = new Vector3(0, -1, 0), o = {}) {
    super()
    this._alloc(n)
    this.segLen = segLen
    this.radius = o.radius ?? 0.01
    this.damping = o.damping ?? 0.8
    this.iterations = o.iterations ?? 10
    const d = dir.clone().normalize()
    for (let i = 0; i < n; i++) { const k = i * 3; this.p[k] = start.x + d.x * segLen * i; this.p[k + 1] = start.y + d.y * segLen * i; this.p[k + 2] = start.z + d.z * segLen * i }
    this.q.set(this.p)
    for (let i = 0; i < n - 1; i++) this.cons.push([i, i + 1, segLen, 1])
    if (o.bend) for (let i = 0; i < n - 2; i++) this.cons.push([i, i + 2, segLen * 2 * (o.bendRest ?? 0.98), o.bend])
  }
}

export class Cloth extends VerletBody {
  // w x h grid, spacing s; origin = corner point, u = direction of the width axis, v = direction of the height axis
  constructor(w, h, s, origin = new Vector3(), u = new Vector3(1, 0, 0), v = new Vector3(0, -1, 0), o = {}) {
    super()
    this.w = w; this.h = h; this.s = s
    this._alloc(w * h)
    this.radius = o.radius ?? 0.01
    this.damping = o.damping ?? 0.5
    this.iterations = o.iterations ?? 8
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 3
      this.p[k] = origin.x + u.x * s * x + v.x * s * y; this.p[k + 1] = origin.y + u.y * s * x + v.y * s * y; this.p[k + 2] = origin.z + u.z * s * x + v.z * s * y
    }
    this.q.set(this.p)
    const id = (x, y) => y * w + x
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x + 1 < w) this.cons.push([id(x, y), id(x + 1, y), s, 1])
      if (y + 1 < h) this.cons.push([id(x, y), id(x, y + 1), s, 1])
      if (x + 1 < w && y + 1 < h) { this.cons.push([id(x, y), id(x + 1, y + 1), s * Math.SQRT2, 0.6]); this.cons.push([id(x + 1, y), id(x, y + 1), s * Math.SQRT2, 0.6]) }
    }
    this.geometry = null
  }
  index(x, y) { return y * this.w + x }
  // double-sided mesh that tracks the cloth
  createMesh(material) {
    const { w, h } = this
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(w * h * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(w * h * 3), 3))
    const uv = new Float32Array(w * h * 2)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { uv[(y * w + x) * 2] = x / (w - 1); uv[(y * w + x) * 2 + 1] = 1 - y / (h - 1) }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    const idx = []
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const a = y * w + x, b = a + 1, c = a + w, d = c + 1; idx.push(a, c, b, b, c, d) }
    g.setIndex(idx)
    const m = new THREE.Mesh(g, material || new THREE.MeshStandardMaterial({ color: 0xc0392b, side: THREE.DoubleSide, roughness: 0.8 }))
    m.frustumCulled = false
    this.mesh = m
    this.updateMesh()
    return m
  }
  updateMesh() {
    const g = this.mesh.geometry
    g.attributes.position.array.set(this.p)
    g.attributes.position.needsUpdate = true
    g.computeVertexNormals()
  }
  dispose() { this.mesh?.geometry.dispose() }
}

// ---- renderers for ropes ----
// Chain of links (instanced) following a Rope: alternating links twist 90 degrees. Good for the gold chain whip.
export function createChainMesh(rope, { linkLen = 0.035, width = 0.022, thick = 0.006, material } = {}) {
  const n = rope.n - 1
  const geo = linkGeometry(linkLen, width, thick)
  const mat = material || new THREE.MeshStandardMaterial({ color: 0xffc233, metalness: 1, roughness: 0.2 })
  const mesh = new THREE.InstancedMesh(geo, mat, n)
  mesh.frustumCulled = false; mesh.castShadow = true
  const a = new Vector3(), b = new Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new Vector3(), pos = new Vector3()
  const up = new Vector3(0, 0, 1), dir = new Vector3(), qt = new THREE.Quaternion(), qa = new THREE.Quaternion()
  const Y = new Vector3(0, 1, 0)
  mesh.userData.update = () => {
    for (let i = 0; i < n; i++) {
      rope.get(i, a); rope.get(i + 1, b)
      dir.copy(b).sub(a)
      const L = dir.length() || 1e-6
      dir.multiplyScalar(1 / L)
      q.setFromUnitVectors(Y, dir) // link long axis = +Y
      qt.setFromAxisAngle(Y, i % 2 ? Math.PI / 2 : 0)
      q.multiply(qt)
      pos.copy(a).add(b).multiplyScalar(0.5)
      const sc = L / (rope.segLen || L)
      s.set(1, sc, 1)
      m.compose(pos, q, s)
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
  mesh.userData.update()
  mesh.userData.dispose = () => { geo.dispose(); if (!material) mat.dispose() }
  return mesh
}
function linkGeometry(L, W, T) {
  // stadium ring link (torus-like) in XY plane, long axis Y
  const g = new THREE.TorusGeometry(W / 2, T / 2, 6, 14)
  const g2 = g.clone()
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + (pos.getY(i) >= 0 ? 1 : -1) * (L * 0.95 - W) / 2)
  // add two straight bars
  const bar1 = new THREE.CylinderGeometry(T / 2, T / 2, L * 0.95 - W, 6).translate(W / 2, 0, 0)
  const bar2 = new THREE.CylinderGeometry(T / 2, T / 2, L * 0.95 - W, 6).translate(-W / 2, 0, 0)
  g2.dispose()
  const out = mergeSimple([g, bar1, bar2])
  return out
}
function mergeSimple(list) {
  let nv = 0, ni = 0
  list.forEach((g) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count })
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni)
  let ov = 0, oi = 0
  for (const g of list) {
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3)
    const c = g.attributes.position.count
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi++] = g.index.array[i] + ov
    else for (let i = 0; i < c; i++) idx[oi++] = i + ov
    ov += c
  }
  const o = new THREE.BufferGeometry()
  o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); o.setIndex(new THREE.BufferAttribute(idx, 1))
  return o
}

// Ribbon (flat strip) following a rope: tassels, bandage tails, crest strands. Width tapers to tip.
export function createRibbonMesh(rope, { width = 0.03, tipWidth = 0.008, material, camera = null } = {}) {
  const n = rope.n
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3))
  const uv = new Float32Array(n * 2 * 2)
  for (let i = 0; i < n; i++) { uv[i * 4] = 0; uv[i * 4 + 1] = i / (n - 1); uv[i * 4 + 2] = 1; uv[i * 4 + 3] = i / (n - 1) }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const idx = []
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  g.setIndex(idx)
  const mesh = new THREE.Mesh(g, material || new THREE.MeshStandardMaterial({ color: 0xd94a4a, side: THREE.DoubleSide, roughness: 0.7 }))
  mesh.frustumCulled = false
  const a = new Vector3(), b = new Vector3(), t = new Vector3(), side = new Vector3(), ref = new Vector3(0, 0, 1)
  mesh.userData.update = () => {
    const P = g.attributes.position.array, N = g.attributes.normal.array
    let prevSide = null
    for (let i = 0; i < n; i++) {
      rope.get(Math.max(0, i - 1), a); rope.get(Math.min(n - 1, i + 1), b)
      t.copy(b).sub(a).normalize()
      // ribbon faces +Z by default; build side vector from tangent x ref, fall back to X when parallel
      side.crossVectors(t, ref)
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
      side.normalize()
      const w = (width + (tipWidth - width) * (i / (n - 1))) * 0.5
      rope.get(i, a)
      P[i * 6] = a.x - side.x * w; P[i * 6 + 1] = a.y - side.y * w; P[i * 6 + 2] = a.z - side.z * w
      P[i * 6 + 3] = a.x + side.x * w; P[i * 6 + 4] = a.y + side.y * w; P[i * 6 + 5] = a.z + side.z * w
      const nx = t.y * side.z - t.z * side.y, ny = t.z * side.x - t.x * side.z, nz = t.x * side.y - t.y * side.x
      N[i * 6] = N[i * 6 + 3] = nx; N[i * 6 + 1] = N[i * 6 + 4] = ny; N[i * 6 + 2] = N[i * 6 + 5] = nz
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true
  }
  mesh.userData.update()
  mesh.userData.dispose = () => g.dispose()
  return mesh
}
export { mulberry32 }
