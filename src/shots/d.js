// LANE D — Act III: the test changes. Worlds: caldera, towers, rift, citadel, ember (D01..D06, D08; D07 + D09 are the lead's).
// Every shot is a deterministic function of the update sequence (fixed dt 1/240, replayed from 0 after reset()).
// Rigs / sets are used through the small adapters below, which fall back to stand-ins if a rig is missing.
import * as THREE from 'three'
import { PROMPT } from '../timeline.js'
import * as CM from '../sets/common.js'

const { Vector3: V3, Quaternion: Q4 } = THREE
const TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const rng = (t, a, b) => clamp((t - a) / (b - a))
const sm = (t, a, b) => smooth(rng(t, a, b))
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const noise1 = (t, seed = 0) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1 }
const v3 = (x = 0, y = 0, z = 0) => new V3(x, y, z)
const env = (t, t0, rise, fall) => (t < t0 ? 0 : t < t0 + rise ? (t - t0) / rise : Math.exp(-(t - t0 - rise) / fall)) // fast attack, exp decay
const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const PRE = 1.4 // seconds of warm-up a rider runs before shot time 0, so the first frame has a settled lean

// ================================================================ adapters
function standInPelican(variant) {
  const g = new THREE.Group()
  const s = variant === 'chick' ? 0.45 : 1
  const mat = new THREE.MeshStandardMaterial({ color: variant === 'overfit' ? 0x15151a : variant === 'chick' ? 0xcfcccc : 0xf2eee8, metalness: variant === 'overfit' ? 1 : 0, roughness: 0.3 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2 * s, 0.45 * s, 4, 10), mat); body.position.y = 0.65 * s; body.rotation.x = Math.PI / 2.6; body.castShadow = true; g.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 12, 8), mat); head.position.set(0, 1.15 * s, 0.25 * s); g.add(head)
  const socks = {}
  for (const n of ['pouch', 'billTip', 'head', 'wingTipL', 'wingTipR', 'back', 'chest', 'tail', 'footL', 'footR']) { const o = new THREE.Object3D(); g.add(o); socks[n] = o }
  socks.head.position.copy(head.position); socks.billTip.position.set(0, 1.1 * s, 0.7 * s)
  return { object: g, reset() {}, update() {}, socket: (n) => socks[n] || null, setBandage() {}, setGlitch() {}, setPouchGlow() {}, dispose() {} }
}
function mkPelican(k, variant, seed) {
  try { return k.pelican.createPelican({ variant, seed }) } catch (e) { console.warn('D: pelican stand-in', e.message); return standInPelican(variant) }
}
function standInBike(kind) {
  const g = new THREE.Group()
  const m = new THREE.MeshStandardMaterial({ color: kind === 'gold' ? 0xd9a520 : 0xc0392b, roughness: 0.5, metalness: kind === 'gold' ? 1 : 0 })
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515 })
  const wheel = () => { const w = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.026, 8, 24), tyre); w.rotation.y = Math.PI / 2; w.castShadow = true; return w }
  const wf = wheel(), wr = wheel(); wf.position.set(0, 0.25, 0.425); wr.position.set(0, 0.25, -0.425); g.add(wf, wr)
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.9), m); bar.position.set(0, 0.5, 0); g.add(bar)
  return { object: g, kind, set(s) { wf.rotation.x = s.wheelF || 0; wr.rotation.x = s.wheelR || 0 }, anchors(out = {}) { return out }, update() {}, dispose() {} }
}
function mkBike(k, kind, opts = {}) {
  try { const b = k.bike.createBike({ kind, ...opts }); b.object = b.object || b.root; return b } catch (e) { console.warn('D: bike stand-in', kind, e.message); return standInBike(kind) }
}
const ANC = { seat: [0, 0.66, -0.2], gripL: [0.24, 0.85, 0.17], gripR: [-0.24, 0.85, 0.17], pedalL: [0.115, 0.14, -0.2], pedalR: [-0.115, 0.4, 0.04], basket: [0, 0.76, 0.43] }
function bikeAnchors(bike, out) { // fills out.{seat,pedalL,pedalR,gripL,gripR,basket} (world), falling back to constants
  bike.object.updateMatrixWorld(true)
  let ok = false
  if (typeof bike.anchors === 'function') { try { bike.anchors(out); ok = !!out.seat } catch (e) { ok = false } }
  if (!ok) for (const n in ANC) (out[n] ||= v3()).set(...ANC[n]).applyMatrix4(bike.object.matrixWorld)
  return out
}
function groundFn(set, extra) {
  const n = v3(), o = { y: 0, nx: 0, ny: 1, nz: 0 }
  return (x, z) => { o.y = set.heightAt(x, z) + (extra ? extra(x, z) : 0); set.normalAt(x, z, n); o.nx = n.x; o.ny = n.y; o.nz = n.z; return o }
}
function layout(set) { // riding frame: f = forward, l = rider's left (+X when yaw = 0)
  const r = set.riding || [0, 0, -1]
  return { yaw: Math.atan2(r[0], r[2]) }
}
class Path {
  constructor(ox, oz, yaw) { this.ox = ox; this.oz = oz; this.yaw = yaw; this.fx = Math.sin(yaw); this.fz = Math.cos(yaw); this.lx = Math.cos(yaw); this.lz = -Math.sin(yaw) }
  pos(s, lat, out = v3()) { return out.set(this.ox + this.fx * s + this.lx * lat, 0, this.oz + this.fz * s + this.lz * lat) }
  prog(x, z) { return (x - this.ox) * this.fx + (z - this.oz) * this.fz }
  latOf(x, z) { return (x - this.ox) * this.lx + (z - this.oz) * this.lz }
}
const _pp = v3()
// pure pursuit along lat(s, t); returns controller (t, S, inp) -> inp
function follow(path, lat, speed, skill = () => 1, ldMin = 1.5) {
  return (t, S, inp) => {
    const s = path.prog(S.x, S.z)
    const ld = clamp(0.9 + 0.35 * S.speed, ldMin, 6)
    path.pos(s + ld, lat(s + ld, t), _pp)
    const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), lx = Math.cos(S.yaw), lz = -Math.sin(S.yaw)
    const ex = _pp.x - S.x, ez = _pp.z - S.z
    const alpha = Math.atan2(ex * lx + ez * lz, ex * fx + ez * fz)
    inp.steer = clamp((2 * Math.sin(alpha)) / ld / 0.5, -1, 1)
    inp.targetSpeed = speed(t); inp.skill = skill(t)
    return inp
  }
}

// ================================================================ timing helpers
class Script { // timed callbacks in sim time
  constructor(items) { this.items = items.slice().sort((a, b) => a[0] - b[0]); this.i = 0 }
  reset() { this.i = 0 }
  run(s) { while (this.i < this.items.length && this.items[this.i][0] <= s + 1e-9) this.items[this.i++][1](s) }
}
// sim-time clock: rate(s) is a function of SIM time; real t <-> sim s tables at 1/240
function makeClock(rate, dur) {
  const h = 1 / 240, n = Math.ceil(dur / h) + 2, S = new Float32Array(n + 1)
  for (let i = 0; i < n; i++) S[i + 1] = S[i] + rate(S[i]) * h
  return {
    rate, S, h,
    s(t) { const f = clamp(t / h, 0, n - 1), i = Math.floor(f); return lerp(S[i], S[i + 1], f - i) },
    rateAt(t) { return rate(this.s(t)) },
    t(s) { let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m } return (lo + (s - S[lo]) / Math.max(1e-9, S[lo + 1] - S[lo])) * h },
  }
}
const IDENT_CLOCK = { s: (t) => t, t: (s) => s, rateAt: () => 1 }

// ---- unicycle core (shared by the rider and by the module-level dry run that places sound events)
function uniInit(c, th0, v0) { return { th: th0, w: 0, v: v0, wheel: 0, buf: [], noise: 0, rand: mulberry32(c.seed), age: 0, fallen: false, fallAge: -1, hit: false, hitAge: -1, tipRoll: 0, tipV: 0 } }
function uniSub(u, c, h) {
  const G = 9.81, H = 0.85
  u.age += h
  let a = 0
  if (!u.fallen) {
    const delay = lerp(c.delay0, c.delay1, clamp(u.age / c.dur))
    u.buf.push(u.th, u.w)
    const kk = Math.max(0, u.buf.length / 2 - 1 - Math.round(delay / h)) * 2
    u.noise += (-u.noise * 8 + (u.rand() - 0.5) * 60) * h
    a = c.kp * u.buf[kk] + c.kd * u.buf[kk + 1] + (u.v - c.vt) * 0.35 + u.noise * lerp(c.noise0, c.noise1, clamp(u.age / c.dur))
    a = clamp(a, -14, 14)
    if (c.kick && u.age >= c.kick.t && u.age < c.kick.t + 0.12) a += c.kick.a
  }
  if (!u.hit) {
    u.w += ((G / H) * Math.sin(u.th) - (a / H) * Math.cos(u.th)) * h; u.th += u.w * h
    if (!u.fallen) u.v += a * h; else u.v *= 1 - 0.9 * h
    if (!u.fallen && Math.abs(u.th) > c.failTh) { u.fallen = true; u.fallAge = u.age }
    if (u.fallen && Math.abs(u.th) > 1.42) { u.hit = true; u.hitAge = u.age; u.th = Math.sign(u.th) * 1.42; u.w = 0; u.tipRoll = 0.04; u.tipV = 0 }
  } else {
    // the empty unicycle keeps rolling, loses speed, then falls over sideways
    u.v *= 1 - 0.55 * h
    u.tipV += (G / 0.3) * Math.sin(u.tipRoll) * h; u.tipRoll += u.tipV * h
    if (u.tipRoll > 1.42) { u.tipRoll = 1.42; if (u.tipV > 0) u.tipV = -u.tipV * 0.25; if (Math.abs(u.tipV) < 0.4) u.tipV = 0 }
  }
}
function uniDry(c, v0, dur = 8) { const u = uniInit(c, c.th0 ?? 0.15, v0), h = 1 / 240; for (let i = 0; i < dur * 240; i++) uniSub(u, c, h); return u }

// ---- kinematic mover (NANO's trike): same interface as the bike sim, no balance
function createKinSim(path, lat, speed, ground, o = {}) {
  const R = o.wheelRadius ?? 0.16, L = o.wheelbase ?? 0.4
  const S = { x: 0, y: 0, z: 0, yaw: path.yaw, pitch: 0, lean: 0, leanRate: 0, steer: 0, speed: 0, crank: 0, wheelF: 0, wheelR: 0, bumpY: 0, bumpV: 0, pitchBump: 0, fallen: false, clunk: 0, time: 0, roundness: 1, yawRate: 0 }
  const sim = {
    state: S,
    reset(st = {}) { Object.assign(S, st) },
    step(dt, inp) {
      S.time += dt
      const t = S.time + (o.t0 || 0)
      S.speed = speed(t)
      const s = path.prog(S.x, S.z) + S.speed * dt
      const l0 = lat(s, t), l1 = lat(s + 0.5, t)
      path.pos(s, l0, _pp); S.x = _pp.x; S.z = _pp.z
      const dyaw = Math.atan2(l1 - l0, 0.5)
      S.yaw = path.yaw + dyaw // lat is measured to the left: yaw grows when the path bends left
      S.steer = clamp(dyaw * 2, -0.5, 0.5)
      const a = ground(S.x - Math.sin(S.yaw) * L / 2, S.z - Math.cos(S.yaw) * L / 2).y, b = ground(S.x + Math.sin(S.yaw) * L / 2, S.z + Math.cos(S.yaw) * L / 2).y
      S.y = (a + b) / 2; S.pitch = Math.atan2(b - a, L)
      S.wheelF += (S.speed / R) * dt; S.wheelR = S.wheelF; S.crank = S.wheelF
    },
    applyTo(target) {
      const obj = target.object || target
      obj.position.set(S.x, S.y, S.z)
      _q1.setFromAxisAngle(_AXy, S.yaw); _q2.setFromAxisAngle(_AXx, -S.pitch); _q1.multiply(_q2); obj.quaternion.copy(_q1)
      target.set?.({ steer: S.steer, crank: S.crank, wheelF: S.wheelF, wheelR: S.wheelR })
    },
  }
  return sim
}

// ================================================================ the rider: bikesim + bike + pelican (+ NANO in the basket)
const _q1 = new Q4(), _q2 = new Q4(), _AXx = v3(1, 0, 0), _AXy = v3(0, 1, 0), _AXz = v3(0, 0, 1)
class Rider {
  constructor(k, scene, set, o) {
    this.k = k; this.set = set; this.o = o; this.scene = scene
    this.pel = mkPelican(k, o.variant || 'hero', o.seed || 1)
    this.bike = mkBike(k, o.bike || 'kid', { seed: o.seed || 1, basket: !!o.nano, paint: o.paint })
    scene.add(this.bike.object, this.pel.object)
    if (o.nano) { this.nano = mkPelican(k, 'chick', 5); scene.add(this.nano.object) }
    if (o.uni) { this.ubike = mkBike(k, 'unicycle', { seed: o.seed || 1, paint: o.uni.paint }); this.ubike.object.visible = false; scene.add(this.ubike.object) }
    this.ground = o.ground || groundFn(set)
    this.A = {}; this.ride = { seat: v3(), pedalL: v3(), pedalR: v3(), gripL: v3(), gripR: v3() }
    this.gL = v3(); this.gR = v3()
    this.st = { action: 'ride', phase: 0, ride: this.ride, emotion: {} }
    this.nst = { action: 'sit', emotion: {} }
    this.emo = {}; this.nemo = {}; this.lookT = null; this.nlookT = null; this.wing = null; this.nwing = null
    this.noL = false; this.noR = false; this.crouch = 0; this.lean = 0; this.bill = undefined; this.fluff = undefined; this.liftSeat = 0
    this.pos = v3(); this.vel = v3(); this.manual = null; this.mode = 'bike'; this.u = null
    this.seatLocal = v3(); this.pedalSpread = 0
    this.sinceHit = 0; this.bn = 0
    this.reset()
  }
  dispose() { this.pel.dispose?.(); this.bike.dispose?.(); this.nano?.dispose?.(); this.ubike?.dispose?.() }
  simOpts() { const o = this.o; return { ground: this.ground, seed: o.seed || 1, maxSpeed: o.maxSpeed ?? 14, accel: o.accel ?? 7, ...(o.simOpts || {}) } }
  startSim(st) {
    if (this.o.kin) { this.sim = createKinSim(this.o.path, this.o.lat, this.o.speed, this.ground, this.o.kin); this.sim.reset(st); this.sim.state.time = -PRE } else this.sim = this.k.bikesim.createBikeSim({ ...this.simOpts(), ...st })
  }
  reset() {
    const o = this.o, P = o.path
    this.mode = 'bike'; this.u = null; this.manual = null; this.n = 0; this.dtAcc = 0; this.s = 0; this.yOff = 0; this.bu = 0; this.bn = 0
    if (this.nano) this.nano.object.visible = true
    this.bike.object.visible = true; if (this.ubike) this.ubike.object.visible = false
    this.pel.object.visible = true
    this.pel.setGlitch?.(0)
    this.emo = {}; this.nemo = {}; this.lookT = null; this.nlookT = null; this.wing = null; this.nwing = null
    this.noL = this.noR = false; this.crouch = 0; this.lean = 0; this.bill = undefined; this.fluff = undefined; this.liftSeat = 0
    this.pel.reset(); this.nano?.reset()
    const v0 = o.speed(-PRE), sStart = (o.s0 || 0) - v0 * PRE
    P.pos(sStart, o.lat(sStart, -PRE), _pp)
    this.startSim({ x: _pp.x, z: _pp.z, yaw: P.yaw, speed: v0 })
    this.ctl = o.ctl || follow(P, o.lat, o.speed, o.skill || (() => 1))
    this.inp = {}
    const steps = Math.round(PRE * 240)
    for (let i = 0; i < steps; i++) this.sim.step(1 / 240, this.ctl(-PRE + i / 240, this.sim.state, this.inp))
    for (let i = 0; i < 12; i++) this.pose(0, 1 / 60, true)
  }
  update(s, dt) {
    this.s = s
    if (this.mode === 'bike' && !this.manual) this.sim.step(dt, this.ctl(s, this.sim.state, this.inp))
    else if (this.mode === 'uni') this.stepUni(s, dt)
    this.dtAcc += dt
    if ((++this.n & 3) === 0) { this.pose(s, this.dtAcc); this.dtAcc = 0 }
  }
  // ---------------------------------------------------------------- unicycle: inverted pendulum with a delayed, noisy controller
  startUni(s, c) {
    const S = this.sim.state
    this.mode = 'uni'
    this.bike.object.visible = false; this.ubike.object.visible = true
    if (this.nano) this.nano.object.visible = false
    this.u = { ...uniInit(c, c.th0 ?? 0.15, c.v0), x: S.x, z: S.z, yaw: S.yaw, roll: 0, rollV: 0, acc: 0, c, t0: s, wob: 0 }
  }
  stepUni(s, dt) {
    const u = this.u, c = u.c, h = 1 / 240
    u.acc += dt
    while (u.acc >= h - 1e-9) {
      u.acc -= h
      uniSub(u, c, h)
      // heading follows the path; lateral roll from the turn plus the wobble
      const P = this.o.path, sp = P.prog(u.x, u.z), ld = 2.5 + u.v * 0.4
      P.pos(sp + ld, this.o.lat(sp + ld, s), _pp)
      const ang = Math.atan2(_pp.x - u.x, _pp.z - u.z)
      let de = ang - u.yaw; while (de > Math.PI) de -= TAU; while (de < -Math.PI) de += TAU
      const yawRate = clamp(1.6 * de, -0.8, 0.8) * (u.hit ? 0 : 1)
      u.yaw += yawRate * h
      u.x += Math.sin(u.yaw) * u.v * h; u.z += Math.cos(u.yaw) * u.v * h
      u.wheel += (u.v / 0.25) * h
      const rollTarget = clamp((u.v * yawRate) / 9.81, -0.5, 0.5) * 1.4
      u.rollV += (-60 * (u.roll - rollTarget) - 9 * u.rollV) * h; u.roll += u.rollV * h
      u.wob = noise1(u.age * 6, c.seed) * (u.fallen ? 0 : 1)
    }
  }
  // ---------------------------------------------------------------- pose
  pose(s, dt, warm = false) {
    const p = this.pel, st = this.st, R = this.ride, A = this.A
    let b = this.bike, S = null
    if (this.mode === 'uni') {
      b = this.ubike; const u = this.u
      const gy = this.ground(u.x, u.z).y
      b.object.position.set(u.x, gy, u.z)
      const th = u.hit ? 0 : u.th
      _q1.setFromAxisAngle(_AXy, u.yaw); _q2.setFromAxisAngle(_AXx, th); _q1.multiply(_q2)
      _q2.setFromAxisAngle(_AXz, u.hit ? -u.tipRoll : u.roll + 0.05 * u.wob); _q1.multiply(_q2)
      b.object.quaternion.copy(_q1)
      b.set?.({ wheelF: u.wheel, crank: u.wheel })
      this.pos.copy(b.object.position)
    } else if (this.manual) {
      const m = this.manual
      b.object.position.set(m.x, m.y, m.z)
      _q1.setFromAxisAngle(_AXy, m.yaw); _q2.setFromAxisAngle(_AXx, -m.pitch); _q1.multiply(_q2); _q2.setFromAxisAngle(_AXz, m.lean || 0); _q1.multiply(_q2)
      b.object.quaternion.copy(_q1)
      b.set?.({ steer: m.steer || 0, crank: m.crank, wheelF: m.wheel, wheelR: m.wheel })
      this.pos.copy(b.object.position)
    } else {
      S = this.sim.state
      this.sim.applyTo(b)
      this.pos.set(S.x, S.y + S.bumpY, S.z)
    }
    if (this.yOff) { b.object.position.y += this.yOff; this.pos.y += this.yOff }
    this.bu = (this.bu || 0) + dt
    if (!warm && ((++this.bn | 0) & 3) === 0) { b.update?.(this.bu); this.bu = 0 }
    b.object.updateMatrixWorld(true)
    p.object.position.copy(b.object.position); p.object.quaternion.copy(b.object.quaternion)
    p.object.updateMatrixWorld(true)
    bikeAnchors(b, A)
    R.seat.copy(A.seat); R.pedalL.copy(A.pedalL); R.pedalR.copy(A.pedalR)
    if (this.liftSeat) R.seat.y += this.liftSeat
    if (this.mode === 'uni') { R.gripL = null; R.gripR = null } else {
      R.gripL = this.noL ? null : this.gL.copy(A.gripL); R.gripR = this.noR ? null : this.gR.copy(A.gripR)
    }
    st.emotion = this.emo; st.look = this.lookT || undefined; st.wing = this.wing || undefined; st.crouch = this.crouch; st.lean = this.lean
    st.bill = this.bill; st.fluff = this.fluff
    st.phase = S ? S.crank : 0
    if (!warm) this.o.style?.(s, this, st)
    p.update(dt, st)
    if (this.nano && this.mode === 'bike') {
      const n = this.nano, ns = this.nst
      n.object.position.copy(A.basket); n.object.position.y -= 0.045
      const yaw = S ? S.yaw : this.manual ? this.manual.yaw : 0
      n.object.rotation.set(0, yaw, 0)
      n.object.updateMatrixWorld(true)
      ns.emotion = this.nemo; ns.look = this.nlookT || undefined; ns.wing = this.nwing || undefined
      if (!warm) this.o.nstyle?.(s, this, ns)
      n.update(dt, ns)
    }
  }
  lookAt(p, dy = 0) { if (!p) { this.lookT = null; return } (this.lookT ||= v3()).copy(p); this.lookT.y += dy }
  nlookAt(p, dy = 0) { if (!p) { this.nlookT = null; return } (this.nlookT ||= v3()).copy(p); this.nlookT.y += dy }
  head(out) { this.pel.socket('head')?.getWorldPosition(out) || out.copy(this.pos).y++; return out }
}

// ================================================================ FX helpers
function mkParticles(k, scene, set, preset, max, seed) {
  if (!k.particles) return null
  const ps = k.particles.createParticles(preset, { max, seed })
  ps.ground = groundFn(set)
  scene.add(ps.object)
  return ps
}
const _e = v3(), _d = v3(), _vv = v3()
const emitAt = (ps, s, x, y, z, dx, dy, dz, n, o) => ps && ps.emit(s, _e.set(x, y, z), _d.set(dx, dy, dz), n, o)

// lava geysers: a glowing cone column + point light + particles, all pure functions of sim time
class Geysers {
  constructor(k, scene, set, list, o = {}) {
    this.list = list; this.set = set; this.n = o.cols || 5
    this.cols = []
    const geo = new THREE.CylinderGeometry(0.55, 1, 1, 18, 8, true); geo.translate(0, 0.5, 0)
    for (let i = 0; i < this.n; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        uniforms: { uT: { value: 0 }, uA: { value: 1 }, uSeed: { value: i * 3.7 } },
        vertexShader: 'varying vec2 vUv; varying float vY; void main(){ vUv = uv; vY = position.y; vec3 p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
        fragmentShader: `uniform float uT, uA, uSeed; varying vec2 vUv; varying float vY;
void main(){ float n = sin(vY * 14.0 - uT * 26.0 + vUv.x * 31.4 + uSeed) * 0.5 + 0.5; float m = sin(vY * 31.0 - uT * 41.0 - vUv.x * 18.8) * 0.5 + 0.5;
 float core = smoothstep(0.55, 0.0, vY); vec3 col = mix(vec3(3.2, 0.85, 0.12), vec3(7.0, 3.6, 0.8), core * (0.5 + 0.5 * n));
 float a = (1.0 - smoothstep(0.35, 1.0, vY)) * (0.45 + 0.4 * n + 0.25 * m) * uA; gl_FragColor = vec4(col * a, a); }`,
      })
      const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; scene.add(m)
      const L = new THREE.PointLight(0xff5a14, 0, 28, 2); scene.add(L)
      this.cols.push({ m, L, mat })
    }
    this.geo = geo
    this.ps = mkParticles(k, scene, set, 'lava', 600, 77)
  }
  reset() { this.ps?.reset() }
  emitAll() {}
  burst(s, b) { // emit the droplets
    emitAt(this.ps, s, b.x, this.set.heightAt(b.x, b.z) + 0.1, b.z, 0, 1, 0, b.n || 46, { spread: 0.5, speed: b.speed || 1.3, size: 1.5 })
  }
  update(s) {
    const used = new Set()
    this.list.forEach((b, i) => {
      const a = s - b.t, dur = b.dur || 1.0
      const c = this.cols[i % this.n]
      if (a < 0 || a > dur) return
      used.add(c)
      const up = 1 - Math.pow(1 - clamp(a / 0.22), 3), down = 1 - smooth((a - 0.3) / (dur - 0.3))
      const h = (b.h || 7) * up * (0.55 + 0.45 * down), w = 0.7 * (b.w || 0.55) * (0.6 + 0.4 * down) * (1 + 0.15 * Math.sin(a * 40))
      c.m.visible = true
      c.m.position.set(b.x, this.set.heightAt(b.x, b.z) - 0.1, b.z)
      c.m.scale.set(w, Math.max(0.01, h), w)
      c.mat.uniforms.uA.value = 1.0 * down; c.mat.uniforms.uT.value = a
      c.L.position.set(b.x, this.set.heightAt(b.x, b.z) + 1.5, b.z)
      c.L.intensity = 140 * clamp(up * (0.4 + 0.6 * down))
    })
    for (const c of this.cols) if (!used.has(c)) { c.m.visible = false; c.L.intensity = 0 }
    this.ps?.update(s)
  }
  dispose() { this.geo.dispose(); this.ps?.dispose?.() }
}

// rain: thin additive streaks in a world-fixed lattice that wraps around the camera
function makeRain(n, seed, area = [40, 22, 40], opts = {}) {
  const R = mulberry32(seed), pos = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) { const x = R(), y = R(), z = R(); for (let j = 0; j < 2; j++) { pos.set([x, y, z], (i * 2 + j) * 3); end[i * 2 + j] = j } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
  const u = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uArea: { value: new THREE.Vector3(...area) }, uSpd: { value: opts.speed ?? 26 }, uLen: { value: opts.len ?? 0.9 }, uWind: { value: new THREE.Vector3(...(opts.wind || [-4, 0, 1])) }, uAlpha: { value: opts.alpha ?? 0.3 } }
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `uniform float uTime,uSpd,uLen; uniform vec3 uCam,uArea,uWind; attribute float aEnd; varying float vA;
void main(){ vec3 base = position * uArea; vec3 vel = vec3(uWind.x, -uSpd, uWind.z); base += vel * uTime;
 vec3 w = uCam + mod(base - uCam + uArea * .5, uArea) - uArea * .5; w -= normalize(vel) * aEnd * uLen;
 vec4 mv = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * mv; vA = (1. - aEnd * .8) * smoothstep(80., 5., -mv.z); }`,
    fragmentShader: `uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(vec3(.62,.74,1.) * 1.6, vA * uAlpha); }`,
  })
  const m = new THREE.LineSegments(g, mat); m.frustumCulled = false; m.renderOrder = 12
  m.userData.u = u
  return m
}
// jagged lightning bolt from the sky to target (x,y,z): tube core + wide additive glow + side branches
function makeBolt(seed, x, y, z, top = 70) {
  const R = mulberry32(seed), grp = new THREE.Group()
  const pts = []; const n = 22
  for (let i = 0; i <= n; i++) { const u = i / n, yy = lerp(top, y, u), j = (1 - u * 0.15) * 2.2; pts.push(v3(x + (i === n ? 0 : (R() - 0.5) * j + Math.sin(u * 5 + seed) * 2.5 * (1 - u)), yy, z + (i === n ? 0 : (R() - 0.5) * j * 0.5))) }
  const core = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 90, 0.07, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9, 11), fog: false }))
  const glow = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.1), 60, 0.16, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.7, 2.2), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
  grp.add(core, glow)
  for (let b = 0; b < 4; b++) {
    const i0 = 3 + Math.floor(R() * 14), bp = [pts[i0].clone()]
    let dir = v3(R() - 0.5, -0.5 - R() * 0.4, R() - 0.5).normalize()
    for (let i = 1; i < 6; i++) { bp.push(bp[i - 1].clone().addScaledVector(dir, 2.2 + R() * 2).add(v3((R() - 0.5) * 1.5, 0, (R() - 0.5) * 1.5))) }
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bp), 24, 0.035, 4), core.material))
  }
  grp.traverse((o) => { o.frustumCulled = false })
  grp.userData.dispose = () => grp.traverse((o) => { o.geometry?.dispose?.() })
  return grp
}
function stoneRock(seed, r) {
  const g = new THREE.IcosahedronGeometry(r, 2), R = mulberry32(seed), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const k = 0.78 + R() * 0.45; p.setXYZ(i, p.getX(i) * k * 1.2, p.getY(i) * k * 0.8, p.getZ(i) * k) }
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x1b1a1c, roughness: 0.85, metalness: 0.1 }))
  m.castShadow = m.receiveShadow = true
  return m
}

// ================================================================ camera + post plumbing
function cutCam(cuts, k) {
  return (t, cam) => {
    let a = 0
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i]
      if (t < c.t1 || i === cuts.length - 1) {
        c.f(t, clamp((t - a) / (c.t1 - a)), cam)
        if (c.shake) k.kit.shake(cam, t, c.shake(t), 11, 3)
        k.kit.handheld(cam, t, c.hh ?? 1, 2 + i)
        return
      }
      a = c.t1
    }
  }
}
const aimAt = (k, cam, p, tg, fov) => k.kit.aim(cam, p, tg, fov)
// shake amplitude from a list of impacts [t, amp, decay]
const shakeOf = (list) => (t) => { let a = 0; for (const [t0, amp, dec] of list) if (t >= t0) a += amp * Math.exp(-(t - t0) * (dec ?? 7)); return a }
const flashOf = (list) => (t) => { let a = 0; for (const [t0, amp, dec] of list) if (t >= t0) a += amp * Math.exp(-(t - t0) * (dec ?? 14)); return Math.min(1.2, a) }

// prompt edit drawn big in the sky: erase the old tail with backspaces, then type the new tail
function promptEdit(o, t, base, oldTail, newTail, t0, opts = {}) {
  const bs = opts.bs ?? 0.022, ty = opts.ty ?? 0.045
  const full = base + oldTail, nOld = oldTail.length
  let text, chars
  const tErase = t0 + 0.35, tType = tErase + nOld * bs + 0.12
  if (t < tErase) { text = full; chars = full.length }
  else if (t < tType) { const k = Math.min(nOld, Math.floor((t - tErase) / bs)); text = full; chars = full.length - k }
  else { text = base + newTail; chars = Math.min(text.length, base.length + Math.floor((t - tType) / ty)) }
  const a = opts.alpha ?? 1
  const f = t < tType ? 1 : 1 + 0
  o.prompt(text, chars, t, { size: opts.size ?? 46, y: opts.y ?? 190, alpha: a, glow: 1.4, solidCursor: t < tType + (text.length - base.length) * ty + 0.4 })
  return tType + (newTail.length) * ty
}

// ================================================================ the shared chase (D01..D03)
function chase(k, shot, o) {
  const { kit } = k
  const scene = new THREE.Scene()
  const set = k.sets.buildSet(shot.world, scene, {})
  const L = layout(set)
  const path = new Path(o.ox ?? 0, o.oz ?? 32, L.yaw)
  const lights = kit.worldLights(k.stage, scene, shot.world, { focus: [0, 0, path.oz - 20], shadowSize: o.shadowSize ?? 7, hemi: o.hemi ?? 1.0, sun: o.sun ?? 3.3, sunDir: o.sunDir, sky: 0xa9bde8, groundColor: 0x5a4538 })
  lights.sun.color.lerp(new THREE.Color(1, 1, 1), o.sunWhite ?? 0.8)
  const clock = o.clock || IDENT_CLOCK
  const pel = new Rider(k, scene, set, {
    variant: 'hero', seed: 1, bike: 'kid', nano: o.nano !== false, uni: o.pelUni, path, s0: o.pelS0 ?? 0, lat: o.pelLat, speed: o.pelSpeed, skill: o.pelSkill, maxSpeed: 15, accel: 8,
    style: o.pelStyle, nstyle: o.nanoStyle,
  })
  const ov = new Rider(k, scene, set, {
    variant: 'overfit', seed: 2, bike: 'gold', path, s0: o.ovS0 ?? 0, lat: o.ovLat, speed: o.ovSpeed, skill: o.ovSkill, maxSpeed: 15, accel: 8,
    style: o.ovStyle, uni: o.ovUni,
  })
  ov.pel.setPouchGlow?.(0.55)
  return { scene, set, L, path, lights, pel, ov, clock }
}

// ============================================================ D01 — SLAM: the race, side by side over the lava plain
const D01_LAVA = [
  { t: 0.12, x: 6.4, ahead: 7, h: 8, w: 0.7, dur: 1.2, n: 60 },
  { t: 0.9, x: -7.5, ahead: 8, h: 7, w: 0.6, dur: 1.1, n: 50 },
  { t: 1.55, x: 7.0, ahead: 8, h: 9, w: 0.75, dur: 1.2, n: 60 },
  { t: 2.5, x: -5.5, ahead: 8, h: 8, w: 0.7, dur: 1.1, n: 55 },
  { t: 3.35, x: 6.5, ahead: 8, h: 9, w: 0.8, dur: 1.2, n: 60 },
  { t: 4.45, x: 0.4, ahead: 13, h: 12, w: 1.1, dur: 1.4, n: 80 },
]
export const D01 = {
  events: [
    { t: 0.0, type: 'impact', gain: 1.0 }, { t: 0.0, type: 'wind', dur: 5, gain: 0.55 }, { t: 0.04, type: 'whoosh', dur: 1.2, gain: 0.7 },
    { t: 0.16, type: 'lava', dur: 1.0, gain: 0.8, pan: 0.5 }, { t: 0.94, type: 'lava', dur: 0.9, gain: 0.7, pan: -0.5 },
    { t: 1.35, type: 'whoosh', dur: 0.7, gain: 0.6, pan: 0.3 }, { t: 1.6, type: 'lava', dur: 1.0, gain: 0.9, pan: 0.6 },
    { t: 2.55, type: 'lava', dur: 0.9, gain: 0.8, pan: -0.4 }, { t: 2.7, type: 'whoosh', dur: 0.8, gain: 0.55, pan: -0.2 },
    { t: 3.4, type: 'lava', dur: 1.0, gain: 0.8, pan: 0.5 }, { t: 3.85, type: 'chain', gain: 0.45, pan: -0.3 },
    { t: 4.5, type: 'lava', dur: 1.3, gain: 1.0, pan: 0 }, { t: 4.5, type: 'thud', gain: 0.8 },
  ],
  build(k, shot) {
    let C = null
    const pelLat = (s) => -1.4 + 0.9 * Math.sin((TAU * s) / 44 + 0.2)
    const ovLat = (s) => 1.4 + 0.9 * Math.sin((TAU * s) / 44 + 0.7)
    const pelSpeed = (t) => 11.4 + 0.5 * Math.sin(t * 1.3)
    const ovSpeed = (t) => 11.7 + 0.9 * Math.sin(t * 0.9 + 0.5) + 0.5 * sm(t, 3.2, 4.4)
    C = chase(k, shot, {
      oz: 38, pelLat, ovLat, pelSpeed, ovSpeed, pelS0: 0, ovS0: 0.6,
      pelStyle(s, r) { r.emo = { anger: 0.55, joy: 0.15 + 0.3 * sm(s, 1.5, 3) }; r.crouch = 0.15 },
      nanoStyle(s, r) { r.nemo = { joy: 0.7, shock: 0.25 * sm(s, 3.9, 4.5) }; if (C) r.nlookAt(C.ov.pos, 1.0); r.nwing = { L: { spread: 0.4, raise: 0.4 + 0.3 * Math.sin(s * 9), flap: 0 }, R: { spread: 0.4, raise: 0.4 + 0.3 * Math.sin(s * 9 + 1), flap: 0 } } },
      ovStyle(s, r) { r.emo = { smug: 0.8, anger: 0.2 * sm(s, 3.5, 4.4) }; if (C && s > 3.7) r.lookAt(C.pel.pos, 1.1); else r.lookAt(null) },
    })
    const { scene, set, pel, ov } = C
    const sparks = mkParticles(k, scene, set, 'sparks', 700, 3), dust = mkParticles(k, scene, set, 'dust', 500, 4)
    if (dust) dust.tint.set(0.22, 0.2, 0.21)
    const lavaList = D01_LAVA.map((b) => ({ ...b, z: 38 - 11.5 * b.t - b.ahead }))
    const geys = new Geysers(k, scene, set, lavaList)
    const script = new Script(lavaList.map((b) => [b.t, (s) => geys.burst(s, b)]))
    const mid = v3()
    return {
      scene,
      reset() { pel.reset(); ov.reset(); sparks?.reset(); dust?.reset(); geys.reset(); script.reset() },
      update(t, dt) {
        set.update(t)
        pel.update(t, dt); ov.update(t, dt)
        script.run(t)
        if (dt > 0 && Math.round(t * 240) % 12 === 0) {
          for (const r of [pel, ov]) {
            const S = r.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw)
            emitAt(dust, t, S.x - fx * 0.45, set.heightAt(S.x, S.z) + 0.05, S.z - fz * 0.45, -fx * 0.3, 0.6, -fz * 0.3, 2, { vel: v3(fx * S.speed * 0.15, 0, fz * S.speed * 0.15), size: 0.9 })
          }
          const S = ov.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw)
          emitAt(sparks, t, S.x - fx * 0.5, set.heightAt(S.x, S.z) + 0.15, S.z - fz * 0.5, -fx, 0.5, -fz, 2, { vel: v3(fx * S.speed * 0.4, 0, fz * S.speed * 0.4), speed: 0.6 })
        }
        sparks?.update(t); dust?.update(t); geys.update(t)
        mid.copy(pel.pos).add(ov.pos).multiplyScalar(0.5)
        C.lights.follow(mid)
      },
      camera: cutCam([
        { t1: 1.35, shake: shakeOf([[0, 0.02, 4]]), f(t, u, cam) { const d = lerp(4.6, 7.4, smooth(u)); aimAt(k, cam, [mid.x + 0.5 - u * 0.3, 0.42 + 0.2 * u, mid.z - d], [mid.x, 0.95, mid.z], lerp(50, 40, u)) } },
        { t1: 2.7, f(t, u, cam) { aimAt(k, cam, [mid.x + lerp(5.0, 3.2, u), 0.6 + 0.3 * u, mid.z - lerp(5.5, 8.0, u)], [mid.x - 0.2, 1.0, mid.z], lerp(36, 32, u)) } },
        { t1: 3.85, f(t, u, cam) { aimAt(k, cam, [mid.x - lerp(3.6, 2.2, smooth(u)), 0.45 + 0.2 * u, mid.z - lerp(6.5, 4.2, smooth(u))], [mid.x + 0.3, 1.0, mid.z], lerp(36, 44, u)) } },
        { t1: 9, shake: shakeOf([[4.45, 0.03, 5]]), f(t, u, cam) { aimAt(k, cam, [ov.pos.x - 2.6 + u * 0.7, 1.25, ov.pos.z - 4.9], [ov.pos.x + 0.1, 1.3, ov.pos.z], lerp(22, 18, u)) } },
      ], k),
      post(t) {
        const f = flashOf([[0, 0.8, 10], [4.45, 0.55, 9]])(t)
        return { flash: f, exposure: 1.0 + 0.25 * env(t, 0, 0.02, 0.2), sat: 1.1, lift: [0.01, 0, 0], gain: [1.04, 0.98, 0.94], bars: 0.1, aberr: 0.002 + 0.004 * env(t, 0, 0.01, 0.25), vignette: 0.32 }
      },
      dispose() { pel.dispose(); ov.dispose(); geys.dispose(); sparks?.dispose?.(); dust?.dispose?.() },
    }
  },
}

// ============================================================ D02 — the chain whip, the rock, the ram
const D02_ROCK_T = 1.95, D02_RAM_T = 3.3
export const D02 = {
  events: [
    { t: 0.0, type: 'wind', dur: 5, gain: 0.5 },
    { t: 0.55, type: 'chain', gain: 0.8, pan: -0.3 }, { t: 1.2, type: 'swoosh', gain: 0.6, pan: -0.2 }, { t: 1.5, type: 'swoosh', gain: 0.8, pan: 0 },
    { t: 1.75, type: 'whoosh', dur: 0.4, gain: 0.8, pan: 0.2 }, { t: D02_ROCK_T, type: 'hit', gain: 1.0, pan: 0.4 }, { t: D02_ROCK_T, type: 'spark', dur: 0.9, gain: 0.9, pan: 0.4 },
    { t: 2.35, type: 'chain', gain: 0.45 },
    { t: D02_RAM_T - 0.02, type: 'crash', gain: 0.8, pan: 0.1 }, { t: D02_RAM_T, type: 'hit', gain: 1.0 }, { t: D02_RAM_T + 0.03, type: 'spark', dur: 0.8, gain: 0.8 },
    { t: D02_RAM_T + 0.1, type: 'swoosh', gain: 0.6 }, { t: D02_RAM_T + 0.55, type: 'chirp', n: 2, gain: 0.35, pan: 0.2 },
    { t: 4.25, type: 'whoosh', dur: 0.7, gain: 0.5, pan: -0.3 },
  ],
  build(k, shot) {
    let C = null
    const pelLat = (s, t) => -1.25 + 0.7 * Math.sin((TAU * s) / 46 + 1.0) - 0.9 * env(t, D02_RAM_T - 0.02, 0.12, 0.9)
    const ovLat = (s, t) => {
      const base = 1.7 + 0.5 * Math.sin((TAU * s) / 46 + 1.3) - 1.3 * sm(t, 0.9, 1.7)
      const w = sm(t, 2.6, 3.25) * (1 - sm(t, 3.6, 4.4))
      return lerp(base, pelLat(s, t) + 0.88, w)
    }
    const pelSpeed = (t) => 11.2 - 1.2 * env(t, D02_RAM_T, 0.05, 0.5)
    const ovSpeed = (t) => 11.4 + 0.8 * sm(t, 2.6, 3.3) - 0.5 * sm(t, 3.5, 4.2)
    C = chase(k, shot, {
      oz: 30, pelLat, ovLat, pelSpeed, ovSpeed, pelS0: 0, ovS0: 0.4,
      pelStyle(s, r) {
        const duck = env(s, 1.55, 0.2, 0.4) * (s < 2.4 ? 1 : 0), wince = env(s, D02_RAM_T, 0.05, 0.6)
        r.emo = { anger: 0.35 + 0.2 * sm(s, 2.4, 3), fear: 0.7 * duck, pain: 0.9 * wince }
        r.crouch = 0.1 + 0.9 * duck + 0.6 * wince; r.lean = -0.18 * duck
        if (C && s < 3.3) r.lookAt(C.ov.pos, 1.0); else r.lookAt(null)
        r.fluff = 0.25 + 0.7 * wince
      },
      nanoStyle(s, r) { r.nemo = { fear: 0.7 * env(s, 1.55, 0.15, 0.8), shock: 0.8 * env(s, D02_RAM_T, 0.05, 0.9), joy: 0.2 }; if (C) r.nlookAt(C.ov.pos, 1.0) },
      ovStyle(s, r) {
        const wind = sm(s, 0.9, 1.45), lash = sm(s, 1.45, 1.68)
        r.noR = s > 0.6
        const sp = sm(s, 0.55, 0.95) * (1 - sm(s, 2.5, 3.0))
        r.wing = { R: { spread: sp, raise: lerp(0.2, 1.1, wind) * (1 - lash) + lash * -0.35 + 0.15 * sm(s, 2.1, 2.6), flap: 0.35 * sm(s, 1.3, 1.5) * (1 - lash) * Math.sin(s * 18) } }
        r.emo = { smug: 0.85, anger: 0.4 * sm(s, 1.4, 1.7) }
        if (C) r.lookAt(C.pel.pos, 1.0)
      },
    })
    const { scene, set, pel, ov } = C
    const rope = new k.verlet.Rope(20, 0.17, v3(0, 2, 0), v3(0, -1, 0), { radius: 0.02, damping: 0.5, iterations: 12 })
    rope.ground = groundFn(set); rope.groundOffset = 0.02
    const chain = k.verlet.createChainMesh(rope, { linkLen: 0.15, width: 0.05, thick: 0.014 })
    scene.add(chain)
    const pin = v3(), hand = v3()
    rope.pin(0, pin)
    const rock = stoneRock(9, 0.55); scene.add(rock)
    const sparks = mkParticles(k, scene, set, 'sparks', 900, 3), dust = mkParticles(k, scene, set, 'dust', 400, 4), feath = mkParticles(k, scene, set, 'feathers', 60, 5)
    if (dust) dust.tint.set(0.22, 0.2, 0.21)
    const lavaList = [{ t: 0.3, x: -8, z: 10, h: 7, w: 0.6, dur: 1.1 }, { t: 2.2, x: 8.5, z: -8, h: 9, w: 0.8, dur: 1.2 }, { t: 4.1, x: -7, z: -20, h: 8, w: 0.7, dur: 1.1 }]
    const lava = new Geysers(k, scene, set, lavaList, { cols: 3 })
    const rockSphere = rope.addSphere(v3(), 0.55)
    const rockPos = v3(), mid = v3()
    const st = { kicked: false, rockSet: false, rammed: false }
    const script = new Script(lavaList.map((b) => [b.t, (s) => lava.burst(s, b)]))
    const initRope = () => {
      ov.pel.object.updateMatrixWorld(true)
      const tip = ov.pel.socket('wingTipR')
      if (tip) tip.getWorldPosition(hand); else hand.copy(ov.pos).add(v3(-0.5, 1.0, 0))
      const S = ov.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw)
      for (let i = 0; i < rope.n; i++) {
        const k3 = i * 3
        rope.p[k3] = hand.x - fx * i * 0.14; rope.p[k3 + 1] = Math.max(hand.y - i * 0.05, set.heightAt(hand.x, hand.z) + 0.03); rope.p[k3 + 2] = hand.z - fz * i * 0.14
        rope.q[k3] = rope.p[k3] + fx * S.speed / 240; rope.q[k3 + 1] = rope.p[k3 + 1]; rope.q[k3 + 2] = rope.p[k3 + 2] + fz * S.speed / 240
      }
      rope.acc = 0; rope.time = 0
      // rock: where PEL will be at the crack (straight run), one metre and a half beyond him toward the camera
      const zc = pel.sim.state.z - 11.2 * (D02_ROCK_T), xc = pel.sim.state.x + 1.7
      rockPos.set(xc, set.heightAt(xc, zc) + 0.18, zc - 0.25)
      rock.position.copy(rockPos); rock.rotation.y = 1.3
      rockSphere.c.set(rockPos.x, rockPos.y + 0.1, rockPos.z)
    }
    initRope()
    return {
      scene,
      reset() {
        pel.reset(); ov.reset(); sparks?.reset(); dust?.reset(); feath?.reset(); lava.reset(); script.reset()
        initRope(); st.kicked = false; st.rammed = false
      },
      update(t, dt) {
        set.update(t)
        pel.update(t, dt); ov.update(t, dt)
        script.run(t)
        ov.pel.object.updateMatrixWorld(true)
        const tip = ov.pel.socket('wingTipR')
        if (tip) tip.getWorldPosition(hand); else hand.copy(ov.pos).add(v3(-0.5, 1.0, 0))
        pin.copy(hand)
        if (!st.kicked && t >= 1.62) { st.kicked = true; const dir = rockPos.clone().sub(hand).normalize(); for (let i = 6; i < rope.n; i++) rope.kick(i, dir.clone().multiplyScalar(4 + 16 * (i / rope.n))) }
        if (dt > 0) rope.step(1 / 240)
        if (Math.round(t * 240) % 4 === 0) chain.userData.update()
        if (Math.abs(t - D02_ROCK_T) < 0.5 / 240 + 1e-6) emitAt(sparks, t, rockPos.x - 0.2, rockPos.y + 0.2, rockPos.z, 1, 0.6, 0.2, 80, { speed: 1.3, vel: v3(0, 0, -9) })
        if (!st.rammed && t >= D02_RAM_T) {
          st.rammed = true
          const m = pel.pos.clone().add(ov.pos).multiplyScalar(0.5)
          pel.sim.state.leanRate -= 1.6
          emitAt(sparks, t, m.x, m.y + 0.35, m.z, 0, 1, 0, 140, { speed: 1.2, spread: 1.2, vel: v3(0, 0, -9) })
          emitAt(feath, t, pel.pos.x - 0.1, pel.pos.y + 0.9, pel.pos.z, 0.6, 0.8, 0.1, 40, { speed: 1.6, vel: v3(0, 0, -6) })
        }
        if (dt > 0 && Math.round(t * 240) % 12 === 0) {
          for (const r of [pel, ov]) { const S = r.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); emitAt(dust, t, S.x - fx * 0.45, set.heightAt(S.x, S.z) + 0.05, S.z - fz * 0.45, 0, 0.7, 0, 2, { vel: v3(fx * S.speed * 0.15, 0, fz * S.speed * 0.15), size: 0.9 }) }
          if (t > D02_RAM_T) { const S = ov.sim.state; emitAt(sparks, t, S.x, set.heightAt(S.x, S.z) + 0.1, S.z, 0.3, 0.4, 1, 2, { speed: 0.5, vel: v3(0, 0, -8) }) }
        }
        sparks?.update(t); dust?.update(t); feath?.update(t); lava.update(t)
        mid.copy(pel.pos).add(ov.pos).multiplyScalar(0.5)
        C.lights.follow(mid)
      },
      camera: cutCam([
        { t1: 1.25, f(t, u, cam) { aimAt(k, cam, [ov.pos.x + 3.0 - 0.7 * u, 0.75, ov.pos.z - 4.2], [ov.pos.x + 0.35, 1.25, ov.pos.z + 0.2], lerp(34, 28, u)) } },
        { t1: 2.45, shake: shakeOf([[D02_ROCK_T, 0.018, 8]]), f(t, u, cam) { aimAt(k, cam, [mid.x + 5.2, 1.0, mid.z - lerp(5.0, 7.0, smooth(u))], [mid.x - 0.3, 1.0, mid.z], lerp(34, 38, u)) } },
        { t1: 3.25, f(t, u, cam) { aimAt(k, cam, [pel.pos.x + 2.6, 1.0 + 0.1 * u, pel.pos.z - lerp(3.2, 2.4, u)], [pel.pos.x, 1.15, pel.pos.z + 0.2], lerp(26, 22, u)) } },
        { t1: 4.15, shake: shakeOf([[D02_RAM_T, 0.035, 6]]), f(t, u, cam) { aimAt(k, cam, [mid.x + 4.6, 0.9 + 0.5 * u, mid.z - lerp(5.2, 4.2, u)], [mid.x, 0.95, mid.z], lerp(36, 34, u)) } },
        { t1: 9, f(t, u, cam) { aimAt(k, cam, [pel.pos.x + 1.9 - 0.4 * u, 1.05, pel.pos.z - 3.0], [pel.pos.x - 0.1, 1.2, pel.pos.z], lerp(30, 24, u)) } },
      ], k),
      post(t) {
        const f = flashOf([[D02_ROCK_T, 0.22, 20], [D02_RAM_T, 0.35, 16]])(t)
        return { flash: f, sat: 1.1, lift: [0.01, 0, 0], gain: [1.04, 0.98, 0.94], bars: 0.1, aberr: 0.0015 + 0.005 * env(t, D02_RAM_T, 0.02, 0.2), vignette: 0.32 }
      },
      dispose() { pel.dispose(); ov.dispose(); lava.dispose(); sparks?.dispose?.(); dust?.dispose?.(); feath?.dispose?.(); chain.geometry.dispose(); rock.geometry.dispose() },
    }
  },
}

// ============================================================ D03 — "...in a lightning storm": wheat, lightning, the lead
const D03_STRIKE = 3.1
const D03_FLASHES = [[0.0, 0.9, 7], [0.5, 0.5, 14], [1.35, 0.7, 10], [D03_STRIKE, 1.2, 9], [D03_STRIKE + 0.28, 0.5, 14], [4.7, 0.35, 8], [5.4, 0.3, 9]]
export const D03 = {
  events: [
    { t: 0.0, type: 'zap', gain: 0.9 }, { t: 0.0, type: 'wind', dur: 6, gain: 0.7 },
    { t: 0.5, type: 'glitch', dur: 0.4, gain: 0.5 }, { t: 1.35, type: 'enter', gain: 0.9 }, { t: 1.4, type: 'whoosh', dur: 0.9, gain: 0.6, pan: 0.3 },
    { t: 2.3, type: 'whoosh', dur: 0.7, gain: 0.5, pan: -0.3 }, { t: 2.9, type: 'thunder', gain: 0.45 },
    { t: D03_STRIKE, type: 'zap', gain: 1.0 }, { t: D03_STRIKE + 0.03, type: 'thunder', gain: 1.0 }, { t: D03_STRIKE + 0.05, type: 'glitch', dur: 1.2, gain: 0.8 }, { t: D03_STRIKE + 0.1, type: 'spark', dur: 1.2, gain: 0.8 },
    { t: 4.0, type: 'whoosh', dur: 0.8, gain: 0.55, pan: 0.2 }, { t: 4.7, type: 'thunder', gain: 0.55 }, { t: 5.3, type: 'chirp', n: 3, gain: 0.35, pan: 0.3 },
  ],
  build(k, shot) {
    let C = null
    const trk = (z) => 1.6 * Math.sin(z * 0.03) + 0.5 * Math.sin(z * 0.11 + 1)
    const pelLat = (s) => -(trk(39 - s) + 0.7)
    const ovLat = (s) => -(trk(39 - s) - 0.7)
    const pelSpeed = (t) => 8.4 + 1.4 * sm(t, D03_STRIKE, D03_STRIKE + 1.2)
    const ovSpeed = (t) => 8.8 - 5 * sm(t, D03_STRIKE + 0.1, D03_STRIKE + 1.4) + 0.6 * sm(t, D03_STRIKE + 2, 6)
    C = chase(k, shot, {
      oz: 39, pelLat, ovLat, pelSpeed, ovSpeed, pelS0: 0, ovS0: 1.0, hemi: 0.5, sun: 1.6, shadowSize: 8,
      ovSkill: (t) => (t < D03_STRIKE ? 1 : 0.2 + 0.8 * sm(t, D03_STRIKE + 1.8, D03_STRIKE + 3.2)),
      pelStyle(s, r) { r.emo = { anger: 0.4, joy: 0.2 * sm(s, D03_STRIKE, 4.5), shock: 0.5 * env(s, D03_STRIKE, 0.05, 0.4) }; r.lookAt(null); r.crouch = 0.2; r.fluff = 0.5 },
      nanoStyle(s, r) { r.nemo = { fear: 0.6, shock: 0.8 * env(s, D03_STRIKE, 0.05, 0.8) }; if (C) r.nlookAt(C.ov.pos, 1.0); r.nwing = { L: { spread: 0.3, raise: 0.3, flap: 0 }, R: { spread: 0.3, raise: 0.3, flap: 0 } } },
      ovStyle(s, r) {
        const zap = env(s, D03_STRIKE, 0.04, 0.9)
        r.emo = { smug: 0.8 * (1 - zap), shock: 0.9 * zap, pain: 0.5 * zap }
        r.fluff = 0.9 * zap; r.crouch = 0.4 * zap
        if (C && s > D03_STRIKE + 0.6) r.lookAt(C.pel.pos, 1.0); else r.lookAt(null)
        r.pel.setGlitch?.(clamp(0.95 * zap + 0.25 * (s > D03_STRIKE ? 1 : 0) * (1 - sm(s, D03_STRIKE + 1.5, D03_STRIKE + 4))))
      },
    })
    const { scene, set, pel, ov } = C
    const sparks = mkParticles(k, scene, set, 'sparks', 800, 3)
    const chaff = mkParticles(k, scene, set, 'dust', 700, 8); if (chaff) chaff.tint.set(0.78, 0.62, 0.3)
    const rain = makeRain(1800, 5, [44, 24, 44], { alpha: 0.32 }); scene.add(rain)
    const flashLight = new THREE.DirectionalLight(0xb8c8ff, 0); flashLight.position.set(-10, 30, 14); scene.add(flashLight)
    const bolt = new THREE.Group(); bolt.visible = false; scene.add(bolt)
    const mid = v3(), camP = v3()
    const trkC = (z) => 1.6 * Math.sin(z * 0.03) + 0.5 * Math.sin(z * 0.11 + 1)
    const camCuts = cutCam([
      { t1: 1.5, f(t, u, cam) { const z = mid.z - lerp(5.0, 6.2, u); aimAt(k, cam, [trkC(z), 0.8 + 0.3 * u, z], [mid.x, 1.0, mid.z], lerp(46, 40, u)) } },
      { t1: 2.95, f(t, u, cam) { const z = mid.z - lerp(6.5, 8.5, smooth(u)); aimAt(k, cam, [trkC(z) + 0.9, 1.7, z], [mid.x, 0.95, mid.z], lerp(34, 38, u)) } },
      { t1: 4.3, shake: shakeOf([[D03_STRIKE, 0.04, 6]]), f(t, u, cam) { const z = ov.pos.z - lerp(3.8, 5.0, u); aimAt(k, cam, [trkC(z) + 0.2, 1.1, z], [ov.pos.x, 1.0, ov.pos.z], lerp(30, 38, u)) } },
      { t1: 9, f(t, u, cam) { const z = pel.pos.z - lerp(3.8, 4.6, u); aimAt(k, cam, [trkC(z) - 0.2, 1.0, z], [pel.pos.x, 1.0, pel.pos.z], lerp(30, 26, u)) } },
    ], k)
    let boltBuilt = false
    return {
      scene,
      reset() { pel.reset(); ov.reset(); sparks?.reset(); chaff?.reset(); boltBuilt = false; bolt.visible = false },
      update(t, dt) {
        set.update(t)
        pel.update(t, dt); ov.update(t, dt)
        if (dt > 0 && Math.round(t * 240) % 8 === 0) {
          for (const r of [pel, ov]) { const S = r.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); emitAt(chaff, t, S.x - fx * 0.2, set.heightAt(S.x, S.z) + 0.25, S.z - fz * 0.2, -fx * 0.2, 0.9, -fz * 0.2, 3, { spread: 1.2, vel: v3(fx * S.speed * 0.2, 0, fz * S.speed * 0.2), speed: 0.8, size: 0.7 }) }
        }
        if (t >= D03_STRIKE && !boltBuilt) {
          boltBuilt = true
          const S = ov.sim.state
          const nb = makeBolt(11, S.x, ov.pos.y + 1.2, S.z - 0.2)
          bolt.traverse((o) => o.geometry?.dispose?.()); bolt.clear(); while (nb.children.length) bolt.add(nb.children[0])
          emitAt(sparks, t, S.x, ov.pos.y + 0.9, S.z, 0, 1, 0, 160, { speed: 1.4, spread: 1.4, vel: v3(Math.sin(S.yaw) * 6, 0, Math.cos(S.yaw) * 6) })
        }
        const bt = t - D03_STRIKE
        bolt.visible = bt >= 0 && bt < 0.34 && (bt < 0.12 || Math.floor(bt * 60) % 2 === 0)
        flashLight.intensity = 9 * flashOf(D03_FLASHES)(t)
        if (ov.mode === 'bike' && t > D03_STRIKE && t < D03_STRIKE + 1.6 && Math.round(t * 240) % 10 === 0) { const S = ov.sim.state; emitAt(sparks, t, S.x, ov.pos.y + 0.6, S.z, 0, 1, 0, 3, { speed: 0.7, spread: 1.3, vel: v3(Math.sin(S.yaw) * 6, 0, Math.cos(S.yaw) * 6) }) }
        sparks?.update(t); chaff?.update(t)
        rain.userData.u.uTime.value = t
        mid.copy(pel.pos).add(ov.pos).multiplyScalar(0.5)
        C.lights.follow(mid)
      },
      camera(t, cam) {
        const tx = (z) => 1.6 * Math.sin(z * 0.03) + 0.5 * Math.sin(z * 0.11 + 1)
        camCuts(t, cam)
        rain.userData.u.uCam.value.copy(cam.position)
      },
      post(t) {
        const f = flashOf(D03_FLASHES)(t)
        return { flash: 0.32 * f, exposure: 0.7 + 0.12 * f, sat: 0.85, lift: [0.0, 0.0, 0.025], gain: [0.9, 0.98, 1.12], glitch: t < 0.9 ? 0.85 * (1 - t / 0.9) : 0, bars: 0.1, aberr: 0.002 + 0.006 * env(t, D03_STRIKE, 0.02, 0.4), vignette: 0.4 }
      },
      overlay(t, o) {
        if (t < 1.9) promptEdit(o, t, 'Generate an SVG of a pelican riding a bicycle', ' through a volcano', ' in a lightning storm', 0.0, { alpha: 1 - sm(t, 1.5, 1.9), y: 190, size: 46 })
      },
      dispose() { pel.dispose(); ov.dispose(); sparks?.dispose?.(); chaff?.dispose?.(); rain.geometry.dispose(); rain.material.dispose() },
    }
  },
}

// ============================================================ D04 — the rift: PEL jumps the vein of fire and, for one moment, FLIES
// The rift set rides +Z: ramp rises z 6..18.5 to a 2.6 m lip, fissure z 18.5..30, landing z>30. We leave the ground a metre
// before the lip (the front wheel is still on rock), fly a ballistic arc, and land ~3 m beyond the far edge.
const J = { SPEED: 13.5, TO: 2.45, VY: 4.25, ZTO: 17.5, YLAND: 0.6, SLOW: 0.3, LIFT: 0.62, G: 9.81 }
J.T_AIR = (J.VY + Math.sqrt(J.VY * J.VY + 2 * J.G * (2.35 - J.YLAND))) / J.G
J.rate = (s) => {
  const a = J.TO - 0.15, b = J.TO + 0.12, c = J.TO + J.T_AIR * 0.82, d = J.TO + J.T_AIR * 0.97
  if (s < a) return 1
  if (s < b) return lerp(1, J.SLOW, smooth((s - a) / (b - a)))
  if (s < c) return J.SLOW
  if (s < d) return lerp(J.SLOW, 1, smooth((s - c) / (d - c)))
  return 1
}
const D04_CLOCK = makeClock(J.rate, 9)
const D04_T = (s) => D04_CLOCK.t(s)
const D04_TO = D04_T(J.TO), D04_LAND = D04_T(J.TO + J.T_AIR)
export const D04 = {
  events: [
    { t: 0.0, type: 'wind', dur: 8, gain: 0.6 }, { t: 0.0, type: 'lava', dur: 8, gain: 0.35 }, { t: 0.15, type: 'whoosh', dur: 1.2, gain: 0.55, pan: 0.3 },
    { t: D04_T(J.TO - 0.1), type: 'clunk', gain: 0.5 }, { t: D04_TO, type: 'boing', gain: 0.8 }, { t: D04_TO, type: 'whoosh', dur: 1.4, gain: 0.7 },
    { t: D04_T(J.TO + 0.35), type: 'swoosh', gain: 0.6 }, { t: D04_T(J.TO + 0.55), type: 'swoosh', gain: 0.75, pan: 0.2 }, { t: D04_T(J.TO + 0.4), type: 'chirp', n: 3, gain: 0.5, pan: 0.3 },
    { t: D04_T(J.TO + 0.78), type: 'swoosh', gain: 0.7, pan: -0.2 },
    { t: D04_LAND, type: 'thud', gain: 0.9 }, { t: D04_LAND + 0.02, type: 'boing', gain: 0.8 }, { t: D04_LAND + 0.02, type: 'sand', gain: 0.6 }, { t: D04_LAND + 0.45, type: 'chirp', n: 2, gain: 0.45, pan: 0.1 },
    { t: D04_LAND + 0.7, type: 'whoosh', dur: 0.8, gain: 0.5 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const set = k.sets.buildSet(shot.world, scene, {})
    const clock = D04_CLOCK
    const speed = (t) => (t < J.TO + J.T_AIR ? J.SPEED : 10.5 - 2.5 * sm(t, J.TO + J.T_AIR + 1, J.TO + J.T_AIR + 3))
    const lat = () => 0
    const ground = groundFn(set)
    // solve the start so that the bike is at ZTO when the clock says TO
    let z0 = J.ZTO - J.SPEED * J.TO
    for (let it = 0; it < 3; it++) {
      const P = new Path(0, z0, 0), dry = k.bikesim.createBikeSim({ ground, x: 0, z: z0 - J.SPEED * PRE, yaw: 0, speed: J.SPEED, maxSpeed: 15, accel: 8, seed: 1 })
      const ctl = follow(P, lat, speed), inp = {}
      for (let i = 0; i < Math.round((PRE + J.TO) * 240); i++) dry.step(1 / 240, ctl(-PRE + i / 240, dry.state, inp))
      z0 += J.ZTO - dry.state.z
    }
    const path = new Path(0, z0, 0)
    const lights = kit.worldLights(k.stage, scene, shot.world, { focus: [0, 1, 12], shadowSize: 10, hemi: 0.9, sun: 3.2, sky: 0xa9bde8, groundColor: 0x5a4538 })
    lights.sun.color.lerp(new THREE.Color(1, 1, 1), 0.7)
    const F = { phase: 0, s0: 0, x: 0, y: 0, z: 0, yaw: 0, vh: J.SPEED, wheel: 0, crank: 0, landS: -1 }
    const pel = new Rider(k, scene, set, { variant: 'hero', seed: 1, bike: 'kid', nano: true, path, s0: 0, lat, speed, maxSpeed: 15, accel: 8, ground })
    const veinMid = v3(0, -4, 24.2)
    const embers = mkParticles(k, scene, set, 'embers', 700, 11), dust = mkParticles(k, scene, set, 'dust', 400, 4), sparks = mkParticles(k, scene, set, 'sparks', 400, 3), feath = mkParticles(k, scene, set, 'feathers', 50, 6)
    if (dust) dust.tint.set(0.3, 0.26, 0.24)
    if (embers) embers.ground = () => ({ y: -30 })
    const script = new Script([])
    const fwd = v3(), left = v3(), tuck = v3(), mid = v3(), lastS = { v: 0 }
    pel.o.style = (s, r) => {
      const tau = s - F.s0
      let fly = 0, lift = 0
      if (F.phase === 1) { const u = tau / J.T_AIR; lift = smooth(rng(u, 0.2, 0.36)) * (1 - smooth(rng(u, 0.68, 0.86))); fly = smooth(rng(u, 0.16, 0.3)) * (1 - smooth(rng(u, 0.72, 0.88))) }
      r.liftSeat = J.LIFT * lift
      r.ride.seat.y = r.A.seat.y + r.liftSeat
      r.noL = r.noR = fly > 0.04
      const fl = Math.sin(TAU * 1.9 * (tau - 0.3))
      r.wing = fly > 0.01 ? { L: { spread: fly, raise: 0.1 * fly, flap: fl * fly }, R: { spread: fly, raise: 0.1 * fly, flap: fl * fly } } : null
      r.emo = { anger: 0.5 * (1 - sm(s, J.TO, J.TO + 0.3)), desire: fly, joy: (F.phase === 0 ? 0.1 : 0.3) + 0.4 * fly + (F.phase === 2 ? 0.4 : 0) }
      r.crouch = F.phase === 0 ? 0.1 + 0.5 * sm(s, J.TO - 0.3, J.TO) : F.phase === 2 ? 1.1 * env(s - F.landS, 0, 0.06, 0.28) : 0.3 * (1 - fly)
      r.fluff = 0.2 + 0.8 * fly
      if (fly > 0.02) {
        fwd.set(Math.sin(F.yaw), 0, Math.cos(F.yaw)); left.set(Math.cos(F.yaw), 0, -Math.sin(F.yaw))
        for (const [P, sd] of [[r.ride.pedalL, 1], [r.ride.pedalR, -1]]) { tuck.copy(r.ride.seat).addScaledVector(left, sd * 0.11).addScaledVector(fwd, -0.18 - 0.05 * fl * sd); tuck.y -= 0.3; P.lerp(tuck, fly) }
      }
      if (F.phase === 1) r.lookAt(veinMid, 2.0); else r.lookAt(null)
    }
    pel.o.nstyle = (s, r) => {
      const cheer = F.phase === 1 ? sm(s - F.s0, 0.3, 0.5) : F.phase === 2 ? 1 : 0
      r.nemo = { joy: 0.6 + 0.4 * cheer, shock: 0.5 * (F.phase === 1 ? 1 - cheer : 0) }
      r.nwing = { L: { spread: 0.7 * cheer, raise: 0.6 * cheer + 0.4 * Math.sin(s * 14) * cheer, flap: 0 }, R: { spread: 0.7 * cheer, raise: 0.6 * cheer + 0.4 * Math.sin(s * 14 + 1.4) * cheer, flap: 0 } }
      r.nlookAt(F.phase === 1 ? veinMid : null, 2.0)
    }
    const camCuts = (() => {
      const tA = D04_T(J.TO - 1.0), tOrbitEnd = D04_T(J.TO + J.T_AIR * 0.8)
      const c = v3()
      fwd.set(0, 0, 1); left.set(1, 0, 0)
      return cutCam([
        { t1: tA, shake: shakeOf([[0, 0.012, 3]]), f(t, u, cam) { aimAt(k, cam, [pel.pos.x - 2.4 + 0.6 * u, 0.7 + 0.1 * u, pel.pos.z - lerp(4.4, 3.6, u)], [pel.pos.x, 1.0, pel.pos.z + 3.5], lerp(44, 40, u)) } },
        { t1: D04_TO + 0.05, f(t, u, cam) { aimAt(k, cam, [3.2, 1.0 + 0.4 * u, 9.5], [pel.pos.x, pel.pos.y + 0.9, pel.pos.z + 1.5], lerp(30, 26, u)) } },
        { t1: tOrbitEnd, hh: 0.6, f(t, u, cam) {
          const a = lerp(2.9, 2.2, smooth(u)), R = lerp(6.5, 4.4, smooth(u)), y = lerp(0.35, 1.5, smooth(u))
          c.copy(pel.pos); c.y += 0.9 + J.LIFT * 0.7
          aimAt(k, cam, [c.x + fwd.x * Math.cos(a) * R + left.x * Math.sin(a) * R, c.y - 0.55 + y, c.z + fwd.z * Math.cos(a) * R + left.z * Math.sin(a) * R], c, lerp(26, 20, smooth(u)))
        } },
        { t1: D04_LAND, f(t, u, cam) { aimAt(k, cam, [pel.pos.x - 3.4, pel.pos.y + 0.9, pel.pos.z - 7.5], [pel.pos.x, pel.pos.y + 0.6, pel.pos.z + 1.0], lerp(34, 30, u)) } },
        { t1: 99, shake: shakeOf([[D04_LAND, 0.03, 6]]), f(t, u, cam) { aimAt(k, cam, [pel.pos.x + 2.2, 0.8 + 0.3 * u, pel.pos.z - lerp(3.4, 5.2, u)], [pel.pos.x - 0.1, 1.05, pel.pos.z + 1.2], lerp(34, 30, u)) } },
      ], k)
    })()
    const bounce = (a) => 0.3 * Math.exp(-3.2 * a) * Math.abs(Math.sin(7.0 * a))
    return {
      scene, clock,
      reset() { pel.reset(); embers?.reset(); dust?.reset(); sparks?.reset(); feath?.reset(); script.reset(); F.phase = 0; lastS.v = 0; pel.manual = null },
      update(t, dt) {
        const s = clock.s(t), sd = Math.max(0, s - lastS.v); lastS.v = s
        set.update(t)
        if (F.phase === 0 && s >= J.TO) {
          const S = pel.sim.state
          Object.assign(F, { phase: 1, s0: s, x: S.x, y: S.y + S.bumpY, z: S.z, yaw: S.yaw, vh: J.SPEED, wheel: S.wheelF, crank: S.crank })
          pel.manual = { x: F.x, y: F.y, z: F.z, yaw: F.yaw, pitch: S.pitch, lean: 0, steer: 0, crank: F.crank, wheel: F.wheel }
          emitAt(sparks, s, F.x, F.y - 0.1, F.z, Math.sin(F.yaw), 0.5, Math.cos(F.yaw), 60, { speed: 0.8, spread: 1.0 })
          emitAt(dust, s, F.x, F.y - 0.3, F.z, 0, 1, 0, 30, { speed: 1.2, spread: 1.4 })
        }
        if (F.phase === 1) {
          const tau = s - F.s0, m = pel.manual
          m.x = F.x + Math.sin(F.yaw) * F.vh * tau; m.z = F.z + Math.cos(F.yaw) * F.vh * tau
          m.y = F.y + J.VY * tau - 0.5 * J.G * tau * tau
          const vy = J.VY - J.G * tau
          m.pitch = Math.atan2(vy, F.vh) * 0.85; m.wheel = F.wheel + (F.vh / 0.25) * tau * 0.45; m.crank = F.crank + 2.0 * tau
          const gy = ground(m.x, m.z).y
          if (tau > 0.4 && m.y <= gy) {
            F.phase = 2; F.landS = s
            pel.manual = null; pel.startSim({ x: m.x, z: m.z, yaw: F.yaw, speed: F.vh * 0.8, lean: 0 })
            pel.noL = pel.noR = false; pel.liftSeat = 0; pel.wing = null
            emitAt(dust, s, m.x, gy + 0.1, m.z, 0, 1, 0, 70, { speed: 1.6, spread: 1.3, size: 1.5 })
            emitAt(sparks, s, m.x, gy + 0.2, m.z, 0, 1, 0, 40, { speed: 1.0, spread: 1.4 })
            emitAt(feath, s, m.x, gy + 0.9, m.z, 0, 1, 0, 14, { speed: 1.3, spread: 1.5 })
          }
        }
        if (F.phase === 2) pel.yOff = bounce(s - F.landS) * (1 - sm(s - F.landS, 0.5, 0.9))
        pel.update(s, sd)
        if (sd > 0 && Math.round(t * 240) % 6 === 0) { emitAt(embers, s, (hash(t * 91) - 0.5) * 16, -7, 18.6 + hash(t * 17 + 3) * 11, 0, 1, 0, 2, { speed: 2.4, spread: 0.5, size: 1.3 }) }
        if (F.phase === 0 && sd > 0 && Math.round(t * 240) % 12 === 0) { const S = pel.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); emitAt(dust, s, S.x - fx * 0.45, set.heightAt(S.x, S.z) + 0.05, S.z - fz * 0.45, 0, 0.7, 0, 2, { vel: v3(fx * S.speed * 0.12, 0, fz * S.speed * 0.12), size: 0.9 }) }
        if (F.phase === 2 && sd > 0 && Math.round(t * 240) % 12 === 0) { const S = pel.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); emitAt(dust, s, S.x - fx * 0.45, set.heightAt(S.x, S.z) + 0.05, S.z - fz * 0.45, 0, 0.7, 0, 2, { vel: v3(fx * S.speed * 0.12, 0, fz * S.speed * 0.12), size: 0.9 }) }
        embers?.update(s); dust?.update(s); sparks?.update(s); feath?.update(s)
        mid.copy(pel.pos); lights.follow(mid)
      },
      camera: camCuts,
      post(t) {
        const sNow = clock.s(t), slow = 1 - clamp((J.rate(sNow) - J.SLOW) / (1 - J.SLOW))
        return { flash: flashOf([[0, 0.5, 10], [D04_TO, 0.2, 12], [D04_LAND, 0.35, 10]])(t), exposure: 0.92 - 0.1 * slow, sat: 1.08 + 0.1 * slow, lift: [0.01, 0, 0], gain: [1.03, 0.98, 0.95], bars: 0.1, vignette: 0.3 + 0.15 * slow, aberr: 0.0015 + 0.003 * slow }
      },
      dispose() { pel.dispose(); embers?.dispose?.(); dust?.dispose?.(); sparks?.dispose?.(); feath?.dispose?.() },
    }
  },
}

// ============================================================ D05 — "...on a unicycle": OVERFIT cannot balance and shatters, PEL does
const D05_SWAP = 1.15
const U_PEL = { seed: 5, th0: 0.12, v0: 5.4, vt: 4.8, kp: 24, kd: 6.5, delay0: 0.2, delay1: 0.03, dur: 5.5, noise0: 0.5, noise1: 0.12, failTh: 9 }
const U_OVF = { seed: 9, th0: 0.15, v0: 4.8, vt: 4.8, kp: 20, kd: 6.5, delay0: 0.22, delay1: 0.22, dur: 5, noise0: 0.25, noise1: 0.25, failTh: 0.95 }
const D05_DRY_OVF = uniDry(U_OVF, U_OVF.v0, 6)
const D05_FALL = D05_SWAP + D05_DRY_OVF.fallAge, D05_HIT = D05_SWAP + D05_DRY_OVF.hitAge
const D05_RATE = (s) => {
  const a = D05_HIT - 0.7, b = D05_HIT - 0.4, c = D05_HIT + 0.6, d = D05_HIT + 1.0, slow = 0.4
  if (s < a || s > d) return 1
  if (s < b) return lerp(1, slow, smooth((s - a) / (b - a)))
  if (s < c) return slow
  return lerp(slow, 1, smooth((s - c) / (d - c)))
}
const D05_CLOCK = makeClock(D05_RATE, 9)
const D05_T = (s) => D05_CLOCK.t(s)
export const D05 = {
  events: [
    { t: 0.0, type: 'wind', dur: 8, gain: 0.5 }, { t: 0.0, type: 'zap', gain: 0.8 }, { t: D05_SWAP - 0.03, type: 'enter', gain: 0.9 },
    { t: D05_SWAP, type: 'glitch', dur: 0.5, gain: 0.7 }, { t: D05_SWAP, type: 'clunk', gain: 0.8 }, { t: D05_SWAP + 0.02, type: 'boing', gain: 0.8 },
    { t: D05_T(D05_SWAP + 0.7), type: 'boing', gain: 0.5, pan: 0.2 }, { t: D05_T(D05_SWAP + 1.3), type: 'boing', gain: 0.5, pan: -0.2 },
    { t: D05_T(D05_FALL), type: 'glitch', dur: 0.9, gain: 0.8 }, { t: D05_T(D05_FALL) + 0.05, type: 'scream', dur: 0.5, gain: 0.45 },
    { t: D05_T(D05_HIT), type: 'shatter', gain: 1.0 }, { t: D05_T(D05_HIT), type: 'crash', gain: 0.8 }, { t: D05_T(D05_HIT) + 0.02, type: 'spark', dur: 1.2, gain: 0.8 }, { t: D05_T(D05_HIT) + 0.05, type: 'glitch', dur: 0.8, gain: 0.7 },
    { t: D05_T(D05_HIT) + 0.7, type: 'clunk', gain: 0.5, pan: 0.4 }, { t: D05_T(D05_HIT + 1.3), type: 'thud', gain: 0.4 },
    { t: D05_T(D05_HIT + 1.8), type: 'chirp', n: 2, gain: 0.4 }, { t: D05_T(D05_HIT + 2.4), type: 'bell', gain: 0.6 }, { t: D05_T(D05_HIT + 1.0), type: 'whoosh', dur: 1.4, gain: 0.4 },
  ],
  build(k, shot) {
    let C = null
    const clock = D05_CLOCK
    const pelLat = (s) => -1.5 + 0.5 * Math.sin((TAU * s) / 40 + 0.2)
    const ovLat = (s) => 1.5 + 0.5 * Math.sin((TAU * s) / 40 + 0.9)
    const swapT = D05_SWAP
    C = chase(k, shot, {
      oz: 34, pelLat, ovLat, pelSpeed: () => 11, ovSpeed: () => 11.3, pelS0: 0, ovS0: 0.5, shadowSize: 8,
      pelUni: { paint: undefined }, ovUni: { paint: 'gold' },
      pelStyle(s, r) {
        if (r.mode === 'uni') {
          const u = r.u, age = s - swapT, bal = sm(age, 2.8, 5.2)
          r.emo = { shock: 0.9 * (1 - sm(age, 0.8, 2.0)), anger: 0.5 * sm(age, 1.2, 2.6) * (1 - bal), joy: 0.95 * sm(age, 3.6, 5.2) }
          const fl = Math.sin(age * 15) * 0.5 * (1 - bal * 0.7), tw = clamp(-u.w * 0.45, -0.8, 1.0), sp = 0.55 + 0.45 * (1 - bal * 0.65)
          r.wing = { L: { spread: sp, raise: tw + 0.2, flap: fl }, R: { spread: sp, raise: -tw + 0.2, flap: -fl } }
          r.crouch = 0.15 * (1 - bal); r.lean = clamp(u.th * 0.6, -0.5, 0.5)
          r.fluff = 0.5 * (1 - bal)
          if (age > 3.9 && C) r.lookAt(camLens(C.pel.pos, -1.3, 1.1, -2.4)); else r.lookAt(null)
        } else r.emo = { anger: 0.5, joy: 0.2 }
      },
      nanoStyle(s, r) { r.nemo = { joy: 0.4, shock: 0.5 }; if (C) r.nlookAt(C.ov.pos, 1.0) },
      ovStyle(s, r) {
        if (r.mode === 'uni') {
          const u = r.u, age = s - swapT
          const wild = clamp(Math.abs(u.th) * 1.8 + Math.abs(u.w) * 0.2)
          r.emo = { shock: 0.3 + 0.6 * wild, pain: 0.5 * (u.fallen ? 1 : 0), fear: 0.4 * wild }
          const fl = Math.sin(age * 19) * (0.3 + 0.6 * wild), tw = clamp(-u.w * 0.5, -0.9, 1.1)
          r.wing = { L: { spread: 0.8 + 0.2 * wild, raise: tw + 0.2, flap: fl }, R: { spread: 0.8 + 0.2 * wild, raise: -tw + 0.2, flap: -fl } }
          r.crouch = 0.3 * wild; r.lean = clamp(u.th * 0.7, -0.6, 0.6); r.fluff = 0.9 * wild
          r.pel.setGlitch?.(clamp(0.35 * wild + (u.fallen ? 0.6 : 0)))
          if (u.fallen) r.lookAt(null)
        } else { r.emo = { smug: 0.8 }; r.pel.setGlitch?.(0) }
      },
    })
    const { scene, set, pel, ov } = C
    const camLens = (p, dx, dy, dz) => (camLens.v ||= v3()).set(p.x + dx, p.y + dy, p.z + dz)
    const sparks = mkParticles(k, scene, set, 'sparks', 900, 3), dust = mkParticles(k, scene, set, 'dust', 400, 4), shards = mkParticles(k, scene, set, 'shards', 400, 12)
    if (dust) dust.tint.set(0.22, 0.2, 0.21)
    const lavaList = [{ t: 0.4, x: 7, ahead: 8, h: 8, w: 0.7, dur: 1.2 }, { t: 2.0, x: -8, ahead: 7, h: 9, w: 0.8, dur: 1.2 }, { t: 3.9, x: 7, ahead: 6, h: 9, w: 0.8, dur: 1.4 }, { t: 5.6, x: -6.5, ahead: 6, h: 8, w: 0.7, dur: 1.2 }].map((b) => ({ ...b, z: 34 - 6 * b.t - b.ahead - 8, n: 50 }))
    const geys = new Geysers(k, scene, set, lavaList, { cols: 4 })
    const script = new Script(lavaList.map((b) => [clock.s(b.t), (s) => geys.burst(s, b)]))
    // vector-line burst when OVERFIT shatters
    const NL = 90, lr = mulberry32(21), ldir = [], lpos = new Float32Array(NL * 6)
    for (let i = 0; i < NL; i++) { const a = lr() * TAU, e = (lr() - 0.3) * 1.6; ldir.push([Math.cos(a) * Math.cos(e), Math.sin(e) + 0.4, Math.sin(a) * Math.cos(e), 0.25 + lr() * 0.7, 2 + lr() * 6]) }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lpos, 3))
    const lmat = new THREE.LineBasicMaterial({ color: new THREE.Color(3.4, 2.2, 0.5), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
    const lines = new THREE.LineSegments(lg, lmat); lines.frustumCulled = false; lines.visible = false; scene.add(lines)
    const St = { swapped: false, shattered: false, hitS: 0, c: v3() }
    const mid = v3(), tmp = v3()
    const lastS = { v: 0 }
    const burst = (r, s, n) => { const S = r.sim.state; emitAt(sparks, s, S.x, set.heightAt(S.x, S.z) + 0.5, S.z, 0, 1, 0, n, { speed: 1.2, spread: 1.5 }) }
    const T = D05_T
    const cuts = cutCam([
      { t1: swapT, shake: shakeOf([[0, 0.012, 3]]), f(t, u, cam) { aimAt(k, cam, [mid.x + 2.2, 0.55, mid.z - lerp(4.0, 5.5, u)], [mid.x, 0.85, mid.z], 42) } },
      { t1: T(D05_SWAP + 0.9), shake: shakeOf([[swapT, 0.03, 8]]), f(t, u, cam) { aimAt(k, cam, [mid.x + 3.5, 0.8, mid.z - 7.5 + u], [mid.x, 0.95, mid.z], 34) } },
      { t1: T(D05_HIT - 1.0), f(t, u, cam) { aimAt(k, cam, [pel.pos.x + 1.7 - 0.4 * u, 1.05, pel.pos.z - 2.7], [pel.pos.x, 1.05, pel.pos.z], lerp(30, 26, u)) } },
      { t1: T(D05_HIT - 0.5), f(t, u, cam) { aimAt(k, cam, [ov.pos.x - 1.4, 1.15, ov.pos.z - 2.3 + 0.3 * u], [ov.pos.x, 1.1, ov.pos.z], lerp(28, 24, u)) } },
      { t1: T(D05_HIT + 1.2), shake: shakeOf([[T(D05_HIT), 0.04, 5]]), hh: 0.5, f(t, u, cam) { aimAt(k, cam, [ov.pos.x + 3.8, 0.5 + 0.4 * u, ov.pos.z - 5.0 + 0.6 * u], [ov.pos.x, 0.85, ov.pos.z], lerp(30, 34, u)) } },
      { t1: T(D05_HIT + 2.6), f(t, u, cam) { aimAt(k, cam, [pel.pos.x - 1.3, 1.1, pel.pos.z - 2.4], [pel.pos.x, 1.08 - 0.05 * u, pel.pos.z], lerp(30, 24, u)) } },
      { t1: 99, f(t, u, cam) { aimAt(k, cam, [pel.pos.x + 3.0 - 1.0 * u, 0.55 + 0.7 * u, pel.pos.z - 6.4], [pel.pos.x, 1.0, pel.pos.z], lerp(34, 38, u)) } },
    ], k)
    return {
      scene, clock,
      reset() {
        pel.reset(); ov.reset(); sparks?.reset(); dust?.reset(); shards?.reset(); geys.reset(); script.reset()
        St.swapped = St.shattered = false; lines.visible = false; lastS.v = 0; ov.pel.object.visible = true
      },
      update(t, dt) {
        const s = clock.s(t), sd = Math.max(0, s - lastS.v); lastS.v = s
        set.update(t)
        if (!St.swapped && s >= swapT) {
          St.swapped = true
          for (const r of [pel, ov]) { burst(r, s, 70); r.startUni(s, r === pel ? U_PEL : U_OVF) }
        }
        pel.update(s, sd); ov.update(s, sd)
        script.run(s)
        if (!St.shattered && ov.u && ov.u.hit) {
          St.shattered = true; St.hitS = s
          const u = ov.u
          St.c.set(u.x, ov.pos.y + 0.7, u.z)
          ov.pel.object.visible = false; ov.pel.setGlitch?.(1)
          const sx = Math.sin(u.yaw) * u.v, sz = Math.cos(u.yaw) * u.v
          emitAt(shards, s, St.c.x, St.c.y, St.c.z, 0, 1, 0, 260, { speed: 1.1, spread: 1.9, vel: v3(sx, 0.5, sz) })
          emitAt(sparks, s, St.c.x, St.c.y, St.c.z, 0, 1, 0, 200, { speed: 1.4, spread: 1.9, vel: v3(sx, 0, sz) })
          lines.visible = true
        }
        if (St.shattered) {
          const tau = s - St.hitS
          for (let i = 0; i < NL; i++) {
            const d = ldir[i], r = d[4] * (1 - Math.exp(-tau * 2.2)) * 0.5, g = -4.0 * tau * tau
            const cx = St.c.x + d[0] * r + sd * 0, cy = Math.max(set.heightAt(St.c.x, St.c.z) + 0.02, St.c.y + d[1] * r + g * 0.25), cz = St.c.z + d[2] * r
            lpos[i * 6] = cx; lpos[i * 6 + 1] = cy; lpos[i * 6 + 2] = cz
            lpos[i * 6 + 3] = cx + d[0] * d[3]; lpos[i * 6 + 4] = cy + d[1] * d[3] * 0.6; lpos[i * 6 + 5] = cz + d[2] * d[3]
          }
          lg.attributes.position.needsUpdate = true
          lmat.opacity = 1 - sm(tau, 0.3, 1.6)
          if (tau > 1.7) lines.visible = false
        }
        if (dt > 0 && Math.round(t * 240) % 12 === 0) for (const r of [pel, ov]) if (r.mode === 'bike') { const S = r.sim.state, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); emitAt(dust, s, S.x - fx * 0.45, set.heightAt(S.x, S.z) + 0.05, S.z - fz * 0.45, 0, 0.7, 0, 2, { vel: v3(fx * S.speed * 0.12, 0, fz * S.speed * 0.12), size: 0.9 }) }
        if (dt > 0 && Math.round(t * 240) % 8 === 0) for (const r of [pel, ov]) if (r.mode === 'uni' && !(r.u.hit)) { emitAt(dust, s, r.u.x, set.heightAt(r.u.x, r.u.z) + 0.04, r.u.z, 0, 0.5, 0, 1, { vel: v3(Math.sin(r.u.yaw) * r.u.v * 0.1, 0, Math.cos(r.u.yaw) * r.u.v * 0.1), size: 0.7 }) }
        if (ov.u && ov.u.fallen && !ov.u.hit && Math.round(t * 240) % 6 === 0) emitAt(sparks, s, ov.u.x, set.heightAt(ov.u.x, ov.u.z) + 0.6, ov.u.z, 0, 1, 0, 2, { speed: 0.6, spread: 1.6 })
        sparks?.update(s); dust?.update(s); shards?.update(s); geys.update(s)
        mid.copy(pel.pos).add(ov.pos).multiplyScalar(0.5)
        C.lights.follow(mid)
      },
      camera: cuts,
      post(t) {
        const s = clock.s(t), age = s - D05_HIT
        const g = Math.max(t < 0.9 ? 0.85 * (1 - t / 0.9) : 0, 0.7 * env(t, swapT, 0.02, 0.35), age > 0 ? 0.9 * env(age, 0, 0.02, 0.6) : 0, ov.u && ov.u.fallen && !ov.u.hit ? 0.35 : 0)
        const f = flashOf([[0, 0.5, 9], [swapT, 0.9, 8], [T(D05_HIT), 0.9, 7]])(t)
        return { flash: f, glitch: g, sat: 1.08, lift: [0.01, 0, 0], gain: [1.04, 0.98, 0.94], bars: 0.1, aberr: 0.002 + 0.008 * env(t, T(D05_HIT), 0.02, 0.5), vignette: 0.33 }
      },
      overlay(t, o) {
        if (t < 1.7) promptEdit(o, t, 'Generate an SVG of a pelican riding a', ' bicycle in a lightning storm', ' unicycle', 0.0, { alpha: 1 - sm(t, 1.35, 1.7), bs: 0.012, ty: 0.03, y: 190, size: 46 })
      },
      dispose() { pel.dispose(); ov.dispose(); sparks?.dispose?.(); dust?.dispose?.(); shards?.dispose?.(); geys.dispose(); lg.dispose(); lmat.dispose() },
    }
  },
}

// ============================================================ D06 — the citadel at sunrise: PEL and NANO ride on, toward the castle
export const D06 = {
  events: [
    { t: 0.0, type: 'wind', dur: 6, gain: 0.35 }, { t: 0.15, type: 'whoosh', dur: 1.2, gain: 0.35, pan: 0.2 }, { t: 0.4, type: 'chain', gain: 0.3 },
    { t: 1.9, type: 'bell', gain: 0.6, pan: -0.2 }, { t: 2.15, type: 'chirp', n: 3, gain: 0.5, pan: -0.3 }, { t: 3.3, type: 'whoosh', dur: 0.9, gain: 0.3, pan: 0.3 },
    { t: 3.95, type: 'swoosh', gain: 0.7 }, { t: 4.3, type: 'heart', gain: 0.5 }, { t: 4.7, type: 'horn', dur: 1.4, gain: 0.35 }, { t: 4.9, type: 'chirp', n: 2, gain: 0.4, pan: -0.2 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const set = k.sets.buildSet(shot.world, scene, {})
    const L = layout(set)
    const path = new Path(-17, 0, L.yaw)
    const lights = kit.worldLights(k.stage, scene, shot.world, { focus: [0, 0.5, 0], shadowSize: 8, hemi: 0.4, sun: 3.3 })
    let pel = null, nano = null
    const SP = (t) => 5.6
    const pelLat = (s) => -0.7 + 0.1 * Math.sin(s / 5)
    const nanoLat = (s) => 0.7 + 0.08 * Math.sin(s / 4 + 1)
    const fv = v3(Math.sin(path.yaw), 0, Math.cos(path.yaw)), lv = v3(Math.cos(path.yaw), 0, -Math.sin(path.yaw))
    pel = new Rider(k, scene, set, {
      variant: 'hero', seed: 1, bike: 'kid', path, s0: 0, lat: pelLat, speed: SP, maxSpeed: 9, accel: 6,
      style(s, r) {
        const raise = sm(s, 3.9, 4.3) * (1 - sm(s, 5.5, 5.9))
        r.noR = raise > 0.05
        r.wing = raise > 0.01 ? { R: { spread: 0.95 * raise, raise: 1.05 * raise, flap: 0.12 * raise * Math.sin(s * 5) } } : null
        r.emo = { joy: 0.55 + 0.4 * sm(s, 3.8, 4.4), desire: 0.15 }
        r.crouch = 0.05
        if (nano) { if (s < 3.9) r.lookAt(nano.pos, 0.35); else r.lookAt(path.pos(path.prog(r.pos.x, r.pos.z) + 25, 0, v3()), 1.8) }
        r.fluff = 0.25
      },
    })
    nano = new Rider(k, scene, set, {
      variant: 'chick', seed: 5, bike: 'trike', kin: { wheelRadius: 0.17, wheelbase: 0.45 }, path, s0: 0.4, lat: nanoLat, speed: SP,
      style(s, r) {
        r.emo = { joy: 0.9 }
        r.lookAt(s < 3.9 ? pel.pos : null, 0.9)
        r.wing = { L: { spread: 0.25 + 0.5 * sm(s, 4.1, 4.5), raise: 0.2 + 0.8 * sm(s, 4.1, 4.5), flap: 0.2 * sm(s, 4.1, 4.8) * Math.sin(s * 16) }, R: { spread: 0.2, raise: 0.2, flap: 0 } }
      },
    })
    const mist = mkParticles(k, scene, set, 'dust', 300, 6); if (mist) mist.tint.set(1, 0.9, 0.78)
    const mid = v3(), c = v3(), look = v3()
    const cuts = cutCam([
      { t1: 4.45, f(t, u, cam) {
        c.copy(pel.pos).add(nano.pos).multiplyScalar(0.5); c.y += 0.8
        const a = lerp(0.9, 1.6, smooth(u)), R = lerp(4.6, 3.4, smooth(u)), y = lerp(1.9, 1.5, smooth(u))
        // a = 0 ahead of them, +pi/2 on their left, -pi/2 on their right
        const px = c.x + fv.x * Math.cos(a) * R + lv.x * Math.sin(a) * R, pz = c.z + fv.z * Math.cos(a) * R + lv.z * Math.sin(a) * R
        aimAt(k, cam, [px, c.y + y - 0.5, pz], c, lerp(30, 24, smooth(u)))
      } },
      { t1: 99, f(t, u, cam) {
        c.copy(pel.pos).add(nano.pos).multiplyScalar(0.5); c.y += 0.7
        aimAt(k, cam, [c.x + fv.x * (2 - 3 * u) + lv.x * 9, c.y + 2.2, c.z + fv.z * (2 - 3 * u) + lv.z * 9], [c.x + fv.x * 3, c.y + 0.5, c.z + fv.z * 3], lerp(38, 34, u))
      } },
    ], k)
    return {
      scene,
      reset() { pel.reset(); nano.reset(); mist?.reset() },
      update(t, dt) {
        set.update(t)
        pel.update(t, dt); nano.update(t, dt)
        if (dt > 0 && Math.round(t * 240) % 16 === 0) for (const r of [pel, nano]) { const S = r.sim.state; emitAt(mist, t, S.x, set.heightAt(S.x, S.z) + 0.05, S.z, 0, 0.5, 0, 1, { vel: v3(Math.sin(S.yaw) * 0.6, 0, Math.cos(S.yaw) * 0.6), size: 0.5 }) }
        mist?.update(t)
        mid.copy(pel.pos).add(nano.pos).multiplyScalar(0.5)
        lights.follow(mid)
      },
      camera: cuts,
      post(t) { return { exposure: 1.02, sat: 1.12, lift: [0.015, 0.008, 0], gain: [1.06, 1.0, 0.9], bars: 0.1, vignette: 0.28, flash: flashOf([[0, 0.25, 10]])(t) } },
      dispose() { pel.dispose(); nano.dispose(); mist?.dispose?.() },
    }
  },
}

// ============================================================ D08 — ember sunset: the button. "Great. Now make it a movie trailer. In pure three.js."
const D08_L1 = 'Great. Now make it a movie trailer.', D08_L2 = 'In pure three.js.'
const D08_TYPE = (() => {
  const out = []; let t = 2.35
  const all = D08_L1 + D08_L2
  for (let i = 0; i < all.length; i++) {
    if (i === D08_L1.length) t += 0.32
    out.push(t); const j = Math.sin(i * 12.9898 + 4) * 43758.5453
    t += 0.04 + 0.05 * (j - Math.floor(j)) + (all[i] === ' ' ? 0.03 : 0)
  }
  return out
})()
const D08_FALL = (() => { // tipping bike: inverted pendulum about its wheel contact line, released at T_REL, lands at 8.0
  const k2 = 9.81 / 0.55, h = 1 / 480; let ph = -0.14, w = 0, t = 0
  while (ph > -1.38 && t < 3) { w += k2 * Math.sin(ph) * h; ph += w * h; t += h }
  return { dur: t, T_REL: 8.0 - t }
})()
const D08_BITES = [0.55, 1.2, 1.85]
export const D08 = {
  events: [
    { t: 0.0, type: 'wind', dur: 9, gain: 0.25 },
    ...D08_BITES.map((t) => ({ t, type: 'gulp', gain: 0.3 })),
    { t: 1.5, type: 'chirp', n: 1, gain: 0.2, pan: 0.5 },
    ...D08_TYPE.map((t, i) => ({ t, type: 'type', gain: 0.45 + 0.2 * ((i * 7) % 3) / 2, pan: -0.1 + 0.2 * ((i * 5) % 4) / 3 })),
    { t: D08_TYPE[D08_TYPE.length - 1] + 0.18, type: 'enter', gain: 0.5 },
    { t: 6.95, type: 'sigh', dur: 1.2, gain: 0.7 },
    { t: D08_FALL.T_REL - 0.05, type: 'tick', gain: 0.35 },
    { t: 8.0, type: 'clunk', gain: 0.9, pan: 0.15 }, { t: 8.02, type: 'thud', gain: 0.5 }, { t: 8.3, type: 'clunk', gain: 0.3, pan: 0.2 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const set = k.sets.buildSet(shot.world, scene, {})
    const lights = kit.worldLights(k.stage, scene, shot.world, { focus: [0, 0.5, 0.3], shadowSize: 4, hemi: 0.35, sun: 3.4 })
    const g0 = set.heightAt(0, 0)
    const pel = mkPelican(k, 'hero', 1); scene.add(pel.object)
    pel.object.position.set(0.3, set.heightAt(0.3, 0.4), 0.4); pel.object.rotation.y = Math.PI - 0.18
    const bike = mkBike(k, 'kid', { seed: 1 }); scene.add(bike.object)
    const bx = 1.35, bz = 0.15, bg = set.heightAt(bx, bz)
    const fish = new THREE.Mesh(k.particles ? k.particles.createFishGeometry(0.34) : new THREE.ConeGeometry(0.03, 0.3, 6), new THREE.MeshStandardMaterial({ vertexColors: !!k.particles, color: 0xffd060, metalness: 0.55, roughness: 0.32, emissive: new THREE.Color(1.0, 0.62, 0.1), emissiveIntensity: 0.55, side: THREE.DoubleSide }))
    fish.castShadow = true
    const bill = pel.socket('billTip'); if (bill) { fish.rotation.y = Math.PI; fish.position.set(0, -0.01, -0.02); bill.add(fish) } else { fish.visible = false }
    const sparkles = mkParticles(k, scene, set, 'embers', 200, 3)
    const st = { action: 'sit', emotion: {}, wing: {} }
    const lookP = v3(), camP = v3(), tmp = v3()
    const camPos = (t, out) => out.set(lerp(-0.55, -0.42, sm(t, 0, 6)), lerp(1.15, 0.95, sm(t, 0, 6)), -(lerp(6.4, 3.0, sm(t, 0, 6.2)) - 0.45 * sm(t, 6.5, 9)))
    const bikeA = { phi: -0.14, w: 0, hit: false, bounce: 0 }
    const stepBike = (t, dt) => {
      if (t < D08_FALL.T_REL) return
      const h = dt, k2 = 9.81 / 0.55
      if (bikeA.hit) { return }
      bikeA.w += k2 * Math.sin(bikeA.phi) * h; bikeA.phi += bikeA.w * h
      if (bikeA.phi < -1.38) { bikeA.phi = -1.38; bikeA.w = -bikeA.w * 0.22; bikeA.bounce++; if (bikeA.bounce > 2 || Math.abs(bikeA.w) < 0.35) { bikeA.hit = true; bikeA.phi = -1.4 } }
    }
    const poseBike = (t) => {
      bike.object.position.set(bx, bg, bz); bike.object.quaternion.setFromEuler(new THREE.Euler(0, Math.PI / 2 + 0.1, 0))
      const q2 = new Q4().setFromAxisAngle(_AXz, bikeA.phi); bike.object.quaternion.multiply(q2)
      const ks = 1 - sm(t, D08_FALL.T_REL, D08_FALL.T_REL + 0.18)
      bike.set?.({ kickstand: ks, steer: 0.25 + (bikeA.hit ? 0.2 : 0), wheelF: bikeA.hit ? t * 0.3 : 0.4 })
      bike.object.updateMatrixWorld(true)
    }
    const eye = v3()
    return {
      scene,
      reset() { pel.reset(); bikeA.phi = -0.14; bikeA.w = 0; bikeA.hit = false; bikeA.bounce = 0; sparkles?.reset(); this.n = 0 },
      update(t, dt) {
        set.update(t)
        stepBike(t, dt || 0)
        poseBike(t)
        // PEL: eats, notices, reads, stares, sighs
        const read = sm(t, 2.0, 2.6), face = sm(t, 5.3, 6.1)
        const chew = (t < 2.1 ? 1 : 0) * 0.5 + 0.5 * (t < 2.05 ? 1 : 0)
        st.bill = t < 2.15 ? 0.1 + 0.3 * Math.max(0, Math.sin(t * 17)) : 0.04
        st.pouch = 0.2 + (t < 2.15 ? 0.1 * Math.sin(t * 17) : 0)
        const sigh = env(t, 6.95, 0.5, 0.9) * (t > 6.9 ? 1 : 0)
        st.emotion = { joy: 0.6 * (1 - read), smug: 0.0, tired: 0.7 * sm(t, 6.6, 7.4) * (1 - sm(t, 8.0, 8.8) * 0.4), shock: 0.35 * read * (1 - face) }
        st.lids = 0.15 * sm(t, 6.0, 7.0)
        camPos(t, camP)
        lookP.copy(camP); lookP.y += 0.0
        const skyP = tmp.set(0.3, 4.2, -3.0)
        st.look = t < 5.3 ? skyP.clone().lerp(lookP, 0.0 * read) : lookP
        if (t < 0.3) st.look = undefined
        if (t >= 8.0 && t < 8.7) { const b = sm(t, 8.05, 8.2) * (1 - sm(t, 8.45, 8.7)); eye.set(bx, bg + 0.3, bz - 0.2); st.look = lookP.clone().lerp(eye, b) }
        st.crouch = 0
        st.tail = { pitch: -0.1 }
        st.wing = { L: { spread: 0, raise: 0, flap: 0 }, R: { spread: 0, raise: 0, flap: 0 } }
        // fish: bites shrink it; the tail stays out of the bill
        const bites = D08_BITES.filter((b) => t >= b).length
        fish.scale.set(1, 1, 1 - 0.18 * bites)
        pel.update(dt || 1e-4, st)
        bike.update?.(dt || 0)
        sparkles && Math.round(t * 240) % 24 === 0 && emitAt(sparkles, t, v3(1, 0.1, 1).x + (hash(t * 33) - 0.5) * 8, set.heightAt(0, 0) + 0.1, 1 + (hash(t * 7) - 0.5) * 6, 0, 1, 0, 1, { speed: 0.4, spread: 1.4, size: 0.8 })
        sparkles?.update(t)
        lights.follow(tmp.set(0, 0.5, 0.3))
      },
      camera(t, cam) {
        camPos(t, camP)
        const look = tmp.set(0.3 - 0.1 * sm(t, 0, 9), lerp(0.8, 0.68, sm(t, 3, 8)), 0.4)
        kit.aim(cam, camP, look, lerp(30, 24, sm(t, 0, 7)))
        kit.handheld(cam, t, 0.7, 4)
        if (t > 8.0) kit.shake(cam, t, 0.01 * Math.exp(-(t - 8.0) * 6), 9, 4)
      },
      post(t) { return { exposure: 1.0, sat: 1.1, lift: [0.02, 0.005, 0], gain: [1.07, 0.98, 0.86], bars: 0.1, vignette: 0.42, fade: sm(t, 8.55, 9.0) } },
      overlay(t, o) {
        if (t < 2.0) return
        const n1 = D08_TYPE.filter((x, i) => i < D08_L1.length && t >= x).length, n2 = D08_TYPE.filter((x, i) => i >= D08_L1.length && t >= x).length
        const typing = t < D08_TYPE[D08_TYPE.length - 1] + 0.1
        const a = 1 - sm(t, 8.4, 8.9)
        const done1 = n1 >= D08_L1.length
        o.prompt(D08_L1, n1, t, { size: 52, y: 250, alpha: a, glow: 1.3, solidCursor: typing && !done1, cursor: !done1 || (n2 === 0 && true), prefix: true })
        if (n2 > 0 || done1) o.prompt(D08_L2, n2, t, { size: 52, y: 330, alpha: a, glow: 1.3, solidCursor: typing, prefix: false, x: 960 - D08_L1.length * 31.2 / 2 + 0 })
      },
      dispose() { pel.dispose?.(); bike.dispose?.(); sparkles?.dispose?.(); fish.geometry.dispose() },
    }
  },
}

export const D_DEBUG = { uniDry, D05_SWAP, D05_FALL, D05_HIT, D05_REAL: { fall: D05_T(D05_FALL), hit: D05_T(D05_HIT) }, D04: { TO: J.TO, T_AIR: J.T_AIR, realTO: D04_TO, realLand: D04_LAND }, D08: D08_FALL, pelDry: (() => { const u = uniDry(U_PEL, U_PEL.v0, 8); return { fall: u.fallAge, th: u.th, v: u.v } })() }
