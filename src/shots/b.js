// LANE B — Act II: learning, love, desire (B01 .. B08). Worlds: frost, switchback, observatory, viaduct.
// Shots are deterministic functions of the update sequence (fixed dt 1/240). Rigs/sets are used through the small
// adapters below, which fall back to stand-ins if a rig or set is missing.
import * as THREE from 'three'

const { Vector3: V3, Quaternion, Matrix4, Color } = THREE
const TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const rng = (t, a, b) => clamp((t - a) / (b - a))
const sm = (t, a, b) => smooth(rng(t, a, b))
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d }
const v3 = (x = 0, y = 0, z = 0) => new V3(x, y, z)
const lerpV = (a, b, t) => a.clone().lerp(b, t)

// ============================================================ adapters
function standInPelican(variant) {
  const g = new THREE.Group()
  const s = variant === 'chick' ? 0.45 : 1
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2 * s, 0.45 * s, 4, 10), new THREE.MeshStandardMaterial({ color: variant === 'chick' ? 0xcfcccc : 0xf2eee8 }))
  body.position.y = 0.65 * s; body.rotation.x = Math.PI / 2.6; body.castShadow = true; g.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 12, 8), body.material); head.position.set(0, 1.15 * s, 0.25 * s); g.add(head)
  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.05 * s, 0.4 * s, 8), new THREE.MeshStandardMaterial({ color: 0xf0a060 })); bill.rotation.x = Math.PI / 2; bill.position.set(0, 1.12 * s, 0.5 * s); g.add(bill)
  const socks = {}
  for (const n of ['pouch', 'billTip', 'head', 'wingTipL', 'wingTipR', 'back', 'chest', 'tail', 'footL', 'footR']) { const o = new THREE.Object3D(); g.add(o); socks[n] = o }
  socks.pouch.position.set(0, 1.0 * s, 0.3 * s); socks.billTip.position.set(0, 1.1 * s, 0.7 * s); socks.head.position.set(0, 1.15 * s, 0.25 * s)
  return { object: g, reset() {}, update() {}, socket: (n) => socks[n] || null, setBandage() {}, dispose() {} }
}
function mkPelican(k, variant, seed) {
  try { return k.pelican.createPelican({ variant, seed }) } catch (e) { console.warn('B: pelican stand-in', e.message); return standInPelican(variant) }
}
function standInBike(kind) {
  const g = new THREE.Group()
  const m = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 })
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515 })
  const wheel = () => { const w = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.026, 8, 24), tyre); w.castShadow = true; return w }
  const wf = wheel(), wr = wheel(); wf.position.set(0, 0.25, 0.425); wr.position.set(0, 0.25, -0.425); g.add(wf, wr)
  const bar = (a, b) => { const d = b.clone().sub(a); const me = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, d.length(), 6), m); me.position.copy(a).add(b).multiplyScalar(0.5); me.quaternion.setFromUnitVectors(v3(0, 1, 0), d.normalize()); me.castShadow = true; g.add(me) }
  bar(v3(0, 0.27, -0.1), v3(0, 0.62, -0.2)); bar(v3(0, 0.62, -0.2), v3(0, 0.66, 0.24)); bar(v3(0, 0.66, 0.24), v3(0, 0.25, 0.425)); bar(v3(0, 0.27, -0.1), v3(0, 0.25, -0.425)); bar(v3(0, 0.27, -0.1), v3(0, 0.66, 0.24)); bar(v3(0.25, 0.85, 0.17), v3(-0.25, 0.85, 0.17))
  return { object: g, set(s) { wf.rotation.x = s.wheelF || 0; wr.rotation.x = s.wheelR || 0 }, dispose() {} }
}
function mkBike(k, kind, opts = {}) {
  try { const b = k.bike.createBike({ kind, ...opts }); b.object = b.object || b.root; return b } catch (e) { console.warn('B: bike stand-in', e.message); return standInBike(kind) }
}
// world positions of the bike anchors: bike.anchors(out) fills { seat, pedalL, pedalR, gripL, gripR, basket, ... } (Vector3, world)
const FALLBACK = { seat: [0, 0.65, -0.2], gripL: [0.241, 0.85, 0.17], gripR: [-0.241, 0.85, 0.17], basket: [0, 0.76, 0.43] }
function anchorsOf(bike) {
  const o = bike.__anc || (bike.__anc = {})
  if (typeof bike.anchors === 'function') { bike.object.updateMatrixWorld(true); bike.anchors(o); return o }
  bike.object.updateMatrixWorld(true)
  for (const n in FALLBACK) { const f = FALLBACK[n]; (o[n] ||= v3()).set(f[0], f[1], f[2]).applyMatrix4(bike.object.matrixWorld) }
  const cr = bike.__crank || 0
  for (const [n, sd] of [['pedalL', 1], ['pedalR', -1]]) { const a = cr + (sd > 0 ? 0 : Math.PI); (o[n] ||= v3()).set(sd * 0.12, 0.27 + 0.17 * Math.sin(a), -0.095 + 0.17 * Math.cos(a)).applyMatrix4(bike.object.matrixWorld) }
  return o
}
function anchorW(bike, name, out) { return out.copy(anchorsOf(bike)[name] || anchorsOf(bike).seat) }


// The silverscreen backdrop is only valid inside its film frustum (about +12 deg above the horizon); above that it is black.
// This dome paints a matching sky there (alpha ramps in with elevation, so the backdrop shows through below it).
function makeSky(c) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    uniforms: {
      horizon: { value: new Color(...c.horizon) }, zenith: { value: new Color(...c.zenith) }, sunDir: { value: new V3(...c.sun).normalize() }, sunCol: { value: new Color(...(c.sunCol || [1, 0.6, 0.3])) },
      a0: { value: c.a0 ?? 0.06 }, a1: { value: c.a1 ?? 0.22 }, time: { value: 0 }, cloud: { value: c.cloud ?? 0.35 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vDir; uniform vec3 horizon, zenith, sunDir, sunCol; uniform float a0, a1, time, cloud;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec3 d = normalize(vDir); float el = d.y;
        float t = smoothstep(0.0, 0.7, el);
        vec3 c = mix(horizon, zenith, pow(t, 0.65));
        float sd = max(dot(d, sunDir), 0.0);
        c += sunCol * (0.5 * pow(sd, 6.) + 0.8 * pow(sd, 48.));
        vec2 p = d.xz / max(el, 0.08);
        float cl = n(p * vec2(1.6, 5.) + time * 0.01) * 0.6 + n(p * vec2(4., 12.) + 7.) * 0.4;
        c = mix(c, c * 1.35 + horizon * 0.12, cl * cloud * smoothstep(0.08, 0.4, el));
        gl_FragColor = vec4(c, smoothstep(a0, a1, el));
      }`,
  })
  const m = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), mat)
  m.frustumCulled = false; m.renderOrder = -5
  m.userData.follow = (cam, t) => { m.position.copy(cam.position); mat.uniforms.time.value = t }
  return m
}
const SKY = {
  switchback: { horizon: [0.62, 0.36, 0.24], zenith: [0.14, 0.2, 0.36], sun: [-0.87, 0.32, 0.39], sunCol: [0.5, 0.22, 0.08], a0: 0.05, a1: 0.2 },
  observatory: { horizon: [0.2, 0.09, 0.1], zenith: [0.012, 0.018, 0.05], sun: [0.3, 0.06, 1], sunCol: [0.2, 0.06, 0.03], a0: 0.2, a1: 0.45, cloud: 0.0 },
  viaduct: { horizon: [0.7, 0.62, 0.52], zenith: [0.3, 0.42, 0.62], sun: [0.4, 0.5, 0.6], sunCol: [0.4, 0.3, 0.15], a0: 0.05, a1: 0.2 },
}

// aim the camera at `pos` so that `subj` lands at screen (sx, sy) in [-1,1] (sx>0 right, sy>0 up)
const _f = v3(), _r = v3(), _u = v3(), _t = v3(), _UP = v3(0, 1, 0)
function frameCam(cam, kit, pos, subj, fov, sx = 0, sy = 0) {
  _f.copy(subj).sub(pos); const d = _f.length(); _f.normalize()
  _r.crossVectors(_f, _UP).normalize(); _u.crossVectors(_r, _f)
  const hh = Math.tan(fov * Math.PI / 360) * d, hw = hh * (16 / 9)
  _t.copy(subj).addScaledVector(_r, -sx * hw).addScaledVector(_u, -sy * hh)
  kit.aim(cam, pos, _t, fov)
}

// ============================================================ shot helpers
function standInGround(scene, color, opts = {}) {
  const g = new THREE.Mesh(new THREE.CircleGeometry(140, 48), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }))
  g.rotation.x = -Math.PI / 2; g.receiveShadow = true; g.position.y = -0.01; scene.add(g)
  return g
}
function buildWorld(k, shot, scene, light = {}, ground = '#7f8790') {
  const { kit } = k
  const set = k.sets ? k.sets.buildSet(shot.world, scene, {}) : { heightAt: () => 0, normalAt: (x, z, o = v3()) => o.set(0, 1, 0), update() {}, riding: [0, 0, -1], root: new THREE.Group() }
  if (!set.root || set.root.children.length < 2) standInGround(scene, ground)
  const lights = kit.worldLights(k.stage, scene, shot.world, { focus: [0, 0, 0], shadowSize: 5, ...light })
  let sky = null
  if (SKY[shot.world]) { sky = makeSky(SKY[shot.world]); scene.add(sky) }
  return { set, lights, sky }
}
function groundFn(set) {
  const n = v3(), out = { y: 0, nx: 0, ny: 1, nz: 0 }
  return (x, z) => { out.y = set.heightAt(x, z); set.normalAt(x, z, n); out.nx = n.x; out.ny = n.y; out.nz = n.z; return out }
}
function layout(set, dir) { // riding frame: f = forward, l = left (rider's left +X when yaw = 0)
  const r = dir || set.riding || [0, 0, -1]
  const yaw = Math.atan2(r[0], r[2])
  return { yaw, fx: Math.sin(yaw), fz: Math.cos(yaw), lx: Math.cos(yaw), lz: -Math.sin(yaw) }
}
const toW = (L, u, lat, out = v3()) => out.set(L.fx * u + L.lx * lat, 0, L.fz * u + L.lz * lat)

// ============================================================ the rider: bikesim + bike + pelican
const _lf = v3()
class Rider {
  constructor(k, scene, set, o = {}) {
    this.k = k; this.set = set; this.o = o
    this.pel = mkPelican(k, o.variant || 'hero', o.seed || 1)
    this.bike = mkBike(k, o.kind || 'kid', { seed: o.seed || 1, basket: !!o.basket })
    scene.add(this.bike.object, this.pel.object)
    this.ground = groundFn(set)
    this.seat = v3(); this.pL = v3(); this.pR = v3(); this.gL = v3(); this.gR = v3()
    this.ride = { seat: this.seat, pedalL: this.pL, pedalR: this.pR, gripL: this.gL, gripR: this.gR }
    this.st = { action: 'ride', phase: 0, ride: this.ride, emotion: {} }
    this.pos = v3(); this.vel = v3()
    this.rebuildSim(o.start || {})
  }
  rebuildSim(start) {
    const { k } = this
    this.sim = k.bikesim ? k.bikesim.createBikeSim({ ground: this.ground, seed: this.o.seed || 1, maxSpeed: this.o.maxSpeed ?? 8, accel: this.o.accel ?? 3.2, ...start, ...(this.o.simOpts || {}) }) : null
    this.start = start
  }
  reset() {
    this.rebuildSim(this.start); this.pel.reset(); this.clunkCb && (this.sim.onClunk = this.clunkCb)
  }
  step(dt, inp) {
    const sim = this.sim; if (!sim) return
    sim.step(dt, inp)
    this.poseBike()
    this.bike.update && this.bike.update(dt)
  }
  poseBike() {
    const S = this.sim.state
    this.sim.applyTo(this.bike)
    this.pos.set(S.x, S.y, S.z)
  }
  // update pelican after the bike pose is current
  poseRider(dt, extra = {}) {
    const S = this.sim.state, pel = this.pel, bike = this.bike
    bike.__crank = S.crank
    anchorW(bike, 'seat', this.seat); anchorW(bike, 'pedalL', this.pL); anchorW(bike, 'pedalR', this.pR)
    anchorW(bike, 'gripL', this.gL); anchorW(bike, 'gripR', this.gR)
    if (extra.gripL) this.gL.copy(extra.gripL)
    if (extra.gripR) this.gR.copy(extra.gripR)
    pel.object.position.set(S.x, S.y + S.bumpY, S.z)
    pel.object.rotation.set(0, S.yaw, 0)
    const st = this.st
    st.action = 'ride'; st.phase = S.crank; st.lean = extra.lean ?? S.lean * 0.4
    st.emotion = extra.emotion || {}
    st.look = extra.look; st.bill = extra.bill; st.pouch = extra.pouch; st.pouchStretch = extra.pouchStretch; st.wing = extra.wing; st.fluff = extra.fluff; st.blink = extra.blink; st.lids = extra.lids; st.crouch = extra.crouch
    pel.update(dt, st)
    if (this.lights) this.lights.follow(_lf.set(S.x, S.y + 0.6, S.z))
  }
  dispose() { this.pel.dispose?.(); this.bike.dispose?.() }
}
// pure-pursuit steering along a lateral-offset path lat(u) in the riding frame; returns steer input (+ = left)
function pursuit(sim, L, O, latFn, ld) {
  const S = sim.state
  const u = (S.x - O.x) * L.fx + (S.z - O.z) * L.fz
  const ua = u + ld, la = latFn(ua)
  const tx = O.x + L.fx * ua + L.lx * la, tz = O.z + L.fz * ua + L.lz * la
  const a = angDiff(Math.atan2(tx - S.x, tz - S.z), S.yaw)
  const kappa = 2 * Math.sin(a) / Math.max(1, Math.hypot(tx - S.x, tz - S.z))
  return clamp(kappa * 2, -1, 1)
}

// ============================================================ small FX
function mkParticles(k, scene, set, preset, max, seed) {
  if (!k.particles) return null
  const ps = k.particles.createParticles(preset, { max, seed })
  ps.ground = groundFn(set)
  scene.add(ps.object)
  return ps
}
function fishMesh(k, len = 0.22) {
  try {
    const m = k.particles.createFishInstances(1, len); m.userData.flop && (m.userData.flop.array[0] = 0.5)
    return m
  } catch (e) {
    return new THREE.Mesh(new THREE.ConeGeometry(0.03, len, 6), new THREE.MeshStandardMaterial({ color: 0xf0c050, emissive: 0x805010 }))
  }
}
// birds: deterministic flock, real wingbeats (two-joint wings), cream bodies with dark tips
function birdWingGeo(span, chord) {
  const g = new THREE.BufferGeometry()
  const pos = [0, 0, 0.5 * chord, 0, 0, -0.5 * chord, span * 0.5, 0.0, 0.35 * chord, span * 0.5, 0.0, -0.25 * chord, span, 0, -0.1 * chord, span * 0.98, 0.0, -0.22 * chord]
  const col = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.12, 0.12, 0.14, 0.12, 0.12, 0.14]
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5]); g.computeVertexNormals(); return g
}
function makeFlock(n, seed, wing = 0.55) {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xece6dc, roughness: 0.8 })
  const wg = birdWingGeo(wing, 0.22)
  const bg = new THREE.SphereGeometry(1, 8, 6)
  const birds = []
  for (let i = 0; i < n; i++) {
    const b = new THREE.Group()
    const body = new THREE.Mesh(bg, bodyMat); body.scale.set(0.05, 0.05, 0.2); b.add(body)
    const head = new THREE.Mesh(bg, bodyMat); head.scale.set(0.035, 0.035, 0.05); head.position.set(0, 0.01, 0.2); b.add(head)
    const wl = new THREE.Group(), wr = new THREE.Group()
    const ml = new THREE.Mesh(wg, mat), mr = new THREE.Mesh(wg, mat); mr.scale.x = -1
    wl.add(ml); wr.add(mr); wl.position.y = wr.position.y = 0.02; b.add(wl, wr)
    group.add(b)
    birds.push({ g: b, wl, wr, ph: hash(i * 3.1 + seed) * TAU, f: 3.2 + hash(i + seed * 9) * 1.4, sc: 0.8 + hash(i * 7 + seed) * 0.5 })
  }
  return { group, birds, dispose() { wg.dispose(); bg.dispose(); mat.dispose(); bodyMat.dispose() } }
}

// A scruffy star field (sky-sphere points), fades with `a`
function starField(n, seed, radius = 300) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const u = hash(i * 1.7 + seed), v = hash(i * 3.3 + seed * 5), w = hash(i * 9.1 + seed * 2)
    const th = u * TAU, ph = Math.acos(0.15 + 0.85 * v) // upper hemisphere biased high
    pos[i * 3] = radius * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = radius * Math.cos(ph); pos[i * 3 + 2] = radius * Math.sin(ph) * Math.sin(th)
    const b = 0.4 + 1.6 * w * w
    col[i * 3] = b * (0.8 + 0.2 * w); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const m = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -1
  return p
}


// ============================================================ v2 FX layer: marks, spray, vapour, wind (all deterministic)
const col = (a) => a
const PRE = {
  snowpuff: { kind: 'sprite', blend: 'normal', life: [1.0, 2.0], speed: [1.0, 3.4], spread: 1.2, gravity: -1.6, drag: 1.6, size: [0.12, 0.32], sizeEnd: 1.9, rot: true, color: [[0, 1, 1, 1, 0], [0.08, 0.97, 0.99, 1.0, 0.95], [1, 0.9, 0.95, 1, 0]] },
  powder: { kind: 'sprite', blend: 'normal', life: [1.5, 3.0], speed: [1.0, 3.0], spread: 0.7, gravity: -0.4, drag: 0.9, size: [0.05, 0.14], sizeEnd: 1.6, rot: true, color: [[0, 1, 1, 1, 0], [0.1, 1, 1, 1, 0.85], [1, 0.95, 1, 1, 0]] },
  breath: { kind: 'sprite', blend: 'normal', life: [0.9, 1.6], speed: [0.15, 0.5], spread: 0.5, gravity: 0.35, drag: 1.2, size: [0.05, 0.1], sizeEnd: 3.4, rot: true, color: [[0, 1, 1, 1, 0], [0.15, 1, 1, 1, 0.55], [1, 1, 1, 1, 0]] },
  gravel: { kind: 'sprite', blend: 'normal', life: [0.5, 1.1], speed: [1.5, 4.5], spread: 0.6, gravity: -9.0, drag: 0.4, size: [0.025, 0.055], sizeEnd: 0.9, settle: true, color: [[0, 0.55, 0.5, 0.45, 1], [1, 0.5, 0.45, 0.4, 1]] },
  road: { kind: 'sprite', blend: 'normal', life: [0.9, 1.8], speed: [0.8, 2.4], spread: 0.9, gravity: 0.1, drag: 2.2, size: [0.18, 0.4], sizeEnd: 2.8, rot: true, color: [[0, 0.8, 0.7, 0.55, 0], [0.1, 0.8, 0.7, 0.55, 0.6], [1, 0.8, 0.7, 0.55, 0]] },
  leaf: { kind: 'sprite', blend: 'normal', life: [1.2, 2.4], speed: [0.8, 2.2], spread: 1.3, gravity: -0.5, drag: 1.1, size: [0.03, 0.07], sizeEnd: 1, sway: 0.8, color: [[0, 0.6, 0.45, 0.2, 1], [1, 0.5, 0.35, 0.15, 0.9]] },
  steam: { kind: 'sprite', blend: 'normal', life: [3.0, 5.0], speed: [0.3, 1.4], spread: 1.6, gravity: 0.02, drag: 1.4, size: [1.4, 2.6], sizeEnd: 2.0, rot: true, color: [[0, 1, 1, 1, 0], [0.18, 0.97, 0.98, 1, 0.38], [0.8, 0.95, 0.97, 1, 0.28], [1, 0.95, 0.97, 1, 0]] },
  needle: { kind: 'sprite', blend: 'normal', life: [1.0, 2.2], speed: [0.5, 2.5], spread: 1.2, gravity: -2.2, drag: 0.8, size: [0.015, 0.035], stretch: 0.06, sway: 0.5, color: [[0, 0.35, 0.4, 0.15, 1], [1, 0.3, 0.35, 0.12, 0.9]] },
}
const mkP = (k, scene, set, name, max, seed) => mkParticles(k, scene, set, PRE[name] || name, max, seed)
function decalTex(kind) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128
  const g = c.getContext('2d'); g.clearRect(0, 0, 64, 128)
  if (kind === 'foot') { // webbed three-toe print, toes toward +Z (top of canvas = +Z after rotation)
    g.fillStyle = '#fff'
    g.beginPath(); g.moveTo(32, 112); g.lineTo(12, 40); g.quadraticCurveTo(32, 10, 52, 40); g.closePath(); g.globalAlpha = 0.55; g.fill()
    g.globalAlpha = 1; for (const x of [14, 32, 50]) { g.beginPath(); g.ellipse(x, x === 32 ? 22 : 36, 5, 16, (x - 32) * 0.012, 0, Math.PI * 2); g.fill() }
  } else { // soft streak
    const gr = g.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(0, 0, 64, 128)
    const gv = g.createLinearGradient(0, 0, 0, 128); gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(0.15, 'rgba(0,0,0,1)'); gv.addColorStop(0.85, 'rgba(0,0,0,1)'); gv.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = gv; g.fillRect(0, 0, 64, 128)
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}
class Decals { // ground marks draped as flat quads (footprints, skid marks, wing sweeps); append-only per replay
  constructor(scene, set, kind, color, opacity, max = 300) {
    this.set = set; this.max = max; this.n = 0
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2)
    this.mat = new THREE.MeshBasicMaterial({ map: decalTex(kind), color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true })
    this.mesh = new THREE.InstancedMesh(geo, this.mat, max); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 3
    scene.add(this.mesh)
    this.m = new Matrix4(); this.q = new Quaternion(); this.q2 = new Quaternion(); this.P = v3(); this.N = v3(); this.S = v3()
  }
  reset() { this.n = 0; this.mesh.count = 0 }
  add(x, z, yaw, w, l) {
    if (this.n >= this.max) return
    const y = this.set.heightAt(x, z) + 0.025
    this.set.normalAt(x, z, this.N)
    this.q.setFromUnitVectors(_UP, this.N); this.q2.setFromAxisAngle(_UP, yaw); this.q.multiply(this.q2)
    this.m.compose(this.P.set(x, y, z), this.q, this.S.set(w, 1, l))
    this.mesh.setMatrixAt(this.n++, this.m); this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.map.dispose(); this.mat.dispose() }
}
const stepAt = (t, n) => Math.round(t * 240) % n === 0
const onceAt = (t, dt, t0) => Math.abs(t - t0) < dt * 0.5
const _o = v3(), _d = v3(), _w = v3()
const rnd01 = (i) => hash(i * 1.37 + 0.11)

// --- B01: flap-kicked snow, wing wash on the ledge, powder blowing off the edge, breath, footprints
function fxB01(k, scene, set, pel, flaps, P, yaw) {
  const snow = mkP(k, scene, set, 'snowpuff', 420, 21), powder = mkP(k, scene, set, 'powder', 500, 22), breath = mkP(k, scene, set, 'breath', 80, 23)
  if (powder) powder.windX = -2.4
  const feet = new Decals(scene, set, 'foot', 0x5a6a86, 0.7, 60), swipes = new Decals(scene, set, 'streak', 0x6d7c96, 0.5, 40)
  const lay = () => { // prints leading in from behind him to where he stands
    const fx_ = Math.sin(yaw), fz_ = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw)
    for (let i = 9; i >= 1; i--) {
      const sd = i % 2 ? 1 : -1, d = i * 0.52
      feet.add(P.x - fx_ * d + lx * sd * 0.12, P.z - fz_ * d + lz * sd * 0.12, yaw + sd * 0.1, 0.17, 0.26)
    }
    feet.add(P.x + lx * 0.115, P.z + lz * 0.115, yaw, 0.17, 0.26); feet.add(P.x - lx * 0.115, P.z - lz * 0.115, yaw, 0.17, 0.26)
  }
  lay()
  const pos = v3(), tip = v3()
  return {
    reset() { snow?.reset(); powder?.reset(); breath?.reset(); feet.reset(); swipes.reset(); lay() },
    update(t, dt) {
      pel.object.updateMatrixWorld(true)
      // powder streaming off the ledge, thicker while the flock's wash goes over (0.9–2.6 s)
      const gust = sm(t, 0.8, 1.5) * (1 - sm(t, 2.4, 3.2))
      if (powder && stepAt(t, 8)) powder.emit(t, pos.set(4.5 - 8 * hash(t * 3.1), set.heightAt(0, 3.2) + 0.1, 3.1 + hash(t * 5) * 0.6), v3(-1, 0.4, 0.15), 3 + Math.round(8 * gust), { area: 1.5, speed: 1 + gust, life: 1 })
      if (snow && stepAt(t, 24) && gust > 0.1) snow.emit(t, pos.set(2.0, set.heightAt(0.7, 1.6) + 0.05, 1.3), v3(-1, 0.25, -0.3), 4, { area: 1.2, speed: 1.5, size: 0.8 })
      // flap attempts and the hop
      for (let i = 0; i < flaps.length; i++) if (onceAt(t, dt, flaps[i] + 0.1)) {
        for (const nm of ['wingTipL', 'wingTipR']) { const sck = pel.socket(nm); if (!sck) continue; sck.getWorldPosition(tip); tip.y = Math.max(tip.y, set.heightAt(tip.x, tip.z) + 0.05); snow?.emit(t, tip, v3(0, -0.2, 0.3), 5, { speed: 1.2, size: 0.8 }) }
        snow?.emit(t, pos.set(P.x, set.heightAt(P.x, P.z) + 0.05, P.z), v3(0, 1, 0.1), 9, { area: 0.6, speed: 1.0, size: 0.8 })
        const sd = i % 2 ? 1 : -1; swipes.add(P.x + Math.cos(yaw) * sd * 0.75, P.z - Math.sin(yaw) * sd * 0.75, yaw + Math.PI / 2 + sd * 0.4, 0.18, 0.9)
      }
      if (onceAt(t, dt, 3.0)) snow?.emit(t, pos.set(P.x, set.heightAt(P.x, P.z) + 0.05, P.z), v3(0, 1, 0), 20, { area: 0.4, speed: 1.4, size: 1.2 })
      if (onceAt(t, dt, 3.3)) { snow?.emit(t, pos.set(P.x, set.heightAt(P.x, P.z) + 0.05, P.z), v3(0, 0.6, 0), 22, { area: 0.5, speed: 2.2, size: 1.1, spread: 1.6 }); feet.add(P.x + 0.12, P.z, yaw, 0.18, 0.28); feet.add(P.x - 0.12, P.z, yaw + 0.1, 0.18, 0.28) }
      // breath vapour from the bill tip
      if (breath && stepAt(t, 190)) { pel.socket('billTip')?.getWorldPosition(tip); breath.emit(t, tip, v3(-0.9, 0.25, 0.1), 5, { speed: 0.8 }) }
      snow?.update(t); powder?.update(t); breath?.update(t)
    },
    dispose() { snow?.dispose?.(); powder?.dispose?.(); breath?.dispose?.(); feet.dispose(); swipes.dispose() },
  }
}
// --- B02/B03: gravel + dust off the rear tyre at the shoulder, grit and leaves swirling in the wake
function fxRoad(k, scene, set, rider, L, power = 1) {
  const grit = mkP(k, scene, set, 'gravel', 360, 31), dust = mkP(k, scene, set, 'road', 300, 32), leaves = mkP(k, scene, set, 'leaf', 200, 33)
  grit?.tint.set(0.7, 0.66, 0.6); dust?.tint.set(0.62, 0.52, 0.42); leaves?.tint.set(1, 0.9, 0.7)
  const pos = v3(), dir = v3()
  return {
    reset() { grit?.reset(); dust?.reset(); leaves?.reset() },
    update(t, dt) {
      const S = rider.sim.state, fx_ = Math.sin(S.yaw), fz_ = Math.cos(S.yaw), sp = S.speed
      if (sp > 1.2) {
        pos.set(S.x - fx_ * 0.42, S.y + 0.03, S.z - fz_ * 0.42)
        if (grit && stepAt(t, 3)) grit.emit(t, pos, dir.set(-fx_ * 0.5 - 0.7, 0.75, -fz_ * 0.5), Math.round(2 * power), { speed: 0.6 + sp * 0.18, area: 0.1 })
        if (dust && stepAt(t, 5)) dust.emit(t, pos, dir.set(-fx_ * 0.4 - 0.5, 0.45, -fz_ * 0.4), Math.round(2 * power), { speed: 0.5, size: 0.8 + 0.1 * sp, area: 0.15 })
        if (leaves && stepAt(t, 9)) leaves.emit(t, pos.set(S.x - fx_ * 1.2, S.y + 0.2, S.z - fz_ * 1.2), dir.set(-fx_ * 0.3, 0.6, -fz_ * 0.3), 3, { area: 0.5, speed: 0.8 + 0.1 * sp, height: 0.5 })
      }
      grit?.update(t); dust?.update(t); leaves?.update(t)
    },
    dispose() { grit?.dispose?.(); dust?.dispose?.(); leaves?.dispose?.() },
  }
}
// --- B04: skid marks + drifting dust bank
function fxSkid(k, scene, set, rider) {
  const dec = new Decals(scene, set, 'streak', 0x050506, 0.62, 260)
  const dust = mkP(k, scene, set, 'road', 360, 41); dust?.tint.set(0.55, 0.48, 0.4); if (dust) dust.windX = -0.5
  const pos = v3(), dir = v3()
  return {
    reset() { dec.reset(); dust?.reset() },
    update(t, dt) {
      const S = rider.sim.state, fx_ = Math.sin(S.yaw), fz_ = Math.cos(S.yaw)
      const rx = S.x - fx_ * 0.42, rz = S.z - fz_ * 0.42
      if (t > 1.1 && t < 2.6 && stepAt(t, 3)) {
        dec.add(rx, rz, S.yaw, 0.07, 0.3)
        if (dust) dust.emit(t, pos.set(rx, S.y + 0.05, rz), dir.set(-fx_ * 0.3 - 0.4, 0.5, -fz_ * 0.3), t > 1.6 ? 2 : 1, { speed: 0.9, size: 0.55, area: 0.2 })
      }
      if (t > 2.6 && t < 4 && dust && stepAt(t, 14)) dust.emit(t, pos.set(rx, S.y + 0.1, rz), dir.set(-0.5, 0.4, 0.2), 1, { speed: 0.5, size: 0.6, area: 0.8 })
      dust?.update(t)
    },
    dispose() { dec.dispose(); dust?.dispose?.() },
  }
}
// --- B06: shooting star, dome glints, wind-blown grit
function fxObs(k, scene, set, rider, headSock) {
  const tex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 8; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.85, 'rgba(210,230,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 2, 128, 4); return new THREE.CanvasTexture(c) })()
  const star = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }))
  star.frustumCulled = false; scene.add(star)
  const glint = new THREE.PointLight(0xaed0ff, 0, 6, 2); scene.add(glint)
  const grit = mkP(k, scene, set, 'powder', 260, 51); if (grit) { grit.tint.set(0.8, 0.5, 0.35); grit.windX = 2.2 }
  const hp = v3(), pos = v3()
  return {
    reset() { grit?.reset() },
    update(t, dt) {
      const S = rider.sim.state
      // shooting star across the dome side of the sky 1.5–2.2 s
      const u = rng(t, 1.5, 2.25)
      star.material.opacity = u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0
      const sx = S.x + lerp(-26, 6, u), sy = S.y + lerp(34, 14, u), sz = S.z - 70
      star.position.set(sx, sy, sz); star.rotation.set(0, 0, Math.atan2(-20, 32))
      // cool light off the dome glinting in his eye
      headSock()?.getWorldPosition(hp)
      glint.position.set(hp.x - 0.3, hp.y + 0.25, hp.z - 0.8); glint.intensity = 2.2 * (0.55 + 0.45 * Math.sin(t * 2.4) * Math.sin(t * 0.7 + 1)) * sm(t, 0.5, 1.2)
      if (grit && stepAt(t, 10)) grit.emit(t, pos.set(S.x - 4, S.y + 0.1, S.z - 2 + hash(t) * 4), v3(1, 0.1, 0), 3, { area: 1.5, speed: 1.2, size: 0.9 })
      grit?.update(t)
    },
    dispose() { star.geometry.dispose(); star.material.dispose(); tex.dispose(); grit?.dispose?.() },
  }
}
// --- B07/B08: steam rolling down through the pines (swallow + burst out), needles, sun shafts
function fxVia(k, scene, set, rider, L, tt0, steamTrain) {
  const steam = mkP(k, scene, set, 'steam', 900, 61), needles = mkP(k, scene, set, 'needle', 300, 62), dust = mkP(k, scene, set, 'road', 240, 63)
  steam?.tint.set(0.93, 0.95, 1); dust?.tint.set(0.55, 0.45, 0.32)
  if (steam) steam.windX = -0.6
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 32, 0); gr.addColorStop(0, 'rgba(255,235,190,0)'); gr.addColorStop(0.5, 'rgba(255,235,190,0.8)'); gr.addColorStop(1, 'rgba(255,235,190,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 128)
  const stex = new THREE.CanvasTexture(c)
  const smat = new THREE.MeshBasicMaterial({ map: stex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
  const shafts = new THREE.Group(); scene.add(shafts)
  for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0 + hash(i) * 1.6, 15), smat); m.userData.i = i; shafts.add(m) }
  const pos = v3(), dir = v3()
  return {
    reset() { steam?.reset(); needles?.reset(); dust?.reset() },
    update(t, dt) {
      const S = rider.sim.state, tt = tt0 + t, fz_ = Math.cos(S.yaw), fx_ = Math.sin(S.yaw)
      // the dense bank: starts building at 2.6 s of B07 around the riders, swallowing them by ~4.2, thinning after B08 +1.2
      const dens = tt < 5 ? sm(tt, 3.4, 4.8) * 0.8 : 0.7 * (1 - sm(tt, 5.0, 5.7))
      if (steam && stepAt(t, 4) && dens > 0.02) steam.emit(t, pos.set(S.x + (hash(t * 7) - 0.5) * 5, S.y + 0.4 + hash(t * 3) * 3.5, S.z + fz_ * (-6.5 + hash(t * 11) * 4.0)), dir.set(-fx_, -0.1, -fz_), Math.round(1 + 4 * dens), { area: 1.2, speed: 0.8, size: 0.8 })
      if (steam && tt0 > 4 && t < 0.6 && stepAt(t, 6)) steam.emit(t, pos.set(S.x + (hash(t * 9) - 0.5) * 3, S.y + 0.5 + hash(t * 5) * 2.4, S.z - fz_ * (0.2 + hash(t * 13) * 2.5)), dir.set(0, 0.1, -fz_), 2, { area: 1.0, speed: 0.6, size: 0.7, life: 0.7 })
      // dust and needles kicked off the track + shaken from the pines by the rumble
      if (dust && S.speed > 1 && stepAt(t, 5)) dust.emit(t, pos.set(S.x - fx_ * 0.42, S.y + 0.04, S.z - fz_ * 0.42), dir.set(-fx_ * 0.4 - 0.4, 0.5, -fz_ * 0.4), 2, { speed: 0.6, area: 0.15 })
      if (needles && stepAt(t, 3)) needles.emit(t, pos.set(S.x + fx_ * 2 + (hash(t * 17) - 0.5) * 8, S.y + 3 + hash(t * 4) * 5, S.z + fz_ * (1 + hash(t * 2) * 8)), v3(0, -1, 0), 3, { area: 1, speed: 0.6 + sm(tt, 2, 6) })
      if (needles && stepAt(t, 12)) needles.emit(t, pos.set(S.x - fx_ * 0.4, S.y + 0.05, S.z - fz_ * 0.4), dir.set(-fx_ * 0.3, 1, -fz_ * 0.3), 6, { area: 0.3, speed: 2.2 })
      // sun shafts through the steam: stand in the pines either side of the rider, pulse with the density
      shafts.children.forEach((m, i) => {
        const s0 = (i - 3.5) * 2.1; m.position.set(S.x + 2.5 + Math.sin(i * 2.1) * 3.5, S.y + 6.5, S.z + fz_ * (5 + (i % 4) * 4) + s0 * 0.3)
        m.rotation.set(0, 0.6 + i, -0.35)
      })
      smat.opacity = (0.08 + 0.2 * Math.max(dens, 0.2)) * (0.8 + 0.2 * Math.sin(tt * 2.1))
      steam?.update(t); needles?.update(t); dust?.update(t)
    },
    dispose() { steam?.dispose?.(); needles?.dispose?.(); dust?.dispose?.(); stex.dispose(); smat.dispose() },
  }
}

// ============================================================ B01 — FROST SUMMIT
// Set: granite shelf around the origin, mountain wall behind (-Z), sheer drop beyond z ~ 3.5. Camera sits on the wall side and
// looks out over the drop; the flock sweeps right-to-left over the void; PEL (facing left-out) tracks them, spreads, flaps, fails.
const B01_FLAPS = [2.55, 2.72, 2.9, 3.06, 3.2]
const B01_P = v3(0.7, 0, 1.55)
export const B01 = {
  events: [
    { t: 0.0, type: 'wind', dur: 6, gain: 0.9 },
    { t: 0.35, type: 'whoosh', dur: 1.4, gain: 0.5, pan: 0.5 },
    { t: 0.7, type: 'chirp', n: 5, gain: 0.35, pan: 0.2 },
    { t: 1.5, type: 'chirp', n: 4, gain: 0.3, pan: -0.4 },
    { t: 1.9, type: 'swoosh', gain: 0.5 },
    ...B01_FLAPS.map((t, i) => ({ t, type: 'swoosh', gain: 0.7 - i * 0.06 })),
    { t: 3.12, type: 'flop', gain: 0.35 },
    { t: 3.3, type: 'thud', gain: 0.45, pan: 0 },
    { t: 3.5, type: 'sigh', dur: 1.4, gain: 0.6 },
    { t: 5.0, type: 'tick', gain: 0.3 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const { set } = buildWorld(k, shot, scene, { focus: [0.5, 1.0, 1.2], shadowSize: 5, hemi: 0.35 }, '#c9d3dc')
    const gy = set.heightAt(B01_P.x, B01_P.z)
    const pel = mkPelican(k, 'hero', 1); scene.add(pel.object)
    pel.setBandage?.({ wingL: true })
    const bike = mkBike(k, 'kid', { seed: 1 }); scene.add(bike.object)
    const bx = -0.75, bz = 0.35
    bike.object.position.set(bx, set.heightAt(bx, bz), bz); bike.object.rotation.set(0, Math.PI / 2 + 0.25, 0.08)
    bike.set?.({ steer: -0.15, crank: 0.4 }); bike.update?.(0.01)
    const flock = makeFlock(32, 3); scene.add(flock.group)
    const fx = fxB01(k, scene, set, pel, B01_FLAPS, B01_P, -1.55)
    const lookP = v3(), headW = v3(), st = { action: 'stand', emotion: {}, wing: {} }
    const birdsP = (i, t) => { // V formation drifting right-to-left over the void
      const lead = v3(), row = Math.floor((i + 1) / 2), side = i % 2 ? 1 : -1
      const T = t - 0.1
      const x = 12 - T * 8.0 + row * 1.0 + (hash(i) - 0.5) * 3
      const y = 1.4 - T * 0.2 + Math.sin(T * 0.9 + i) * 0.5 + side * row * 0.14 + (hash(i * 2) - 0.5) * 2.2
      const z = 11 + row * 0.7 * side + hash(i * 5) * 2.5 + side * row * 0.35 + 1.2 * Math.sin(T * 0.7 + i * 0.3)
      return lead.set(x - 3, y, z)
    }
    const camP = v3(), camS = v3()
    const api = {
      scene,
      reset() { pel.reset(); fx.reset() },
      update(t, dt) {
        set.update(t)
        flock.birds.forEach((b, i) => {
          const p = birdsP(i, t); b.g.position.copy(p)
          const q = birdsP(i, t + 0.05); b.g.lookAt(q.x, q.y, q.z); b.g.rotateZ(-0.25 * Math.sin(t * 0.8 + i))
          const ph = t * b.f * TAU + b.ph, fl = Math.sin(ph)
          b.wl.rotation.z = 0.15 + 0.8 * fl; b.wr.rotation.z = -(0.15 + 0.8 * fl)
          b.g.scale.setScalar(b.sc * 1.6)
        })
        const gaze = birdsP(t < 2.4 ? 0 : 20, t); lookP.copy(gaze)
        // wings
        const spread = sm(t, 1.15, 1.9) * (1 - sm(t, 3.55, 4.4) * 0.85)
        const R = { spread, raise: 0.2 * spread, flap: 0 }, L = { spread: spread * 0.4, raise: 0.02 * spread, flap: 0 }
        for (let i = 0; i < B01_FLAPS.length; i++) {
          const f = t - B01_FLAPS[i]
          if (f > -0.12 && f < 0.28) R.flap = Math.sin(clamp((f + 0.12) / 0.4) * TAU - 0.3) * (1 - i * 0.04)
          if (f > -0.1 && f < 0.3) L.flap = Math.sin(clamp((f + 0.1) / 0.4) * TAU) * 0.15
        }
        const fm = sm(t, 2.4, 2.55) * (1 - sm(t, 3.5, 3.7))
        st.action = 'stand'; st.actionMix = { stand: 1 - fm, flap: fm }
        st.wing = { L, R }
        const desire = sm(t, 0.5, 1.4) * (1 - sm(t, 3.4, 3.9))
        const sad = sm(t, 3.35, 4.0)
        const pain = (t > 2.65 && t < 3.3) ? 0.5 * Math.sin((t - 2.65) / 0.65 * Math.PI) : 0
        st.emotion = { desire, sad, pain, tired: sm(t, 4.4, 5.4) * 0.5 }
        const toBike = sm(t, 4.3, 5.0)
        const bp = v3(bx, 0.55, bz)
        st.look = lookP.clone().lerp(bp, toBike)
        const tj = t - 3.0
        const y = tj > 0 && tj < 0.3 ? 0.16 * Math.sin(tj / 0.3 * Math.PI) : 0
        pel.object.position.set(B01_P.x, gy + y, B01_P.z)
        st.crouch = (t > 2.4 && t < 2.55 ? 0.8 * sm(t, 2.4, 2.55) : 0) + (t > 3.3 && t < 3.6 ? 0.7 * Math.sin((t - 3.3) / 0.3 * Math.PI) : 0)
        st.fluff = 0.35 + 0.2 * Math.sin(t * 3) + 0.5 * sm(t, 0.8, 1.4) * (1 - sm(t, 2.3, 3.0)) + 0.4 * (t > 2.5 && t < 3.4 ? 1 : 0)
        st.tail = { pitch: -0.1 }
        pel.object.rotation.y = -1.7 + 0.2 * sm(t, 0, 2) - 0.15 * sm(t, 4.2, 5.2)
        pel.update(dt, st)
        fx.update(t, dt)
      },
      camera(t, cam) {
        pel.object.updateMatrixWorld(true)
        pel.socket('head')?.getWorldPosition(headW)
        const a = sm(t, 0, 2.4), b = sm(t, 2.1, 3.0), c = sm(t, 3.5, 4.4), e = sm(t, 4.7, 5.9)
        // wide from the wall side -> medium on the take-off attempt (wings in frame) -> low close profile for the card -> drift to bike
        camP.set(lerp(lerp(1.2, 0.9, a), 0.6, b) - 0.2 * c, lerp(1.25, 1.12, b) - 0.05 * c, lerp(lerp(-3.3, -2.6, a), -2.3, b) + 1.3 * c - 1.0 * e)
        const bodyMid = v3(0.7, 0.8, 1.55), bikeMid = v3(0.0, 0.85, 0.95)
        camS.copy(headW).lerp(bodyMid, 0.85 * b * (1 - c)).lerp(bikeMid, e)
        const fov = lerp(lerp(lerp(38, 34, a), 33, b), 24, c) + 10 * e
        frameCam(cam, kit, camP, camS, fov, lerp(lerp(-0.42, -0.2, a), -0.1, b) + (-0.4) * c + 0.4 * e, lerp(-0.08, -0.02, b) - 0.12 * c + 0.1 * e)
        kit.handheld(cam, t, 1.2)
        if (t > 3.2 && t < 3.6) kit.shake(cam, t, 0.004 * Math.sin((t - 3.2) / 0.4 * Math.PI), 11, 2)
      },
      post(t) { return { exposure: 1, sat: 1.04, lift: [0.01, 0.01, 0.02], gain: [1.02, 1, 0.98] } },
      dispose() { pel.dispose?.(); bike.dispose?.(); flock.dispose(); fx.dispose() },
    }
    return api
  },
}

// ============================================================ shared B02/B03 road ride (switchback set)
// the set's centre-line: x = xc(z); ride -Z (downhill) or +Z; lane = lateral offset in world X from the centre-line
const xcRaw = (z) => 5.5 * Math.sin(z * 0.022 + 0.3) + 2.5 * Math.sin(z * 0.057 + 1.0)
const SBX = (z) => xcRaw(z) - xcRaw(0)
function makeRoadRide(k, shot, scene, o) {
  const { kit } = k
  const { set, lights } = buildWorld(k, shot, scene, { focus: [0, 0.6, o.z0], shadowSize: 6, ...(o.light || {}) }, '#6d6a62')
  const L = layout(set, o.dir)
  const O = v3(0, 0, o.z0)
  const sgn = L.fz // +1 heading +Z, -1 heading -Z
  // lateral offset (left-positive) of the lane in the riding frame: x_world = L.lx * lat  =>  lat = x / L.lx
  const lat = (u) => (SBX(o.z0 + sgn * u) + o.lane) / L.lx
  const zs = o.z0 + sgn * (o.u0 || 0)
  const sx = SBX(zs) + o.lane
  const dx = (SBX(zs + sgn * 1.0) - SBX(zs)) * sgn // dx/du
  const yaw0 = Math.atan2(dx, sgn)
  const rider = new Rider(k, scene, set, { seed: o.seed || 2, start: { x: sx, z: zs, yaw: yaw0, speed: o.speed0 ?? 1 }, maxSpeed: 9 })
  rider.O = O; rider.lights = lights
  return { set, L, rider, O, lat, kit }
}
const pursuitXZ = (R, ld) => { // pure pursuit along the lane, in the riding frame of R
  const S = R.rider.sim.state, L = R.L, O = R.O
  const u = (S.x - O.x) * L.fx + (S.z - O.z) * L.fz
  const ua = u + ld, la = R.lat(ua)
  const tx = O.x + L.fx * ua + L.lx * la, tz = O.z + L.fz * ua + L.lz * la
  const a = angDiff(Math.atan2(tx - S.x, tz - S.z), S.yaw)
  const kappa = 2 * Math.sin(a) / Math.max(1, Math.hypot(tx - S.x, tz - S.z))
  return clamp(kappa * 2, -1, 1)
}

// ============================================================ B02 — first smooth ride (tracking, alongside)
export const B02 = {
  events: [
    { t: 0.02, type: 'chain', gain: 0.5 },
    { t: 0.0, type: 'wind', dur: 4, gain: 0.45 },
    { t: 0.3, type: 'whoosh', dur: 1.0, gain: 0.25, pan: -0.2 },
    { t: 1.7, type: 'chirp', n: 2, gain: 0.3 },
    { t: 2.6, type: 'whoosh', dur: 1.2, gain: 0.35, pan: 0.3 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    const R = makeRoadRide(k, shot, scene, { dir: [0, 0, -1], z0: 6, lane: 1.1, speed0: 1.4 })
    const { set, L, rider, kit } = R
    rider.pel.setBandage?.({ wingL: true })
    const leaves = mkParticles(k, scene, set, 'dust', 200, 6); if (leaves) leaves.tint.set(0.9, 0.85, 0.7)
    const foc = v3(), fx = fxRoad(k, scene, set, rider, L, 1.2)
    const api = {
      scene,
      reset() { rider.reset(); leaves?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t)
        const sp = lerp(1.8, 6.2, sm(t, 0, 3.0))
        const steer = pursuitXZ(R, 3 + sp * 0.5)
        rider.step(dt, { targetSpeed: sp, pedal: 1, steer, skill: 1 })
        const joy = sm(t, 0.2, 3.4)
        rider.poseRider(dt, { emotion: { joy: 0.2 + 0.8 * joy }, bill: 0.05 + 0.2 * joy, fluff: 0.6 + 0.4 * joy, tail: undefined })
        fx.update(t, dt)
        const S = rider.sim.state
        if (leaves && Math.round(t * 240) % 30 === 0) leaves.emit(t, v3(S.x + L.fx * 3, S.y + 0.2, S.z + L.fz * 3), v3(0, 1, 0), 3, { area: 2, life: 0.6, size: 0.3 })
        leaves?.update(t)
      },
      camera(t, c) {
        const S = rider.sim.state
        // side tracking at hub height: whole bike + rider in frame, road rushing past
        const side = -4.9
        const px = S.x + L.lx * side + L.fx * 0.2, pz = S.z + L.lz * side + L.fz * 0.2
        foc.set(S.x, S.y + 0.7, S.z)
        frameCam(c, kit, v3(px, S.y + 0.5, pz), foc, 35, 0, 0.0)
        kit.handheld(c, t, 1.6); kit.shake(c, t, 0.0012 * S.speed, 14, 5)
      },
      post(t) { return { exposure: 1, sat: 1.06, gain: [1.03, 1, 0.97] } },
      dispose() { rider.dispose(); leaves?.dispose?.(); fx.dispose() },
    }
    return api
  },
}

// ============================================================ B03 — faster, low front tracking, guard rail rushing by
export const B03 = {
  events: [
    { t: 0.0, type: 'wind', dur: 4, gain: 0.7 },
    { t: 0.0, type: 'chain', gain: 0.55 },
    { t: 0.4, type: 'whoosh', dur: 0.8, gain: 0.5, pan: 0.2 },
    { t: 1.3, type: 'whoosh', dur: 0.9, gain: 0.5, pan: -0.3 },
    { t: 1.5, type: 'chirp', n: 3, gain: 0.35 },
    { t: 2.4, type: 'whoosh', dur: 1.0, gain: 0.55, pan: 0.3 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    // heading -Z: the lens ahead of him looks back toward +Z where the (rotated) backdrop valley lives
    const R = makeRoadRide(k, shot, scene, { dir: [0, 0, -1], z0: 30, lane: -1.6, speed0: 5.5, seed: 3 })
    const { set, L, rider, kit } = R
    rider.pel.setBandage?.({ wingL: true })
    const dust = mkParticles(k, scene, set, 'dust', 160, 7); if (dust) dust.tint.set(0.9, 0.85, 0.75)
    const foc = v3(), cp = v3(), fx = fxRoad(k, scene, set, rider, L, 2)
    const api = {
      scene,
      reset() { rider.reset(); dust?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t)
        const sp = lerp(5.6, 7.6, sm(t, 0, 2.5))
        const steer = pursuitXZ(R, 3.5 + sp * 0.5)
        rider.step(dt, { targetSpeed: sp, pedal: 1, steer, skill: 1 })
        const S = rider.sim.state
        rider.poseRider(dt, { emotion: { joy: 0.85 + 0.15 * sm(t, 0, 2) }, bill: 0.45 + 0.15 * Math.sin(t * 9), fluff: 1.0, pouch: 0.12 + 0.12 * Math.sin(t * 17), pouchStretch: 0.15, lean: S.lean * 0.5 - 0.06 })
        if (dust && Math.round(t * 240) % 24 === 0) dust.emit(t, v3(S.x - L.fx * 0.4, S.y + 0.05, S.z - L.fz * 0.4), v3(L.lx * 0.4, 0.6, L.lz * 0.4), 2, { area: 0.4, life: 0.5, size: 0.25 })
        dust?.update(t); fx.update(t, dt)
      },
      camera(t, c) {
        const S = rider.sim.state
        // low front 3/4 tracking, ~30 deg off his nose, cut-wall side so the valley/sky sits behind him
        const ahead = lerp(3.4, 2.7, sm(t, 0, 3)) + 0.15 * Math.sin(t * 2)
        const side = -ahead * 0.58
        cp.set(S.x + L.fx * ahead + L.lx * side, S.y + 0.4, S.z + L.fz * ahead + L.lz * side)
        foc.set(S.x, S.y + 1.05, S.z)
        frameCam(c, kit, cp, foc, 28, lerp(-0.3, 0.0, sm(t, 1.4, 3.0)), -0.12)
        kit.handheld(c, t, 1.4); kit.shake(c, t, 0.0035, 16, 8)
      },
      post(t) { return { exposure: 1.02, sat: 1.1, gain: [1.04, 1, 0.96] } },
      dispose() { rider.dispose(); dust?.dispose?.(); fx.dispose() },
    }
    return api
  },
}

// ============================================================ B04 — NANO wobbles, PEL catches the trike
// Road scene, heading -Z. PEL ahead, NANO behind on her trike. She tips; he brakes, swings round, rolls back and catches her with his wing.
const T4 = { tipStart: 1.0, catchT: 2.7 }
export const B04 = {
  events: [
    { t: 0.0, type: 'chain', gain: 0.35 },
    { t: 0.8, type: 'chirp', n: 2, gain: 0.5, pan: -0.5 },
    { t: 1.45, type: 'chirp', n: 3, gain: 0.55, pan: -0.4 },
    { t: 1.15, type: 'swoosh', gain: 0.5 },
    { t: 1.45, type: 'sand', gain: 0.6, pan: 0.1 },
    { t: 1.9, type: 'sand', gain: 0.4, pan: 0.1 },
    { t: 2.72, type: 'thud', gain: 0.35, pan: -0.2 },
    { t: 2.78, type: 'chirp', n: 2, gain: 0.5 },
    { t: 3.2, type: 'chirp', n: 3, gain: 0.45 },
    { t: 3.5, type: 'sigh', dur: 0.8, gain: 0.35 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const R = makeRoadRide(k, shot, scene, { dir: [0, 0, 1], z0: -8, u0: 1.4, lane: 1.2, speed0: 2.4, seed: 4 })
    const { set, L, rider } = R
    rider.pel.setBandage?.({ wingL: true })
    const nano = mkPelican(k, 'chick', 7); scene.add(nano.object)
    const trike = mkBike(k, 'trike', { seed: 7 }); scene.add(trike.object)
    const dust = mkParticles(k, scene, set, 'dust', 200, 11); if (dust) dust.tint.set(0.95, 0.9, 0.8)
    const fx = fxSkid(k, scene, set, rider)
    const TK = { u: -2.6, roll: 0, rollV: 0, speed: 2.2, wob: 0, crank: 0 }
    const nst = { action: 'ride', emotion: {}, ride: null }
    const pHead = v3(), nHead = v3(), cp = v3(), cs = v3(), tgtR = v3()
    const nRide = { seat: v3(), pedalL: v3(), pedalR: v3(), gripL: v3(), gripR: v3() }
    const quat = new Quaternion(), qRoll = new Quaternion(), ZA = v3(0, 0, 1), UP = v3(0, 1, 0)
    const trikeXZ = (out) => { const lat = R.lat(TK.u) + 0.0; return toW(L, TK.u, lat, out) }
    const poseNano = (t, dt) => {
      const o = trikeXZ(v3()); o.x += 0; o.z += R.O.z
      // lane offset toward the valley side so she passes beside him
      o.x -= 0.5
      const y = set.heightAt(o.x, o.z)
      trike.object.position.set(o.x, y, o.z)
      const dxdu = (SBX(R.O.z + L.fz * (TK.u + 0.5)) - SBX(R.O.z + L.fz * (TK.u - 0.5))) * 1.0 * L.fz
      quat.setFromAxisAngle(UP, Math.atan2(dxdu, L.fz) + (Math.sin(TK.wob) * 0.05 * (1 + 3 * sm(t, 1.0, 2.2))))
      qRoll.setFromAxisAngle(ZA, TK.roll * -L.fz)
      trike.object.quaternion.copy(quat).multiply(qRoll)
      trike.set?.({ steer: 0.35 * Math.sin(TK.wob), crank: TK.crank, wheelF: TK.crank * 1.4, wheelR: TK.crank * 1.4 })
      trike.update?.(dt)
      const A = anchorsOf(trike)
      nRide.seat.copy(A.seat); nRide.pedalL.copy(A.pedalL); nRide.pedalR.copy(A.pedalR); nRide.gripL.copy(A.gripL); nRide.gripR.copy(A.gripR)
      nano.object.position.copy(trike.object.position); nano.object.quaternion.copy(trike.object.quaternion)
      const scared = sm(t, 1.0, 1.4) * (1 - sm(t, 2.7, 3.0))
      nst.action = 'ride'; nst.phase = TK.crank; nst.ride = nRide
      nst.fluff = 0.55 + 0.35 * Math.sin(TK.wob * 1.7); nst.emotion = { fear: scared * 0.9, joy: sm(t, 2.9, 3.5) * 0.9 + 0.15 * (1 - scared) }
      nst.bill = scared * 0.35 + sm(t, 3.0, 3.2) * 0.2
      pel(); nst.look = pHead
      nano.update(dt, nst)
    }
    const pel = () => { rider.pel.object.updateMatrixWorld(true); rider.pel.socket('head')?.getWorldPosition(pHead) }
    const api = {
      scene,
      reset() { rider.reset(); nano.reset(); Object.assign(TK, { u: -2.6, roll: 0, rollV: 0, speed: 2.2, wob: 0, crank: 0 }); dust?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t)
        // ---- NANO: forward speed, wobble, inverted-pendulum tipping toward PEL's side, held up by him from catchT
        TK.wob += dt * (3.0 + 0.8 * t)
        TK.u += TK.speed * dt
        TK.crank += TK.speed / 0.13 * dt * 0.5
        const tip = sm(t, T4.tipStart, T4.catchT - 0.05)
        const held = t >= T4.catchT
        if (!held) {
          // she wobbles harder and leans toward him, never quite past the point of no return (0.56 rad)
          const prev = TK.roll
          TK.roll = 0.58 * Math.pow(tip, 1.5) + 0.07 * Math.sin(TK.wob * 0.9) * (0.3 + tip)
          TK.rollV = (TK.roll - prev) / Math.max(dt, 1e-4)
        } else {
          const acc = -85 * (TK.roll - 0.04) - 13 * TK.rollV
          TK.rollV += acc * dt; TK.roll += TK.rollV * dt
        }
        TK.roll = clamp(TK.roll, -0.25, 0.72)
        if (held) TK.speed += (0.7 - TK.speed) * (1 - Math.exp(-dt * 3))
        // ---- PEL: rides, sees her wobble, brakes, pivots, waits, reaches
        const S = rider.sim.state
        let inp
        if (t < 1.1) inp = { skill: 1, steer: pursuitXZ(R, 3), pedal: 1, targetSpeed: 2.4 }
        else if (t < 1.75) inp = { skill: 1, steer: 0, pedal: 0, brake: 1 }
        else inp = { skill: 1, steer: 0, pedal: 0, brake: 1, targetSpeed: 0 }
        rider.step(dt, inp)
        const pv = sm(t, 1.75, 2.55)
        if (t >= 1.75) { S.speed = 0; S.yaw = R.L.yaw + pv * Math.PI * 1.0 + 0.0; S.lean = 0.07 * Math.sin(pv * Math.PI); rider.poseBike() }
        const reach = sm(t, 2.25, 2.68)
        const A = anchorsOf(rider.bike)
        let gripR = null
        if (reach > 0.01) { const TA = anchorsOf(trike); tgtR.copy(TA.gripL.distanceTo(A.gripR) < TA.gripR.distanceTo(A.gripR) ? TA.gripL : TA.gripR); gripR = A.gripR.clone().lerp(tgtR, reach) }
        const ex = {
          emotion: { shock: sm(t, 1.0, 1.2) * (1 - sm(t, 1.5, 1.9)) * 0.9, fear: sm(t, 1.4, 2.4) * 0.5 * (1 - sm(t, 2.5, 2.8)), joy: sm(t, 2.9, 3.5) },
          bill: sm(t, 2.9, 3.2) * 0.25, gripR, look: t > 0.9 ? nHeadV() : undefined, lean: 0.0,
        }
        rider.poseRider(dt, ex)
        poseNano(t, dt)
        fx.update(t, dt)
        if (dust && t > 1.2 && t < 2.2 && Math.round(t * 240) % 16 === 0) dust.emit(t, v3(S.x - L.fx * 0.4, S.y + 0.04, S.z - L.fz * 0.4), v3(L.lx, 0.5, L.lz), 4, { area: 0.3, life: 0.7, size: 0.45 })
        dust?.update(t)
      },
      camera(t, c) {
        // from behind NANO on the valley side, looking down the road (-Z) into the sunset valley: her roll reads from the rear,
        // his face reads when he swings round to meet her.
        const S = rider.sim.state, tp = trike.object.position
        const k1 = sm(t, 0, 4)
        const w = 0.3 + 0.45 * sm(t, 1.5, 3.0)
        cs.set(lerp(tp.x, S.x, w), 0.6 + set.heightAt(tp.x, tp.z) , lerp(tp.z, S.z, w))
        cp.set(cs.x + lerp(5.2, 4.2, k1), cs.y + lerp(0.3, 0.1, k1), cs.z - 2.4 * L.fz)  // wall side, looking out over the road to the valley
        frameCam(c, kit, cp, cs, lerp(34, 30, k1), 0.0, -0.05)
        kit.handheld(c, t, 1.2)
        if (t > 2.6 && t < 2.9) kit.shake(c, t, 0.004 * Math.sin((t - 2.6) / 0.3 * Math.PI), 12, 3)
      },
      post() { return { exposure: 1, sat: 1.05, gain: [1.03, 1, 0.97] } },
      dispose() { rider.dispose(); nano.dispose?.(); trike.dispose?.(); dust?.dispose?.(); fx.dispose() },
    }
    function nHeadV() { nano.object.updateMatrixWorld(true); nano.socket('head')?.getWorldPosition(nHead); return nHead }
    return api
  },
}

// ============================================================ B05 — he gives NANO his only fish
export const B05 = {
  events: [
    { t: 0.0, type: 'wind', dur: 4, gain: 0.25 },
    { t: 0.55, type: 'growl', dur: 0.9, gain: 0.6 },
    { t: 1.45, type: 'chirp', n: 2, gain: 0.5, pan: -0.2 },
    { t: 1.85, type: 'gulp', gain: 0.7 },
    { t: 2.3, type: 'chirp', n: 3, gain: 0.5 },
    { t: 2.75, type: 'growl', dur: 1.1, gain: 0.7 },
    { t: 3.4, type: 'sigh', dur: 0.7, gain: 0.35 },
    { t: 0.9, type: 'swoosh', gain: 0.3, pan: -0.4 },
    { t: 1.3, type: 'chirp', n: 2, gain: 0.4, pan: -0.5 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const { set } = buildWorld(k, shot, scene, { focus: [0, 0.6, 0], shadowSize: 4 }, '#6d6a62')
    const pel = mkPelican(k, 'hero', 1); scene.add(pel.object); pel.setBandage?.({ wingL: true })
    const nano = mkPelican(k, 'chick', 7); scene.add(nano.object)
    const trike = mkBike(k, 'trike', { seed: 7 }); scene.add(trike.object)
    const bike = mkBike(k, 'kid', { seed: 1 }); scene.add(bike.object)
    // layout: PEL standing at left of frame facing +X-ish, NANO on the trike facing him
    pel.object.position.set(-0.55, 0, 0); pel.object.rotation.y = Math.PI / 2 - 0.25
    trike.object.position.set(0.4, 0, 0.05); trike.object.rotation.y = -Math.PI / 2 + 0.2
    nano.object.position.copy(trike.object.position); nano.object.rotation.copy(trike.object.rotation)
    bike.object.position.set(-1.6, 0, 0.5); bike.object.rotation.set(0, Math.PI / 2 + 0.5, 0.18)
    const birdF = makeFlock(1, 9); scene.add(birdF.group); const bird = birdF.birds[0]
    const drift = mkP(k, scene, set, 'road', 200, 71); drift?.tint.set(0.7, 0.6, 0.48); if (drift) drift.windX = 0.8
    const barP = v3(), bp0 = v3(), bpp = v3(), bpn = v3()
    const fish = fishMesh(k, 0.2); fish.castShadow = true; scene.add(fish)
    const glow = new THREE.PointLight(0xffd070, 0, 1.6); scene.add(glow)
    const fishP = v3(), nTip = v3(), pTip = v3(), pHead = v3(), nHead = v3(), seat = v3(), g1 = v3(), g2 = v3(), tmp = v3()
    const ns = { action: 'ride', emotion: {}, ride: null }
    const foc = v3()
    const pst = { action: 'stand', emotion: {} }
    const api = {
      scene,
      reset() { pel.reset(); nano.reset(); drift?.reset() },
      update(t, dt) {
        set.update(t)
        trike.object.updateMatrixWorld(true)
        // creative moment: a small bird glides in and lands on the parked bike's handlebar, folds its wings and bobs
        bike.object.updateMatrixWorld(true); anchorW(bike, 'gripL', barP); barP.y += 0.05
        const birdAt = (tt) => { const u = rng(tt, 0.1, 1.3), e = 1 - (1 - u) * (1 - u); bp0.set(barP.x - 3.4, barP.y + 2.6, barP.z + 2.4); return bpp.copy(bp0).lerp(barP, e).add(v3(0, 0.3 * Math.sin(u * Math.PI) * (1 - u), 0)) }
        const bq = birdAt(t).clone(), land = sm(t, 1.15, 1.35)
        bird.g.position.copy(bq); bpn.copy(birdAt(t + 0.05)); if (land < 1) bird.g.lookAt(bpn); else { bird.g.rotation.set(0.05 * Math.sin(t * 9) * (t < 2.4 ? 1 : 0), -Math.PI / 2 + 0.4, 0) }
        const fl = Math.sin(t * (14 - 6 * rng(t, 0.9, 1.3)) * 1) * (1 - land) * 0.9
        bird.wl.rotation.z = lerp(0.15 + fl, -1.25, land); bird.wr.rotation.z = -lerp(0.15 + fl, -1.25, land)
        bird.g.scale.setScalar(0.5)
        if (drift && stepAt(t, 16)) drift.emit(t, v3(-3 + 5 * hash(t), 0.1, 0.8 + 1.5 * hash(t * 2)), v3(1, 0.2, 0), 2, { area: 1.2, speed: 1.2, size: 0.6 })
        drift?.update(t)
        anchorW(trike, 'seat', seat); anchorW(trike, 'gripL', g1); anchorW(trike, 'gripR', g2)
        // --- PEL: holds the fish, bows to offer it, then smiles
        const offer = sm(t, 0.7, 1.35) * (1 - sm(t, 1.85, 2.4))
        const hungry = sm(t, 0.3, 0.6) * (1 - sm(t, 1.0, 1.4)) + sm(t, 2.7, 2.9) * (1 - sm(t, 3.0, 3.2))
        const smile = sm(t, 3.0, 3.6)
        pst.action = 'stand'
        pst.emotion = { hunger: hungry * 0.9, joy: smile * 0.9 + 0.25 * offer, shock: 0 }
        pst.look = nHeadV(); pst.bill = 0.05 + 0.1 * smile
        pst.crouch = 0.3 * offer; pst.lean = 0.12 * offer
        pst.pouch = 0.0
        pst.wing = { L: { spread: 0.0, raise: 0 }, R: { spread: 0.18 * offer, raise: 0.1 * offer } }
        // belly growl: pouch twitch via hunger emotion + body fluff
        pst.fluff = 0.2 * Math.sin(t * 30) * (t > 2.7 && t < 3.6 ? 1 : 0) * 0
        pst.reach = undefined
        pst.actionMix = { stand: 1 }
        // neck bows toward her: use emotion channel 'hunger' (reach) plus manual reach via action blend 'push'? keep light:
        pel.update(dt, pst)
        // --- NANO: sits, waits with wide eyes, snaps, gulps
        const open = sm(t, 1.2, 1.4) * (1 - sm(t, 1.8, 2.0))
        ns.action = 'ride'; ns.ride = { seat, pedalL: anchorW(trike, 'pedalL', v3()), pedalR: anchorW(trike, 'pedalR', v3()), gripL: g1.clone(), gripR: g2.clone() }
        ns.emotion = { hunger: 0.7 * (1 - sm(t, 1.9, 2.1)), joy: sm(t, 2.1, 2.6) }
        ns.fluff = 0.5 + 0.3 * Math.sin(t * 7); ns.bill = open * 0.9; ns.pouch = sm(t, 1.95, 2.15) * (1 - sm(t, 2.4, 3.2)) * 0.8
        ns.pouchStretch = sm(t, 1.95, 2.15) * (1 - sm(t, 2.2, 2.6)) * 0.6
        ns.look = pHeadV()
        nano.update(dt, ns)
        // --- the fish travels bill -> bill, then down her throat
        pel.object.updateMatrixWorld(true); nano.object.updateMatrixWorld(true)
        pel.socket('billTip')?.getWorldPosition(pTip); nano.socket('billTip')?.getWorldPosition(nTip)
        const xfer = sm(t, 1.38, 1.75)
        fishP.copy(pTip).lerp(nTip, xfer)
        fishP.y += 0.05 * Math.sin(xfer * Math.PI)
        const alive = t < 1.95
        fish.visible = alive
        fish.position.copy(fishP)
        const dir = tmp.copy(nTip).sub(pTip).normalize()
        fish.rotation.set(0, Math.atan2(dir.x, dir.z), 0)
        glow.position.copy(fishP); glow.intensity = alive ? 0.8 : 0
        if (fish.userData?.uTime) fish.userData.uTime.value = t
      },
      camera(t, c) {
        // low three-quarter two-shot that slowly pushes toward his face for the smile
        const push = sm(t, 0, 4)
        pel.object.updateMatrixWorld(true); pel.socket('head')?.getWorldPosition(pHead)
        const mid = v3(0.0, 0.62, 0).lerp(pHead, 0.45 * sm(t, 2.4, 3.8))
        foc.copy(mid)
        const sx = lerp(0.2, 1.2, push), dist = lerp(4.6, 3.3, push) - 0.4 * sm(t, 2.6, 3.8)
        // the card sits mid-screen until ~2.8 s: keep the pair in the lower third, then rise to centre for the smile
        frameCam(c, kit, v3(lerp(3.4, 2.6, push), lerp(1.35, 1.1, push), -1.6), foc, lerp(30, 24, push), 0, lerp(-0.3, -0.05, sm(t, 2.6, 3.6)))
        kit.handheld(c, t, 1.0)
      },
      post() { return { exposure: 1, sat: 1.05, gain: [1.03, 1, 0.96] } },
      dispose() { pel.dispose?.(); nano.dispose?.(); trike.dispose?.(); bike.dispose?.() },
    }
    function pHeadV() { return pel.socket('head') ? pel.socket('head').getWorldPosition(pHead) && pHead.clone() : v3(0, 1, 0) }
    function nHeadV() { return nano.socket('head') ? nano.socket('head').getWorldPosition(nHead) && nHead.clone() : v3(0.4, 0.5, 0) }
    return api
  },
}

// ============================================================ B06 — observatory dusk, NANO asleep in his pouch
// Set: plateau, edge on +X (drop, cloud sea), domes at -Z, sun behind the lens. PEL sits on his bike near the edge facing the sea.
const B06_P = { x: 6.6, z: -2.0 }
export const B06 = {
  events: [
    { t: 0.0, type: 'wind', dur: 6, gain: 0.25 },
    { t: 1.2, type: 'chirp', n: 1, gain: 0.12 },
    { t: 2.8, type: 'heart', gain: 0.35 },
    { t: 3.4, type: 'heart', gain: 0.35 },
    { t: 3.9, type: 'sigh', dur: 1.0, gain: 0.4 },
    { t: 4.3, type: 'heart', gain: 0.3 },
    { t: 5.2, type: 'bell', gain: 0.18 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const { set } = buildWorld(k, shot, scene, { focus: [B06_P.x, 0.8, B06_P.z], shadowSize: 4, hemi: 0.3 }, '#4d4540')
    const rider = new Rider(k, scene, set, { seed: 6, start: { x: B06_P.x, z: B06_P.z, yaw: Math.PI / 2, speed: 0 } })
    rider.pel.setBandage?.({ wingL: true })
    const nano = mkPelican(k, 'chick', 7); scene.add(nano.object)
    nano.object.scale.setScalar(0.55)
    const stars = starField(260, 5); scene.add(stars)
    const motes = mkParticles(k, scene, set, 'dust', 120, 9); if (motes) motes.tint.set(1, 0.7, 0.5)
    const fx = fxObs(k, scene, set, rider, () => rider.pel.socket('head'))
    const foc = v3(), head = v3(), pch = v3(), ns = { action: 'sit', emotion: { tired: 1 }, blink: 1 }
    const pchLook = () => v3(pch.x + 0.15, pch.y - 0.08, pch.z + 0.1)
    const api = {
      scene,
      reset() { rider.reset(); nano.reset(); motes?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t); stars.material.opacity = sm(t, 0.5, 5.5) * 0.55
        const S = rider.sim.state
        rider.sim.step(dt, { brake: 1, pedal: 0 }); S.speed = 0; S.yaw = Math.PI / 2; S.lean = 0.12; S.crank = 0.9
        rider.poseBike(); rider.bike.set?.({ kickstand: 1, steer: -0.08, crank: 0.9 })
        const down = sm(t, 2.8, 3.7)
        rider.poseRider(dt, {
          emotion: { joy: 0.15 + 0.5 * down, tired: 0.3 * (1 - down) },
          bill: 0.5, look: lerpV(v3(S.x + 30, 6, S.z - 6), pchLook(), down),
          fluff: 0.45 + 0.25 * Math.sin(t * 1.3) + 0.2 * Math.sin(t * 4.1), crouch: 0.05 * (0.5 + 0.5 * Math.sin(t * 2.3)), lean: -0.05, pouch: 0.7 + 0.03 * Math.sin(t * 2.1), pouchStretch: 0.55, wing: { L: { spread: 0 }, R: { spread: 0 } },
          lids: 0.0,
        })
        ns.blink = 1; ns.emotion = { tired: 1 }; ns.action = 'sit'; ns.bill = 0.0
        // she rides in his open pouch: world-upright, facing the sea like him, following the pouch bottom
        rider.pel.object.updateMatrixWorld(true)
        rider.pel.socket('pouch')?.getWorldPosition(pch)
        nano.object.position.set(pch.x, pch.y + 0.02 + 0.006 * Math.sin(t * 2.3), pch.z + 0.13)
        nano.object.rotation.set(0.0, Math.PI / 2 - 0.75, 0)
        nano.object.scale.setScalar(0.62 * (1 + 0.02 * Math.sin(t * 2.3)))
        nano.update(dt, ns)
        if (motes && Math.round(t * 240) % 40 === 0) motes.emit(t, v3(S.x - 2, S.y + 0.2, S.z + 2), v3(0.3, 1, 0), 2, { area: 4, height: 2, life: 1.6, size: 0.1 })
        motes?.update(t); fx.update(t, dt)
      },
      camera(t, c) {
        const p = sm(t, 0, 6)
        const S = rider.sim.state
        rider.pel.object.updateMatrixWorld(true); rider.pel.socket('head')?.getWorldPosition(head); rider.pel.socket('pouch')?.getWorldPosition(pch)
        // slow push in from the lens side (looking -Z at the domes beyond him); settles on face + pouch
        foc.copy(head).lerp(pch, 0.45 * sm(t, 2.5, 4.5))
        const dist = lerp(5.8, 3.3, p)
        const cp2 = v3(S.x - lerp(1.4, 0.4, p), lerp(0.8, 1.0, p), S.z + dist)
        frameCam(c, kit, cp2, foc, lerp(34, 27, p), lerp(0.15, 0.05, p), lerp(-0.1, -0.05, p))
        kit.handheld(c, t, 0.7)
      },
      post(t) { return { exposure: 1.1, sat: 1.05, lift: [0.012, 0.005, 0.02] } },
      dispose() { rider.dispose(); nano.dispose?.(); motes?.dispose?.(); fx.dispose() },
    }
    return api
  },
}

// ============================================================ viaduct + night train (shared by B07 / B08)
// A steel viaduct parallel to the road, 11 m up, 6.5 m to the rider's right-hand side of the world (+X). The train runs the same way
// as the rider (-Z) at 15 m/s starting 70 m behind him; film time 0 = start of B07. It overtakes him at the white flare of B08.
const VIA_X = 6.5, VIA_Y = 11, TRAIN_V = 15, TRAIN_Z0 = 70
const trainZ = (tt) => TRAIN_Z0 - TRAIN_V * tt // z of the locomotive's front
const XCV = (z) => 4.2 * Math.sin(z * 0.03 + 0.5) + 1.8 * Math.sin(z * 0.081) - 4.2 * Math.sin(0.5)
function windowTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 64)
  for (let i = 0; i < 14; i++) { g.fillStyle = i % 5 === 3 ? '#ffd9a0' : '#ffc070'; g.fillRect(14 + i * 35.5, 14, 24, 26) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}
function buildViaduct(set) {
  const g = new THREE.Group()
  const steel = new THREE.MeshStandardMaterial({ color: 0x4b5258, metalness: 0.7, roughness: 0.5 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x25282b, metalness: 0.5, roughness: 0.6 })
  const Z0 = -160, Z1 = 160, len = Z1 - Z0
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = true; m.frustumCulled = false; g.add(m); return m }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.5, len), dark); deck.position.set(VIA_X, VIA_Y - 0.25, (Z0 + Z1) / 2); deck.castShadow = true; deck.receiveShadow = true; g.add(deck)
  for (const sx of [-1, 1]) { const gd = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.5, len), steel); gd.position.set(VIA_X + sx * 2.5, VIA_Y + 0.55, (Z0 + Z1) / 2); gd.castShadow = true; g.add(gd) }
  const m4 = new Matrix4(), q = new Quaternion(), P = v3(), Sc = v3(1, 1, 1)
  // lattice diagonals on both girders
  const nb = Math.floor(len / 2.4)
  const diag = mk(new THREE.BoxGeometry(0.1, 1.7, 0.1), steel, nb * 2 * 2)
  let n = 0
  for (let i = 0; i < nb; i++) for (const sx of [-1, 1]) for (const d of [-1, 1]) {
    q.setFromAxisAngle(v3(1, 0, 0), d * 0.62); P.set(VIA_X + sx * 2.5, VIA_Y + 0.55, Z0 + 1.2 + i * 2.4 + d * 0.5); m4.compose(P, q, Sc); diag.setMatrixAt(n++, m4)
  }
  // sleepers + rails
  const ns = Math.floor(len / 0.7)
  const sl = mk(new THREE.BoxGeometry(2.6, 0.12, 0.25), dark, ns)
  for (let i = 0; i < ns; i++) { P.set(VIA_X, VIA_Y + 0.06, Z0 + i * 0.7); q.identity(); m4.compose(P, q, Sc); sl.setMatrixAt(i, m4) }
  for (const sx of [-0.72, 0.72]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, len), steel); r.position.set(VIA_X + sx, VIA_Y + 0.2, (Z0 + Z1) / 2); g.add(r) }
  // piers every 20 m: two splayed lattice legs + rungs + X braces
  const piers = []
  for (let z = Z0 + 10; z <= Z1; z += 20) piers.push(z)
  const legG = new THREE.BoxGeometry(0.28, 1, 0.28), barG = new THREE.BoxGeometry(0.1, 1, 0.1)
  const legs = mk(legG, steel, piers.length * 4), bars = mk(barG, steel, piers.length * 24)
  let nl = 0, nbar = 0
  const place = (inst, idx, a, b, w = 1) => { // box (unit height on Y) from a to b
    const d = b.clone().sub(a), L = d.length(); q.setFromUnitVectors(v3(0, 1, 0), d.normalize()); P.copy(a).add(b).multiplyScalar(0.5); m4.compose(P, q, v3(1, L, 1)); inst.setMatrixAt(idx, m4)
  }
  for (const z of piers) {
    const gy = set.heightAt(VIA_X, z) - 0.6
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
      const top = v3(VIA_X + sx * 1.9, VIA_Y - 0.5, z + sz * 0.9), bot = v3(VIA_X + sx * 3.6, gy, z + sz * 2.0)
      place(legs, nl++, bot, top)
    }
    // rungs and X braces between the leg pairs at 4 heights
    for (let h = 0; h < 4; h++) {
      const f0 = h / 4, f1 = (h + 1) / 4
      const pt = (sx, sz, f) => v3(VIA_X + sx * lerp(3.6, 1.9, f), lerp(gy, VIA_Y - 0.5, f), z + sz * lerp(2.0, 0.9, f))
      place(bars, nbar++, pt(-1, -1, f1), pt(1, -1, f1)); place(bars, nbar++, pt(-1, 1, f1), pt(1, 1, f1))
      place(bars, nbar++, pt(-1, -1, f0), pt(1, -1, f1)); place(bars, nbar++, pt(1, -1, f0), pt(-1, -1, f1))
      place(bars, nbar++, pt(-1, 1, f0), pt(1, 1, f1)); place(bars, nbar++, pt(1, 1, f0), pt(-1, 1, f1))
    }
  }
  legs.count = nl; bars.count = nbar; legs.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true
  return g
}
function buildTrain() {
  const g = new THREE.Group() // origin at the locomotive's FRONT, body extends toward +Z (behind it); it travels -Z
  const black = new THREE.MeshStandardMaterial({ color: 0x15181a, metalness: 0.6, roughness: 0.45 })
  const red = new THREE.MeshStandardMaterial({ color: 0x7a1c14, metalness: 0.3, roughness: 0.5 })
  const brass = new THREE.MeshStandardMaterial({ color: 0xc89a3c, metalness: 0.8, roughness: 0.35 })
  const wtex = windowTex()
  const carMat = new THREE.MeshStandardMaterial({ color: 0x6a1812, metalness: 0.2, roughness: 0.55, emissive: 0xffffff, emissiveMap: wtex, emissiveIntensity: 1.6 })
  const box = (w, h, l, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m }
  const cyl = (r, l, mat, x, y, z, ax = 'z') => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 20), mat); if (ax === 'z') m.rotation.x = Math.PI / 2; m.position.set(x, y, z); m.castShadow = true; g.add(m); return m }
  const y0 = VIA_Y + 0.3
  cyl(1.15, 6.4, black, 0, y0 + 2.0, 3.6)                    // boiler
  cyl(1.2, 0.3, brass, 0, y0 + 2.0, 0.55)                     // smokebox ring
  const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.22, 1.5, 12), black); ch.position.set(0, y0 + 3.7, 0.9); ch.castShadow = true; g.add(ch)
  cyl(0.38, 0.9, brass, 0, y0 + 3.4, 4.0, 'y').scale.set(1, 1, 1)
  box(2.7, 3.4, 2.4, black, 0, y0 + 2.3, 7.9)                 // cab
  box(2.9, 0.25, 2.8, black, 0, y0 + 4.1, 7.9)
  box(2.2, 0.5, 8.4, black, 0, y0 + 0.5, 4.2)                  // frame
  for (const sx of [-1.15, 1.15]) for (let i = 0; i < 3; i++) { const w = cyl(0.85, 0.16, black, sx, y0 + 0.85, 2.1 + i * 2.2, 'z'); w.rotation.set(0, 0, Math.PI / 2); const rim = cyl(0.88, 0.1, red, sx * 1.02, y0 + 0.85, 2.1 + i * 2.2, 'z'); rim.rotation.set(0, 0, Math.PI / 2) }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c8 })); lamp.position.set(0, y0 + 2.15, -0.05); g.add(lamp)
  const light = new THREE.PointLight(0xffe2a8, 55, 70, 2); light.position.set(0, y0 + 2.2, -0.6); g.add(light)
  // tender + carriages
  box(2.5, 2.1, 5.2, black, 0, y0 + 1.6, 12.2)
  for (let i = 0; i < 4; i++) { const z = 17.6 + i * 15.6; box(2.7, 3.0, 14.6, carMat, 0, y0 + 2.1, z); box(2.8, 0.2, 14.8, black, 0, y0 + 3.7, z) }
  g.userData.chimney = v3(0, y0 + 4.5, 0.9)
  return { group: g, light, chimney: g.userData.chimney }
}
const lerpN = lerp

// ============================================================ B07 — viaduct: fast, NANO in the basket, train overtaking
function viaductScene(k, shot, scene, tt0, light) {
  const { set, lights } = buildWorld(k, shot, scene, { focus: [0, 0.6, -4], shadowSize: 7, sunDir: [-0.25, 0.5, 0.75], ...light }, '#40463a')
  const via = buildViaduct(set); scene.add(via)
  const train = buildTrain(); scene.add(train.group)
  const steam = mkParticles(k, scene, set, 'dust', 360, 13); if (steam) steam.tint.set(0.96, 0.96, 1)
  // the train's shadow: a soft ribbon draped over the ground along the road (sun is at +X,+Z so it falls toward -X,-Z, onto the road)
  const shTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d'); const im = g.createImageData(64, 256)
    for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) { const u = Math.abs(x / 63 * 2 - 1), v = Math.abs(y / 255 * 2 - 1); const a = Math.pow(1 - smooth(Math.min(1, u * 1.05)), 0.8) * (1 - smooth(clamp((v - 0.7) / 0.3))); im.data[(y * 64 + x) * 4 + 3] = Math.round(255 * 0.72 * a) }
    g.putImageData(im, 0, 0); return new THREE.CanvasTexture(c) })()
  const SHN = 26, SHLEN = 52, SHW = 3.6
  const shGeo = new THREE.PlaneGeometry(SHW, SHLEN, 1, SHN); shGeo.rotateX(-Math.PI / 2)
  const shadow = new THREE.Mesh(shGeo, new THREE.MeshBasicMaterial({ map: shTex, color: 0x05060a, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 }))
  shadow.renderOrder = 2; shadow.frustumCulled = false; scene.add(shadow)
  const shPos = shGeo.attributes.position
  const tw = v3()
  const upd = (t, dt) => {
    const tt = tt0 + t, zf = trainZ(tt)
    train.group.position.set(VIA_X, 0, zf); train.group.updateMatrixWorld(true)
    train.light.intensity = 55 * (0.7 + 0.3 * sm(tt, 0, 6))
    // ribbon centre-line follows the road; front edge of the shadow trails the loco's front by the sun offset (13 m)
    const zc = zf - 13 + SHLEN / 2
    for (let i = 0; i <= SHN; i++) { // plane rows run from +z (row 0) to -z after rotateX
      const zz = zc + SHLEN / 2 - (i / SHN) * SHLEN
      for (let j = 0; j < 2; j++) { const idx = i * 2 + j, xx = XCV(zz) + (j ? SHW / 2 : -SHW / 2); shPos.setXYZ(idx, xx, set.heightAt(xx, zz) + 0.07, zz) }
    }
    shPos.needsUpdate = true
    if (steam && Math.round(t * 240) % 10 === 0) {
      tw.copy(train.chimney).applyMatrix4(train.group.matrixWorld)
      steam.emit(tt, tw, v3(0.2, 1, 0.0), 3, { vel: v3(0, 0, -TRAIN_V * 0.9), life: 1.6, size: 2.6, speed: 0.6 })
    }
    steam?.update(tt)
  }
  return { set, via, train, steam, upd, shadow, lights }
}
function pelAtBasket(nano, rider, ns, t, dt, cheer, look) {
  const A = anchorsOf(rider.bike), pel = rider.pel
  nano.object.position.copy(A.basket); nano.object.position.y -= 0.17
  nano.object.quaternion.copy(pel.object.quaternion)
  const fl = Math.sin(t * 17) * cheer
  ns.action = 'stand'; ns.emotion = { joy: 1 }; ns.crouch = 0.45; ns.bill = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 11)) * cheer
  ns.wing = { L: { spread: 0.9 * cheer, raise: 0.5 * cheer, flap: fl * 0.8 }, R: { spread: 0.9 * cheer, raise: 0.5 * cheer, flap: -fl * 0.8 } }
  ns.look = look
  nano.update(dt, ns)
}
const sbPath = (L, z0) => (u) => -XCV(z0 - u) // lateral (left-positive) offset for heading -Z

export const B07 = {
  events: [
    { t: 0.0, type: 'train', dur: 9, gain: 0.8 },
    { t: 0.0, type: 'wind', dur: 5, gain: 0.5 },
    { t: 0.0, type: 'chain', gain: 0.5 },
    { t: 1.0, type: 'chirp', n: 4, gain: 0.4 },
    { t: 2.5, type: 'whoosh', dur: 1.0, gain: 0.5, pan: 0.2 },
    { t: 3.3, type: 'horn', dur: 1.6, gain: 0.5, pan: 0.5 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const V = viaductScene(k, shot, scene, 0, {})
    const { set } = V
    const L = layout(set), z0 = 4
    const rider = new Rider(k, scene, set, { seed: 8, basket: true, start: { x: XCV(z0), z: z0, yaw: Math.PI, speed: 6.5 }, maxSpeed: 10 })
    rider.pel.setBandage?.({ wingL: true }); rider.lights = V.lights
    const nano = mkPelican(k, 'chick', 7); scene.add(nano.object)
    const needles = mkParticles(k, scene, set, 'dust', 120, 14); if (needles) needles.tint.set(1, 0.9, 0.6)
    const fx = fxVia(k, scene, set, rider, L, 0)
    const R = { rider, L, O: v3(0, 0, z0), lat: (u) => (XCV(z0 - u)) / L.lx }
    const ns = { action: 'sit', emotion: {} }, look = v3(), cp = v3(), cs = v3()
    const api = {
      scene,
      reset() { rider.reset(); nano.reset(); V.steam?.reset(); needles?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t); V.upd(t, dt)
        const sp = lerp(6.4, 7.6, sm(t, 0, 4))
        rider.step(dt, { targetSpeed: sp, pedal: 1, steer: pursuitXZ(R, 3.5 + sp * 0.5), skill: 1 })
        const S = rider.sim.state
        // he glances back at the train as it closes
        const glance = sm(t, 1.4, 2.0) * (1 - sm(t, 3.4, 4.0))
        look.set(S.x + 4, S.y + 9, S.z + 28 - 6 * t)
        rider.poseRider(dt, { emotion: { joy: 0.9 }, bill: 0.35 + 0.1 * Math.sin(t * 8), fluff: 0.8, pouch: 0.1 + 0.1 * Math.sin(t * 16), look: glance > 0.02 ? lerpV(v3(S.x, S.y + 1.3, S.z - 6), look, glance) : undefined, lean: S.lean * 0.5 })
        pelAtBasket(nano, rider, ns, t, dt, sm(t, 0.8, 1.4) * 0.6, glance > 0.02 ? look.clone() : v3(S.x, S.y + 2, S.z - 5))
        if (needles && Math.round(t * 240) % 20 === 0) needles.emit(t, v3(S.x + L.fx * 6, 3.5, S.z + L.fz * 6), v3(-L.fx, -0.3, -L.fz), 2, { area: 3, life: 0.5, size: 0.07, speed: 2 })
        needles?.update(t); fx.update(t, dt)
      },
      camera(t, c) {
        const S = rider.sim.state
        // low in front of the grinning pair -> crane up and back (train + viaduct reveal, rider tiny below) -> drop low again for B08
        const a = sm(t, 0, 1.2), b = sm(t, 1.8, 2.7), d = sm(t, 3.2, 4.0)
        const bb = b * (1 - d)
        // low front pair -> pull out to the forest on his left and up, rider small and low, viaduct + train filling the frame -> drop low again
        const ahead = lerp(3.4, 4.0, a) * (1 - bb) + 22 * bb, side = 7.0 * bb
        cp.set(S.x + L.fx * ahead + L.lx * side, S.y + lerp(0.4, 0.75, a) * (1 - bb) + 11.5 * bb, S.z + L.fz * ahead + L.lz * side)
        cs.set(S.x, S.y + lerp(1.0, 1.2, bb), S.z)
        frameCam(c, kit, cp, cs, lerp(34, 50, bb), lerp(0.28, 0.35, bb), lerp(-0.12, -0.55, bb))
        kit.handheld(c, t, 1.4); kit.shake(c, t, 0.002 + 0.007 * sm(t, 1.5, 5), 13, 4)
      },
      post(t) { return { exposure: 1.02, sat: 1.08, gain: [1.02, 1.01, 1.0] } },
      dispose() { rider.dispose(); nano.dispose?.(); V.steam?.dispose?.(); needles?.dispose?.(); fx.dispose() },
    }
    return api
  },
}

// ============================================================ B08 — bell, cheer, race the train's shadow, white flare, cut to black
export const B08 = {
  events: [
    { t: 0.0, type: 'train', dur: 3.7, gain: 0.9 },
    { t: 0.0, type: 'wind', dur: 4, gain: 0.5 },
    { t: 0.85, type: 'bell', gain: 0.9 },
    { t: 1.1, type: 'bell', gain: 0.7 },
    { t: 1.15, type: 'chirp', n: 5, gain: 0.55 },
    { t: 2.1, type: 'horn', dur: 1.6, gain: 0.8, pan: 0.4 },
    { t: 3.55, type: 'riser', dur: 0.45, gain: 0.8 },
  ],
  build(k, shot) {
    const { kit } = k
    const scene = new THREE.Scene()
    const V = viaductScene(k, shot, scene, 5, {})
    const { set } = V
    const L = layout(set), z0 = -7 * 5 + 4 // where B07's rider ends up (approx.)
    const rider = new Rider(k, scene, set, { seed: 9, basket: true, start: { x: XCV(z0), z: z0, yaw: Math.PI, speed: 7.4 }, maxSpeed: 10 })
    rider.pel.setBandage?.({ wingL: true }); rider.lights = V.lights
    const nano = mkPelican(k, 'chick', 7); scene.add(nano.object)
    const dust = mkParticles(k, scene, set, 'dust', 200, 15); if (dust) dust.tint.set(0.9, 0.85, 0.7)
    const fx = fxVia(k, scene, set, rider, L, 5)
    const R = { rider, L, O: v3(0, 0, z0), lat: (u) => (XCV(z0 - u)) / L.lx }
    const ns = { action: 'sit', emotion: {} }, cp = v3(), cs = v3(), look = v3()
    const api = {
      scene,
      reset() { rider.reset(); nano.reset(); V.steam?.reset(); dust?.reset(); fx.reset() },
      update(t, dt) {
        set.update(t); V.upd(t, dt)
        const sp = lerp(7.4, 8.4, sm(t, 0, 3))
        rider.step(dt, { targetSpeed: sp, pedal: 1, steer: pursuitXZ(R, 3.8 + sp * 0.5), skill: 1 })
        const S = rider.sim.state
        const ring = (t > 0.8 && t < 1.2) ? Math.abs(Math.sin((t - 0.8) / 0.4 * Math.PI * 4)) : 0
        const A = anchorsOf(rider.bike)
        const gl = A.gripL.clone(); gl.y += 0.03 * ring // his thumb flicks the bell
        look.set(S.x, S.y + 1.0, S.z + 4)
        rider.poseRider(dt, { emotion: { joy: 1 }, bill: 0.5 + 0.1 * Math.sin(t * 9), fluff: 0.9, pouch: 0.15 + 0.15 * Math.sin(t * 17), lean: S.lean * 0.5 - 0.05, gripL: gl })
        pelAtBasket(nano, rider, ns, t, dt, sm(t, 0.9, 1.2), v3(S.x + 3, S.y + 6, S.z + 20))
        if (dust && Math.round(t * 240) % 20 === 0) dust.emit(t, v3(S.x - L.fx * 0.4, S.y + 0.04, S.z - L.fz * 0.4), v3(L.lx * 0.5, 0.5, L.lz * 0.5), 2, { area: 0.3, life: 0.6, size: 0.3 })
        dust?.update(t); fx.update(t, dt)
      },
      camera(t, c) {
        const S = rider.sim.state
        // low hero shot ahead of the bike, pushing in; train and viaduct looming at the left, headlight blooming at the end
        const a = sm(t, 0, 4)
        const ahead = lerp(3.2, 2.6, a), side = lerp(1.9, 1.5, a)
        cp.set(S.x + L.fx * ahead + L.lx * side, S.y + lerp(0.3, 0.42, a), S.z + L.fz * ahead + L.lz * side)
        cs.set(S.x, S.y + lerp(1.0, 1.3, a), S.z)
        frameCam(c, kit, cp, cs, lerp(36, 28, a), lerp(-0.1, -0.05, a), lerp(-0.2, -0.25, a))
        kit.handheld(c, t, 1.2); kit.shake(c, t, 0.006 + 0.006 * sm(t, 2.5, 3.8), 15, 6)
      },
      post(t) {
        const fl = sm(t, 3.55, 3.97)
        return { exposure: 1.02 + 3.0 * fl * fl, flash: 0.95 * fl, sat: 1.08, gain: [1.03, 1.0, 0.97], fade: t >= 3.96 ? 1 : 0 }
      },
      dispose() { rider.dispose(); nano.dispose?.(); V.steam?.dispose?.(); dust?.dispose?.(); fx.dispose() },
    }
    return api
  },
}

B02.skyA = [-0.03, 0.08]; B04.skyA = [-0.03, 0.08]; B05.skyA = [-0.03, 0.08]; B07.skyA = [0.0, 0.1]; B08.skyA = [0.0, 0.1]
// ---- sky dome follows the camera (applied to every shot of this lane)
for (const shot of [B01, B02, B03, B04, B05, B06, B07, B08]) {
  const build = shot.build
  shot.build = (k, sh) => {
    const inst = build(k, sh)
    const sky = inst.scene && inst.scene.children.find((c) => c.userData && c.userData.follow)
    if (sky && shot.skyA) { sky.material.uniforms.a0.value = shot.skyA[0]; sky.material.uniforms.a1.value = shot.skyA[1] }
    if (sky) { const cam = inst.camera; inst.camera = (t, c) => { cam(t, c); sky.userData.follow(c, t) } }
    return inst
  }
}
