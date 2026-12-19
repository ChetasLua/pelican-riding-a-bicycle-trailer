// Parts for the pelican rig: feather instancing, eye assembly, deformable pouch.
import * as THREE from 'three'
import { clamp, lerp, sstep, Springs, TAU } from './pelican-util.js'

/** Compose an instance matrix for a unit feather (base at origin, +Y length, +X width, +Z outward normal). */
export function featherMatrix(out, px, py, pz, fx, fy, fz, nx, ny, nz, L, W, lift, roll = 0) {
  const c = Math.cos(lift), s = Math.sin(lift)
  let yx = fx * c + nx * s, yy = fy * c + ny * s, yz = fz * c + nz * s
  let zx = nx * c - fx * s, zy = ny * c - fy * s, zz = nz * c - fz * s
  let l = Math.hypot(yx, yy, yz) || 1; yx /= l; yy /= l; yz /= l
  let xx = yy * zz - yz * zy, xy = yz * zx - yx * zz, xz = yx * zy - yy * zx
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l
  zx = xy * yz - xz * yy; zy = xz * yx - xx * yz; zz = xx * yy - xy * yx
  if (roll) {
    const cr = Math.cos(roll), sr = Math.sin(roll)
    const ax = xx * cr + zx * sr, ay = xy * cr + zy * sr, az = xz * cr + zz * sr
    const bx = -xx * sr + zx * cr, by = -xy * sr + zy * cr, bz = -xz * sr + zz * cr
    xx = ax; xy = ay; xz = az; zx = bx; zy = by; zz = bz
  }
  const e = out.elements
  e[0] = xx * W; e[1] = xy * W; e[2] = xz * W; e[3] = 0
  e[4] = yx * L; e[5] = yy * L; e[6] = yz * L; e[7] = 0
  e[8] = zx * L; e[9] = zy * L; e[10] = zz * L; e[11] = 0
  e[12] = px; e[13] = py; e[14] = pz; e[15] = 1
  return out
}

/** InstancedMesh of feathers (+ optional shared-matrix outline mesh for the vector-line look). */
export class FeatherSet {
  constructor(geo, mat, n, outline) {
    this.n = n
    this.mesh = new THREE.InstancedMesh(geo, mat, n)
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const w = new THREE.Color(1, 1, 1)
    for (let i = 0; i < n; i++) this.mesh.setColorAt(i, w)
    this.outline = null
    if (outline) { this.outline = new THREE.InstancedMesh(outline.geo, outline.mat, n); this.outline.instanceMatrix = this.mesh.instanceMatrix; this.outline.frustumCulled = false }
    this.m = new THREE.Matrix4()
  }
  color(i, c) { this.mesh.setColorAt(i, c) }
  set(i, m) { this.mesh.setMatrixAt(i, m) }
  commit() { this.mesh.instanceMatrix.needsUpdate = true }
  colorsDone() { if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true }
  addTo(p) { p.add(this.mesh); if (this.outline) p.add(this.outline) }
}

/** One eye (left-handed build; the right eye is mirrored with scale.x = -1). Eye looks along +Z of `mount`. */
export function buildEye(R, mats, side) {
  const mount = new THREE.Group(); mount.scale.x = side
  const ball = new THREE.Group(); mount.add(ball)
  const sclera = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 18), mats.sclera); ball.add(sclera)
  const ig = new THREE.SphereGeometry(R * 1.004, 44, 14, 0, TAU, 0, 1.0); ig.rotateX(Math.PI / 2)
  { const pa = ig.attributes.position, ua = ig.attributes.uv, rc = R * 1.004 * Math.sin(1.0); for (let i = 0; i < pa.count; i++) ua.setXY(i, 0.5 + pa.getX(i) / (2 * rc), 0.5 + pa.getY(i) / (2 * rc)) }
  const iris = new THREE.Mesh(ig, mats.iris); ball.add(iris)
  const cornea = new THREE.Mesh(new THREE.SphereGeometry(R * 1.014, 28, 18), mats.cornea); ball.add(cornea)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 1.12, R * 0.3, 10, 36), mats.eyering); ring.position.z = -R * 0.02; mount.add(ring)
  const upper = new THREE.Mesh(new THREE.SphereGeometry(R * 1.075, 32, 14, 0, TAU, 0, Math.PI / 2), mats.lid)
  const lower = new THREE.Mesh(new THREE.SphereGeometry(R * 1.07, 32, 14, 0, TAU, Math.PI / 2, Math.PI / 2), mats.lid)
  mount.add(upper, lower)
  const hi1 = new THREE.Mesh(new THREE.CircleGeometry(R * 0.22, 14), mats.spec), hi2 = new THREE.Mesh(new THREE.CircleGeometry(R * 0.085, 10), mats.spec)
  hi1.position.set(-R * 0.33, R * 0.40, R * 0.86); hi2.position.set(R * 0.36, -R * 0.34, R * 0.84)
  hi1.lookAt(hi1.position.clone().multiplyScalar(3)); hi2.lookAt(hi2.position.clone().multiplyScalar(3))
  mount.add(hi1, hi2)
  for (const m of [sclera, iris, cornea, ring, upper, lower]) m.castShadow = false
  upper.castShadow = lower.castShadow = true
  // brow: curved skin ridge + feather tufts, built along local +X (outer end), arching over the eye
  const brow = new THREE.Group(); mount.add(brow)
  return { mount, ball, upper, lower, hi1, hi2, ring, brow, R, iris, cornea, sclera }
}

/** Deformable bill pouch: rows from the bill tip (0) to the throat (R), columns across the rami. Rebuilt every frame. */
export class Pouch {
  constructor(rami, hinge, mat, pal, cfg) {
    this.R = rami.length - 1; this.C = 13
    this.rami = rami; this.hinge = hinge.clone(); this.pal = pal; this.cfg = cfg
    const n = (this.R + 1) * this.C
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3)
    const idx = []
    for (let r = 0; r < this.R; r++) for (let c = 0; c < this.C - 1; c++) {
      const a = r * this.C + c, b = a + 1, d = a + this.C, e = d + 1
      idx.push(a, b, d, b, e, d)
    }
    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3))
    this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true
    this.spr = new Springs(this.R + 1, 170, 0.28, 1.0)  // vertical sag lag
    this.sw = new Springs(this.R + 1, 120, 0.3, 1.0)    // lateral sway
    this.f = new Float32Array(this.R + 1); this.f2 = new Float32Array(this.R + 1)
    this.low = new THREE.Vector3(); this.twitch = 0
    this._p = new THREE.Vector3(); this._q = new THREE.Vector3()
  }
  reset() { this.spr.reset(); this.sw.reset() }
  /** a: head-local inertial acceleration (m/s^2), down: unit head-local direction of gravity. */
  update(dt, open, fill, stretch, down, a, time, slack) {
    const R = this.R, C = this.C
    const co = Math.cos(open), so = Math.sin(open)
    for (let i = 0; i <= R; i++) {
      const w = 0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, i / R))
      this.f[i] = clamp(-a.y * 0.9 + (down.y > -0.9 ? 0 : 0), -40, 40) * w
      this.f2[i] = clamp(a.x * 0.6, -30, 30) * w
    }
    for (let i = 0; i <= R; i++) { this.spr.k[i] = 150 + i * 6 - Math.sin(Math.PI * i / R) * 50; this.spr.c[i] = 2 * 0.3 * Math.sqrt(this.spr.k[i]) }
    this.spr.step(dt, this.f); this.sw.step(dt, this.f2)
    // jaw-open direction the pouch skin is pulled towards
    const jawDown = this._q.set(0, -co, -so)
    const dir = this._p.copy(down).multiplyScalar(0.8 * (1 - stretch * 0.7)).addScaledVector(jawDown, 0.2 + 0.7 * stretch)
    if (dir.lengthSq() < 1e-4) dir.set(0, -1, 0); dir.normalize()
    const dx = dir.x, dy = dir.y, dz = dir.z
    const maxD = lerp(0.095, 0.2, clamp(fill, 0, 1.15)) * (1 - 0.3 * stretch) * (1 + 0.5 * open * (1 - fill)) + slack
    let lowD = -1
    const pal = this.pal, cc = this._cc || (this._cc = new THREE.Color())
    for (let i = 0; i <= R; i++) {
      const t = i / R
      const rp = this.rami[i]
      // rotate ramus point about the hinge by the jaw-open angle (around X)
      const ry = rp.y - this.hinge.y, rz = rp.z - this.hinge.z
      const py = this.hinge.y + ry * co - rz * so, pz = this.hinge.z + ry * so + rz * co
      const shape = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.9) * (1 - 0.1 * t) + (i === R ? 0 : 0)
      const D = maxD * shape + this.spr.x[i] * 0.045 * (0.3 + shape) * (1 - 0.7 * stretch)
      const half = Math.abs(rp.x) * (1 + (fill * 0.55 + stretch * 0.5) * shape * 1.2)
      for (let c = 0; c < C; c++) {
        const u = (c / (C - 1)) * 2 - 1, prof = Math.pow(Math.max(0, 1 - u * u), 0.75)
        const x = u * half + this.sw.x[i] * 0.03 * prof
        const d = Math.max(0, D) * prof
        const k = (i * C + c) * 3
        this.pos[k] = x + dx * d; this.pos[k + 1] = py + dy * d; this.pos[k + 2] = pz + dz * d
        // colour: warm orange outside, yellower when stretched thin, darker towards the rami
        cc.copy(pal.pouch).lerp(pal.pouchFull, clamp(fill * 0.7 + 0.3 * stretch + 0.2 * t, 0, 1))
        cc.multiplyScalar(0.8 + 0.3 * prof)
        this.col[k] = cc.r; this.col[k + 1] = cc.g; this.col[k + 2] = cc.b
      }
      if (D > lowD && i > 1) { lowD = D; const k = (i * C + (C >> 1)) * 3; this.low.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]) }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true
    this.geo.computeVertexNormals()
  }
}
