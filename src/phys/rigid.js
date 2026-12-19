// Small deterministic rigid-body engine. Fixed step 1/240 s, sequential impulses, sphere/capsule/box/wheel shapes,
// heightfield ground, ball/hinge/weld joints (breakable), sleeping, rolling resistance.
// world.step(dt) = one fixed step (use dt = RIGID_DT). world.advance(frameDt) accumulates and steps.
import * as THREE from 'three'

export const RIGID_DT = 1 / 240
const { Vector3, Quaternion, Matrix3 } = THREE

export function flatGround(y = 0) {
  const g = { y, nx: 0, ny: 1, nz: 0 }
  return () => g
}

// ---------- shape factories (body-object frame) ----------
export const Shapes = {
  sphere: (r, offset) => ({ type: 'sphere', r, offset: offset ? offset.clone() : new Vector3() }),
  capsule: (a, b, r) => ({ type: 'capsule', a: a.clone(), b: b.clone(), r }),
  box: (hx, hy, hz, offset, quat) => ({ type: 'box', half: new Vector3(hx, hy, hz), offset: offset ? offset.clone() : new Vector3(), quat: quat ? quat.clone() : new Quaternion() }),
  // ring wheel: radius R, tyre tube radius r, axle along local axis ('x'|'y'|'z')
  wheel: (R, r, axis = 'x', offset) => ({ type: 'wheel', R, r, axis, offset: offset ? offset.clone() : new Vector3() }),
}

const _m = new Matrix3(), _m2 = new Matrix3(), _q = new Quaternion(), _v = new Vector3()
function allocShapeCache(s) {
  s.w = { c: new Vector3(), a: new Vector3(), b: new Vector3(), ax: new Vector3(), ay: new Vector3(), az: new Vector3(), ring: null }
  if (s.type === 'wheel') { s.w.ring = []; for (let i = 0; i < 12; i++) s.w.ring.push(new Vector3()) }
}
function shapeMassProps(s) {
  // returns {m(volume-ish weight), c (centre), I(Matrix3 about c, per unit mass scale)}
  if (s.type === 'sphere') return { w: (4 / 3) * Math.PI * s.r ** 3, c: s.offset, i: [0.4 * s.r * s.r, 0.4 * s.r * s.r, 0.4 * s.r * s.r], axis: null }
  if (s.type === 'box') { const h = s.half; return { w: 8 * h.x * h.y * h.z, c: s.offset, i: [(h.y * h.y + h.z * h.z) / 3, (h.x * h.x + h.z * h.z) / 3, (h.x * h.x + h.y * h.y) / 3], axis: null } }
  if (s.type === 'capsule') {
    const L = s.a.distanceTo(s.b), r = s.r
    const w = Math.PI * r * r * L + (4 / 3) * Math.PI * r ** 3
    const ia = 0.5 * r * r, ip = r * r / 4 + (L + r) * (L + r) / 12
    return { w, c: s.a.clone().add(s.b).multiplyScalar(0.5), cap: { dir: s.b.clone().sub(s.a).normalize(), ia, ip }, axis: null }
  }
  // wheel as thin ring: weight ~ ring length * section
  const w = 2 * Math.PI * s.R * Math.PI * s.r * s.r
  return { w, c: s.offset, ring: { ia: s.R * s.R + 0.75 * s.r * s.r, ip: 0.5 * s.R * s.R + 0.625 * s.r * s.r, axis: s.axis } }
}
const AX = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }

export class Body {
  constructor(world, o) {
    this.world = world
    this.id = world.nextId++
    this.name = o.name || ''
    this.shapes = o.shapes || []
    this.isStatic = !!o.static || !(o.mass > 0)
    this.restitution = o.restitution ?? 0.2
    this.friction = o.friction ?? 0.6
    this.linDamp = o.linDamp ?? 0.02
    this.angDamp = o.angDamp ?? 0.04
    this.rollRes = o.rollRes ?? 0 // extra angular drag while touching ground (wheels, balls)
    this.canSleep = o.canSleep ?? true
    this.object = o.object || null
    this.sleeping = false
    this.sleepT = 0
    this.user = o.user || null
    this.impact = 0
    this.touching = 0
    this.pos = new Vector3(); this.quat = new Quaternion(); this.vel = new Vector3(); this.ang = new Vector3()
    this.com = new Vector3() // COM in object frame
    this.Iinv = new Matrix3(); this.I = new Matrix3(); this.Iw = new Matrix3(); this.IinvW = new Matrix3(); this.R = new Matrix3()
    this.invMass = 0; this.mass = 0; this.im = 0
    this.boundR = 0.1
    // pose of the object origin
    const p = o.pos || new Vector3(), q = o.quat || new Quaternion()
    this._initMass(o.mass || 0, o.inertiaScale || 1, o.com)
    // pos is the OBJECT origin; convert to COM position
    this.quat.copy(q)
    this.pos.copy(this.com).applyQuaternion(this.quat).add(p)
    if (o.vel) this.vel.copy(o.vel)
    if (o.ang) this.ang.copy(o.ang)
    this._updateDerived()
  }
  _initMass(mass, iscale, comOverride) {
    const sh = this.shapes
    let W = 0; const com = new Vector3()
    const props = sh.map((s) => { const p = shapeMassProps(s); W += p.w; com.addScaledVector(p.c, p.w); return p })
    if (W > 0) com.multiplyScalar(1 / W)
    if (comOverride) com.copy(comOverride)
    this.com.copy(com)
    // shift shapes into COM frame
    for (const s of sh) {
      if (s.type === 'sphere' || s.type === 'box' || s.type === 'wheel') s.offset.sub(com)
      else { s.a.sub(com); s.b.sub(com) }
      allocShapeCache(s)
    }
    let bound = 0.02
    for (const s of sh) {
      const o = s.type === 'capsule' ? Math.max(s.a.length(), s.b.length()) + s.r : s.offset.length() + (s.type === 'sphere' ? s.r : s.type === 'box' ? s.half.length() : s.R + s.r)
      bound = Math.max(bound, o)
    }
    this.boundR = bound
    if (!(mass > 0) || this.isStatic) { this.isStatic = true; this.invMass = 0; this.Iinv.set(0, 0, 0, 0, 0, 0, 0, 0, 0); return }
    this.mass = mass; this.invMass = 1 / mass; this.im = this.invMass
    // inertia tensor about COM, row-major array
    const T = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    props.forEach((p, k) => {
      const m = (p.w / W) * mass
      const c = p.c.clone().sub(com)
      const add = (a, b, v) => { T[a * 3 + b] += v }
      if (p.cap) {
        const d = p.cap.dir
        const Ia = p.cap.ia * m, Ip = p.cap.ip * m
        const dd = [d.x, d.y, d.z]
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) add(i, j, Ip * (i === j ? 1 : 0) + (Ia - Ip) * dd[i] * dd[j])
      } else if (p.ring) {
        const d = AX[p.ring.axis], Ia = p.ring.ia * m, Ip = p.ring.ip * m
        const dd = [d.x, d.y, d.z]
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) add(i, j, Ip * (i === j ? 1 : 0) + (Ia - Ip) * dd[i] * dd[j])
      } else {
        add(0, 0, p.i[0] * m); add(1, 1, p.i[1] * m); add(2, 2, p.i[2] * m)
      }
      const cc = [c.x, c.y, c.z], c2 = c.lengthSq()
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) add(i, j, m * ((i === j ? c2 : 0) - cc[i] * cc[j]))
    })
    for (let i = 0; i < 9; i++) T[i] *= iscale
    this.I.set(T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8])
    this.Iinv.copy(this.I).invert()
  }
  _updateDerived() {
    this.R.setFromMatrix4(_mat4.makeRotationFromQuaternion(this.quat))
    const asleep = this.sleeping
    // IinvW = R Iinv R^T ; Iw = R I R^T
    _m.copy(this.R).multiply(this.Iinv); this.IinvW.copy(_m).multiply(_m2.copy(this.R).transpose())
    if (asleep) { this.IinvW.set(0, 0, 0, 0, 0, 0, 0, 0, 0); this.im = 0 }
    const R = this.R.elements
    for (const s of this.shapes) {
      const w = s.w
      if (s.type === 'sphere') { w.c.copy(s.offset).applyQuaternion(this.quat).add(this.pos) }
      else if (s.type === 'capsule') { w.a.copy(s.a).applyQuaternion(this.quat).add(this.pos); w.b.copy(s.b).applyQuaternion(this.quat).add(this.pos) }
      else if (s.type === 'box') {
        w.c.copy(s.offset).applyQuaternion(this.quat).add(this.pos)
        _q.copy(this.quat).multiply(s.quat)
        w.ax.set(1, 0, 0).applyQuaternion(_q); w.ay.set(0, 1, 0).applyQuaternion(_q); w.az.set(0, 0, 1).applyQuaternion(_q)
      } else {
        w.c.copy(s.offset).applyQuaternion(this.quat).add(this.pos)
        w.ax.copy(AX[s.axis]).applyQuaternion(this.quat) // wheel axis
        // ring points
        const u = _v.set(Math.abs(w.ax.y) < 0.9 ? 0 : 1, Math.abs(w.ax.y) < 0.9 ? 1 : 0, 0)
        w.ay.crossVectors(w.ax, u).normalize(); w.az.crossVectors(w.ax, w.ay)
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, ca = Math.cos(a) * s.R, sa = Math.sin(a) * s.R; w.ring[i].copy(w.c).addScaledVector(w.ay, ca).addScaledVector(w.az, sa) }
      }
    }
  }
  wake() { this.sleeping = false; this.sleepT = 0; this.im = this.invMass }
  pointVelocity(p, out) { return out.copy(p).sub(this.pos).cross(this.ang).negate().add(this.vel) } // v + w x r
  applyImpulse(point, J) {
    if (this.isStatic) return
    this.wake()
    this.vel.addScaledVector(J, this.invMass)
    if (point) { _v.copy(point).sub(this.pos).cross(J); this.ang.add(_v.applyMatrix3(this.IinvW)) }
  }
  applyAngularImpulse(L) { if (this.isStatic) return; this.wake(); this.ang.add(_v.copy(L).applyMatrix3(this.IinvW)) }
  // world position of a point given in the object frame
  toWorld(local, out = new Vector3()) { return out.copy(local).sub(this.com).applyQuaternion(this.quat).add(this.pos) }
  syncObject(obj = this.object) {
    if (!obj) return
    obj.quaternion.copy(this.quat)
    obj.position.copy(this.com).applyQuaternion(this.quat).negate().add(this.pos)
    obj.updateMatrix && (obj.matrixWorldNeedsUpdate = true)
  }
}
const _mat4 = new THREE.Matrix4()

// ---------- joints ----------
export class Joint {
  // type: 'ball' | 'hinge' | 'weld'. anchorWorld: world point; axisWorld for hinge.
  constructor(type, a, b, anchorWorld, axisWorld, o = {}) {
    this.type = type; this.a = a; this.b = b
    const ia = a.quat.clone().invert(), ib = b.quat.clone().invert()
    this.la = anchorWorld.clone().sub(a.pos).applyQuaternion(ia)
    this.lb = anchorWorld.clone().sub(b.pos).applyQuaternion(ib)
    if (axisWorld) { const ax = axisWorld.clone().normalize(); this.axA = ax.clone().applyQuaternion(ia); this.axB = ax.clone().applyQuaternion(ib) }
    this.qrel = ia.clone().multiply(b.quat)
    this.breakForce = o.breakForce ?? Infinity // ball part (N)
    this.breakTorque = o.breakTorque ?? Infinity // angular part (N m)
    this.broken = false
    this.beta = o.beta ?? 0.25
    this._accF = 0; this._accT = 0
    this.ra = new Vector3(); this.rb = new Vector3(); this.Kinv = new Matrix3(); this.err = new Vector3(); this.bias = new Vector3()
    if (!o.collide) { (a.ignoreSet ||= new Set()).add(b); (b.ignoreSet ||= new Set()).add(a) }
    a.canSleep = false; b.canSleep = false
  }
  break() { this.broken = true; this.a.wake(); this.b.wake() }
}
const _K = new Matrix3(), _S = new Matrix3(), _T = new Matrix3()
function skew(r, m) { m.set(0, -r.z, r.y, r.z, 0, -r.x, -r.y, r.x, 0); return m }

// ---------- world ----------
class Contact {
  constructor() {
    this.a = null; this.b = null
    this.p = new Vector3(); this.n = new Vector3(); this.depth = 0
    this.ra = new Vector3(); this.rb = new Vector3(); this.t1 = new Vector3(); this.t2 = new Vector3()
    this.kn = 0; this.k1 = 0; this.k2 = 0; this.jn = 0; this.j1 = 0; this.j2 = 0; this.bias = 0; this.mu = 0
  }
}
const SLEEP_V2 = 0.012 * 0.012, SLEEP_W2 = 0.06 * 0.06, SLEEP_T = 0.6

export class RigidWorld {
  constructor(o = {}) {
    this.gravity = o.gravity ?? -9.81
    this.ground = o.ground || flatGround(0)
    this.bodies = []; this.joints = []; this.nextId = 1
    this.iterations = o.iterations ?? 12
    this.contacts = []; this.nc = 0
    this.acc = 0
    this.groundFriction = o.groundFriction ?? 0.8
    this.groundBounce = o.groundBounce ?? 1
    this.onImpact = o.onImpact || null // (body, speed, point, other)
    this.time = 0
    this._order = []
    this._prevMap = new Map(); this._nextMap = new Map(); this._prevData = new Float32Array(3 * 256); this._nextData = new Float32Array(3 * 256)
    this._cnt = new Map(); this.warm = o.warmStart ?? 0.9
  }
  dispose() { this.bodies.length = 0; this.joints.length = 0; this.contacts.length = 0; this.nc = 0; this._prevMap.clear(); this._nextMap.clear() }
  addBody(o) { const b = new Body(this, o); this.bodies.push(b); return b }
  removeBody(b) { const i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1); this.joints = this.joints.filter((j) => j.a !== b && j.b !== b) }
  addJoint(type, a, b, anchorWorld, axisWorld, opts) { const j = new Joint(type, a, b, anchorWorld, axisWorld, opts); this.joints.push(j); return j }
  _contact() { if (this.nc >= this.contacts.length) this.contacts.push(new Contact()); const c = this.contacts[this.nc++]; c.jn = c.j1 = c.j2 = 0; return c }
  sync() { for (const b of this.bodies) b.object && b.syncObject() }
  advance(frameDt) { this.acc += frameDt; let n = 0; while (this.acc >= RIGID_DT - 1e-9) { this.step(RIGID_DT); this.acc -= RIGID_DT; n++ } return n }

  // ---- ground contacts ----
  _groundPoint(body, p, r) {
    const g = this.ground(p.x, p.z)
    const ny = g.ny ?? 1, nx = g.nx ?? 0, nz = g.nz ?? 0
    const d = (p.y - g.y) * ny - r
    if (d >= 0) return
    const c = this._contact()
    c.a = body; c.b = null
    c.n.set(nx, ny, nz)
    c.p.copy(p).addScaledVector(c.n, -r - d * 0.5)
    c.depth = -d
    c.mu = Math.sqrt(body.friction * this.groundFriction)
    c.e = Math.min(0.95, body.restitution * this.groundBounce)
  }
  _collideGround(b) {
    for (const s of b.shapes) {
      const w = s.w
      if (s.type === 'sphere') this._groundPoint(b, w.c, s.r)
      else if (s.type === 'capsule') {
        this._groundPoint(b, w.a, s.r); this._groundPoint(b, w.b, s.r)
        const L = w.a.distanceTo(w.b)
        if (L > s.r * 3) { _v.copy(w.a).add(w.b).multiplyScalar(0.5); this._groundPoint(b, _v, s.r) }
      } else if (s.type === 'box') {
        const h = s.half
        for (let i = 0; i < 8; i++) {
          _v.copy(w.c).addScaledVector(w.ax, i & 1 ? h.x : -h.x).addScaledVector(w.ay, i & 2 ? h.y : -h.y).addScaledVector(w.az, i & 4 ? h.z : -h.z)
          this._groundPoint(b, _v, 0)
        }
      } else {
        // wheel: support point of the ring toward the ground normal
        const g = this.ground(w.c.x, w.c.z)
        const n = _n.set(g.nx ?? 0, g.ny ?? 1, g.nz ?? 0)
        _v.copy(n).negate().addScaledVector(w.ax, -(-n.dot(w.ax))) // -n projected into wheel plane
        const l = _v.length()
        if (l > 0.35) {
          _v.multiplyScalar(s.R / l).add(w.c)
          this._groundPoint(b, _v, s.r)
        } else {
          for (let i = 0; i < 12; i += 2) this._groundPoint(b, w.ring[i], s.r)
          if (l > 0.02) { _v.multiplyScalar(s.R / l).add(w.c); this._groundPoint(b, _v, s.r) }
        }
      }
    }
  }
  // ---- body-body ----
  _prims(b, out) {
    out.length = 0
    for (const s of b.shapes) {
      const w = s.w
      if (s.type === 'sphere') out.push({ k: 0, a: w.c, b: w.c, r: s.r })
      else if (s.type === 'capsule') out.push({ k: 0, a: w.a, b: w.b, r: s.r })
      else if (s.type === 'box') out.push({ k: 1, s, w })
      else for (let i = 0; i < 12; i++) out.push({ k: 0, a: w.ring[i], b: w.ring[i], r: s.r })
    }
    return out
  }
  _addPair(A, B, p, n, depth) { // n points from B toward A
    const c = this._contact()
    c.a = A; c.b = B; c.p.copy(p); c.n.copy(n); c.depth = depth
    c.mu = Math.sqrt(A.friction * B.friction)
    c.e = Math.max(A.restitution, B.restitution)
  }
  _segSeg(p1, q1, p2, q2, c1, c2) { // closest points between segments (Ericson)
    const d1 = _d1.copy(q1).sub(p1), d2 = _d2.copy(q2).sub(p2), r = _r.copy(p1).sub(p2)
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r)
    let s, t
    if (a < 1e-12 && e < 1e-12) { c1.copy(p1); c2.copy(p2); return }
    if (a < 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)) }
    else {
      const c = d1.dot(r)
      if (e < 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)) }
      else {
        const b = d1.dot(d2), den = a * e - b * b
        s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0
        t = (b * s + f) / e
        if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)) } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)) }
      }
    }
    c1.copy(p1).addScaledVector(d1, s); c2.copy(p2).addScaledVector(d2, t)
  }
  _spherePrim(A, B, pa, ra, pb, rb) { // sphere A vs sphere B
    _d.copy(pa).sub(pb); const d2 = _d.lengthSq(), rr = ra + rb
    if (d2 >= rr * rr) return
    const d = Math.sqrt(d2)
    if (d > 1e-7) _d.multiplyScalar(1 / d); else _d.set(0, 1, 0)
    _p.copy(pb).addScaledVector(_d, rb - (rr - d) * 0.5 * 0 + 0)
    _p.copy(pb).addScaledVector(_d, rb).addScaledVector(_d, -(rr - d) * 0.5)
    this._addPair(A, B, _p, _d, rr - d)
  }
  _boxSphere(A, B, s, w, c, r, flip) { // box (body Bx, shape s) vs sphere centre c radius r; A,B order given by flip
    const rel = _rel.copy(c).sub(w.c)
    const lx = rel.dot(w.ax), ly = rel.dot(w.ay), lz = rel.dot(w.az), h = s.half
    const cx = Math.max(-h.x, Math.min(h.x, lx)), cy = Math.max(-h.y, Math.min(h.y, ly)), cz = Math.max(-h.z, Math.min(h.z, lz))
    let dx = lx - cx, dy = ly - cy, dz = lz - cz
    let d2 = dx * dx + dy * dy + dz * dz
    let depth, n
    if (d2 > 1e-14) {
      const d = Math.sqrt(d2)
      if (d >= r) return
      n = _bn.set(0, 0, 0).addScaledVector(w.ax, dx / d).addScaledVector(w.ay, dy / d).addScaledVector(w.az, dz / d)
      depth = r - d
      _p.copy(w.c).addScaledVector(w.ax, cx).addScaledVector(w.ay, cy).addScaledVector(w.az, cz)
    } else { // centre inside box: push out through nearest face
      const px = h.x - Math.abs(lx), py = h.y - Math.abs(ly), pz = h.z - Math.abs(lz)
      n = _bn
      if (px <= py && px <= pz) { n.copy(w.ax).multiplyScalar(Math.sign(lx) || 1); depth = px + r }
      else if (py <= pz) { n.copy(w.ay).multiplyScalar(Math.sign(ly) || 1); depth = py + r }
      else { n.copy(w.az).multiplyScalar(Math.sign(lz) || 1); depth = pz + r }
      _p.copy(c)
    }
    // n points from box toward sphere
    if (flip) this._addPair(B, A, _p, n, depth) // A=box body, B=sphere body: normal must point from box to sphere => A' = sphere
    else this._addPair(A, B, _p, _tmp.copy(n).negate(), depth)
  }
  _collidePair(A, B) {
    const pa = this._prims(A, _pa), pb = this._prims(B, _pb)
    for (let i = 0; i < pa.length; i++) {
      const x = pa[i]
      for (let j = 0; j < pb.length; j++) {
        const y = pb[j]
        if (x.k === 0 && y.k === 0) {
          // near-parallel capsules (stacked fish, side-by-side rods): two contacts at the ends of the overlap
          _d1.copy(x.b).sub(x.a); _d2.copy(y.b).sub(y.a)
          const l1 = _d1.lengthSq(), l2 = _d2.lengthSq()
          if (l1 > 1e-6 && l2 > 1e-6 && _r.crossVectors(_d1, _d2).lengthSq() < 0.012 * l1 * l2) {
            const L1 = Math.sqrt(l1); _d1.multiplyScalar(1 / L1)
            const tb0 = _tmp.copy(y.a).sub(x.a).dot(_d1), tb1 = _tmp.copy(y.b).sub(x.a).dot(_d1)
            const lo = Math.max(0, Math.min(tb0, tb1)), hi = Math.min(L1, Math.max(tb0, tb1))
            if (hi - lo > 1e-4 && Math.abs(tb1 - tb0) > 1e-5) {
              for (let e = 0; e < 2; e++) {
                const t = e ? hi : lo
                _c1.copy(x.a).addScaledVector(_d1, t); _c2.copy(y.a).lerp(y.b, (t - tb0) / (tb1 - tb0))
                this._spherePrim(A, B, _c1, x.r, _c2, y.r)
              }
              continue
            }
          }
          this._segSeg(x.a, x.b, y.a, y.b, _c1, _c2)
          this._spherePrim(A, B, _c1, x.r, _c2, y.r)
        } else if (x.k === 1 && y.k === 0) {
          // box x (A) vs capsule y (B): sample points
          const n = y.a.distanceToSquared(y.b) > y.r * y.r * 0.25 ? 3 : 1
          for (let k = 0; k < n; k++) { const t = n === 1 ? 0 : k / (n - 1); _sp.copy(y.a).lerp(y.b, t); this._boxSphere(A, B, x.s, x.w, _sp, y.r, false) }
        } else if (x.k === 0 && y.k === 1) {
          const n = x.a.distanceToSquared(x.b) > x.r * x.r * 0.25 ? 3 : 1
          for (let k = 0; k < n; k++) { const t = n === 1 ? 0 : k / (n - 1); _sp.copy(x.a).lerp(x.b, t); this._boxSphere(B, A, y.s, y.w, _sp, x.r, true) }
        } else {
          this._boxBox(A, B, x, y)
        }
      }
    }
  }
  _boxBox(A, B, x, y) {
    // corners of x inside y and corners of y inside x (corner = zero radius sphere)
    for (let pass = 0; pass < 2; pass++) {
      const P = pass ? y : x, Q = pass ? x : y
      const h = P.s.half
      for (let i = 0; i < 8; i++) {
        _sp.copy(P.w.c).addScaledVector(P.w.ax, i & 1 ? h.x : -h.x).addScaledVector(P.w.ay, i & 2 ? h.y : -h.y).addScaledVector(P.w.az, i & 4 ? h.z : -h.z)
        // does it lie inside Q?
        const rel = _rel.copy(_sp).sub(Q.w.c), hq = Q.s.half
        const lx = rel.dot(Q.w.ax), ly = rel.dot(Q.w.ay), lz = rel.dot(Q.w.az)
        const px = hq.x - Math.abs(lx), py = hq.y - Math.abs(ly), pz = hq.z - Math.abs(lz)
        if (px < 0 || py < 0 || pz < 0) continue
        const n = _bn
        let depth
        if (px <= py && px <= pz) { n.copy(Q.w.ax).multiplyScalar(Math.sign(lx) || 1); depth = px }
        else if (py <= pz) { n.copy(Q.w.ay).multiplyScalar(Math.sign(ly) || 1); depth = py }
        else { n.copy(Q.w.az).multiplyScalar(Math.sign(lz) || 1); depth = pz }
        // n points out of Q toward P-corner
        if (pass === 0) this._addPair(A, B, _sp, n, depth) // x is A, in B -> push A along +n (out of B)
        else this._addPair(B, A, _sp, n, depth)
      }
    }
  }

  // ---- step ----
  step(dt = RIGID_DT) {
    const bodies = this.bodies
    const g = this.gravity
    this.time += dt
    for (const b of bodies) {
      b.touching = 0
      if (!b.isStatic && !b.sleeping) b.vel.y += g * dt
      b._updateDerived()
    }
    // gyroscopic term + damping on velocities
    this.nc = 0
    for (const b of bodies) if (!b.isStatic && !b.sleeping) this._collideGround(b)
    // broadphase: sort by x
    const ord = this._order; ord.length = bodies.length
    for (let i = 0; i < bodies.length; i++) ord[i] = bodies[i]
    for (let i = 1; i < ord.length; i++) { const t = ord[i], k = t.pos.x - t.boundR; let j = i - 1; while (j >= 0 && ord[j].pos.x - ord[j].boundR > k) { ord[j + 1] = ord[j]; j-- } ord[j + 1] = t }
    for (let i = 0; i < ord.length; i++) {
      const A = ord[i], maxx = A.pos.x + A.boundR
      for (let j = i + 1; j < ord.length; j++) {
        const B = ord[j]
        if (B.pos.x - B.boundR > maxx) break
        if (A.isStatic && B.isStatic) continue
        if ((A.sleeping || A.isStatic) && (B.sleeping || B.isStatic)) continue
        if (A.ignoreSet && A.ignoreSet.has(B)) continue
        const dy = A.pos.y - B.pos.y, dz = A.pos.z - B.pos.z, rr = A.boundR + B.boundR
        if (dy * dy + dz * dz > rr * rr) continue
        if (_d.copy(A.pos).sub(B.pos).lengthSq() > rr * rr) continue
        this._collidePair(A, B)
      }
    }
    // order contact so that dynamic body is "a"
    // prepare
    const N = this.nc
    this._nextMap.clear(); this._cnt.clear()
    if (this._nextData.length < N * 3) { this._nextData = new Float32Array(N * 6) }
    for (let i = 0; i < N; i++) {
      const c = this.contacts[i]
      let a = c.a, b = c.b
      if (b && a.isStatic) { c.a = b; c.b = a; c.n.negate(); a = c.a; b = c.b }
      c.ra.copy(c.p).sub(a.pos)
      if (b) c.rb.copy(c.p).sub(b.pos); else c.rb.set(0, 0, 0)
      a.touching++; if (b) b.touching++
      // tangents
      const n = c.n
      if (Math.abs(n.x) > 0.7) c.t1.set(0, 1, 0); else c.t1.set(1, 0, 0)
      c.t1.addScaledVector(n, -c.t1.dot(n)).normalize(); c.t2.crossVectors(n, c.t1)
      c.kn = this._eff(a, b, c.ra, c.rb, n); c.k1 = this._eff(a, b, c.ra, c.rb, c.t1); c.k2 = this._eff(a, b, c.ra, c.rb, c.t2)
      const vnPre = this._relVel(c, n)
      // warm start from the previous step's accumulated impulses
      const kb = a.id * 16384 + (b ? b.id : 0), ix = this._cnt.get(kb) || 0
      this._cnt.set(kb, ix + 1)
      const key = kb * 16 + Math.min(ix, 15)
      c.key = key; this._nextMap.set(key, i)
      const pi = this._prevMap.get(key)
      if (pi !== undefined && this.warm > 0) {
        const w = this.warm, pd = this._prevData
        c.jn = pd[pi * 3] * w; c.j1 = pd[pi * 3 + 1] * w; c.j2 = pd[pi * 3 + 2] * w
        _J.copy(n).multiplyScalar(c.jn).addScaledVector(c.t1, c.j1).addScaledVector(c.t2, c.j2)
        this._applyC(c, _J)
      }
      // approach speed
      const vn = vnPre
      c.vn0 = vn
      c.bias = Math.max(0, c.depth - 0.002) * 0.2 / dt
      if (c.bias > 1.5) c.bias = 1.5
      c.bounce = vn < -0.8 ? -vn * c.e : 0
      if (vn < -0.8) {
        const sp = -vn
        if (a.impact < sp) a.impact = sp
        if (b && b.impact < sp) b.impact = sp
        if (this.onImpact) this.onImpact(a, sp, c.p, b)
      }
      // wake sleepers when hit
      if (a.sleeping && (!b || !b.sleeping) && vn < -0.1) a.wake()
      if (b && b.sleeping && !a.sleeping && vn < -0.1) b.wake()
    }
    for (const j of this.joints) if (!j.broken) this._prepJoint(j, dt)
    // solve
    for (let it = 0; it < this.iterations; it++) {
      for (const j of this.joints) if (!j.broken) this._solveJoint(j, dt)
      for (let i = 0; i < N; i++) this._solveContact(this.contacts[i])
    }
    { const nd = this._nextData; for (let i = 0; i < N; i++) { const c = this.contacts[i]; nd[i * 3] = c.jn; nd[i * 3 + 1] = c.j1; nd[i * 3 + 2] = c.j2 } const tm = this._prevMap; this._prevMap = this._nextMap; this._nextMap = tm; const td = this._prevData; this._prevData = this._nextData; this._nextData = td }
    for (const j of this.joints) if (!j.broken && (j._accF / dt > j.breakForce || j._accT / dt > j.breakTorque)) j.break()
    // integrate
    for (const b of bodies) {
      if (b.sleeping) { b.vel.set(0, 0, 0); b.ang.set(0, 0, 0) }
      if (b.isStatic || b.sleeping) continue
      // gyroscopic (explicit, local frame)
      if (b.ang.lengthSq() > 1e-8) {
        _gw.copy(b.ang).applyMatrix3(_Rt.copy(b.R).transpose())
        _gL.copy(_gw).applyMatrix3(b.I)
        _gt.copy(_gw).cross(_gL).negate().applyMatrix3(b.Iinv).multiplyScalar(dt)
        // limit to avoid blow-up
        if (_gt.length() < b.ang.length() * 0.5) b.ang.add(_gt.applyMatrix3(b.R))
      }
      const ld = Math.max(0, 1 - b.linDamp * dt), ad = Math.max(0, 1 - b.angDamp * dt)
      b.vel.multiplyScalar(ld)
      b.ang.multiplyScalar(ad)
      if (b.touching && b.rollRes > 0) b.ang.multiplyScalar(Math.max(0, 1 - b.rollRes * dt))
      b.pos.addScaledVector(b.vel, dt)
      // quaternion integration
      const w = b.ang, q = b.quat
      const qx = q.x, qy = q.y, qz = q.z, qw = q.w, h = 0.5 * dt
      q.x += h * (w.x * qw + w.y * qz - w.z * qy)
      q.y += h * (w.y * qw + w.z * qx - w.x * qz)
      q.z += h * (w.z * qw + w.x * qy - w.y * qx)
      q.w += h * (-w.x * qx - w.y * qy - w.z * qz)
      q.normalize()
      // sleeping
      if (b.canSleep && b.touching && b.vel.lengthSq() < SLEEP_V2 * 4 && b.ang.lengthSq() < SLEEP_W2 * 4) {
        b.sleepT += dt
        if (b.sleepT > SLEEP_T) { b.sleeping = true; b.im = 0; b.vel.set(0, 0, 0); b.ang.set(0, 0, 0) }
      } else b.sleepT = 0
    }
  }
  _eff(a, b, ra, rb, n) {
    let k = a.im + (b ? b.im : 0)
    _x1.copy(ra).cross(n); _x2.copy(_x1).applyMatrix3(a.IinvW); k += _x1.dot(_x2)
    if (b) { _x1.copy(rb).cross(n); _x2.copy(_x1).applyMatrix3(b.IinvW); k += _x1.dot(_x2) }
    return k > 1e-12 ? 1 / k : 0
  }
  _relVel(c, dir) {
    const a = c.a, b = c.b
    _x1.copy(a.ang).cross(c.ra).add(a.vel)
    if (b) { _x2.copy(b.ang).cross(c.rb).add(b.vel); _x1.sub(_x2) }
    return _x1.dot(dir)
  }
  _applyC(c, J) { // J applied to a, -J to b
    const a = c.a, b = c.b
    a.vel.addScaledVector(J, a.im)
    _x1.copy(c.ra).cross(J).applyMatrix3(a.IinvW); a.ang.add(_x1)
    if (b && !b.isStatic) {
      b.vel.addScaledVector(J, -b.im)
      _x1.copy(c.rb).cross(J).applyMatrix3(b.IinvW); b.ang.sub(_x1)
    }
  }
  _solveContact(c) {
    // normal
    const vn = this._relVel(c, c.n)
    const target = Math.max(c.bounce, c.bias)
    let l = (target - vn) * c.kn
    const old = c.jn; c.jn = Math.max(0, old + l); l = c.jn - old
    if (l !== 0) { _J.copy(c.n).multiplyScalar(l); this._applyC(c, _J) }
    // friction
    const v1 = this._relVel(c, c.t1), v2 = this._relVel(c, c.t2)
    let d1 = -v1 * c.k1, d2 = -v2 * c.k2
    let n1 = c.j1 + d1, n2 = c.j2 + d2
    const mx = c.mu * c.jn, len = Math.hypot(n1, n2)
    if (len > mx) { const s = len > 0 ? mx / len : 0; n1 *= s; n2 *= s }
    d1 = n1 - c.j1; d2 = n2 - c.j2; c.j1 = n1; c.j2 = n2
    if (d1 !== 0 || d2 !== 0) { _J.copy(c.t1).multiplyScalar(d1).addScaledVector(c.t2, d2); this._applyC(c, _J) }
  }
  // ---- joints ----
  _prepJoint(j, dt) {
    const a = j.a, b = j.b
    j._accF = 0; j._accT = 0
    if (j.type === 'ball' || j.type === 'hinge' || j.type === 'weld') {
      j.ra.copy(j.la).applyQuaternion(a.quat); j.rb.copy(j.lb).applyQuaternion(b.quat)
      // K = (ma^-1+mb^-1) I - [ra]x Ia [ra]x - [rb]x Ib [rb]x
      const s = a.im + b.im
      _K.set(s, 0, 0, 0, s, 0, 0, 0, s)
      for (const [body, r] of [[a, j.ra], [b, j.rb]]) {
        skew(r, _S); _T.copy(_S).multiply(body.IinvW).multiply(_S)
        for (let i = 0; i < 9; i++) _K.elements[i] -= _T.elements[i]
      }
      j.Kinv.copy(_K).invert()
      j.err.copy(b.pos).add(j.rb).sub(a.pos).sub(j.ra)
    }
  }
  _solveJoint(j, dt) {
    const a = j.a, b = j.b
    // positional (ball)
    _x1.copy(a.ang).cross(j.ra).add(a.vel); _x2.copy(b.ang).cross(j.rb).add(b.vel)
    const vrel = _x2.sub(_x1)
    const P = vrel.addScaledVector(j.err, j.beta / dt).applyMatrix3(j.Kinv).negate()
    j._accF += P.length()
    a.vel.addScaledVector(P, -a.im); b.vel.addScaledVector(P, b.im)
    _x1.copy(j.ra).cross(P).applyMatrix3(a.IinvW); a.ang.sub(_x1)
    _x1.copy(j.rb).cross(P).applyMatrix3(b.IinvW); b.ang.add(_x1)
    if (j.type === 'ball') return
    const wrel = _w.copy(b.ang).sub(a.ang)
    if (j.type === 'hinge') {
      const aA = _aA.copy(j.axA).applyQuaternion(a.quat), aB = _aB.copy(j.axB).applyQuaternion(b.quat)
      const e = _e.copy(aB).cross(aA).multiplyScalar(j.beta / dt)
      const u = _u.crossVectors(aA, Math.abs(aA.y) < 0.9 ? Y_ : X_).normalize(), v = _vv.crossVectors(aA, u)
      for (const d of [u, v]) this._angRow(a, b, d, e.dot(d), j)
    } else { // weld
      _qd.copy(a.quat).multiply(j.qrel).multiply(_qb.copy(b.quat).invert()) // desired * actual^-1
      if (_qd.w < 0) { _qd.x = -_qd.x; _qd.y = -_qd.y; _qd.z = -_qd.z; _qd.w = -_qd.w }
      const e = _e.set(_qd.x * 2, _qd.y * 2, _qd.z * 2).multiplyScalar(j.beta / dt)
      this._angRow(a, b, X_, e.x, j); this._angRow(a, b, Y_, e.y, j); this._angRow(a, b, Z_, e.z, j)
    }
  }
  _angRow(a, b, d, bias, j) {
    const wr = _x1.copy(b.ang).sub(a.ang).dot(d)
    _x2.copy(d).applyMatrix3(a.IinvW); let k = _x2.dot(d)
    _x2.copy(d).applyMatrix3(b.IinvW); k += _x2.dot(d)
    if (k < 1e-12) return
    const l = (bias - wr) / k
    j._accT += Math.abs(l)
    a.ang.addScaledVector(_x1.copy(d).applyMatrix3(a.IinvW), -l)
    b.ang.addScaledVector(_x1.copy(d).applyMatrix3(b.IinvW), l)
  }
}
const _n = new Vector3(), _d = new Vector3(), _p = new Vector3(), _c1 = new Vector3(), _c2 = new Vector3(), _d1 = new Vector3(), _d2 = new Vector3(), _r = new Vector3()
const _rel = new Vector3(), _bn = new Vector3(), _sp = new Vector3(), _tmp = new Vector3(), _x1 = new Vector3(), _x2 = new Vector3(), _J = new Vector3()
const _gw = new Vector3(), _gL = new Vector3(), _gt = new Vector3(), _Rt = new Matrix3()
const _pa3 = new Vector3(), _pb3 = new Vector3(), _err = new Vector3(), _w = new Vector3(), _aA = new Vector3(), _aB = new Vector3(), _e = new Vector3(), _u = new Vector3(), _vv = new Vector3()
const X_ = new Vector3(1, 0, 0), Y_ = new Vector3(0, 1, 0), Z_ = new Vector3(0, 0, 1)
const _qd = new Quaternion(), _qb = new Quaternion()
const _pa = [], _pb = []
