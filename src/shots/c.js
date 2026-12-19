// LANE C — OVERFIT: greed, cheating, suffering. Shots C01..C09 (nightfall rooftop, basilica archive, crossing snow).
// Everything here is deterministic: sims are pure functions of the shot-local time (particles are pre-emitted at build
// with future birth times and evaluated with ps.update(storyTime) at render time).
import * as THREE from 'three'
import { MONO } from '../core/overlay.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { PROMPT } from '../timeline.js'

const TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const lerp = (a, b, t) => a + (b - a) * t
const sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const rg = (t, a, b) => clamp((t - a) / (b - a))
const eo = (x) => 1 - Math.pow(1 - clamp(x), 3)
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const nz1 = (t, s = 0) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(hash(i + s * 57.3), hash(i + 1 + s * 57.3), u) * 2 - 1 }

// ------------------------------------------------------------------------------------------------ camera tracks
// Hermite spline through keys [t, a, b, c ...] (C1 in time).
class Track {
  constructor(keys) { this.k = keys; this.n = keys[0].length }
  at(t, out = []) {
    const K = this.k, n = K.length, d = this.n
    if (t <= K[0][0]) { for (let c = 1; c < d; c++) out[c - 1] = K[0][c]; return out }
    if (t >= K[n - 1][0]) { for (let c = 1; c < d; c++) out[c - 1] = K[n - 1][c]; return out }
    let i = 0; while (i < n - 2 && t > K[i + 1][0]) i++
    const a = K[i], b = K[i + 1], pa = K[Math.max(0, i - 1)], pb = K[Math.min(n - 1, i + 2)]
    const h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2
    for (let c = 1; c < d; c++) {
      const m0 = (b[c] - pa[c]) / Math.max(1e-6, b[0] - pa[0]) * h, m1 = (pb[c] - a[c]) / Math.max(1e-6, pb[0] - a[0]) * h
      out[c - 1] = h00 * a[c] + h10 * m0 + h01 * b[c] + h11 * m1
    }
    return out
  }
}
const _p = [], _l = [], _f = []
function shootTrack(k, cam, t, pos, look, fov, hh = 1, shk = 0, seed = 2, flip = false) {
  pos.at(t, _p); look.at(t, _l); fov.at(t, _f)
  if (flip) { _p[0] = -_p[0]; _p[2] = -_p[2]; _l[0] = -_l[0]; _l[2] = -_l[2] }
  k.kit.aim(cam, _p, _l, _f[0])
  k.kit.handheld(cam, t, hh, seed)
  if (shk > 0) k.kit.shake(cam, t, shk, 11, seed + 5)
}

// Story clock: piecewise time remap (slow motion). rate(t) -> integral table at 1/240.
function makeClock(dur, rate) {
  const N = Math.ceil(dur * 240) + 2, tb = new Float64Array(N + 1)
  for (let i = 0; i < N; i++) tb[i + 1] = tb[i] + rate(i / 240) / 240
  return (t) => { const x = clamp(t * 240, 0, N), i = Math.floor(x), f = x - i; return tb[i] * (1 - f) + tb[Math.min(N, i + 1)] * f }
}

// ------------------------------------------------------------------------------------------------ textures / small meshes
let _soft = null
function softTex() {
  if (_soft) return _soft
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  _soft = new THREE.CanvasTexture(c); _soft.colorSpace = THREE.SRGBColorSpace
  return _soft
}
function glowSprite(r, g, b, size = 1) {
  const m = new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(r, g, b), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false })
  const s = new THREE.Sprite(m); s.scale.setScalar(size); s.renderOrder = 20
  return s
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}

// Flip: nightfall/basilica/crossing backdrops only render for cameras looking toward +Z, so flipped shots are authored in a
// local frame and the whole cast lives in a group rotated by PI about Y (camera and look targets are converted).
let FLIPNOW = false
const useFlip = (b) => { FLIPNOW = b }
const FL = (v) => v.set(-v.x, v.y, -v.z)
const _Wp = [V(), V(), V(), V()]; let _wi = 0
const WF = (v) => _Wp[_wi++ & 3].set(-v.x, v.y, -v.z)
function WL(k, scene, world, o) { if (FLIPNOW && o.focus) o = { ...o, focus: [-o.focus[0], o.focus[1], -o.focus[2]] }; return k.kit.worldLights(k.stage, scene, world, o) }
// ------------------------------------------------------------------------------------------------ adapters (rigs may be missing)
function standInPelican(variant) {
  const g = new THREE.Group()
  const over = variant === 'overfit', chick = variant === 'chick'
  const mat = new THREE.MeshStandardMaterial({ color: over ? 0x15151b : 0xf3efea, metalness: over ? 1 : 0, roughness: over ? 0.2 : 0.7 })
  const bill = new THREE.MeshStandardMaterial({ color: over ? 0x222228 : 0xf0a070, metalness: over ? 1 : 0, roughness: 0.4 })
  const sc = chick ? 0.45 : over ? 1.08 : 1
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), mat); body.scale.set(0.8, 0.7, 1.25); body.position.set(0, 0.55, 0)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.55, 10), mat); neck.position.set(0, 0.95, 0.3); neck.rotation.x = 0.3
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), mat); head.position.set(0, 1.22, 0.4)
  const bl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.5), bill); bl.position.set(0, 1.18, 0.7)
  for (const m of [body, neck, head, bl]) { m.castShadow = true; g.add(m) }
  g.scale.setScalar(sc)
  const sock = {}
  const mk = (n, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); sock[n] = o }
  mk('pouch', 0, 1.1, 0.6); mk('billTip', 0, 1.18, 0.95); mk('head', 0, 1.22, 0.4); mk('back', 0, 0.8, -0.2); mk('chest', 0, 0.7, 0.3)
  mk('wingTipL', 0.5, 0.6, -0.2); mk('wingTipR', -0.5, 0.6, -0.2)
  return { object: g, update() { g.updateMatrixWorld(true) }, reset() {}, socket: (n) => sock[n], setBandage() {}, setGlitch() {}, setPouchGlow() {}, dispose() { g.removeFromParent() }, standIn: true }
}
function makePelican(k, variant, seed = 1) {
  let p = null
  try { if (k.pelican?.createPelican) p = k.pelican.createPelican({ variant, seed }) } catch (e) { console.warn('[C] pelican', e) }
  if (!p) p = standInPelican(variant)
  if (FLIPNOW) { const u = p.update; p.update = (dt, st) => (st && st.look ? u.call(p, dt, { ...st, look: WF(st.look) }) : u.call(p, dt, st)) }
  return p
}
function standInBike(kind) {
  const root = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: kind === 'gold' ? 0xd9a520 : kind === 'trike' ? 0xffd45e : 0x4a90e2, metalness: kind === 'gold' ? 1 : 0.2, roughness: 0.3 })
  const wheels = []
  for (const z of [-0.425, 0.425]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.02, 8, 36), mat); w.rotation.y = Math.PI / 2; w.position.set(0, 0.25, z); w.castShadow = true; root.add(w); wheels.push(w) }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 8), mat); bar.rotation.x = 1.2; bar.position.set(0, 0.55, 0); bar.castShadow = true; root.add(bar)
  const bar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.55, 8), mat); bar2.position.set(0, 0.7, 0.33); root.add(bar2)
  return { root, wheels, standIn: true, dispose() { root.removeFromParent() } }
}
function makeBike(k, kind, opts = {}) {
  let b = null
  try { if (k.bike?.createBike) b = k.bike.createBike({ kind, seed: opts.seed || 3, basket: !!opts.basket }) } catch (e) { console.warn('[C] bike', e) }
  if (!b) b = standInBike(kind)
  b.root = b.root || b.object
  b._stamp = 0
  return b
}
const FB = { // fallback anchors in bike-local space (kid/gold 700c-ish frame: R .25, WB .85)
  seat: V(0, 0.98, -0.29), pedalL: V(0.115, 0.27, 0.035), pedalR: V(-0.115, 0.27, -0.225), gripL: V(0.241, 0.85, 0.17), gripR: V(-0.241, 0.85, 0.17), basket: V(0, 0.66, 0.43),
}
function anchorW(b, name, out) {
  if (typeof b.anchors === 'function') { const A = b._A || (b._A = {}); if (b._Astamp !== b._stamp || !A[name]) { b.anchors(A); b._Astamp = b._stamp } if (A[name]) return out.copy(A[name]) }
  b.root.updateWorldMatrix(true, false)
  return out.copy(FB[name] || FB.seat).applyMatrix4(b.root.matrixWorld)
}
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _o = V()
// s: x,y,z (origin or rear contact when s.pivot), yaw, pitch (nose up +), roll (lean right +), wheel (rad), crank (rad), steer (rad)
function poseBike(b, s) {
  const root = b.root
  _e.set(-(s.pitch || 0), s.yaw || 0, s.roll || 0, 'YXZ'); _q.setFromEuler(_e)
  if (s.pivot) { _o.set(0, 0, 0.425).applyQuaternion(_q); root.position.set(s.x + _o.x, s.y + _o.y, s.z + _o.z) } else root.position.set(s.x, s.y, s.z)
  root.quaternion.copy(_q)
  applyBikeState(b, s)
  root.updateMatrixWorld(true)
}
function applyBikeState(b, s) {
  b._stamp = (b._stamp || 0) + 1
  try {
    if (typeof b.set === 'function') b.set({ steer: s.steer || 0, crank: s.crank || 0, wheelF: s.wheel || 0, wheelR: s.wheel || 0 })
  } catch (e) { console.warn('[C] bike.set', e) }
}
const _rs = { seat: V(), pedalL: V(), pedalR: V(), gripL: V(), gripR: V() }
function rideFrom(b, noHands) {
  for (const n of ['seat', 'pedalL', 'pedalR', 'gripL', 'gripR']) anchorW(b, n, _rs[n])
  return noHands ? { seat: _rs.seat, pedalL: _rs.pedalL, pedalR: _rs.pedalR } : _rs
}
// pelican object follows the bike transform so ride anchors stay local
function mountPel(pel, b) { pel.object.position.copy(b.root.position); pel.object.quaternion.copy(b.root.quaternion); pel.object.updateMatrixWorld(true) }

// ------------------------------------------------------------------------------------------------ scene scaffolding
function plainSet(THREE_, scene) {
  const root = new THREE.Group(); scene.add(root)
  const m = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.95 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; root.add(m)
  return { root, heightAt: () => 0, update() {}, dispose() { root.removeFromParent() } }
}
function getSet(k, world, scene) {
  let set = null
  try { set = k.sets?.buildSet(world, scene, {}) } catch (e) { console.warn('[C] set', world, e) }
  if (!set) set = plainSet(THREE, scene)
  set.stub = !(set.root && set.root.children.length)
  return set
}
// particles pre-emitted at build with future birth times
function makePS(k, scene, set, preset, max, seed, tint) {
  const ps = k.particles.createParticles(preset, { max, seed })
  ps.ground = (x, z) => ({ y: set.heightAt(x, z) })
  if (tint) ps.tint.setRGB(...tint)
  scene.add(ps.object)
  return ps
}

// ------------------------------------------------------------------------------------------------ fallback worlds (until the real sets land)
function snowGround(scene, heightAt) {
  const g = new THREE.PlaneGeometry(90, 90, 160, 160); g.rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)))
  g.computeVertexNormals()
  const bump = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#808080'; c.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { c.fillStyle = `rgba(${hash(i) > 0.5 ? 255 : 0},${hash(i) > 0.5 ? 255 : 0},${hash(i) > 0.5 ? 255 : 0},0.08)`; c.fillRect(hash(i * 3 + 1) * w, hash(i * 7 + 2) * h, 2, 2) } }, false)
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.repeat.set(30, 30)
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcfd9ea, roughness: 0.85, bumpMap: bump, bumpScale: 1.5 })); m.receiveShadow = true; scene.add(m)
  return m
}
const snowH = (x, z) => 0.12 * Math.sin(x * 0.35 + 1.1) * Math.cos(z * 0.3) + 0.07 * Math.sin(x * 0.9 + z * 0.7) - 0.06 * Math.exp(-((x * x) / 1.2 + ((z - 0.2) * (z - 0.2)) / 1.0))
function basilicaDressing(scene) {
  const root = new THREE.Group(); scene.add(root)
  const stone = new THREE.MeshStandardMaterial({ color: 0x3a2f26, roughness: 0.9 })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 80), new THREE.MeshStandardMaterial({ color: 0x2a221b, roughness: 0.55, metalness: 0.2 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor)
  const bookCols = [0x6b2a22, 0x2c3e5a, 0x3d5a2c, 0x7a5a24, 0x4a2c52, 0x8a7a5a, 0x2a2a2e]
  for (const side of [-1, 1]) {
    const x = side * 3.4
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 15, 40), stone); frame.position.set(x + side * 0.55, 7.5, -4); frame.castShadow = true; frame.receiveShadow = true; root.add(frame)
    const ROWS = 12, PERROW = 150, n = ROWS * PERROW, geo = new THREE.BoxGeometry(0.34, 0.5, 0.12)
    const books = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), n)
    const m4 = new THREE.Matrix4(), col = new THREE.Color()
    for (let row = 0; row < ROWS; row++) {
      let zc = -24
      for (let c = 0; c < PERROW; c++) {
        const i = row * PERROW + c, w = 0.12 + 0.2 * hash(i * 3 + 7 + side), h = 0.34 + 0.4 * hash(i + side * 99)
        zc += w * 0.5
        m4.compose(V(x, 0.12 + row * 1.15 + 0.04 + h * 0.5, zc), new THREE.Quaternion(), V(1.0, h / 0.5, w / 0.12)); zc += w * 0.5 + 0.01
        books.setMatrixAt(i, m4); col.setHex(bookCols[Math.floor(hash(i * 11 + side) * bookCols.length)]).multiplyScalar(0.45 + 0.55 * hash(i)); books.setColorAt(i, col)
      }
    }
    books.castShadow = true; root.add(books)
    for (let r = 0; r < 13; r++) { const sh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 40), stone); sh.position.set(x, 0.1 + r * 1.15, -4); root.add(sh) }
  }
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 18, 14), stone); c.position.set(s * 9, 9, -16 + i * 7); c.castShadow = true; root.add(c) }
  return root
}

// ------------------------------------------------------------------------------------------------ the leaked answer
function drawAnswer(g, w, h) {
  g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, w, h)
  g.lineCap = 'round'; g.lineJoin = 'round'
  const gold = (a = 1) => `rgba(255,214,120,${a})`
  // frame + ticks
  g.strokeStyle = gold(0.9); g.lineWidth = 3; g.strokeRect(14, 14, w - 28, h - 28)
  g.lineWidth = 1; g.strokeStyle = gold(0.35)
  for (let x = 40; x < w; x += 36) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x, 24); g.moveTo(x, h - 14); g.lineTo(x, h - 24); g.stroke() }
  for (let y = 60; y < h; y += 36) { g.beginPath(); g.moveTo(14, y); g.lineTo(24, y); g.moveTo(w - 14, y); g.lineTo(w - 24, y); g.stroke() }
  g.fillStyle = gold(0.9); g.font = '19px monospace'
  g.fillText('<svg viewBox="0 0 512 512">', 36, 52); g.fillText('answer_final_v9_REAL.svg', 36, h - 34)
  g.strokeStyle = gold(1); g.lineWidth = 4
  const circ = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke() }
  // wheels + spokes
  for (const cx of [150, 370]) { circ(cx, 470, 88); g.lineWidth = 1.6; circ(cx, 470, 80); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; g.beginPath(); g.moveTo(cx, 470); g.lineTo(cx + Math.cos(a) * 80, 470 + Math.sin(a) * 80); g.stroke() } g.lineWidth = 4 }
  // frame
  const poly = (pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); g.stroke() }
  poly([[150, 470], [215, 372], [330, 372], [370, 470]]); poly([[150, 470], [262, 470], [215, 372]]); poly([[262, 470], [330, 372]]); poly([[330, 372], [352, 340], [392, 340]]); poly([[352, 340], [370, 470]])
  circ(262, 470, 16)
  // pelican: body, neck, head, bill, wing, tail, leg
  g.lineWidth = 4.5
  g.beginPath(); g.ellipse(255, 300, 78, 52, -0.18, 0, TAU); g.stroke()
  g.beginPath(); g.moveTo(312, 268); g.bezierCurveTo(352, 236, 330, 170, 366, 150); g.bezierCurveTo(374, 144, 392, 144, 396, 156); g.stroke()
  g.beginPath(); g.arc(386, 160, 17, 0, TAU); g.stroke(); circ(392, 156, 4)
  poly([[396, 164], [498, 186], [404, 200], [394, 178]]); g.beginPath(); g.moveTo(404, 200); g.quadraticCurveTo(446, 232, 480, 192); g.stroke()
  g.beginPath(); g.moveTo(220, 270); g.quadraticCurveTo(250, 230, 306, 276); g.quadraticCurveTo(262, 330, 220, 270); g.stroke()
  poly([[182, 318], [128, 336], [172, 350]]); poly([[250, 350], [262, 440], [262, 470]])
  // construction marks
  g.lineWidth = 1; g.strokeStyle = gold(0.55); g.setLineDash([6, 7])
  g.strokeRect(120, 130, 380, 405); g.beginPath(); g.moveTo(256, 130); g.lineTo(256, 535); g.moveTo(120, 330); g.lineTo(500, 330); g.stroke(); g.setLineDash([])
  g.fillStyle = gold(0.7); g.font = '14px monospace'
  g.fillText('M312,268 C352,236 330,170 366,150', 30, 90); g.fillText('wheel r=88  chain  pedals  OK', 30, 108); g.fillText('pass@1 = 1.000', 30, 126)
}
function makeAnswerSheet() {
  const grp = new THREE.Group()
  const W = 0.62, H = 0.88
  const g = new THREE.PlaneGeometry(W, H); g.translate(0, -H / 2, 0)
  const parch = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x241a0a, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x3a2506, emissiveIntensity: 0.9, transparent: true, opacity: 0.88 }))
  const lines = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: canvasTex(512, 724, drawAnswer), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: new THREE.Color(2.6, 1.9, 0.7), side: THREE.DoubleSide }))
  lines.position.z = 0.002
  grp.add(parch, lines)
  grp.userData = { parch, lines, H, W }
  return grp
}
function makeRod() {
  const grp = new THREE.Group()
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 14), new THREE.MeshStandardMaterial({ color: 0xe9d9a8, roughness: 0.7, emissive: 0xffa010, emissiveIntensity: 0.9 }))
  rod.rotation.z = Math.PI / 2; grp.add(rod)
  for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 14), new THREE.MeshStandardMaterial({ color: 0xffc233, metalness: 1, roughness: 0.25, emissive: 0xff9a10, emissiveIntensity: 1.2 })); cap.rotation.z = Math.PI / 2; cap.position.x = s * 0.255; grp.add(cap) }
  const glow = glowSprite(2.4, 1.5, 0.35, 0.8); grp.add(glow)
  grp.userData.glow = glow
  return grp
}

// ------------------------------------------------------------------------------------------------ fish mountain
function makePile(k, scene, cx, cz, count = 700, R0 = 3.1, H0 = 1.85) {
  const hAt = (x, z) => { const r = Math.hypot(x - cx, z - cz) / R0; return r >= 1 ? 0 : H0 * Math.pow(1 - r * r, 1.15) + 0.06 * Math.sin(x * 5 + z * 4) * (1 - r) }
  const mesh = k.particles.createFishInstances(count, 0.34)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = V(), pos = V()
  const flopA = mesh.userData.flop, phA = mesh.userData.phase
  for (let i = 0; i < count; i++) {
    const a = hash(i * 3.1) * TAU, rr = R0 * 0.97 * Math.pow(hash(i * 7.7 + 1), 0.62)
    const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, y = hAt(x, z) + 0.05 + 0.1 * hash(i * 2.3)
    const dx = hAt(x + 0.1, z) - hAt(x - 0.1, z), dz = hAt(x, z + 0.1) - hAt(x, z - 0.1)
    const yaw = hash(i * 5.3) * TAU
    e.set(Math.atan2(-(dx * Math.sin(yaw) + dz * Math.cos(yaw)), 5) * 1.5 + (hash(i * 9) - 0.5) * 0.5, yaw, Math.PI / 2 * (hash(i * 4.4) > 0.5 ? 1 : -1) + (hash(i * 8.8) - 0.5) * 0.8, 'YXZ')
    q.setFromEuler(e); sc.setScalar(0.8 + 0.3 * hash(i * 6.1)); pos.set(x, y, z)
    m4.compose(pos, q, sc); mesh.setMatrixAt(i, m4)
    flopA.array[i] = hash(i * 13.3) > 0.78 ? 0.9 : 0.12; phA.array[i] = hash(i * 17) * TAU
  }
  mesh.instanceMatrix.needsUpdate = true; flopA.needsUpdate = true; phA.needsUpdate = true
  scene.add(mesh)
  mesh.material.emissiveIntensity = 0.32
  const dg = new THREE.CircleGeometry(R0 * 0.99, 48, 0, TAU), dp = dg.attributes.position
  for (let i = 0; i < dp.count; i++) { const px = dp.getX(i), py = dp.getY(i); dp.setXYZ(i, px, hAt(cx + px, cz - py) - 0.08, -py) }
  dg.computeVertexNormals()
  const dome = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: 0x6a4210, emissive: 0x8a4806, emissiveIntensity: 0.55, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide })); dome.position.set(cx, 0, cz); dome.receiveShadow = true; scene.add(dome)
  const l1 = new THREE.PointLight(0xffb030, 48, 14, 2); l1.position.set(cx, H0 + 1.6, cz); scene.add(l1)
  const l2 = new THREE.PointLight(0xff9a20, 18, 9, 2); l2.position.set(cx - 1.2, 0.6, cz + 2.6); scene.add(l2)
  const halo = glowSprite(0.7, 0.38, 0.07, 3.6); halo.position.set(cx, H0 * 0.9, cz - 0.5); scene.add(halo)
  return { mesh, heightAt: hAt, cx, cz, H0, R0, lights: [l1, l2], halo, update(t) { mesh.userData.uTime.value = t; const f = 0.92 + 0.08 * Math.sin(t * 9) * Math.sin(t * 3.1); l1.intensity = 48 * f }, dispose() { mesh.userData.dispose?.(); mesh.removeFromParent() } }
}

// ------------------------------------------------------------------------------------------------ OVERFIT pelican helper state
const _look = V(), _tmp = V(), _tmp2 = V()
function disposeAll(list) { for (const d of list) { try { d?.dispose?.() } catch (e) { /* noop */ } } }
// ------------------------------------------------------------------------------------------------ v2: deterministic debris + chrome mirror
// Bodies: { p, v, w, r:[x,y,z], t0, size, rad }. groundH(x,z) -> height (or -Infinity = free fall). Precomputed at 120 Hz.
function simBodies(bodies, T, groundH, o = {}) {
  const DT = 1 / 120, N = Math.ceil(T / DT) + 2, e = o.rest ?? 0.35, mu = o.fric ?? 2.5, slide = o.slide ?? 0
  const out = [], q = new THREE.Quaternion(), dq = new THREE.Quaternion(), ax = V(), p = V(), v = V(), w = V()
  for (const b of bodies) {
    const arr = new Float32Array(N * 8)
    p.copy(b.p); v.copy(b.v); w.copy(b.w); q.setFromEuler(_e.set(b.r[0], b.r[1], b.r[2]))
    for (let i = 0; i < N; i++) {
      const t = i * DT
      if (t >= b.t0) {
        v.y -= 9.81 * DT; p.addScaledVector(v, DT)
        const h = groundH(p.x, p.z) + b.rad
        if (p.y < h) {
          p.y = h
          if (v.y < -0.7) { v.y = -v.y * e; v.x *= 0.82; v.z *= 0.82; w.multiplyScalar(0.7) } else {
            v.y = 0
            if (slide) { const gx = (groundH(p.x + 0.1, p.z) - groundH(p.x - 0.1, p.z)) / 0.2, gz = (groundH(p.x, p.z + 0.1) - groundH(p.x, p.z - 0.1)) / 0.2; v.x -= 9.81 * gx * slide * DT; v.z -= 9.81 * gz * slide * DT }
            const f = Math.exp(-mu * DT); v.x *= f; v.z *= f; w.multiplyScalar(Math.exp(-6 * DT))
          }
        }
        const wl = w.length()
        if (wl > 0.02) { ax.copy(w).multiplyScalar(1 / wl); dq.setFromAxisAngle(ax, wl * DT); q.premultiply(dq) }
      }
      const k = i * 8
      arr[k] = p.x; arr[k + 1] = p.y; arr[k + 2] = p.z; arr[k + 3] = q.x; arr[k + 4] = q.y; arr[k + 5] = q.z; arr[k + 6] = q.w; arr[k + 7] = t >= b.t0 ? 1 : 0
    }
    out.push(arr)
  }
  return { out, N, bodies }
}
function burstBodies(n, seed, origin, o) {
  const bodies = []
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i * 3.17) * TAU, s = lerp(o.speed[0], o.speed[1], hash(seed + i * 7.77)), up = lerp(o.up[0], o.up[1], hash(seed + i * 5.3))
    const dv = o.dir || V(0, 0, 0)
    const v = V(Math.cos(a) * s * (o.flat ?? 0.8) + dv.x * s * (o.dirK ?? 0), up * s, Math.sin(a) * s * (o.flat ?? 0.8) + dv.z * s * (o.dirK ?? 0))
    const sz = lerp(o.size[0], o.size[1], hash(seed + i * 9.1))
    bodies.push({
      p: origin.clone().add(V((hash(seed + i * 2.2) - 0.5) * (o.area ?? 0.3), (o.lift ?? 0.05), (hash(seed + i * 4.4) - 0.5) * (o.area ?? 0.3))), v,
      w: V((hash(seed + i * 1.3) - 0.5) * 30, (hash(seed + i * 1.9) - 0.5) * 30, (hash(seed + i * 2.7) - 0.5) * 30),
      r: [hash(seed + i) * 6, hash(seed + i * 2) * 6, hash(seed + i * 3) * 6], t0: o.t0 + hash(seed + i * 6.1) * (o.stagger ?? 0.05), size: sz, rad: sz * 0.45,
    })
  }
  return bodies
}
function bodiesMesh(geo, mat, sim, scene, shadow = true, existing = null) {
  const mesh = existing || new THREE.InstancedMesh(geo, mat, sim.bodies.length); mesh.frustumCulled = false; mesh.castShadow = shadow
  if (!existing) scene.add(mesh)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pp = V(), sc = V()
  return {
    mesh,
    set(t) {
      const f = clamp(t * 120, 0, sim.N - 1.01), i = Math.floor(f), u = f - i
      for (let b = 0; b < sim.bodies.length; b++) {
        const a = sim.out[b], k = i * 8, k2 = k + 8
        pp.set(lerp(a[k], a[k2], u), lerp(a[k + 1], a[k2 + 1], u), lerp(a[k + 2], a[k2 + 2], u)); q.set(a[k + 3], a[k + 4], a[k + 5], a[k + 6])
        const live = a[k + 7] > 0 && pp.y > -400
        m4.compose(pp, q, sc.setScalar(live ? sim.bodies[b].size : 1e-5)); mesh.setMatrixAt(b, m4)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() { mesh.removeFromParent(); mesh.dispose?.() },
  }
}
const chunkGeo = () => { const g = new THREE.BoxGeometry(1, 0.62, 0.8); return g }
let _cmat = null
const chunkMat = (c = 0x6b6d72) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0.05 })
// Live cube-map of the scene on OVERFIT's chrome (PEL, the glowing fish and the sheet show up in his bill, chest and eyes).
function chromeMirror(k, scene, over, res = 128) {
  const rt = new THREE.WebGLCubeRenderTarget(res, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const cc = new THREE.CubeCamera(0.05, 90, rt)
  const mats = new Set()
  over.object.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m && m.metalness >= 0.9) mats.add(m) }) })
  mats.forEach((m) => { m.envMap = rt.texture; m.envMapIntensity = 1.5; m.needsUpdate = true })
  const head = V()
  return {
    update() {
      try {
        const s = over.socket && over.socket('chest'); if (s) s.getWorldPosition(head); else over.object.getWorldPosition(head)
        head.y += 0.2
        const vis = over.object.visible, bg = scene.background
        over.object.visible = false; scene.background = scene.environment || null
        cc.position.copy(head); cc.update(k.stage.renderer, scene)
        scene.background = bg; over.object.visible = vis
      } catch (e) { /* renderer not ready */ }
    },
    dispose() { rt.dispose() },
  }
}

function chromeRig(scene, key = [-3, 4, 5], rim = [4, 3, -5], ki = 2.2, ri = 3.4) {
  const a = new THREE.DirectionalLight(0xffb86a, ki); a.position.set(...key); scene.add(a)
  const b = new THREE.DirectionalLight(0x86a6ff, ri); b.position.set(...rim); scene.add(b)
}
const NIGHT = { light: { sun: 0.8, hemi: 0.22, env: 0.8 }, post: { lift: [0.0, 0.004, 0.02], gain: [0.9, 0.97, 1.12], sat: 0.95 } }

// ================================================================================================ C01
const C01_A = V(110, 26, 215), C01_B = V(15, 6.2, 32)
export const C01 = {
  events: [{ t: 0.0, type: 'wind', dur: 5, gain: 0.35 }, { t: 2.45, type: 'whoosh', dur: 2.4, gain: 0.9 }, { t: 4.6, type: 'riser', dur: 0.5, gain: 0.6 }],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(false)
    const set = getSet(k, shot.world, scene)
    WL(k, scene, shot.world, { focus: [0, 0, 6], shadowSize: 10, ...NIGHT.light, sun: 0.9 })
    const NT = 46, trail = []
    for (let i = 0; i < NT; i++) { const s = glowSprite(1.7, 1.0, 0.22, 1); scene.add(s); trail.push(s) }
    const core = glowSprite(3.2, 2.6, 1.6, 1); scene.add(core)
    const lamp = new THREE.PointLight(0xffb030, 0, 60, 2); lamp.position.set(0, 5, 12); scene.add(lamp)
    const posT = new Track([[0, -3.2, 0.85, 9.85], [5, 0.4, 1.0, 9.7]]), lookT = new Track([[0, 25, -2.6, 40], [3.5, 24, -1.8, 40], [5, 22, -1.0, 40]]), fovT = new Track([[0, 34], [5, 32]])
    const meteor = (t, o) => { const u = clamp((t - 2.5) / 2.3), e = Math.pow(u, 1.8); return o.set(lerp(C01_A.x, C01_B.x, e), lerp(C01_A.y, C01_B.y, e) + 1.2 * Math.sin(u * 5), lerp(C01_A.z, C01_B.z, e)) }
    return {
      scene, reset() {}, update(t) { set.update(t) },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.2)
        cam.updateMatrixWorld(true)
        const cp = cam.position
        const vis0 = t >= 2.5
        meteor(Math.max(2.5, t), _tmp); const hd = _tmp.clone(); meteor(Math.max(2.5, t) + 0.03, _tmp2); const dir = _tmp2.sub(hd).normalize()
        const dh = hd.distanceTo(cp), L = dh * (0.07 + 0.11 * rg(t, 2.5, 4.8))
        for (let i = 0; i < NT; i++) {
          const s = trail[i], f = i / NT
          s.visible = vis0
          s.position.copy(hd).addScaledVector(dir, -f * L)
          s.scale.setScalar(Math.max(0.15, dh * 0.017 * Math.pow(1 - f, 0.9) * (1 + 0.8 * rg(t, 3.5, 4.8))))
          s.material.opacity = Math.pow(1 - f, 1.4) * 0.9
        }
        const vis = t >= 2.5; core.visible = vis
        if (vis) { meteor(t, _tmp); core.position.copy(_tmp); core.scale.setScalar(Math.max(0.3, _tmp.distanceTo(cp) * 0.022 * (1 + 2.0 * rg(t, 4.2, 4.95)))) }
        lamp.intensity = 700 * Math.pow(rg(t, 3.0, 4.9), 2.2)
      },
      overlay(t, o) { // OVERFIT's shadow sweeps over the city as the streak passes overhead
        const u = rg(t, 3.5, 4.9); if (u <= 0 || u >= 1) return
        const g = o.g, x = lerp(2400, -700, u), y = 770 + 30 * Math.sin(u * 7), sc = 0.7 + 1.9 * u
        g.save(); g.translate(x, y); g.scale(sc, sc * 0.3); g.globalAlpha = 0.55 * Math.sin(u * Math.PI)
        g.fillStyle = 'rgba(2,4,12,1)'; g.shadowColor = 'rgba(0,0,6,1)'; g.shadowBlur = 60
        g.beginPath(); g.ellipse(0, 0, 90, 60, 0, 0, TAU); g.moveTo(-60, -10); g.quadraticCurveTo(-330, -170, -620, 20); g.quadraticCurveTo(-340, -30, -60, 30); g.moveTo(60, -10); g.quadraticCurveTo(330, -170, 620, 20); g.quadraticCurveTo(340, -30, 60, 30); g.moveTo(80, -20); g.lineTo(380, -10); g.lineTo(90, 18); g.fill(); g.restore()
      },
      post(t) { return { fade: 1 - sm(rg(t, 0.1, 1.7)), flash: 0.9 * sm(rg(t, 4.72, 4.98)), exposure: 1.0, ...NIGHT.post, vignette: 0.4 } },
      dispose() { disposeAll([set]) },
    }
  },
}

// ================================================================================================ C02 (v2: the roof gets wrecked)
const L2 = V(4.6, 0, 0.3), AC_POS = V(12, 0, 0.5), XC = 10.15
const roofH = (x, z) => (z > 10.0 && z < 10.55 ? 0.55 : z >= 10.55 ? -Infinity : 0)
const c02Raw = (t) => { const v0 = 8.2, a = 4.5, T = v0 / a, tt = Math.min(t, T); return L2.x + v0 * tt - 0.5 * a * tt * tt }
const C02_TC = (() => { let t = 0; while (t < 3 && c02Raw(t) < XC) t += 0.002; return t })()
const acPush = (t) => (t > C02_TC ? 0.75 * (1 - Math.exp(-(t - C02_TC) * 5.5)) : 0)
function c02Motion(t, o) {
  const fall = t < 0.032 ? 0.18 - 5.5 * t - 4.9 * t * t : 0
  o.x = Math.min(c02Raw(t), XC) + acPush(t) * 0.9; o.y = Math.max(0, fall); o.z = L2.z - 0.7 * sm(rg(t, 0.15, 1.6))
  o.yaw = Math.PI / 2 + 0.95 * sm(rg(t, 0.15, 1.5)); o.pitch = -0.1 * Math.exp(-t * 6) * (t > 0.03 ? 1 : 0) - (t > C02_TC ? 0.14 * Math.exp(-(t - C02_TC) * 5) : 0); o.roll = 0.14 * Math.exp(-2.2 * t) * Math.sin(15 * t)
  o.dist = o.x - L2.x + 1.0 * t
  return o
}
export const C02 = {
  events: [
    { t: 0.0, type: 'crash', gain: 0.9, pan: 0.1 }, { t: 0.03, type: 'thud', gain: 1.0 }, { t: 0.05, type: 'spark', dur: 1.2, gain: 0.9 },
    { t: C02_TC, type: 'crash', gain: 0.8, pan: 0.5 }, { t: C02_TC + 0.03, type: 'clunk', gain: 0.9, pan: 0.5 },
    { t: 0.5, type: 'chain', gain: 0.35 }, { t: 1.7, type: 'glitch', dur: 0.5, gain: 0.55 }, { t: 1.8, type: 'zap', gain: 0.4 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(false)
    const G = scene
    const set = getSet(k, shot.world, scene)
    WL(k, scene, shot.world, { focus: [7, 0, 0.5], shadowSize: 8, ...NIGHT.light })
    const bike = makeBike(k, 'gold'); G.add(bike.root)
    const pel = makePelican(k, 'overfit', 4); G.add(pel.object)
    chromeRig(G, [3, 4, -6], [10, 3, 8])
    const amber = new THREE.PointLight(0xffa020, 0, 14, 2); G.add(amber)
    const sparks = makePS(k, G, set, 'sparks', 1200, 11), dust = makePS(k, G, set, 'dust', 200, 12, [0.42, 0.46, 0.55])
    // the real AC unit gets dented and shoved
    let ac = null; set.root.traverse((o) => { if (!ac && o.isGroup && o.parent === set.root && o.position.distanceTo(AC_POS) < 0.3) ac = o })
    const ac0 = ac ? { p: ac.position.clone(), r: ac.rotation.y, s: ac.scale.clone() } : null
    // concrete chunks + gravel (landing) and a second burst when the bike hits the AC
    const bodies = [
      ...burstBodies(34, 101, V(L2.x, 0.03, L2.z), { speed: [2.5, 7.5], up: [0.5, 1.2], size: [0.07, 0.16], t0: 0.032, stagger: 0.03, area: 0.6 }),
      ...burstBodies(26, 202, V(L2.x, 0.03, L2.z), { speed: [3, 9], up: [0.3, 0.9], size: [0.03, 0.06], t0: 0.032, stagger: 0.06, area: 0.7 }),
      ...burstBodies(18, 303, V(XC + 0.5, 0.3, 0.4), { speed: [2, 6], up: [0.4, 1.0], size: [0.05, 0.14], t0: C02_TC, stagger: 0.05, area: 0.5, dir: V(-1, 0, -0.6), dirK: 0.5 }),
    ]
    const sim = simBodies(bodies, shot.dur, roofH, { rest: 0.38, fric: 3 })
    const chunks = bodiesMesh(chunkGeo(), chunkMat(), sim, G)
    // sparks + dust
    sparks.emit(0.03, V(L2.x, 0.03, L2.z - 0.4), V(-0.5, 1, 0.3), 170, { speed: 1.2 }); sparks.emit(0.03, V(L2.x, 0.03, L2.z + 0.45), V(0.4, 1, 0.2), 120, { speed: 1.1 })
    const m = {}
    for (let i = 0; i < 40; i++) {
      const te = 0.08 + i * 0.04; if (te > C02_TC) break; c02Motion(te, m)
      const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw)
      sparks.emit(te, V(m.x - fx * 0.425, 0.03, m.z - fz * 0.425), V(-fx * 0.7 - 0.2, 0.55, -fz * 0.7 - 0.35), 18, { speed: 0.85 })
    }
    sparks.emit(C02_TC, V(XC + 0.5, 0.5, 0.4), V(-0.3, 0.7, -0.7), 220, { speed: 1.1 }); sparks.emit(C02_TC + 0.02, V(XC + 0.4, 0.2, 0.4), V(0, 1, -0.3), 120, { speed: 0.8 })
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; dust.emit(0.04, V(L2.x + Math.cos(a) * 0.3, 0.05, L2.z + Math.sin(a) * 0.3), V(Math.cos(a), 0.1, Math.sin(a)), 8, { speed: 1.6, area: 0.15 }) }
    for (let i = 0; i < 12; i++) { const te = 0.2 + i * 0.1; if (te > C02_TC) break; c02Motion(te, m); dust.emit(te, V(m.x, 0.05, m.z), V(-0.6, 0.15, -0.5), 4, { speed: 0.6 }) }
    for (let i = 0; i < 10; i++) dust.emit(C02_TC + i * 0.03, V(XC + 0.5, 0.2, 0.4), V(0, 0.4, -1), 8, { speed: 1.4, area: 0.8 })
    // cracks, shockwave
    const mkCrack = (col, wd) => canvasTex(1024, 1024, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.lineCap = 'round'
      const arm = (x, y, a, len, wdt, depth) => { if (len < 14) return; const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len; g.lineWidth = wdt; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); const hs = hash(x * 0.37 + y * 0.11 + len); arm(nx, ny, a + (hs - 0.5) * 0.5, len * 0.72, wdt * 0.78, depth + 1); if (depth < 3 && hs > 0.35) arm(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5, a + (hs > 0.7 ? 0.8 : -0.8), len * 0.55, wdt * 0.6, depth + 1) }
      g.strokeStyle = col; for (let i = 0; i < 17; i++) arm(512, 512, i / 17 * TAU + hash(i) * 0.3, 140 + 100 * hash(i * 3), wd, 0)
    })
    const cGeo = new THREE.PlaneGeometry(9, 9); cGeo.rotateX(-Math.PI / 2)
    const crackM = new THREE.Mesh(cGeo, new THREE.MeshBasicMaterial({ map: mkCrack('#030303', 9), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, color: 0x333333 }))
    const glowM = new THREE.Mesh(cGeo, new THREE.MeshBasicMaterial({ map: mkCrack('#ffb030', 3.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, color: new THREE.Color(3, 1.6, 0.3), polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }))
    crackM.position.set(L2.x, 0.012, L2.z); glowM.position.set(L2.x, 0.013, L2.z); G.add(crackM, glowM)
    const ringG = new THREE.RingGeometry(0.92, 1.0, 72); ringG.rotateX(-Math.PI / 2)
    const ring = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.0), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); ring.position.set(L2.x, 0.05, L2.z); G.add(ring)
    // scorched line: glowing at first, cools to black char
    const segs = []
    { const pa = {}, pb = {}; let i = 0
      for (let te = 0.1; te < C02_TC + 0.35; te += 0.04, i++) {
        c02Motion(te, pa); c02Motion(te + 0.04, pb)
        const fx = Math.sin(pa.yaw), fz = Math.cos(pa.yaw), fx2 = Math.sin(pb.yaw), fz2 = Math.cos(pb.yaw)
        const x1 = pa.x - fx * 0.425, z1 = pa.z - fz * 0.425, x2 = pb.x - fx2 * 0.425, z2 = pb.z - fz2 * 0.425
        const len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.01) continue
        const g = new THREE.PlaneGeometry(len + 0.03, 0.16); g.rotateX(-Math.PI / 2)
        const dark = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }))
        const hot = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.3, 0.2), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
        for (const mm of [dark, hot]) { mm.position.set((x1 + x2) / 2, 0.016, (z1 + z2) / 2); mm.rotation.y = -Math.atan2(z2 - z1, x2 - x1); G.add(mm) }
        segs.push({ te, dark, hot })
      } }
    const posT = new Track([[0, 3.0, 0.3, -2.7], [0.8, 4.8, 0.55, -4.4], [1.7, 7.3, 1.0, -5.0], [2.8, 8.9, 1.3, -4.6], [4, 9.3, 1.4, -3.8]])
    const lookT = new Track([[0, 4.6, 0.15, 0.3], [0.5, 5.8, 0.3, 0.3], [1.3, 8.3, 0.8, 0.3], [2.2, 10.4, 1.15, 0.0], [4, 10.6, 1.3, -0.2]])
    const fovT = new Track([[0, 42], [1.6, 34], [2.8, 28], [4, 24]])
    const bs = {}, camP = [], st = {}
    let mirror = null
    try { mirror = chromeMirror(k, scene, pel, 128) } catch (e) { console.warn('[C] mirror', e) }
    return {
      scene,
      reset() { pel.reset(); set.reset?.() },
      update(t, dt) {
        set.update(t)
        c02Motion(t, bs); poseBike(bike, { x: bs.x, y: bs.y, z: bs.z, yaw: bs.yaw, pitch: bs.pitch, roll: bs.roll, wheel: bs.dist / 0.25, crank: bs.dist / 0.5 })
        mountPel(pel, bike)
        if (ac) { const p = acPush(t); ac.position.set(ac0.p.x + p, ac0.p.y, ac0.p.z - 0.15 * p); ac.rotation.y = ac0.r - 0.35 * p; ac.rotation.z = 0.07 * Math.min(1, p * 3); ac.scale.set(ac0.s.x * (1 - 0.16 * Math.min(1, p * 2.2)), ac0.s.y, ac0.s.z) }
        const lids = t < 1.45 ? 1 : 1 - sm(rg(t, 1.45, 1.85))
        const glitch = 0.55 * Math.exp(-(t - 0.04) * 9) * (t >= 0.04 ? 1 : 0) + (t > 1.5 && t < 2.5 ? 0.5 * Math.max(0, nz1(t * 22, 3)) : 0) + (t > C02_TC && t < C02_TC + 0.3 ? 0.5 : 0)
        pel.setGlitch(clamp(glitch)); st.glitch = glitch
        const cr = t < 0.03 ? 0 : 0.95 * Math.exp(-4.2 * (t - 0.03)) * (0.55 + 0.45 * Math.cos(20 * (t - 0.03)))
        posT.at(t, camP); _look.set(camP[0], camP[1], camP[2])
        const lurch = t > C02_TC ? 0.3 * Math.exp(-(t - C02_TC) * 5) : 0
        pel.update(dt || 1 / 240, { action: 'ride', ride: rideFrom(bike), emotion: { smug: 0.9 }, lids, crouch: cr, lean: lurch, look: t > 1.8 ? _look : _tmp.set(bs.x + 2, 0.1, bs.z), pouch: 0.2 })
        pel.setPouchGlow(0.45)
        const head = pel.socket('head'); if (head) head.getWorldPosition(_tmp2)
        amber.position.copy(_tmp2).add(_tmp.set(0.2, 0.15, -0.6)); amber.intensity = 40 * sm(rg(t, 1.5, 1.95)) * (0.85 + 0.15 * Math.sin(t * 40))
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.0, 0.014 * Math.exp(-(t) * 3.5) + 0.002 + (t > C02_TC ? 0.02 * Math.exp(-(t - C02_TC) * 6) : 0))
        sparks.update(t); dust.update(t); chunks.set(t)
        const tau = t - 0.035
        ring.visible = tau > 0 && tau < 0.7; ring.scale.setScalar(0.25 + 6.5 * eo(tau / 0.6)); ring.material.opacity = 0.7 * Math.max(0, 1 - tau / 0.6)
        glowM.material.opacity = Math.max(0, Math.exp(-1.4 * Math.max(0, tau))) * (t >= 0.03 ? 1 : 0); crackM.material.opacity = t >= 0.03 ? Math.min(1, 0.4 + tau * 10) : 0
        glowM.scale.setScalar(t < 0.03 ? 0.2 : 0.35 + 0.65 * eo(tau / 0.12)); crackM.scale.copy(glowM.scale)
        for (const s of segs) { const age = t - s.te; s.dark.material.opacity = age > 0 ? 0.85 : 0; s.hot.material.opacity = age > 0 ? 0.9 * Math.exp(-age * 0.85) : 0 }
        if (mirror) mirror.update()
      },
      post(t) { const hit = Math.exp(-t * 7), hit2 = t > C02_TC ? Math.exp(-(t - C02_TC) * 8) : 0; return { flash: 0.55 * hit + 0.3 * hit2, exposure: 1.0, glitch: clamp(st.glitch || 0) * 0.5, ...NIGHT.post, vignette: 0.42 } },
      dispose() { disposeAll([sparks, dust, pel, bike, set, chunks, mirror]) },
    }
  },
}

// ================================================================================================ C03
const M3 = (() => {
  const X0 = -9, VX = 6.0, ZP = 10.27, YP = 0.55, HOP0 = 1.57, HOP_T = 0.86, BOX_X = 3.0
  const motion = (t, o) => {
    o.x = X0 + VX * t; o.z = ZP; o.y = YP; o.roll = 0; o.air = false
    const w = sm(rg(t, 0.5, 0.9)) * (1 - sm(rg(t, 1.2, 1.45)))
    o.pitch = 0.58 * w + 0.03 * Math.sin(t * 9) * w
    if (t >= HOP0 && t <= HOP0 + HOP_T) { const u = (t - HOP0) / HOP_T, tau = t - HOP0; o.air = true; o.y = YP + 4.2 * tau - 4.905 * tau * tau; o.pitch = 0.3 * (1 - 2 * u) - 0.04 }
    if (t > HOP0 + HOP_T) { const tt = t - HOP0 - HOP_T; o.pitch = -0.12 * Math.exp(-tt * 9) * Math.cos(tt * 16) }
    o.dist = o.x - X0; o.noHands = t > 2.85 && t < 3.55; o.roll = 0.05 * Math.sin(t * 1.7); o.yaw = Math.PI / 2
    return o
  }
  return { motion, X0, VX, ZP, YP, HOP0, HOP_T, BOX_X }
})()
export const C03 = {
  events: [
    { t: 0.1, type: 'chain', gain: 0.3 }, { t: 0.5, type: 'swoosh', gain: 0.5 }, { t: 1.2, type: 'chain', gain: 0.3 }, { t: 1.57, type: 'swoosh', gain: 0.7, pan: 0.1 },
    { t: 2.43, type: 'clunk', gain: 0.6 }, { t: 2.43, type: 'spark', dur: 0.35, gain: 0.6 }, { t: 3.0, type: 'whoosh', dur: 0.7, gain: 0.35 }, { t: 3.7, type: 'chirp', gain: 0.0 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(false)
    const set = getSet(k, shot.world, scene)
    WL(k, scene, shot.world, { focus: [3, 0.5, 9.5], shadowSize: 10, ...NIGHT.light, sun: 1.3 })
    chromeRig(scene, [-2, 4, 8], [3, 3, 13])
    const bike = makeBike(k, 'gold'); scene.add(bike.root)
    const pel = makePelican(k, 'overfit', 5); scene.add(pel.object)
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.62, 0.44), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.5, metalness: 0.5 }))
    box.position.set(M3.BOX_X, M3.YP + 0.31, M3.ZP); box.castShadow = box.receiveShadow = true; scene.add(box)
    const sparks = makePS(k, scene, set, 'sparks', 400, 21)
    const lt = M3.HOP0 + M3.HOP_T
    // squeal marks, gravel kicked over the edge (it falls 195 m), wet-roof reflection
    const NM = 90, markGeo = new THREE.PlaneGeometry(0.34, 0.05); markGeo.rotateX(-Math.PI / 2)
    const marks = new THREE.InstancedMesh(markGeo, new THREE.MeshBasicMaterial({ color: 0x08080a, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), NM)
    marks.frustumCulled = false; scene.add(marks)
    const mm4 = new THREE.Matrix4(), mq = new THREE.Quaternion(), mp = V()
    const hopX0 = M3.X0 + M3.VX * M3.HOP0, hopX1 = M3.X0 + M3.VX * (M3.HOP0 + M3.HOP_T)
    const gx = (x0, tt, n, sd, o2) => burstBodies(n, sd, V(x0, M3.YP + 0.06, M3.ZP - 0.05), { speed: [1.5, 4.5], up: [0.2, 0.8], size: [0.025, 0.06], t0: tt, stagger: 0.12, area: 0.25, dir: V(0, 0, 1), dirK: 0.7, ...o2 })
    const gSim = simBodies([...gx(M3.X0 + M3.VX * 0.5, 0.5, 14, 11), ...gx(M3.X0 + M3.VX * lt, lt, 30, 22), ...gx(M3.X0 + M3.VX * 0.05, 0.05, 8, 33)], shot.dur, roofH, { rest: 0.3, fric: 4 })
    const gravel = bodiesMesh(new THREE.IcosahedronGeometry(1, 0), chunkMat(0x8a8c90), gSim, scene)
    let refl = null
    try {
      const sh = { ...Reflector.ReflectorShader, fragmentShader: Reflector.ReflectorShader.fragmentShader.replace('blendOverlay( base.rgb, color ), 1.0 )', 'blendOverlay( base.rgb, color ), 0.5 )') }
      refl = new Reflector(new THREE.PlaneGeometry(34, 3.4), { textureWidth: 512, textureHeight: 512, color: 0x8a90a8, clipBias: 0.003, shader: sh })
      refl.material.transparent = true; refl.rotation.x = -Math.PI / 2; refl.position.set(3, 0.02, 7.7); scene.add(refl)
    } catch (e) { console.warn('[C] reflector', e) }
    sparks.emit(lt, V(M3.X0 + M3.VX * lt, M3.YP + 0.02, M3.ZP), V(-0.6, 0.8, 0.5), 40, { speed: 0.7 })
    sparks.emit(lt + 0.04, V(M3.X0 + M3.VX * lt + 0.85, M3.YP + 0.02, M3.ZP), V(-0.5, 0.8, 0.5), 20, { speed: 0.6 })
    const o = {}, st = { crouch: 0 }, sp = new Spring0(0)
    const camPos = (t, out) => { const bx = M3.X0 + M3.VX * t + 0.425, u = sm(t / 4); return out.set(bx + lerp(2.6, 0.9, u), lerp(1.55, 2.0, u), lerp(7.0, 5.8, u)) }
    const camLook = (t, out) => { const bx = M3.X0 + M3.VX * t + 0.425; const oo = M3.motion(t, {}); return out.set(bx + lerp(0.0, 0.2, sm(t / 4)), M3.YP + lerp(0.45, 0.6, sm(t / 4)) + (oo.y - M3.YP) * 0.85, M3.ZP) }
    const cp = V(), cl = V()
    return {
      scene, reset() { pel.reset(); sp.reset(0) },
      update(t, dt) {
        set.update(t)
        M3.motion(t, o)
        poseBike(bike, { x: o.x, y: o.y, z: o.z, yaw: o.yaw, pitch: o.pitch, roll: o.roll, pivot: true, wheel: o.dist / 0.25, crank: o.dist / 0.5 })
        mountPel(pel, bike)
        const land = t > lt && t < lt + 0.5 ? Math.exp(-(t - lt) * 8) * Math.cos((t - lt) * 22) : 0
        const cr = 0.35 * land + (t > 1.45 && t < M3.HOP0 + 0.05 ? 0.5 : 0)
        const lookCam = t > 3.2 ? 1 : 0
        camPos(t, cp); _look.copy(cp)
        pel.update(dt || 1 / 240, {
          action: 'ride', ride: rideFrom(bike, o.noHands), emotion: { smug: 1 }, crouch: cr, look: lookCam ? _look : _tmp.set(o.x + 6, 1.0, o.z),
          lean: o.pitch * -0.4,
        })
        pel.setGlitch(0.12 * Math.max(0, nz1(t * 9, 4)) + (t > 2.4 && t < 2.5 ? 0.5 : 0))
        pel.setPouchGlow(0.3)
      },
      camera(t, cam) {
        camPos(t, cp); camLook(t, cl)
        k.kit.aim(cam, cp, cl, lerp(36, 30, sm(t / 4))); k.kit.handheld(cam, t, 1.2, 3)
        const lx = M3.X0 + M3.VX * lt; if (Math.abs(t - lt) < 0.2 && t > lt) k.kit.shake(cam, t, 0.01 * (1 - (t - lt) / 0.2), 12, 4)
        sparks.update(t); gravel.set(t)
        for (let i = 0; i < NM; i++) {
          const xi = M3.X0 + 0.45 + i * 0.3, rearX = M3.X0 + M3.VX * t
          const on = xi < rearX && !(xi > hopX0 && xi < hopX1) && xi > M3.X0 + M3.VX * 0.12
          mp.set(xi, M3.YP + 0.006, M3.ZP + 0.01 * Math.sin(i)); mm4.compose(mp, mq.identity(), _fsc.set(on ? 1 + 0.6 * (xi > hopX0 + 0.6 ? 1 : 0) : 0.0001, 1, on ? 1 + 0.4 * hash(i) : 1)); marks.setMatrixAt(i, mm4)
        }
        marks.instanceMatrix.needsUpdate = true
      },
      post(t) { return { ...NIGHT.post, vignette: 0.42, exposure: 1.0 } },
      dispose() { disposeAll([sparks, pel, bike, set, gravel]); try { refl?.getRenderTarget().dispose() } catch (e) { /* */ } },
    }
  },
}
// tiny spring helper (no dependency on kit at module level)
function Spring0(v) { this.x = v; this.v = 0; this.reset = (x = 0) => { this.x = x; this.v = 0 } }

// ================================================================================================ C04 (v2: real hall, dust, papers, footprints)
const ZS = 5.8
const P4 = V(2.15, 0, -4.3 + ZS)           // OVERFIT's mark in the nave, the oak bookshelf is at x ~ 3.6 (spines face -X)
const SLOT = V(3.2, 1.22, -4.3 + ZS)
function offerLight(scene) { const l = new THREE.PointLight(0xffc060, 0, 7, 2); scene.add(l); return l }
function placeSheet(sheet, rod, cam, sy, offsetR = 0.8, offsetU = 0.42) {
  if (sy <= 0.002) { sheet.visible = false; return }
  sheet.visible = true
  _tmp.set(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar(offsetR)
  sheet.position.copy(rod).add(_tmp); sheet.position.y += offsetU
  sheet.lookAt(cam.position.x, sheet.position.y, cam.position.z)
  sheet.scale.set(1.25, 1.25 * sy, 1.25)
}
const C04_WALK = 4.4, C04_WSPD = 0.55
const c04Pos = (t, o) => { const w = Math.max(0, t - C04_WALK); const yaw = Math.PI / 2 + 2.0 * sm(rg(t, 0.45, 1.5)); return o.set(P4.x + Math.sin(yaw) * 0.0 + (t > C04_WALK ? -0.44 * C04_WSPD * w : 0), 0, P4.z + (t > C04_WALK ? -0.9 * C04_WSPD * w : 0)) }
export const C04 = {
  events: [
    { t: 0.0, type: 'swoosh', gain: 0.7 }, { t: 0.02, type: 'thud', gain: 0.5 }, { t: 0.12, type: 'wind', dur: 0.9, gain: 0.4 }, { t: 1.0, type: 'swoosh', gain: 0.5 },
    { t: 2.3, type: 'glitch', dur: 0.5, gain: 0.4 }, { t: 3.0, type: 'swoosh', gain: 0.6 }, { t: 3.35, type: 'gulp', gain: 1.0 }, { t: 3.38, type: 'impact', gain: 0.8 },
    { t: 3.4, type: 'zap', gain: 0.6 }, { t: 3.45, type: 'glitch', dur: 0.9, gain: 0.7 }, { t: 3.9, type: 'heart', gain: 0.8 },
    { t: 4.8, type: 'thud', gain: 0.25 }, { t: 5.4, type: 'thud', gain: 0.25 }, { t: 6.0, type: 'thud', gain: 0.25 }, { t: 6.6, type: 'thud', gain: 0.25 }, { t: 7.2, type: 'thud', gain: 0.25 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(false)
    const G = scene
    const set = getSet(k, shot.world, scene)
    WL(k, scene, shot.world, { focus: [2, 1, -5 + 5.8], shadowSize: 7, sun: 1.2, hemi: 0.3, env: 0.8 })
    chromeRig(G, [-1, 3, -2], [5, 4, 8], 1.4, 2.6)
    set.root.traverse((o) => { if (o.isMesh && o.material && !o.material.transparent) o.receiveShadow = true })
    const pel = makePelican(k, 'overfit', 6); G.add(pel.object)
    const rod = makeRod(); G.add(rod)
    const sheet = makeAnswerSheet(); G.add(sheet)
    const sLight = offerLight(G), pLight = new THREE.PointLight(0xffa020, 0, 8, 2); G.add(pLight)
    sLight.castShadow = true; sLight.shadow.mapSize.set(512, 512); sLight.shadow.bias = -0.002
    const dust = makePS(k, G, set, 'dust', 360, 31, [0.9, 0.75, 0.5]), motes = makePS(k, G, set, 'embers', 300, 32)
    dust.emit(0.0, SLOT.clone(), V(-1, 0.3, 0), 50, { speed: 1.6, area: 0.3 }); dust.emit(0.1, SLOT.clone(), V(-1, 0.1, 0.3), 24, { speed: 0.9 })
    dust.emit(0.05, V(3.0, 0.1, -4.3 + ZS), V(-1, 0.2, 0), 40, { speed: 1.3, area: 1.2 })
    for (let i = 0; i < 22; i++) motes.emit(-4.5 + i * 0.65, V(1.5, 0.2, -5.5 + ZS), V(0, 1, 0), 13, { area: 4.5, height: 5, speed: 0.4 })
    // footfalls kick dust
    for (let i = 0; i < 7; i++) { const te = C04_WALK + 0.35 + i * 0.6; c04Pos(te, _tmp); dust.emit(te, V(_tmp.x, 0.04, _tmp.z), V(0, 0.6, -0.4), 12, { speed: 0.9, area: 0.2 }) }
    // papers: group A lifts with the yank, group B is blown by his walk
    const NP = 20, paperGeo = new THREE.PlaneGeometry(0.3, 0.21); paperGeo.rotateX(-Math.PI / 2)
    const papers = new THREE.InstancedMesh(paperGeo, new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x2a1c08, emissiveIntensity: 0.6 }), NP)
    papers.frustumCulled = false; papers.castShadow = true; G.add(papers)
    const pap = []
    for (let i = 0; i < NP; i++) {
      const grpA = i < 9
      const rest = grpA ? V(2.4 + hash(i * 3.3) * 0.7, 0.012, -4.9 + ZS + hash(i * 5.1) * 1.3) : V(1.0 + hash(i * 3.3) * 1.6, 0.012, -5.0 + ZS - hash(i * 5.1) * 0.9)
      const trig = grpA ? 0.05 + hash(i) * 0.1 : C04_WALK + Math.max(0, (P4.z - (rest.z + 0.9)) / (0.9 * C04_WSPD))
      pap.push({ rest, trig, dir: grpA ? V(-1, 0, 0.5 * (hash(i * 7) - 0.5)).normalize() : V(-0.3 + 0.6 * (hash(i * 7) - 0.5), 0, -1).normalize(), spd: 1.2 + hash(i * 9) * 1.4, rise: 0.5 + hash(i * 11) * 0.9, yaw: hash(i * 13) * TAU })
    }
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), pp = V(), ee = new THREE.Euler()
    const setPapers = (t) => {
      for (let i = 0; i < NP; i++) {
        const a = pap[i], tau = t - a.trig
        if (tau <= 0) { pp.copy(a.rest); ee.set(0, a.yaw, 0) } else {
          const e = 1 - Math.exp(-1.7 * tau)
          pp.copy(a.rest).addScaledVector(a.dir, a.spd * e / 1.7 * 1.6)
          pp.y = 0.012 + a.rise * Math.sin(Math.min(1, tau / 1.4) * Math.PI) * Math.exp(-0.15 * tau) + 0.1 * Math.sin(tau * 6 + i) * (1 - sm(rg(tau, 1.2, 2.6)))
          const fl = 1 - sm(rg(tau, 1.2, 2.4))
          ee.set(fl * (2.5 * Math.sin(tau * 5 + i)), a.yaw + tau * 1.5 * fl, fl * 2 * Math.cos(tau * 4 + i * 2))
        }
        qq.setFromEuler(ee); m4.compose(pp, qq, _fsc.set(1, 1, 1)); papers.setMatrixAt(i, m4)
      }
      papers.instanceMatrix.needsUpdate = true
    }
    const posT = new Track([[0, 1.3, 1.15, -5.4], [0.45, 0.2, 1.2, -7.4], [1.3, -1.0, 1.0, -9.0], [2.3, 0.4, 1.2, -7.6], [3.3, 0.9, 1.2, -7.0], [4.4, 0.6, 1.0, -7.2], [5.6, 0.3, 0.4, -9.4], [8, 0.2, 0.55, -9.6]].map((q) => [q[0], q[1], q[2], q[3] + ZS]))
    const lookT = new Track([[0, 3.0, 1.3, -4.3], [0.5, 2.6, 1.2, -4.3], [1.3, 2.4, 1.3, -4.2], [2.3, 2.0, 1.15, -4.6], [3.3, 2.0, 1.1, -4.8], [4.4, 2.0, 0.9, -5.0], [5.6, 1.9, 0.9, -6.0], [8, 1.9, 1.0, -7.0]].map((q) => [q[0], q[1], q[2], q[3] + ZS]))
    const fovT = new Track([[0, 30], [0.5, 38], [1.3, 40], [2.3, 34], [3.3, 26], [4.4, 30], [6, 34], [8, 28]])
    const st = { glitch: 0, flash: 0 }, rodP = V(), potP = V(), bill = V(), camMem = { cam: null }
    let phase = 0, stepN = 0
    let mirror = null
    try { mirror = chromeMirror(k, scene, pel, 128) } catch (e) { console.warn('[C] mirror', e) }
    return {
      scene,
      reset() { pel.reset(); phase = 0; stepN = 0; set.reset?.() },
      update(t, dt) {
        set.update(t)
        const turn = sm(rg(t, 0.45, 1.5)), walk = sm(rg(t, 4.2, 4.8))
        c04Pos(t, _tmp2); pel.object.position.copy(_tmp2)
        pel.object.rotation.y = Math.PI / 2 + 2.0 * turn - (t > C04_WALK ? 0.0 : 0)
        phase += (dt || 0) * 5.2 * walk
        const fs = Math.floor(phase / Math.PI)
        if (fs > stepN) { stepN = fs; if (set.ground?.foot) { const s = fs & 1 ? 1 : -1, yw = pel.object.rotation.y, fx = Math.cos(yw) * 0.12 * s, fz = -Math.sin(yw) * 0.12 * s; set.ground.foot(_tmp2.x + fx + Math.sin(yw) * 0.1, _tmp2.z + fz + Math.cos(yw) * 0.1, yw, 0.1, 0.8) } }
        let look = _look.copy(SLOT)
        if (t > 0.5) look = sheet.visible && t < 2.7 ? _look.copy(sheet.position) : _look.set(0.5, 1.4, -9 + ZS)
        if (t > 2.7 && t < 3.35) look = _look.set(2.0, 4.5, -4.5 + ZS)
        const glowT = sm(rg(t, 3.35, 3.9))
        const bill_ = t < 0.4 ? 0.08 : t < 2.85 ? 0.1 : t < 3.4 ? 1.0 : undefined
        if (t > 3.5 && camMem.cam) look = _look.copy(camMem.cam.position)
        pel.update(dt || 1 / 240, {
          actionMix: { stand: 1 - walk, walk }, phase, emotion: { smug: 0.4 + 0.6 * sm(rg(t, 1.2, 2.0)), hunger: t < 0.5 ? 0.6 : 0 }, look, bill: bill_,
          pouch: t < 3.3 ? 0 : 0.2 + 0.7 * glowT, pouchStretch: 0.55 * glowT,
        })
        pel.setPouchGlow(glowT)
        pel.setGlitch(clamp(0.25 * Math.max(0, nz1(t * 12, 1)) + (t > 2.2 && t < 2.8 ? 0.4 : 0) + (t > 3.35 && t < 4.4 ? 1 - rg(t, 3.35, 4.4) : 0)))
        st.glitch = (t > 3.35 && t < 4.6 ? 1 - rg(t, 3.35, 4.6) : 0) * 0.3
        st.flash = 0.28 * Math.exp(-Math.max(0, t - 3.36) * 8) * (t >= 3.36 ? 1 : 0)
        pel.object.updateMatrixWorld(true)
        const bt = pel.socket('billTip'), pt = pel.socket('pouch')
        if (bt) bt.getWorldPosition(bill); else bill.set(3.0, 1.2, -4.3 + ZS)
        if (pt) pt.getWorldPosition(potP); else potP.set(2.2, 0.9, -4.3 + ZS)
        rodP.copy(SLOT).lerp(bill, sm(rg(t, 0.0, 0.35)))
        if (t > 3.0) rodP.copy(bill).lerp(potP, sm(rg(t, 3.0, 3.35)))
        rod.position.copy(rodP); rod.quaternion.copy(pel.object.quaternion)
        const rs = t > 3.0 ? 1 - 0.7 * sm(rg(t, 3.0, 3.35)) : 1
        rod.scale.setScalar(t > 3.38 ? 0.0001 : rs)
        rod.userData.glow.scale.setScalar(0.38 * (1 + 0.4 * Math.sin(t * 18)))
        sLight.position.copy(sheet.position).add(_tmp.set(-0.1, 0.0, -0.3))
        sLight.intensity = 150 * clamp(sheet.scale.y / 1.25) * (0.85 + 0.15 * Math.sin(t * 25)) + (t < 0.5 ? 60 * (1 - t * 2) : 0)
        if (t < 0.5) sLight.position.copy(SLOT).add(_tmp.set(-0.4, 0.1, 0))
        pLight.position.copy(potP).add(_tmp.set(0.0, 0.15, -0.5)); pLight.intensity = 110 * glowT * (0.9 + 0.1 * Math.sin(t * 30)) + 220 * Math.exp(-Math.max(0, t - 3.36) * 6) * (t >= 3.36 ? 1 : 0)
        setPapers(t)
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.0, 0.012 * Math.exp(-t * 4) + (t > 3.35 ? 0.012 * Math.exp(-(t - 3.35) * 3) : 0))
        cam.updateMatrixWorld(true); camMem.cam = cam
        const sy = t < 1.0 ? 0 : t < 2.75 ? eo(rg(t, 1.0, 2.0)) : 1 - sm(rg(t, 2.75, 3.15))
        placeSheet(sheet, rodP, cam, sy)
        dust.update(t); motes.update(t)
        if (mirror) mirror.update()
      },
      post(t) { return { flash: st.flash, glitch: st.glitch, exposure: 0.95 + 0.05 * sm(rg(t, 3.35, 3.6)), vignette: 0.5, sat: 1.0 } },
      dispose() { disposeAll([dust, motes, pel, set, mirror]) },
    }
  },
}

// ================================================================================================ roof ensemble (C05-C07)
const PILE = { cx: 3.6, cz: -3.6 }
function roofLights(k, scene, shot, focus, size) { return WL(k, scene, shot.world, { focus, shadowSize: size, ...NIGHT.light, sun: 1.0 }) }
const _fb = V(), _fs = V(), _fq = new THREE.Quaternion(), _fm = new THREE.Matrix4(), _fsc = V(1, 1, 1), _fe = new THREE.Euler()
function makeFlyers(k, G, n) { const m = k.particles.createFishInstances(n, 0.34); m.userData.flop.array.fill(0.9); m.userData.flop.needsUpdate = true; G.add(m); return m }

export const C05 = {
  events: [
    { t: 0.0, type: 'chain', gain: 0.4 }, { t: 0.2, type: 'wind', dur: 4, gain: 0.2 }, { t: 0.55, type: 'gulp', gain: 0.5 }, { t: 1.5, type: 'gulp', gain: 0.5 }, { t: 2.45, type: 'gulp', gain: 0.5 },
    { t: 2.9, type: 'sigh', dur: 0.6, gain: 0.35 }, { t: 3.1, type: 'growl', dur: 0.7, gain: 0.6 }, { t: 3.4, type: 'chirp', gain: 0.5 }, { t: 0.5, type: 'flop', gain: 0.35 }, { t: 1.8, type: 'flop', gain: 0.3 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(true)
    const G = new THREE.Group(); G.rotation.y = Math.PI; scene.add(G)
    const set = getSet(k, shot.world, scene)
    roofLights(k, scene, shot, [1.5, 0.5, -1.5], 9)
    const pile = makePile(k, G, PILE.cx, PILE.cz)
    const over = makePelican(k, 'overfit', 7); G.add(over.object)
    const pel = makePelican(k, 'hero', 1); G.add(pel.object); try { pel.setBandage({ wingL: true, head: false }) } catch (e) { /* */ }
    const nano = makePelican(k, 'chick', 2); G.add(nano.object)
    const bike = makeBike(k, 'kid', { basket: true }); G.add(bike.root)
    chromeRig(G, [-2, 3, 5], [6, 4, -6], 0.6, 2.0)
    const fly = makeFlyers(k, G, 3), glintP = makePS(k, G, set, 'fish', 40, 51)
    for (let i = 0; i < 5; i++) glintP.emit(0.6 + i * 0.7, V(PILE.cx + 0.4, 3.0, PILE.cz + 0.5), V(-0.3, 0.6, 0.8), 1, { speed: 0.6 })
    glintP.ground = (x, z) => ({ y: pile.heightAt(x, z) + 0.02 })
    const sit = V(PILE.cx - 1.6, 0, PILE.cz + 0.2); sit.y = pile.heightAt(sit.x, sit.z) - 0.08
    // fish he shifts loose slide and tumble down the slope
    const slideB = burstBodies(18, 77, V(sit.x + 0.5, sit.y + 0.5, sit.z - 0.1), { speed: [0.5, 1.6], up: [0.1, 0.6], size: [0.9, 1.1], t0: 0.5, stagger: 2.6, area: 0.9, flat: 1 }); slideB.forEach((b) => { b.rad = 0.05 })
    const slideSim = simBodies(slideB, shot.dur, (x, z) => pile.heightAt(x, z), { rest: 0.25, fric: 1.2, slide: 1.1 })
    const slideFish = k.particles.createFishInstances(slideB.length, 0.34); slideFish.userData.flop.array.fill(0.6); slideFish.userData.flop.needsUpdate = true
    G.add(slideFish); const slides = bodiesMesh(null, null, slideSim, G, true, slideFish)
    let mirror = null
    try { mirror = chromeMirror(k, scene, over, 128) } catch (e) { console.warn('[C] mirror', e) }
    const T0 = [0.4, 1.35, 2.3], DUR = 0.65
    const posT = new Track([[0, -0.4, 0.5, 2.2], [1.5, 0.1, 0.7, 2.6], [3.0, 1.0, 0.9, 2.6], [4.0, 1.4, 1.0, 2.1]])
    const lookT = new Track([[0, 2.7, 1.5, -3.4], [1.5, 2.4, 1.4, -2.4], [3.0, 0.9, 1.05, -0.6], [4.0, 0.8, 1.15, -0.4]])
    const fovT = new Track([[0, 36], [3, 36], [4, 26]])
    const TS = 3.2, XS = 0.6, V0 = 5.0, ZP = -0.5
    const pm = (t) => { const u = clamp(t / TS); return XS - (V0 * TS / 2) * (1 - u) * (1 - u) }
    let phase = 0
    const st = {}, camRef = { c: null }
    return {
      scene,
      reset() { over.reset(); pel.reset(); nano.reset(); phase = 0 },
      update(t, dt) {
        set.update(t); pile.update(t)
        // OVERFIT lounging on the pile
        over.object.position.copy(sit); over.object.rotation.y = -Math.PI / 2 - 0.3
        let billOpen = 0, pouchPulse = 0
        for (const t0 of T0) { const u = (t - t0) / DUR; if (u > 0.45 && u < 1.05) billOpen = 1; if (t > t0 + DUR) pouchPulse = Math.max(pouchPulse, 0.75 * Math.exp(-(t - t0 - DUR) * 2.6)) }
        over.object.updateMatrixWorld(true)
        _look.set(PILE.cx - 6, 1.1, -0.5)
        over.update(dt || 1 / 240, { action: 'sit', emotion: { smug: 1 }, look: t < 2.6 ? _tmp.set(PILE.cx - 2, 1.0, PILE.cz + 1) : _look, bill: billOpen ? 1 : 0.05, pouch: 0.25 + pouchPulse, lean: 0.12 })
        over.setPouchGlow(0.55 + pouchPulse)
        over.setGlitch(0.08 * Math.max(0, nz1(t * 10, 2)))
        // fish flights
        over.object.updateMatrixWorld(true)
        const bt = over.socket('billTip'); if (bt) FL(bt.getWorldPosition(_fb)); else _fb.set(sit.x - 0.6, sit.y + 1.0, sit.z)
        for (let i = 0; i < 3; i++) {
          const u = (t - T0[i]) / DUR
          if (u < 0 || u > 1) { _fm.makeScale(0, 0, 0); fly.setMatrixAt(i, _fm); continue }
          _fs.set(sit.x + 0.5 + 0.3 * i, pile.heightAt(sit.x + 0.5 + 0.3 * i, sit.z - 0.3) + 0.15, sit.z - 0.3 + 0.2 * i)
          _tmp.copy(_fs).lerp(_fb, u); _tmp.y += 4 * 0.85 * u * (1 - u)
          _fe.set(Math.atan2(-(_fb.y - _fs.y) , 1.2) + 0.9 * (1 - 2 * u), Math.atan2(_fb.x - _fs.x, _fb.z - _fs.z), 6 * u, 'YXZ'); _fq.setFromEuler(_fe)
          _fm.compose(_tmp, _fq, _fsc.setScalar(1.0 * (u > 0.94 ? (1 - u) / 0.06 : 1))); fly.setMatrixAt(i, _fm)
        }
        fly.instanceMatrix.needsUpdate = true; fly.userData.uTime.value = t
        // PEL on his bike
        const x = pm(t), v = V0 * (1 - clamp(t / TS)), bsp = x - (pm(Math.max(0, t - (dt || 0))))
        const dist = x - pm(0)
        const leanB = 0.0
        poseBike(bike, { x, y: 0, z: ZP, yaw: Math.PI / 2, roll: 0.0, wheel: dist / 0.25, crank: dist / 0.5 * (t < TS ? 1 : 1) })
        mountPel(pel, bike)
        const hungry = sm(rg(t, 1.6, 2.5))
        pel.update(dt || 1 / 240, { action: 'ride', ride: rideFrom(bike), emotion: { hunger: 0.4 + 0.6 * hungry, sad: 0.0 }, look: _tmp.set(PILE.cx, 1.7, PILE.cz), pouch: 0.0 })
        // NANO in the basket
        anchorW(bike, 'basket', _tmp2); FL(_tmp2); nano.object.position.copy(_tmp2); nano.object.position.y -= 0.06; nano.object.quaternion.copy(bike.root.quaternion)
        nano.update(dt || 1 / 240, { action: 'sit', emotion: { fear: 0.5 + 0.5 * hungry }, look: _tmp.set(PILE.cx - 1, 1.3, PILE.cz) })
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.0, 0.0, 2, true)
        glintP.update(t); slides.set(t); slideFish.userData.uTime.value = t
        if (mirror) mirror.update()
      },
      post(t) { return { ...NIGHT.post, vignette: 0.45, exposure: 0.9, bloom: 0.85 } },
      dispose() { disposeAll([pile, over, pel, nano, bike, glintP, set]) },
    }
  },
}

export const C06 = {
  events: [
    { t: 0.1, type: 'chirp', gain: 0.0 }, { t: 0.8, type: 'swoosh', gain: 0.4 }, { t: 1.8, type: 'heart', gain: 0.6 }, { t: 2.35, type: 'chirp', gain: 0.5 }, { t: 2.8, type: 'swoosh', gain: 0.7 },
    { t: 3.0, type: 'hit', gain: 0.7 }, { t: 3.2, type: 'zap', gain: 0.4 }, { t: 3.3, type: 'growl', dur: 0.7, gain: 0.5 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(true)
    const G = new THREE.Group(); G.rotation.y = Math.PI; scene.add(G)
    const set = getSet(k, shot.world, scene)
    roofLights(k, scene, shot, [1.5, 0.8, -2.0], 8)
    const pile = makePile(k, G, PILE.cx, PILE.cz)
    const over = makePelican(k, 'overfit', 7); G.add(over.object)
    const pel = makePelican(k, 'hero', 1); G.add(pel.object); try { pel.setBandage({ wingL: true, head: false }) } catch (e) { /* */ }
    const nano = makePelican(k, 'chick', 2); G.add(nano.object)
    const bike = makeBike(k, 'kid', { basket: true }); G.add(bike.root)
    chromeRig(G, [-2, 3, 5], [6, 4, -6], 0.5, 2.0)
    const rod = makeRod(); G.add(rod); const sheet = makeAnswerSheet(); G.add(sheet)
    const sLight = new THREE.PointLight(0xffc060, 0, 6, 2); G.add(sLight)
    const sit = V(PILE.cx - 1.6, 0, PILE.cz + 0.2); sit.y = pile.heightAt(sit.x, sit.z) - 0.08
    const slideB = burstBodies(26, 99, V(PILE.cx - 1.3, 1.5, PILE.cz + 0.2), { speed: [1.0, 3.2], up: [0.1, 0.5], size: [0.9, 1.1], t0: 2.95, stagger: 0.8, area: 1.2, flat: 1, dir: V(-1, 0, 0.5), dirK: 0.5 }); slideB.forEach((b) => { b.rad = 0.05 })
    const slideSim = simBodies(slideB, shot.dur, (x, z) => pile.heightAt(x, z), { rest: 0.25, fric: 1.0, slide: 1.2 })
    const slideFish = k.particles.createFishInstances(slideB.length, 0.34); slideFish.userData.flop.array.fill(0.6); slideFish.userData.flop.needsUpdate = true
    G.add(slideFish); const slides = bodiesMesh(null, null, slideSim, G, true, slideFish)
    let mirror = null
    try { mirror = chromeMirror(k, scene, over, 128) } catch (e) { console.warn('[C] mirror', e) }
    bike.root.position.set(-2.3, 0, -1.5); poseBike(bike, { x: -2.3, y: 0, z: -1.5, yaw: Math.PI / 2 + 0.2, roll: 0, wheel: 0, crank: 0 })
    const PELP = V(-0.1, 0, -1.4)
    const posT = new Track([[0, 0.5, 1.5, 1.2], [1.2, 0.6, 1.45, 1.3], [1.6, 0.7, 1.2, 1.5], [2.7, 0.8, 1.15, 1.5], [3.2, 0.9, 1.3, 1.9], [4, 1.0, 1.4, 2.1]])
    const lookT = new Track([[0, 1.5, 1.95, -3.2], [1.2, 1.5, 1.95, -3.2], [1.6, 0.0, 1.0, -1.4], [2.7, 0.0, 1.0, -1.4], [3.2, 0.6, 1.5, -2.2], [4, 0.8, 1.7, -2.4]])
    const fovT = new Track([[0, 24], [1.2, 24], [1.6, 26], [2.7, 26], [3.2, 38], [4, 38]])
    const st = { flash: 0 }, rodP = V(), bill = V(), camMem = { cam: null }, sheetP = V()
    let rodFly = null
    return {
      scene,
      reset() { over.reset(); pel.reset(); nano.reset() },
      update(t, dt) {
        set.update(t); pile.update(t)
        over.object.position.copy(sit); over.object.rotation.y = -Math.PI / 2 - 0.15
        over.object.updateMatrixWorld(true)
        const push = sm(rg(t, 2.75, 2.95)), anger = sm(rg(t, 3.0, 3.25))
        over.update(dt || 1 / 240, { action: 'sit', emotion: { smug: 1 - 0.6 * anger, anger: 0.9 * anger }, look: _tmp.set(PELP.x, 1.3, PELP.z), bill: 0.1, lean: 0.28 - 0.1 * anger, pouch: 0.35 })
        over.setPouchGlow(0.6 + 0.4 * anger); over.setGlitch(0.1 * Math.max(0, nz1(t * 10, 5)) + 0.7 * anger * Math.exp(-(t - 3.0) * 3))
        const bt = over.socket('billTip'); if (bt) FL(bt.getWorldPosition(bill))
        // rod in the bill, then swatted away
        rodP.copy(bill)
        if (t > 2.9) { const tau = t - 2.9; rodP.add(_tmp.set(-2.4 * tau, 2.2 * tau - 6 * tau * tau, 1.8 * tau)); rod.rotation.set(tau * 9, tau * 3, tau * 12) } else rod.quaternion.copy(over.object.quaternion)
        rod.position.copy(rodP); rod.visible = t < 3.8
        // PEL: stands, torn; looks at the scroll, then at NANO, then swats
        pel.object.position.copy(PELP); pel.object.rotation.y = Math.PI / 2 - 0.15
        const toNano = sm(rg(t, 1.85, 2.2)) * (1 - sm(rg(t, 2.65, 2.8)))
        nano.object.position.set(PELP.x - 0.15, 0, PELP.z + 0.7); nano.object.rotation.y = Math.PI / 2 - 0.5; _tmp2.set(PELP.x - 0.1, 0.5, PELP.z + 0.6)
        const swing = Math.sin(clamp((t - 2.7) / 0.35) * Math.PI)
        pel.update(dt || 1 / 240, {
          action: 'stand', emotion: { hunger: 0.8 * (1 - toNano), sad: 0.7 * toNano, anger: 0.9 * sm(rg(t, 2.8, 3.1)) }, look: t < 1.85 ? rodP : toNano > 0.5 ? _tmp.copy(_tmp2).add(_fs.set(0, 0.2, 0)) : t > 2.75 ? rodP : rodP,
          pouch: t < 1.8 ? 0.0 : 0.0, wing: swing > 0 ? { R: { spread: 0.9 * swing, raise: 0.5 * swing, flap: -0.3 * swing } } : undefined,
        })
        nano.update(dt || 1 / 240, { action: 'sit', emotion: { fear: 0.8 }, look: _tmp.set(PELP.x, 0.9, PELP.z) })
        sLight.intensity = 38 * clamp(sheet.scale.y) * (t < 2.95 ? 1 : Math.max(0, 1 - (t - 2.95) * 5)) * (0.85 + 0.15 * Math.sin(t * 25))
        st.flash = 0.25 * Math.exp(-Math.max(0, t - 2.95) * 10) * (t >= 2.95 ? 1 : 0)
        sLight.position.copy(sheetP)
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.0, 0.0, 2, true)
        slides.set(t); slideFish.userData.uTime.value = t; if (mirror) mirror.update()
        cam.updateMatrixWorld(true)
        const sy = t < 0.4 ? eo(rg(t, 0.0, 0.5)) : t < 2.9 ? 1 : 1 - sm(rg(t, 2.9, 3.2))
        placeSheetToward(sheet, rodP, pel.object.position, sy)
        sheetP.copy(sheet.position)
      },
      post(t) { return { ...NIGHT.post, vignette: 0.45, flash: st.flash, exposure: 0.9, bloom: 0.85 } },
      dispose() { disposeAll([pile, over, pel, nano, bike, set]) },
    }
  },
}
function placeSheetToward(sheet, rod, target, sy) {
  if (sy <= 0.002) { sheet.visible = false; return }
  sheet.visible = true
  // floats between the offerer and the one offered to (world-space, faces the +Z camera side)
  sheet.position.set(rod.x - 0.55, rod.y - 0.1, rod.z + 0.9)
  sheet.rotation.set(0, 0.0, 0)
  sheet.scale.set(1.0, 1.0 * sy, 1.0)
}

// ================================================================================================ C07
export const C07 = {
  events: [
    { t: 0.3, type: 'chirp', n: 2, gain: 0.5 }, { t: 0.85, type: 'hit', gain: 1.0 }, { t: 0.9, type: 'crash', gain: 0.5 }, { t: 1.0, type: 'scream', dur: 0.8, gain: 0.5 },
    { t: 1.5, type: 'swoosh', gain: 0.7 }, { t: 1.95, type: 'whoosh', dur: 2.0, gain: 0.8 }, { t: 2.2, type: 'chirp', n: 3, gain: 0.6 }, { t: 3.2, type: 'wind', dur: 0.8, gain: 0.6 }, { t: 3.4, type: 'heart', gain: 0.9 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(false)
    const set = getSet(k, shot.world, scene)
    roofLights(k, scene, shot, [1.5, 0.8, 8], 9)
    const over = makePelican(k, 'overfit', 7); scene.add(over.object)
    const pel = makePelican(k, 'hero', 1); scene.add(pel.object); try { pel.setBandage({ wingL: true, head: false }) } catch (e) { /* */ }
    const nano = makePelican(k, 'chick', 2); scene.add(nano.object)
    const trike = makeBike(k, 'trike'); scene.add(trike.root)
    const gbike = makeBike(k, 'gold'); scene.add(gbike.root)
    const sparks = makePS(k, scene, set, 'sparks', 300, 61)
    const T_HIT = 0.85
    const upL = new THREE.DirectionalLight(0xffa860, 2.4); upL.position.set(0, -10, 4); scene.add(upL)
    const cityL = new THREE.PointLight(0xffb070, 0, 16, 2); scene.add(cityL)
    const clock = makeClock(shot.dur, (t) => (t < 1.9 ? 1 : lerp(1, 0.32, sm(rg(t, 1.9, 2.3))) ))
    // trike flight: start (2.2,0.0,7.4) -> over the parapet
    const TP0 = V(2.2, 0, 7.4), TV = V(0.5, 3.4, 5.7)
    sparks.emit(T_HIT, V(2.1, 0.5, 7.3), V(-0.4, 0.6, 0.2), 60, { speed: 1.0 }); sparks.emit(T_HIT + 0.02, V(2.1, 0.4, 7.3), V(0, 1, 0), 30, { speed: 0.7 })
    const trikeAt = (t, o) => { if (t < T_HIT) { o.p.copy(TP0); o.pitch = 0; o.roll = 0; o.yaw = 0; return o } const tau = t - T_HIT; o.p.set(TP0.x + TV.x * tau, Math.max(-300, TP0.y + TV.y * tau - 9.81 * 0.5 * tau * tau), TP0.z + TV.z * tau); o.roll = 2.5 * tau * 0.6; o.pitch = 2.2 * tau * 0.5; o.yaw = 0.3 * tau; return o }
    const TO = { p: V() }
    const PEL0 = V(-0.2, 0, 7.4), JUMPT = 1.55
    const pelAt = (t, o) => {
      if (t < 0.9) { o.p.copy(PEL0); o.pitch = 0; o.yaw = Math.PI / 2 - 0.5 * sm(rg(t, 0.3, 0.9)); o.air = false; return o }
      if (t < JUMPT) { const u = (t - 0.9) / (JUMPT - 0.9); o.p.set(PEL0.x + 2.4 * u * 0.4 + 0.3 * sm(u), 0.0 + 0.0, PEL0.z + 2.4 * u); o.p.x = PEL0.x + 0.9 * u; o.yaw = Math.PI / 2 - 0.5 - 0.0; o.yaw = lerp(Math.PI / 2 - 0.5, 0.15, sm(u)); o.pitch = 0; o.air = false; o.run = true; return o }
      const tau = t - JUMPT
      o.p.set(PEL0.x + 0.9 + 0.5 * tau, 0.55 + 2.0 * tau - 8.0 * tau * tau, PEL0.z + 2.4 + 6.5 * tau)
      o.pitch = lerp(0.2, 1.3, sm(tau / 0.45)); o.yaw = 0.15; o.air = true
      return o
    }
    const PO = { p: V() }
    const sl = (t) => clock(t)
    const camPos = new Track([[0, 1.0, 0.75, 3.9], [1.2, 1.3, 0.8, 4.4], [1.7, 1.5, 1.2, 8.0], [2.0, 1.6, 1.7, 11.4], [3.0, 1.6, 1.5, 11.6], [5, 1.6, 0.6, 11.8]])
    const st = { glitch: 0 }
    const sm0 = clock
    let phase = 0, cpP = [], camF = V()
    return {
      scene,
      reset() { pel.reset(); nano.reset(); over.reset(); phase = 0 },
      update(t, dt) {
        const T = clock(t), sdt = T - clock(Math.max(0, t - (dt || 0)))
        set.update(t)
        // OVERFIT standing by the trike, strikes with a wing sweep at T_HIT
        const swing = Math.sin(clamp((T - 0.45) / 0.55) * Math.PI)
        over.object.position.set(1.0, 0, 7.2); over.object.rotation.y = Math.PI / 2 + 0.35
        over.update(sdt || 1 / 240, { action: 'stand', emotion: { smug: 0.8, anger: 0.4 * sm(rg(T, 0.5, 0.9)) }, look: _tmp.set(2.2, 0.4, 7.4), wing: { L: { spread: 0.2 + 0.85 * swing, raise: 0.1 * swing, flap: -0.6 * swing }, R: { spread: 0.2 + 0.2 * swing } }, lean: 0.1 * swing })
        over.setPouchGlow(0.4); over.setGlitch(T > T_HIT && T < T_HIT + 0.5 ? 0.6 : 0.05)
        // trike + NANO
        trikeAt(T, TO)
        poseBike(trike, { x: TO.p.x, y: TO.p.y, z: TO.p.z, yaw: Math.PI / 2 + (TO.yaw || 0), pitch: TO.pitch, roll: TO.roll, wheel: T * 5, crank: T * 2 })
        const tan = TO.p
        nano.object.position.copy(trike.root.position).add(_tmp.set(0, 0.3, 0).applyQuaternion(trike.root.quaternion)); nano.object.quaternion.copy(trike.root.quaternion)
        const fall = T > T_HIT
        nano.update(sdt || 1 / 240, { actionMix: fall ? { tumble: 1 } : { sit: 1 }, phase: 0, emotion: { fear: 1 }, look: _tmp.set(1.0, 0.8, 7.2) })
        // PEL
        pelAt(T, PO)
        pel.object.position.copy(PO.p); pel.object.rotation.set(PO.pitch, PO.yaw, 0, 'YXZ')
        if (PO.run) phase += (sdt || 0) * 15
        const flap = Math.sin(T * 14) * 0.9
        pel.update(sdt || 1 / 240, {
          actionMix: PO.air ? { flap: 1 } : PO.run ? { walk: 1 } : { stand: 1 }, phase, emotion: { fear: 0.5, anger: 0.5 * sm(rg(T, 0.9, 1.6)) },
          look: _tmp.copy(TO.p), wing: PO.air ? { L: { spread: 1, raise: 0.4, flap }, R: { spread: 1, raise: 0.4, flap } } : undefined, bill: PO.air ? 0.4 : undefined,
        })
        st.glitch = 0
        camF.copy(PO.p)
        cityL.position.copy(PO.p).add(_tmp.set(0.5, -2.5, 0.5)); cityL.intensity = 90 * sm(rg(t, 1.5, 2.2))
      },
      camera(t, cam) {
        const T = clock(t)
        camPos.at(t, cpP); trikeAt(T, TO); pelAt(T, PO)
        if (t < 1.6) { k.kit.aim(cam, cpP, _tmp.set(1.0 + 0.8 * sm(rg(t, 0.8, 1.6)), 0.7, 7.3 + 0.9 * sm(rg(t, 0.8, 1.6))), 40) }
        else {
          const w = sm(rg(t, 1.6, 2.1))
          _tmp.copy(TO.p).lerp(PO.p, 0.5)
          const mid = _fs.copy(_tmp)
          _tmp.lerp(_fb.set(1.9, 0.9, 8.8), 1 - w)
          camPos.at(1.6, cpP)
          const px = lerp(cpP[0], 0.2, w), py = lerp(cpP[1], mid.y + 2.6, w), pz = lerp(cpP[2], 13.8, w)
          k.kit.aim(cam, [px, py, pz], _tmp, lerp(40, 50, w))
        }
        k.kit.handheld(cam, t, 1.4, 4)
        if (t > T_HIT && t < T_HIT + 0.35) k.kit.shake(cam, t, 0.02 * (1 - (t - T_HIT) / 0.35), 13, 6)
        sparks.update(T)
      },
      post(t) { return { ...NIGHT.post, vignette: 0.4, flash: 0.35 * Math.exp(-Math.max(0, t - T_HIT) * 14) * (t >= T_HIT ? 1 : 0), exposure: 1.0 + 0.3 * sm(rg(t, 1.6, 2.3)), bloom: 1.2 } },
      dispose() { disposeAll([sparks, over, pel, nano, trike, gbike, set]) },
    }
  },
}

// ================================================================================================ crossing (C08 / C09)
function crossingSet(k, scene, shot) {
  const set = getSet(k, 'crossing', scene)
  if (set.stub) { set.heightAt = snowH; snowGround(scene, snowH) }
  return set
}
function coldLights(k, scene, shot, focus) {
  const L = WL(k, scene, shot.world, { focus, shadowSize: 5, sun: 1.1, hemi: 0.5, sky: 0x9fb4ff, groundColor: 0x3a4660, env: 0.9, fog: 0.012 })
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.6); rim.position.set(-4, 3, -5); scene.add(rim)
  return L
}
function wreckBike(b) {
  try { b.set({ snap: 1, wheelRoundness: 0.42, pedalAttach: 1, chainLinks: 0.9 }) } catch (e) { console.warn('[C] wreck', e) }
}
function snowFall(k, scene, set, dur, seed, wind = 2.4) {
  const ps = makePS(k, scene, set, 'snow', 1100, seed); ps.windX = wind; ps.windZ = -0.4
  for (let i = 0; i * 0.07 < dur + 6; i++) ps.emit(-6 + i * 0.07, V(-4, 0.0, -0.5), V(0, 1, 0), 9, { area: 6, height: 4.2, speed: 0.3, spread: 1.4 })
  const drift = makePS(k, scene, set, 'dust', 400, seed + 1, [0.88, 0.93, 1.0])
  for (let i = 0; i * 0.09 < dur; i++) drift.emit(i * 0.09, V(-3.5, 0.06, 0.2 + 0.4 * hash(i)), V(1, 0.05, 0), 3, { area: 1.5, speed: 1.0, vel: V(2.4, 0, -0.1), life: 0.8, size: 0.5 })
  return [ps, drift]
}
// body-shaped imprint where PEL lies + NANO's footprints (local frame -> world for set.ground). Stamped once at t=0.
function crossingMarks(set, yawL, px = 0, pz = 0) {
  const g = set.ground; if (!g) return
  const yw = yawL + Math.PI, X = -px, Z = -pz
  const sx = Math.sin(yw), cx = Math.cos(yw)
  g.stamp(X, Z, 0.62, 0.95, 0.36, yw)
  g.stamp(X + sx * 0.4, Z + cx * 0.4, 0.26, 0.8, 0.2, yw)
  g.stamp(X + cx * 0.32, Z - sx * 0.32, 0.34, 0.6, 0.22, yw)
  g.stamp(X - sx * 0.5, Z - cx * 0.5, 0.3, 0.55, 0.2, yw)
  // chick sits at local (0.2,0,0.3); footprints walk in from the camera side and circle her
  const nl = [px + 0.45 * Math.cos(yawL) + 0.15 * Math.sin(yawL), pz - 0.45 * Math.sin(yawL) + 0.15 * Math.cos(yawL)]
  for (let i = 0; i < 10; i++) { const a = i * 0.65, r = 0.36 + 0.045 * i; g.foot(-(nl[0] + Math.cos(a) * r), -(nl[1] + Math.sin(a) * r), a + yw + (i & 1 ? 0.2 : -0.2), 0.05, 0.65) }
  for (let i = 0; i < 9; i++) g.foot(-(nl[0] - 0.7 - i * 0.28 + (i & 1 ? 0.05 : -0.05)), -(nl[1] + 1.9 - i * 0.2), yw + 2.4, 0.05, 0.6)
}
function snowCaps(pel, bike, n = 1) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 0.95 })
  const geo = new THREE.SphereGeometry(1, 10, 6)
  const list = []
  const add = (parent, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.userData.s = [sx, sy, sz]; parent.add(m); list.push(m) }
  for (const [name, x, y, z, a, b, c] of [['back', 0, 0.0, -0.02, 0.1, 0.03, 0.14], ['back', 0.07, -0.01, -0.14, 0.06, 0.02, 0.07], ['head', 0, 0.05, -0.02, 0.035, 0.015, 0.04]]) { const so = pel.socket(name); if (so) add(so, x, y, z, a, b, c) }
  if (bike) for (const [x, y, z, a, b, c] of [[0.1, 0.3, -0.12, 0.03, 0.03, 0.12], [0.1, 0.3, 0.3, 0.03, 0.03, 0.07]]) add(bike.root, x, y, z, a, b, c)
  return { set(g) { for (const m of list) m.scale.set(m.userData.s[0] * g + 1e-4, m.userData.s[1] * g + 1e-4, m.userData.s[2] * g + 1e-4) }, dispose() { geo.dispose(); mat.dispose() } }
}
function placeChick(nano, pel, t, phaseOff) {
  pel.object.updateMatrixWorld(true)
  nano.object.position.copy(FL(pel.object.localToWorld(_tmp.set(0.45, 0.0, 0.15))))
  nano.object.rotation.y = pel.object.rotation.y + 0.6
  nano.object.rotation.z = 0.035 * Math.sin(t * 41 + phaseOff) + 0.02 * Math.sin(t * 29)
  nano.object.rotation.x = 0.02 * Math.sin(t * 37)
}

const C08_HEAD = { hp: 0.3, hr: 0.3, hy: 0, nyaw: 0 } // profile camera + head rolled so the eye reads while he lies face-down
export const C08 = {
  events: [
    { t: 0.0, type: 'wind', dur: 6, gain: 0.6 }, { t: 1.3, type: 'heart', gain: 0.5 }, { t: 2.4, type: 'sigh', dur: 1.2, gain: 0.5 }, { t: 3.0, type: 'chirp', gain: 0.35 },
    { t: 4.4, type: 'chirp', gain: 0.3 }, { t: 4.5, type: 'heart', gain: 0.7 }, { t: 5.3, type: 'heart', gain: 0.5 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(true)
    const G = new THREE.Group(); G.rotation.y = Math.PI; scene.add(G)
    const set = crossingSet(k, scene, shot)
    coldLights(k, scene, shot, [0, 0, 0.3])
    const pel = makePelican(k, 'hero', 1); G.add(pel.object); pel.setBandage({ wingL: true, head: false })
    const nano = makePelican(k, 'chick', 2); G.add(nano.object)
    const bike = makeBike(k, 'kid'); G.add(bike.root); wreckBike(bike)
    poseBike(bike, { x: 1.4, y: 0.14, z: -2.4, yaw: 1.4, pitch: 0, roll: 1.42, wheel: 0, crank: 0.4 })
    const fx = snowFall(k, G, set, shot.dur, 71)
    const breath = makePS(k, G, set, 'dust', 80, 75, [0.95, 0.98, 1.0])
    const BR = [0.9, 2.4, 3.9, 5.3]; let bi = 0, stamped = false
    pel.object.position.set(0, set.heightAt(0, 0), 0); pel.object.rotation.y = 1.9
    const caps = snowCaps(pel, bike)
    const posT = new Track([[0, 2.05, 0.62, 1.75], [6, 1.55, 0.44, 1.1]]), lookT = new Track([[0, 0.55, 0.18, -0.45], [6, 0.75, 0.06, -0.32]]), fovT = new Track([[0, 32], [6, 25]])
    return {
      scene, reset() { pel.reset(); nano.reset(); breath.reset(); bi = 0; stamped = false; set.reset?.() },
      update(t, dt) {
        set.update(t)
        if (!stamped) { stamped = true; crossingMarks(set, 1.9) }
        caps.set(0.25 + 0.75 * rg(t, 0, 6))
        while (bi < BR.length && t >= BR[bi]) { const bt = pel.socket('billTip'); pel.object.updateMatrixWorld(true); if (bt) { bt.getWorldPosition(_tmp2); FL(_tmp2); breath.emit(BR[bi], _tmp2, V(-0.4, 0.5, 0.9), 7, { speed: 0.35, life: 0.9, size: 0.2 }) } bi++ }
        const lids = 0.32 + 0.1 * Math.sin(t * 0.9) + ((t % 2.6) > 2.35 ? 0.6 : 0)
        const look = t < 3.4 ? FL(pel.object.localToWorld(_look.set(0.3, 0.1, 0.3))) : _look.set(-1.5, 0.3, 3.0)
        pel.update(dt || 1 / 240, { action: 'lie', emotion: { tired: 0.45, sad: 0.7 }, lids: -0.25 + 0.35 * clamp((lids - 0.3) / 0.6), headPose: C08_HEAD, wing: { L: { spread: 0.5, raise: -0.5 } } })
        placeChick(nano, pel, t, 0)
        nano.update(dt || 1 / 240, { action: 'sit', emotion: { fear: 0.9 }, look: _tmp.set(-3, 0.4, 3), lids: 0.3 })
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.2, 0.0, 2, true)
        for (const p of fx) p.update(t); breath.update(t)
      },
      post(t) { return { exposure: 0.95, sat: 0.75, lift: [0.0, 0.01, 0.03], gain: [0.85, 0.95, 1.16], vignette: 0.55, grain: 0.05, bloom: 0.9 } },
      dispose() { disposeAll([...fx, breath, caps, pel, nano, bike, set]) },
    }
  },
}

// ================================================================================================ C09
const ADD = ' through a volcano'
const typeAt = (() => { const o = []; let t = 1.75; for (let i = 0; i < ADD.length; i++) { o.push(t); t += 0.085 + 0.05 * hash(i * 3.3) + (ADD[i] === ' ' ? 0.07 : 0) } return o })()
export const C09 = {
  events: [
    { t: 0.0, type: 'wind', dur: 5, gain: 0.5 }, { t: 0.45, type: 'glitch', dur: 0.4, gain: 0.35 }, { t: 1.15, type: 'tick', gain: 0.5 },
    ...typeAt.map((t, i) => ({ t, type: 'type', gain: 0.55 + 0.2 * ((i * 7) % 3) / 2, pan: -0.1 + 0.2 * ((i * 5) % 4) / 3 })),
    { t: 3.55, type: 'zap', gain: 0.5 }, { t: 3.2, type: 'growl', dur: 1.2, gain: 0.4 }, { t: 2.5, type: 'chirp', gain: 0.35 }, { t: 4.4, type: 'heart', gain: 0.9 },
  ],
  build(k, shot) {
    const scene = new THREE.Scene()
    useFlip(true)
    const G = new THREE.Group(); G.rotation.y = Math.PI; scene.add(G)
    const set = crossingSet(k, scene, shot)
    coldLights(k, scene, shot, [0, 0, 0.3])
    const warm = new THREE.PointLight(0xbfe4ff, 0, 14, 2); warm.position.set(-1.0, 3.2, 2.4); G.add(warm)
    const pel = makePelican(k, 'hero', 1); G.add(pel.object); pel.setBandage({ wingL: true, head: false })
    const nano = makePelican(k, 'chick', 2); G.add(nano.object)
    const bike = makeBike(k, 'kid'); G.add(bike.root); wreckBike(bike)
    poseBike(bike, { x: 1.4, y: 0.14, z: -2.4, yaw: 1.4, pitch: 0, roll: 1.42, wheel: 0, crank: 0.4 })
    const fx = snowFall(k, G, set, shot.dur, 81)
    const breath = makePS(k, G, set, 'dust', 160, 85, [0.95, 0.98, 1.0])
    const BR = [0.5, 1.9, 3.3, 4.6]; let bi = 0, stamped = false, shedT = 0
    const caps = snowCaps(pel, bike)
    const warmG = new THREE.PointLight(0xaee0ff, 0, 5, 2); warmG.position.set(-0.7, 0.3, 0.7); G.add(warmG)
    const posT = new Track([[0, 1.55, 0.44, 1.1], [2.2, 2.0, 0.34, 0.75], [4.0, 1.6, 0.3, 2.0], [5, 1.5, 0.3, 2.8]])
    const lookT = new Track([[0, 0.75, 0.06, -0.32], [2.2, 0.8, 0.24, -0.2], [4.0, 0.4, 0.6, 0.0], [5, 0.4, 0.62, 0.0]])
    const fovT = new Track([[0, 22], [3, 28], [5, 30]])
    const st = { glow: 0 }
    pel.object.position.set(0, set.heightAt(0, 0), 0)
    return {
      scene, reset() { pel.reset(); nano.reset(); breath.reset(); bi = 0; stamped = false; shedT = 0; set.reset?.() },
      update(t, dt) {
        set.update(t)
        if (!stamped) { stamped = true; crossingMarks(set, 1.9) }
        const w = sm(rg(t, 2.0, 4.2)), a = sm(rg(t, 1.9, 3.3))
        caps.set(1 - sm(rg(t, 2.3, 3.6)))
        pel.object.updateMatrixWorld(true)
        while (bi < BR.length && t >= BR[bi]) { const bt = pel.socket('billTip'); if (bt) { bt.getWorldPosition(_tmp2); FL(_tmp2); breath.emit(BR[bi], _tmp2, V(-0.4, 0.5, 0.9), 7, { speed: 0.35, life: 0.9, size: 0.2 }) } bi++ }
        // snow sheds off his back and wing as he rises
        while (shedT < 3.9 && t >= Math.max(2.3, shedT)) { const so = pel.socket('back'); if (so) { so.getWorldPosition(_tmp2); FL(_tmp2); breath.emit(Math.max(2.3, shedT), _tmp2, V(0, -0.2, 0.3), 12, { speed: 0.5, life: 0.8, size: 0.55, spread: 2.2, area: 0.18 }) } shedT = Math.max(2.3, shedT) + 0.13 }
        pel.object.rotation.y = lerp(1.9, 0.9, sm(rg(t, 2.0, 4.0)))
        const lids = lerp(0.35, 0.0, sm(rg(t, 0.9, 2.2))) + (t > 3.2 ? 0.3 * sm(rg(t, 3.2, 3.8)) : 0)
        const camP = _tmp2.set(1.5, 0.35, 2.8)
        pel.update(dt || 1 / 240, {
          actionMix: { lie: 1 - w, stand: w }, headPose: w < 1 ? { hp: lerp(0.3, 0.275, w), hr: 0.3 * (1 - w) } : undefined, emotion: { tired: (1 - a) * 0.45, sad: (1 - a) * 0.7, anger: a * 1.25 }, lids: -0.25 * (1 - a) + 0.15 * a, look: t < 3.2 ? _look.set(2.6, 5.5, 2.4) : _look.copy(camP),
          wing: { L: { spread: lerp(0.5, 0.1, w), raise: lerp(-0.5, 0, w) } },
        })
        placeChick(nano, pel, t, 1.3)
        nano.update(dt || 1 / 240, { action: 'sit', emotion: { fear: 0.6, hunger: 0 }, look: _tmp.set(-1.2, 6, -7), lids: 0 })
        warm.intensity = 2.5 * sm(rg(t, 3.3, 3.7)) * (0.9 + 0.1 * Math.sin(t * 30))
        warmG.intensity = 1 * sm(rg(t, 2.8, 3.8)) * (0.9 + 0.1 * Math.sin(t * 27))
      },
      camera(t, cam) {
        shootTrack(k, cam, t, posT, lookT, fovT, 1.1, 0.0, 3, true)
        for (const p of fx) p.update(t); breath.update(t)
      },
      overlay(t, o) {
        const g = o.g
        const a = sm(rg(t, 0.35, 0.85)) * (t > 4.75 ? 1 - rg(t, 4.75, 5.0) : 1)
        if (a <= 0) return
        const size = 40, y = 215
        { const gr = g.createLinearGradient(0, y - 60, 0, y + 60); gr.addColorStop(0, 'rgba(8,16,40,0)'); gr.addColorStop(0.5, `rgba(8,16,40,${0.42 * a})`); gr.addColorStop(1, 'rgba(8,16,40,0)'); g.fillStyle = gr; g.fillRect(0, y - 60, 1920, 120) }
        const flick = t > 1.0 && t < 1.7 ? (0.6 + 0.4 * Math.sin(t * 90) > 0.5 ? 1 : 0.35) : 1
        let n = 0; while (n < ADD.length && t >= typeAt[n]) n++
        const full = PROMPT + ADD
        const jit = t > 0.35 && t < 0.75 ? 6 * Math.sin(t * 160) : 0
        const r = o.prompt(full, PROMPT.length + n, t, { size, y, alpha: a * flick, x: undefined, cursor: t > 0.9, solidCursor: n > 0 && n < ADD.length, glow: 1.2, shadow: 'rgba(160,255,200,0.55)' })
        if (n > 0) {
          g.save(); g.font = `${size}px ${MONO}`; g.textBaseline = 'middle'
          const bw = g.measureText(PROMPT).width
          g.fillStyle = `rgba(255,170,70,${a})`; g.shadowColor = 'rgba(255,110,30,0.9)'; g.shadowBlur = 26
          g.fillText(ADD.slice(0, n), r.x0 + bw, y); g.restore()
        }
        // the prompt's light, mirrored in the snow
        { g.save(); g.font = `${size}px ${MONO}`; g.textBaseline = 'middle'; const full2 = PROMPT + ADD.slice(0, n), w2 = g.measureText(PROMPT + ADD).width; const x2 = 960 - w2 / 2
          const gr2 = g.createLinearGradient(0, 700, 0, 840); gr2.addColorStop(0, `rgba(255,190,120,${0.22 * a})`); gr2.addColorStop(1, 'rgba(255,190,120,0)')
          g.beginPath(); g.rect(0, 700, 1920, 140); g.clip(); g.translate(0, 700); g.scale(1, -1.7); g.fillStyle = gr2; g.fillText(full2, x2, -0.1); g.restore() }
        if (t > 3.5 && t < 3.9) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(190,230,255,${0.1 * (1 - (t - 3.5) / 0.4)})`; g.fillRect(0, 0, 1920, 1080); g.restore() }
      },
      post(t) { return { exposure: 0.97, sat: 0.8, lift: [0.0, 0.008, 0.03], gain: [0.9, 0.97, 1.12], vignette: 0.55, grain: 0.05, bloom: 1.0 } },
      dispose() { disposeAll([...fx, breath, caps, pel, nano, bike, set]) },
    }
  },
}
