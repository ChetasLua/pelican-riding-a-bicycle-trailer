// LANE A — cold open + Act I (A02 … A16), world `ember`.
// Every shot: events (shot-local seconds, same constants as the animation) + build(k, shot) -> { scene, reset, update, camera, post, overlay, dispose }.
// The film replays update() from 0 on a backwards seek, so every sim here is a pure function of the update sequence.
import { PROMPT } from '../timeline.js'
import { supportTable, axleHeight } from '../phys/wheelshape.js'

const PI = Math.PI
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const lerp = (a, b, t) => a + (b - a) * t
const sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const rg = (t, a, b) => clamp((t - a) / (b - a))
const bump = (t, c, w) => { const x = (t - c) / w; return Math.exp(-x * x) }
const pulse = (t, t0, d) => (t < t0 || t > t0 + d ? 0 : Math.sin((PI * (t - t0)) / d)) // blink-shaped 0..1..0
const hash1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const noise1 = (t, s = 0) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(hash1(i + s * 57.3), hash1(i + 1 + s * 57.3), u) * 2 - 1 }

// Catmull-Rom / Hermite spline through keyframes [[t,[v...]],...]; one-sided slopes at the ends unless {ease}.
function spline(keys, o = {}) {
  const n = keys.length, T = keys.map((q) => q[0]), V = keys.map((q) => q[1]), D = V[0].length
  const m = V.map((v, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return v.map((_, c) => ((o.ease && (i === 0 || i === n - 1)) || a === b ? 0 : (V[b][c] - V[a][c]) / (T[b] - T[a]))) })
  return (t, out = new Array(D)) => {
    if (t <= T[0]) { for (let c = 0; c < D; c++) out[c] = V[0][c]; return out }
    if (t >= T[n - 1]) { for (let c = 0; c < D; c++) out[c] = V[n - 1][c]; return out }
    let i = 0; while (i < n - 2 && t >= T[i + 1]) i++
    const h = T[i + 1] - T[i], u = (t - T[i]) / h, u2 = u * u, u3 = u2 * u
    const a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u, c2 = -2 * u3 + 3 * u2, d = u3 - u2
    for (let c = 0; c < D; c++) out[c] = a * V[i][c] + b * h * m[i][c] + c2 * V[i + 1][c] + d * h * m[i + 1][c]
    return out
  }
}
// Camera path: keys [[t, px,py,pz, lx,ly,lz, fov], ...]
function camPath(keys, o) {
  const f = spline(keys.map((q) => [q[0], q.slice(1)]), o), buf = new Array(7)
  return (t, cam, kit) => { f(t, buf); kit.aim(cam, [buf[0], buf[1], buf[2]], [buf[3], buf[4], buf[5]], buf[6]); return buf }
}

// =====================================================================================================================
// shared scene machinery
// =====================================================================================================================
const KEY_SUN = [-0.8, 0.3, -0.45] // low sun from camera-left/behind: rim on the pelican, face lifted by the fill

let lastStage = null
function makeStage(k, shot, o = {}) {
  const { THREE, kit } = k
  const scene = new THREE.Scene()
  const set = k.sets.buildSet(shot.world, scene, {})
  // Everything I author lives in the "shot frame" (camera looks toward -Z at the sun). The group W turns that frame by PI so the
  // film sees it looking toward world +Z; cameras are turned the same way in wrap() at the bottom of this file.
  const W = new THREE.Group(); W.rotation.y = Math.PI; scene.add(W)
  const nz = (a) => [-a[0], a[1], -a[2]]
  const lights = kit.worldLights(k.stage, scene, shot.world, {
    focus: nz(o.focus || [0, 0, 0]), shadowSize: o.shadow ?? 4.5, sunDir: nz(o.sunDir || KEY_SUN), sun: o.sun ?? 3.4, hemi: o.hemi ?? 0.55, env: o.env ?? 1, fog: o.fog,
  })
  if (o.sunColor) lights.sun.color.set(o.sunColor)
  const fill = new THREE.DirectionalLight(o.fillColor ?? 0xffe0bd, o.fill ?? 0.9)
  fill.position.set(...nz(o.fillDir || [2.5, 2.2, 7])); scene.add(fill)
  const H = (x, z) => set.heightAt(-x, -z)
  const ns = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  let ni = 0
  const ground = (x, z) => { const n = ns[ni = (ni + 1) & 3]; set.normalAt(-x, -z, n); return { y: set.heightAt(-x, -z), nx: -n.x, ny: n.y, nz: -n.z } }
  const disposables = []
  // interaction marks: the shot frame is the world turned by PI, so x,z flip and headings gain PI
  const G = set.ground
  const mark = {
    track: (x, z, yaw, w = 0.05, d = 0.7) => G?.track(-x, -z, yaw + Math.PI, w, d),
    foot: (x, z, yaw, size = 0.16, d = 0.8) => G?.foot(-x, -z, yaw + Math.PI, size, d),
    stamp: (x, z, r = 0.3, d = 0.8, rz = r, yaw = 0) => G?.stamp(-x, -z, r, d, rz, yaw + Math.PI),
    ring(x, z, radius, n = 20, r = 0.12, d = 0.6) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; G?.stamp(-(x + Math.cos(a) * radius), -(z + Math.sin(a) * radius), r, d, r * 0.7, a) } },
  }
  const S = { k, THREE, kit, scene, W, set, lights, fill, H, ground, mark, disposables }
  lastStage = S
  return S
}

function makePel(S, variant = 'hero', seed = 1) {
  const pel = S.k.pelican.createPelican({ variant, seed })
  S.W.add(pel.object); S.disposables.push(pel)
  const T = S.THREE, cv = (v) => (v && v.isVector3 ? new T.Vector3(-v.x, v.y, -v.z) : v), orig = pel.update.bind(pel)
  pel.update = (dt, st) => { // targets are authored in the shot frame, the rig wants world vectors
    const o = { ...st }
    if (o.look) o.look = cv(o.look)
    if (o.feet) o.feet = { L: cv(o.feet.L), R: cv(o.feet.R) }
    if (o.ride) { const r = {}; for (const q in o.ride) r[q] = cv(o.ride[q]); o.ride = r }
    orig(dt, o)
  }
  return pel
}
function makeBike(S, opts = {}) {
  const bike = S.k.bike.createBike({ kind: 'kid', seed: 3, ...opts })
  S.W.add(bike.object); S.disposables.push(bike)
  const oa = bike.anchors.bind(bike) // anchors come back in the shot frame
  bike.anchors = (out = {}) => { oa(out); for (const q in out) { const v = out[q]; v.x = -v.x; v.z = -v.z } return out }
  return bike
}
function makePS(S, preset, max, seed = 1) {
  const ps = S.k.particles.createParticles(preset, { max, seed })
  ps.ground = S.ground; S.W.add(ps.object); S.disposables.push(ps)
  return ps
}
// Emission schedule that replays identically after reset().
function makeSched() {
  const list = []; let i = 0
  return { add(t, fn) { list.push({ t, fn, done: false }); return this }, reset() { for (const e of list) e.done = false }, run(t) { for (const e of list) if (!e.done && t >= e.t - 1e-9) { e.done = true; e.fn(t) } } }
}
// Exponentially smoothed Vector3 (for gaze targets), deterministic.
class Lag3 {
  constructor(THREE, tau = 0.12) { this.v = new THREE.Vector3(); this.tau = tau; this.init = false }
  reset() { this.init = false }
  step(target, dt) { if (!this.init) { this.v.copy(target); this.init = true } else this.v.lerp(target, 1 - Math.exp(-dt / this.tau)); return this.v }
}
// Calls pelican.update at ~60 Hz from the fixed 240 Hz steps; the state callback runs only when the pelican is stepped.
const PEL_RATE = 1 / 60
function pelStepper(pel, fn) {
  let acc = 0
  return {
    reset() { acc = 0 },
    step(t, dt, force = false) { acc += dt; if (force || acc >= PEL_RATE - 1e-9) { const d = Math.max(acc, 1e-3); const st = fn(t, d); if (st) pel.update(d, st); acc = 0 } },
  }
}
function dispose(S, extra = []) { return () => { for (const d of [...S.disposables, ...extra]) { try { d.dispose?.() } catch {} } try { S.set.dispose() } catch {} } }

function hudBig(o, text, a = 1) {
  const g = o.g; g.save(); g.font = '58px "DejaVu Sans Mono", Menlo, monospace'; g.textBaseline = 'middle'
  g.shadowColor = 'rgba(160,255,200,0.7)'; g.shadowBlur = 16; g.fillStyle = `rgba(215,255,230,${0.92 * a})`; g.fillText(text, 150, 205); g.restore()
}
// world position of an Object3D expressed in the shot frame
function wpos(o, out) { o.getWorldPosition(out); out.x = -out.x; out.z = -out.z; return out }

// 2D ink drawing used by the paper: a wonky 2024 benchmark SVG (pelican beside, NOT on, the bike).
function drawingCanvas() {
  const W = 1400, Hh = 980
  const c = document.createElement('canvas'); c.width = W; c.height = Hh
  const g = c.getContext('2d')
  g.fillStyle = '#f6f3ea'; g.fillRect(0, 0, W, Hh)
  // paper grain
  for (let i = 0; i < 3500; i++) { const x = hash1(i) * W, y = hash1(i + 9000) * Hh; g.fillStyle = `rgba(120,100,70,${0.025 + 0.03 * hash1(i + 400)})`; g.fillRect(x, y, 1 + hash1(i + 77) * 2, 1) }
  let sd = 1
  const jit = (a) => (hash1(sd++) - 0.5) * a
  const wob = (pts, close, w = 7, col = '#111', fill = null, a = 5) => {
    g.beginPath()
    const q = pts.map(([x, y]) => [x + jit(a), y + jit(a)])
    if (close && q.length > 3) { // smooth blob through midpoints
      const m = (A, B) => [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], n = q.length
      const s0 = m(q[n - 1], q[0]); g.moveTo(s0[0], s0[1])
      for (let i = 0; i < n; i++) { const c = q[i], e = m(q[i], q[(i + 1) % n]); g.quadraticCurveTo(c[0], c[1], e[0], e[1]) }
    } else q.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)))
    if (close) g.closePath()
    if (fill) { g.fillStyle = fill; g.fill() }
    g.lineWidth = w * 1.35; g.strokeStyle = col; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke()
  }
  const circle = (cx, cy, r, w = 7, fill = null, col = '#111') => { const pts = []; for (let i = 0; i <= 22; i++) { const a = (i / 22) * PI * 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]) } wob(pts, true, w, col, fill, 4) }
  // sun + ground line + grass ticks
  circle(1130, 170, 80, 6, '#ffc83a')
  wob([[40, 800], [420, 790], [900, 808], [1360, 796]], false, 6, '#2a7a3a', null, 6)
  for (let i = 0; i < 9; i++) { const x = 90 + i * 150 + jit(40); wob([[x, 800], [x + jit(14), 770], [x + 14, 800]], false, 5, '#2a7a3a', null, 3) }
  // the pelican: a white blob with a bill-triangle, no neck to speak of
  wob([[170, 640], [200, 470], [320, 380], [450, 400], [520, 520], [560, 640], [470, 780], [290, 790]], true, 8, '#111', '#fbfaf5', 10)
  wob([[455, 420], [560, 345], [610, 330], [610, 380], [545, 470]], true, 7, '#111', '#fbfaf5', 6) // head
  wob([[600, 345], [850, 410], [610, 405]], true, 7, '#111', '#ff9a2e', 4) // bill
  circle(548, 372, 12, 4, '#111')
  wob([[610, 405], [740, 470], [660, 500]], true, 5, '#111', '#ffb04d', 4) // pouch
  wob([[300, 790], [296, 860]], false, 8, '#ff7a1a', null, 3); wob([[400, 790], [410, 862]], false, 8, '#ff7a1a', null, 3)
  wob([[250, 560], [150, 520], [180, 650]], true, 6, '#111', '#e9e6dd', 5) // wing
  // the bicycle: two circles and a triangle, no chain, pedals nowhere near anything
  circle(850, 720, 100, 7); circle(1160, 720, 100, 7)
  wob([[850, 720], [985, 560], [1160, 720]], false, 7, '#c0281c', null, 6)
  wob([[985, 560], [1010, 720], [850, 720]], false, 7, '#c0281c', null, 6)
  wob([[955, 545], [1040, 540]], false, 8, '#111', null, 3) // seat
  wob([[1160, 720], [1120, 530], [1175, 512]], false, 7, '#111', null, 3) // fork + bars
  wob([[1010, 800], [1050, 800]], false, 9, '#111', null, 3); wob([[780, 590], [830, 590]], false, 9, '#111', null, 3) // pedals, lost
  g.strokeStyle = 'rgba(150,140,125,0.9)'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, Hh - 10)
  g.font = '28px monospace'; g.fillStyle = 'rgba(60,60,60,0.55)'; g.fillText('pelican_on_a_bicycle_v0.1.svg', 36, 944)
  return c
}

// The sheet of paper: 2.0 x 1.4 m, flexible, lying flat = rotation.x -90deg (drawing upright for a camera at +Z).
function makePaper(S) {
  const { THREE } = S
  const W = 2.0, Hh = 1.4, nx = 22, ny = 16
  const geo = new THREE.PlaneGeometry(W, Hh, nx, ny)
  const base = geo.attributes.position.array.slice()
  const tex = new THREE.CanvasTexture(drawingCanvas()); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 })
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true
  S.W.add(mesh); S.disposables.push({ dispose() { geo.dispose(); mat.dispose(); tex.dispose() } })
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), qbase = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -PI / 2)
  const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1)
  return {
    mesh, W, Hh,
    pose(x, y, z, roll, pitch, yaw) {
      mesh.position.set(x, y, z)
      qa.setFromAxisAngle(AY, yaw); qb.setFromAxisAngle(AZ, roll); qc.setFromAxisAngle(AX, pitch)
      mesh.quaternion.copy(qa).multiply(qb).multiply(qc).multiply(qbase)
    },
    // flex: wave amplitude (m), curl: cup, lift: wind lifting the corner at (-x,-y)
    flex(T, amp, curl = 0, lift = 0) {
      const p = geo.attributes.position.array
      for (let i = 0; i < p.length; i += 3) {
        const x = base[i], y = base[i + 1], u = x / W, v = y / Hh
        const edge = 0.35 + 0.65 * (Math.abs(u) * 1.6 + Math.abs(v) * 1.6) / 1.6
        let w = amp * edge * (0.62 * Math.sin(5.2 * u + 6.3 * T + 0.8) + 0.38 * Math.sin(6.6 * v - 4.6 * T + 1.3 + 2 * u))
        w += curl * (u * u * 1.2 + v * v * 0.5 - 0.18)
        w += lift * Math.max(0, 0.5 - u + (0.5 - v) * 0.4) ** 2 * (0.7 + 0.3 * Math.sin(9 * T + 4 * v))
        p[i + 2] = w
      }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals()
    },
  }
}

// Paper flight A02+A03: T = seconds since A02 start. Landing flat at the origin at T_LAND.
const T_LAND = 7.62
const fallY = spline([[0, [6.9]], [1.2, [5.7]], [2.6, [4.3]], [4.0, [3.0]], [5.2, [1.55]], [6.0, [0.5]], [6.3, [0.14]], [6.6, [0.6]], [6.95, [0.78]], [7.35, [0.28]], [T_LAND, [0.0]]])
function paperFall(T, out) {
  const u = clamp(T / T_LAND), un = Math.pow(1 - u, 0.85)
  const gust = bump(T, 6.75, 0.42)
  const px = (t) => 1.9 * Math.pow(1 - clamp(t / T_LAND), 0.85) * Math.sin(1.9 * t + 0.6) + 0.5 * bump(t, 6.75, 0.42)
  const pz = (t) => 1.0 * Math.pow(1 - clamp(t / T_LAND), 0.85) * Math.cos(1.45 * t) + 0.25 * bump(t, 6.75, 0.5)
  const x = px(T), z = pz(T), e = 0.04
  const vx = (px(T + e) - px(T - e)) / (2 * e), vz = (pz(T + e) - pz(T - e)) / (2 * e)
  const fade = 1 - sm(rg(T, 6.9, 7.55)) // tilt dies as it settles
  out.x = x; out.z = z; out.y = fallY(T)[0]
  out.roll = clamp(-vx * 0.32, -1.0, 1.0) * fade + 0.22 * Math.sin(4.2 * T) * un * fade
  out.pitch = 0.95 * (1 - sm(rg(T, 5.2, 7.3))) + clamp(vz * 0.26, -0.9, 0.9) * fade + 0.18 * Math.sin(3.3 * T + 1) * un * fade
  out.yaw = (0.55 * Math.sin(0.9 * T + 1.0) * un + 0.2 * Math.sin(2.1 * T)) * (1 - sm(rg(T, 6.4, 7.5)))
  out.amp = (0.05 + 0.15 * clamp(Math.hypot(vx, vz) / 1.6)) * (1 - sm(rg(T, 6.6, 7.6)) * 0.85)
  out.curl = 0.25 * Math.abs(out.roll) * fade
  out.gust = gust
  return out
}

// ---- a generic "shot recipe" for the 4 paper / sit scenes shares these constants
const PEL_SIT = { x: -0.45, z: 0.0 }
const BIKE_POS = { x: 0.55, z: -0.08 }

// =====================================================================================================================
// A02 — the sheet falls  (8–12 s)
// =====================================================================================================================
export const A02 = {
  events: [
    { t: 0.0, type: 'wind', gain: 0.6, dur: 4 },
    { t: 0.9, type: 'swoosh', gain: 0.35, pan: -0.4 },
    { t: 2.5, type: 'swoosh', gain: 0.42, pan: 0.4 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 7, sunDir: [-0.2, 0.28, -0.9], fill: 0.5 })
    const { kit } = S
    const paper = makePaper(S)
    const P = {}
    const camK = camPath([[0, 2.2, 2.3, 7.0, 0.3, 4.7, 0, 50], [4, 1.5, 1.2, 6.2, 0.0, 2.2, 0, 50]])
    const place = (T) => {
      paperFall(T, P)
      paper.pose(P.x, S.H(0, 0) + P.y + 0.012, P.z, P.roll, P.pitch, P.yaw)
    }
    const upd = { last: -1 }
    return {
      scene: S.scene,
      reset() { upd.last = -1 },
      update(t, dt) {
        S.set.update(t)
        place(t)
        const q = Math.floor(t * 60)
        if (q !== upd.last) { upd.last = q; paper.flex(t, P.amp, P.curl, 0) }
      },
      camera(t, cam) {
        // look at a smoothed paper position, kept in the upper third as it descends
        let lx = 0, ly = 0
        for (let i = -3; i <= 3; i++) { const q = paperFall(clamp(t + i * 0.2, 0, 8), {}); lx += q.x; ly += q.y } lx /= 7; ly /= 7
        const c = camK(t, cam, kit)
        kit.aim(cam, [c[0], c[1], c[2]], [lx * 0.55 + c[3] * 0.45, ly - 1.9 + 0.7, 0], 50)
        kit.handheld(cam, t, 1.2)
      },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A03 — closer, low: almost lands, gust lifts it, settles at 3.6 s  (12–16 s)
// =====================================================================================================================
export const A03 = {
  events: [
    { t: 0.0, type: 'wind', gain: 0.65, dur: 4 },
    { t: 1.7, type: 'swoosh', gain: 0.4, pan: -0.3 },
    { t: 2.2, type: 'sand', gain: 0.25 },
    { t: 2.6, type: 'swoosh', gain: 0.5, pan: 0.3 },
    { t: 3.58, type: 'sand', gain: 0.3 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 6, sunDir: [-0.55, 0.2, -0.8], fill: 0.45 })
    const { kit } = S
    const paper = makePaper(S)
    const dust = makePS(S, 'dust', 64, 4), sand = makePS(S, 'sand', 200, 6)
    const sch = makeSched()
    sch.add(2.17, (t) => sand.emit(t, new S.THREE.Vector3(0.1, S.H(0.1, 0.3) + 0.02, 0.3), new S.THREE.Vector3(0.6, 0.5, 0.2), 18, { area: 0.5, speed: 0.8, size: 0.9 }))
    sch.add(3.58, (t) => { dust.emit(t, new S.THREE.Vector3(0.15, S.H(0, 0) + 0.02, 0.1), new S.THREE.Vector3(0.7, 0.35, 0.1), 10, { area: 0.8, size: 1.3 }); sand.emit(t, new S.THREE.Vector3(0.0, S.H(0, 0) + 0.02, 0.0), new S.THREE.Vector3(0.7, 0.4, 0.1), 24, { area: 0.9, speed: 0.7 }) })
    const P = {}
    const upd = { last: -1 }
    const camK = camPath([[0, -2.4, 0.5, 3.2, -0.2, 2.4, 0, 46], [2.2, -1.9, 0.34, 2.8, 0.0, 0.8, 0, 42], [4, -1.0, 0.2, 1.8, 0.2, 0.15, 0.05, 36]])
    const wind = 1
    return {
      scene: S.scene,
      reset() { upd.last = -1; sch.reset(); dust.reset(); sand.reset() },
      update(t, dt) {
        const T = 4 + t
        S.set.update(shot.start + t)
        paperFall(T, P)
        paper.pose(P.x, S.H(0, 0) + P.y + 0.012, P.z, P.roll, P.pitch, P.yaw)
        const q = Math.floor(t * 60)
        if (q !== upd.last) {
          upd.last = q
          const settled = sm(rg(T, 7.3, 7.7))
          // after landing a corner keeps lifting in the breeze
          paper.flex(T, P.amp + 0.012 * settled, P.curl, 0.35 * settled * (0.6 + 0.4 * Math.sin(T * 3.1)))
        }
        sch.run(t); dust.update(t); sand.update(t)
      },
      camera(t, cam) {
        const T = 4 + t
        paperFall(T, P)
        const c = camK(t, cam, kit)
        const lx = lerp(P.x, 0.0, 0.25), ly = Math.max(0.12, P.y * 0.8 + 0.1)
        kit.aim(cam, [c[0], c[1], c[2]], [lx, ly + S.H(0, 0), P.z * 0.5], c[6])
        kit.handheld(cam, t, 1.3)
      },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A04 — SLAP: the drawing inflates into PEL + the wrong bike  (16–20 s)
// =====================================================================================================================
const A04_RELEASE = 1.5 // paper gets blown away
// shared sitting-pelican controller for A04 / A05
function sitScene(k, shot, mode) {
  const S = makeStage(k, shot, { shadow: 4, sunDir: [-0.75, 0.28, -0.5], fill: 1.0 })
  const { THREE, kit } = S
  const pel = makePel(S, 'hero', 1)
  const bike = makeBike(S, { seed: 3 })
  bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0, flat: mode === 'A04' ? 1 : 0 })
  const paper = mode === 'A04' ? makePaper(S) : null
  const sand = makePS(S, 'sand', 900, 11), dust = makePS(S, 'dust', 80, 12)
  sand.tint.setRGB(1.3, 1.08, 0.82); dust.tint.setRGB(1.25, 1.05, 0.82)
  const sch = makeSched()
  const gy0 = S.H(PEL_SIT.x, PEL_SIT.z)
  const springY = new kit.Spring(0.04, 2.5, 0.42), springX = new kit.Spring(0.04, 3.2, 0.5), springR = new kit.Spring(0, 2.0, 0.9)
  const look = new Lag3(THREE, 0.10)
  const lookT = new THREE.Vector3(), anch = {}, tmp = new THREE.Vector3(), camPos = new THREE.Vector3()
  const wheelHub = new THREE.Vector3(), crankP = new THREE.Vector3()
  // bike stands on its flats, profile to the camera (facing +X)
  bike.object.position.set(BIKE_POS.x, S.H(BIKE_POS.x, BIKE_POS.z), BIKE_POS.z); bike.object.rotation.set(0, PI / 2, 0)
  if (mode === 'A04') {
    sch.add(0.0, () => { // the slap leaves the sheet's own imprint, torn at the corners
      S.mark.stamp(0, 0, 0.95, 0.5, 0.68, 0)
      for (const [cx, cz] of [[-0.9, -0.62], [0.9, -0.62], [-0.9, 0.62], [0.9, 0.62]]) S.mark.stamp(cx, cz, 0.22, 0.8, 0.12, 0.5)
    })
    sch.add(0.22, () => { S.mark.ring(PEL_SIT.x, PEL_SIT.z, 0.62, 18, 0.16, 0.75); S.mark.ring(PEL_SIT.x, PEL_SIT.z, 0.95, 24, 0.12, 0.45) }) // sand pushed out as he inflates
    sch.add(0.3, (t) => sand.emit(t, new THREE.Vector3(PEL_SIT.x, S.H(PEL_SIT.x, 0) + 0.04, PEL_SIT.z), new THREE.Vector3(0, 0.25, 1), 140, { area: 0.8, speed: 1.9, size: 2.6, spread: 1.5 }))
    sch.add(0.0, (t) => {
      sand.emit(t, new THREE.Vector3(0, S.H(0, 0) + 0.03, 0), new THREE.Vector3(0.1, 1, 0.5), 520, { area: 1.0, speed: 1.8, size: 3.0, spread: 1.2 })
      dust.emit(t, new THREE.Vector3(0, S.H(0, 0) + 0.04, 0.1), new THREE.Vector3(0.2, 1, 0.6), 40, { area: 1.0, speed: 1.2, size: 1.8 })
    })
    sch.add(1.45, (t) => dust.emit(t, new THREE.Vector3(0.2, S.H(0, 0) + 0.03, 0), new THREE.Vector3(1, 0.4, 0), 10, { area: 0.7, speed: 1.0 }))
  }
  const P = { y: 0 }
  const paperAt = (t, o) => {
    const g0 = S.H(0, 0) + 0.012
    if (t < A04_RELEASE) { o.x = 0; o.y = g0 + 0.05 * bump(t, 0.05, 0.1); o.z = 0; o.roll = 0; o.pitch = 0; o.yaw = 0; o.amp = 0.1 * Math.exp(-t * 7); o.curl = 0; o.lift = 0.3 * sm(rg(t, 0.9, A04_RELEASE)); return o }
    const u = t - A04_RELEASE
    o.x = -(0.2 * u + 1.25 * u * u); o.y = g0 + 0.5 * Math.pow(u, 1.5) + 0.04; o.z = -0.5 * u * u - 0.05 * u; o.roll = 1.9 * u; o.pitch = 0.5 * u + 0.8 * Math.sin(u * 3.5) * u; o.yaw = 0.6 * u
    o.amp = 0.14; o.curl = 0.3; o.lift = 0.3; return o
  }
  function pelState(t, dt) {
    // inflate (A04 only): profile cut-out pops up from the drawing, then thickens and turns to us
    let sy = 1, sx = 1, yaw = 0.42
    if (mode === 'A04') {
      springY.step(1, 1 / 60); springX.step(t > 0.1 ? 1 : 0.04, 1 / 60)
      sy = Math.max(0.03, springY.x); sx = Math.max(0.03, springX.x)
      yaw = lerp(PI / 2 + 0.05, 0.42, sm(rg(t, 0.25, 1.15)))
      bike.set({ flat: 1 - sm(rg(t, 0.0, 0.8)) })
    }
    pel.object.position.set(PEL_SIT.x, gy0, PEL_SIT.z)
    pel.object.rotation.set(0, yaw, 0); pel.object.scale.set(sx, sy, lerp(0.15, 1, Math.min(1, sy)) * (sy > 1 ? sy : 1))
    pel.object.updateMatrixWorld(true)
    // gaze: dazed ahead -> bike (A04 ~2.0 s) ; A05: wheel -> floating pedals -> lens
    bike.anchors(anch)
    const wheelF = anch.wheelF
    if (mode === 'A04') {
      const toBike = sm(rg(t, 1.85, 2.3))
      lookT.set(0.4, gy0 + 0.55, 6); tmp.copy(wheelF).add(new THREE.Vector3(0, 0.15, 0)); lookT.lerp(tmp, toBike)
    } else {
      const parts = bike.parts(); wpos(parts.crank, crankP)
      const toLens = sm(rg(t, 0.98, 1.18))
      const gaze = sm(rg(t, 0.32, 0.62))
      tmp.copy(wheelF).add(new THREE.Vector3(0, 0.1, 0)); lookT.copy(tmp).lerp(crankP, gaze).lerp(camPos, toLens)
    }
    const lk = look.step(lookT, dt)
    const blink = mode === 'A04' ? Math.max(pulse(t, 1.05, 0.14), pulse(t, 1.5, 0.14)) : pulse(t, 1.62, 0.2) * 0.9
    const shock = mode === 'A04' ? 0.75 * (1 - sm(rg(t, 0.9, 1.8))) : 0
    const tilt = mode === 'A05' ? sm(rg(t, 0.3, 0.85)) * (1 - sm(rg(t, 0.98, 1.2))) : 0
    return {
      action: 'sit', look: lk, blink,
      emotion: mode === 'A04' ? { shock, tired: 0.25 * sm(rg(t, 1, 2)) } : { tired: 0.55, sad: 0.3, smug: 0.5 * tilt },
      lids: mode === 'A05' ? 0.12 : 0,
      fluff: mode === 'A04' ? 0.85 * Math.exp(-t * 1.6) : 0.0,
      bill: 0.02, wing: { L: { spread: 0.05 }, R: { spread: 0.05 } },
    }
  }
  const stepper = pelStepper(pel, (t, dt) => pelState(t, dt))
  return { S, pel, bike, paper, sand, dust, sch, stepper, look, camPos, paperAt, P, THREE, kit, springY, springX, springR }
}

export const A04 = {
  events: [
    { t: 0.0, type: 'thud', gain: 1.0, pan: 0 },
    { t: 0.02, type: 'sand', gain: 1.0 },
    { t: 0.1, type: 'boing', gain: 0.8, pan: -0.25 },
    { t: 0.3, type: 'boing', gain: 0.5, pan: 0.3 },
    { t: 1.42, type: 'whoosh', gain: 0.55, dur: 0.9, pan: 0.2 },
    { t: 0.0, type: 'wind', gain: 0.4, dur: 4 },
  ],
  build(k, shot) {
    const c = sitScene(k, shot, 'A04')
    const { S, kit, THREE } = c
    const camK = camPath([[0, 0.55, 1.75, 3.8, 0.05, 0.42, 0, 38], [0.7, 0.45, 1.45, 3.3, 0.0, 0.5, 0.0, 36], [4, 0.28, 1.0, 2.5, -0.1, 0.56, 0.05, 32]], {})
    const pp = {}
    let upd = -1
    const reset = () => {
      c.pel.reset(); c.stepper.reset(); c.look.reset(); c.sch.reset(); c.sand.reset(); c.dust.reset()
      c.springY.reset(0.04); c.springX.reset(0.04); upd = -1
    }
    reset()
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        c.paperAt(t, pp)
        c.paper.pose(pp.x, pp.y, pp.z, pp.roll, pp.pitch, pp.yaw)
        if (upd !== Math.floor(t * 60)) { upd = Math.floor(t * 60); c.paper.flex(t * 1.0 + 20, pp.amp, pp.curl, pp.lift) }
        c.camPos.set(0.4, 0.5, 1.7)
        c.sch.run(t)
        c.stepper.step(t, dt, dt === 0)
        c.bike.update(dt)
        c.sand.update(t); c.dust.update(t)
      },
      camera(t, cam) {
        camK(t, cam, kit); c.camPos.copy(cam.position)
        kit.handheld(cam, t, 1.3)
        kit.shake(cam, t, 0.03 * Math.exp(-t * 6), 13, 4)
      },
      post: (t) => ({ bars: 0.1, grain: 0.04, flash: 0.28 * Math.exp(-t * 14), shake: [0.006 * Math.exp(-t * 9) * Math.sin(t * 90), 0.01 * Math.exp(-t * 9) * Math.cos(t * 71)] }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A05 — deadpan: bike, then the lens  (20–22 s)
// =====================================================================================================================
export const A05 = {
  events: [{ t: 0.0, type: 'wind', gain: 0.3, dur: 2 }, { t: 1.05, type: 'tick', gain: 0.35 }],
  build(k, shot) {
    const c = sitScene(k, shot, 'A05')
    const { S, kit } = c
    const camK = camPath([[0, 1.2, 0.6, 2.35, -0.3, 0.7, 0.0, 30], [2, 0.95, 0.58, 2.0, -0.4, 0.72, 0.0, 27]], {})
    const reset = () => { c.pel.reset(); c.stepper.reset(); c.look.reset() }
    reset()
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        c.stepper.step(t, dt, dt === 0)
        c.bike.update(dt)
      },
      camera(t, cam) { camK(t, cam, kit); c.camPos.copy(cam.position); kit.handheld(cam, t, 1.2) },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A06 — climbs on, pushes off: three clunks (0.51 / 0.96 / 1.50), tips slowly, falls  (22–24 s)
// =====================================================================================================================
const A06 = {}
export { A06 }
A06.events = [
  { t: 0.0, type: 'whoosh', gain: 0.3, dur: 0.5, pan: -0.3 },
  { t: 0.14, type: 'sand', gain: 0.25 }, { t: 0.34, type: 'sand', gain: 0.25 },
  { t: 0.51, type: 'clunk', gain: 1.0, pan: -0.1 },
  { t: 0.96, type: 'clunk', gain: 0.8, pan: 0.0 },
  { t: 1.5, type: 'clunk', gain: 0.85, pan: 0.1 },
  { t: 1.69, type: 'thud', gain: 1.0, pan: 0.2 }, { t: 1.7, type: 'sand', gain: 0.9, pan: 0.2 },
  { t: 1.78, type: 'boing', gain: 0.35, pan: 0.2 },
]
const A06_T0 = 1.0, A06_IMP = 0.75, A06_SK = 0.12, A06_V = 0.9, A06_PHI = 1.44
A06.build = function (k, shot) {
  const S = makeStage(k, shot, { shadow: 5, sunDir: [-0.7, 0.3, -0.45], fill: 1.0 })
  const { THREE, kit } = S
  const pel = makePel(S, 'hero', 1), bike = makeBike(S, { seed: 3 })
  bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0 })
  const FLAT = () => ({ y: 0, nx: 0, ny: 1, nz: 0 })
  const sand = makePS(S, 'sand', 900, 21), dust = makePS(S, 'dust', 90, 22)
  sand.tint.setRGB(1.3, 1.08, 0.82); dust.tint.setRGB(1.25, 1.05, 0.82)
  const sch = makeSched()
  const X0 = -0.6, Z0 = 0.0
  let lastM = -1
  const anch = {}, ride = {}, feet = { L: new THREE.Vector3(), R: new THREE.Vector3() }
  let sim = null, injected = false, hit = false
  const look = new Lag3(THREE, 0.1), lookT = new THREE.Vector3()
  const mkSim = () => {
    sim = k.bikesim.createBikeSim({ ground: FLAT, x: X0, z: Z0, yaw: PI / 2, roundness: 0, seed: 5, speed: A06_V, phaseF: A06_PHI })
    sim.state.wheelR = A06_PHI; injected = false; hit = false
  }
  const gx = (x, z) => S.H(x, z)
  const placeBike = () => {
    sim.applyTo(bike)
    bike.object.position.y += gx(sim.state.x, sim.stateZ ?? sim.state.z)
  }
  const stepper = pelStepper(pel, (t, dt) => {
    const s = sim.state
    bike.object.updateMatrixWorld(true); bike.anchors(anch)
    pel.object.position.copy(bike.object.position); pel.object.quaternion.copy(bike.object.quaternion)
    ride.seat = anch.seat; ride.gripL = anch.gripL; ride.gripR = anch.gripR
    // feet: scoot along the sand for the first half second, then tucked and coasting, then a hopeless dab on the low side
    const hd = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)), rt = new THREE.Vector3(hd.z, 0, -hd.x) // rider's right = world +Z when heading +X
    const scoot = 1 - sm(rg(t, 0.5, 0.62))
    for (const [sd, sgn, ph] of [['L', -1, 0.0], ['R', 1, 0.5]]) {
      const f = feet[sd]
      const c = ((t * 2.0 + ph) % 1 + 1) % 1 // stride phase
      const stance = c < 0.62
      const back = stance ? lerp(0.12, -0.3, c / 0.62) : lerp(-0.3, 0.12, sm((c - 0.62) / 0.38))
      const lift = stance ? 0 : 0.14 * Math.sin(PI * (c - 0.62) / 0.38)
      const sx = s.x + hd.x * back + rt.x * 0.17 * sgn, sz = s.z + hd.z * back + rt.z * 0.17 * sgn
      const tuck = { x: s.x + hd.x * 0.28 + rt.x * 0.2 * sgn, z: s.z + hd.z * 0.28 + rt.z * 0.2 * sgn, y: 0.34 }
      const ground0 = gx(sx, sz) + lift
      f.set(lerp(tuck.x, sx, scoot), lerp(tuck.y + gx(tuck.x, tuck.z), ground0, scoot), lerp(tuck.z, sz, scoot))
      if (sd === 'R') { // the lean side: stab for the ground as the bike goes
        const dab = sm(rg(t, 1.3, 1.55))
        const gxx = s.x + hd.x * 0.05 + rt.x * 0.46, gzz = s.z + hd.z * 0.05 + rt.z * 0.46
        f.x = lerp(f.x, gxx, dab); f.z = lerp(f.z, gzz, dab); f.y = lerp(f.y, gx(gxx, gzz) + 0.02, dab)
      }
    }
    ride.pedalL = undefined; ride.pedalR = undefined
    const falling = sm(rg(s.lean, 0.35, 1.0))
    lookT.set(s.x + 2.5, 0.55, s.z)
    const lk = look.step(lookT, dt)
    return {
      actionMix: { ride: 1 - falling * 0.85, tumble: falling * 0.85 }, phase: t * 12, ride, feet, look: lk, lean: 0.05 + 0.2 * (1 - falling),
      emotion: { joy: 0.25 * (1 - rg(t, 0.4, 1.0)), fear: sm(rg(t, 0.95, 1.5)), shock: 0.9 * sm(rg(t, 1.45, 1.7)), pain: 0.8 * sm(rg(s.lean, 1.0, 1.35)) },
      bill: 0.05 + 0.5 * sm(rg(t, 1.3, 1.6)), wing: { L: { spread: 0.1 + 0.8 * falling, flap: 0 }, R: { spread: 0.1 + 0.8 * falling, flap: 0 } },
    }
  })
  // push-off: footprints + kicked sand at every plant, clunk = a puff of sand off both square wheels
  for (const [tt, sd] of [[0.02, 'L'], [0.27, 'R']]) sch.add(tt, (t) => {
    const f = feet[sd]; S.mark.foot(f.x, f.z, PI / 2, 0.2, 0.9)
    sand.emit(t, new THREE.Vector3(f.x, gx(f.x, f.z) + 0.03, f.z), new THREE.Vector3(-1, 0.6, 0.2), 26, { area: 0.1, speed: 1.2, size: 1.8 })
  })
  for (const [tt, g2] of [[0.51, 1.4], [0.96, 1.0], [1.5, 1.1]]) sch.add(tt, (t) => {
    const s = sim.state, hx = Math.sin(s.yaw), hz = Math.cos(s.yaw)
    for (const o of [-0.425, 0.425]) { const x = s.x + hx * o, z = s.z + hz * o; sand.emit(t, new THREE.Vector3(x, gx(x, z) + 0.03, z), new THREE.Vector3(-0.3, 1, 0.5), Math.round(70 * g2), { area: 0.07, speed: 1.3, size: 2.2, spread: 0.9 }); S.mark.stamp(x, z, 0.1, 0.95, 0.2, s.yaw) }
    dust.emit(t, new THREE.Vector3(s.x, gx(s.x, s.z) + 0.05, s.z + 0.1), new THREE.Vector3(-0.2, 0.7, 0.8), 8, { area: 0.4, speed: 0.8, size: 1.6 })
  })
  const reset = () => { mkSim(); pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset(); dust.reset() }
  reset()
  // chase the bike along the sand, then push in at the crash
  const camK = camPath([[0, -0.2, 0.7, 4.3, 0.3, 0.68, 0, 37], [1.5, 1.0, 0.6, 4.0, 1.3, 0.55, 0.1, 35], [2, 1.2, 0.5, 3.4, 1.45, 0.42, 0.3, 31]])
  return {
    scene: S.scene, reset,
    update(t, dt) {
      S.set.update(shot.start + t)
      if (dt > 0) {
        if (!injected && t >= A06_T0) { sim.state.leanRate += A06_IMP; injected = true }
        sim.step(dt, { targetSpeed: A06_V, skill: t < A06_T0 ? 0.9 : A06_SK, steer: 0 })
        const s = sim.state
        if (s.lean > 1.38) { s.lean = 1.38; if (s.leanRate > 0) s.leanRate = -s.leanRate * 0.22 }
        const qm = Math.floor(t * 60)
        if (qm !== lastM) { // square-stepped tracks: a dash wherever a flat sits on the sand
          lastM = qm
          if (s.bumpY < 0.02 && !hit) { const hx = Math.sin(s.yaw), hz = Math.cos(s.yaw); for (const o of [-0.425, 0.425]) S.mark.track(s.x + hx * o, s.z + hz * o, s.yaw, 0.06, 0.9) }
        }
        if (s.lean > 1.3 && !hit) {
          hit = true
          bike.object.updateMatrixWorld(true); bike.anchors(anch)
          const p = anch.seat
          S.mark.stamp(p.x, p.z + 0.15, 0.55, 1.0, 0.3, 0.2); S.mark.stamp(s.x, s.z + 0.05, 0.9, 0.7, 0.12, s.yaw) // body + frame dragged into the dune
          sand.emit(t, new THREE.Vector3(p.x - 0.3, gx(p.x, p.z) + 0.03, p.z + 0.1), new THREE.Vector3(-0.2, 0.7, 0.9), 220, { area: 0.5, speed: 1.6, size: 2.6, spread: 1.0 })
          sand.emit(t, new THREE.Vector3(p.x + 0.1, gx(p.x, p.z) + 0.03, p.z + 0.1), new THREE.Vector3(0.2, 0.8, 0.9), 320, { area: 0.35, speed: 1.6, size: 3.0, spread: 1.1 })
          dust.emit(t, new THREE.Vector3(p.x, gx(p.x, p.z) + 0.04, p.z + 0.1), new THREE.Vector3(0.2, 0.9, 0.8), 18, { area: 0.4, speed: 1.0, size: 1.1 })
        }
      }
      placeBike(); bike.update(dt)
      sch.run(t)
      stepper.step(t, dt, dt === 0)
      sand.update(t); dust.update(t)
    },
    camera(t, cam) {
      camK(t, cam, kit)
      kit.handheld(cam, t, 1.2)
      kit.shake(cam, t, 0.02 * bump(t, 1.72, 0.12), 14, 6)
    },
    post: (t) => ({ bars: 0.1, grain: 0.04, shake: [0.004 * bump(t, 1.7, 0.1) * Math.sin(t * 80), 0.01 * bump(t, 1.7, 0.1) * Math.cos(t * 63)] }),
    dispose: dispose(S),
  }
}

// =====================================================================================================================
// A07 — BRAAM: the prompt in the sky  (24–26 s)
// =====================================================================================================================
export const A07 = {
  events: [
    { t: 0.0, type: 'whoosh', gain: 0.8, dur: 0.7 }, { t: 0.0, type: 'hit', gain: 0.7 }, { t: 0.04, type: 'zap', gain: 0.35, pan: 0.1 },
    { t: 0.0, type: 'wind', gain: 0.35, dur: 2 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 3, sunDir: [-0.25, 0.28, -0.95], fill: 0.35, sun: 4.0 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1)
    const gy = S.H(-0.25, 0)
    const look = new Lag3(THREE, 0.13), lookT = new THREE.Vector3(0.0, 30, -48)
    const sand = makePS(S, 'sand', 120, 31)
    const sch = makeSched()
    sch.add(0.0, (t) => sand.emit(t, new THREE.Vector3(0.35, S.H(0.35, 0.5) + 0.03, 0.5), new THREE.Vector3(-0.3, 0.6, -0.9), 24, { area: 0.5, speed: 1.1 }))
    const stepper = pelStepper(pel, (t, dt) => {
      pel.object.position.set(-0.25, gy, 0.0); pel.object.rotation.set(0, PI + 0.12, 0)
      const lk = look.step(lookT, dt)
      return { action: 'sit', look: lk, blink: pulse(t, 1.35, 0.14), emotion: { shock: 0.7 * (1 - 0.3 * sm(rg(t, 0.4, 1.4))), fear: 0.3 }, bill: 0.18 + 0.1 * Math.sin(t * 5), wing: { L: { spread: 0.08 }, R: { spread: 0.08 } }, fluff: 0.3 * Math.exp(-t * 2) }
    })
    const reset = () => { pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset() }
    reset()
    const camK = camPath([[0, 0.55, 0.17, 1.15, -0.05, 1.05, -1.3, 58], [2, 0.42, 0.2, 1.0, -0.12, 1.12, -1.3, 54]])
    return {
      scene: S.scene, reset,
      update(t, dt) { S.set.update(shot.start + t); sch.run(t); stepper.step(t, dt, dt === 0); sand.update(t) },
      camera(t, cam) { camK(t, cam, kit); kit.handheld(cam, t, 1.6); kit.shake(cam, t, 0.028 * Math.exp(-t * 3.2) + 0.003, 15, 2) },
      post: (t) => ({ bars: 0.1, grain: 0.05, flash: 0.35 * Math.exp(-t * 16), aberr: 0.003 + 0.01 * Math.exp(-t * 5) }),
      overlay(t, o) {
        const kk = clamp(t / 0.9)
        const a = clamp(t / 0.06) * (1 - rg(t, 1.8, 2.0))
        const cut = PROMPT.indexOf(' pelican')
        o.skyPrompt(PROMPT.slice(0, cut), kk, { size: 104, y: 215, alpha: a })
        o.skyPrompt(PROMPT.slice(cut + 1), clamp(kk * 1.1 - 0.05), { size: 104, y: 345, alpha: a })
      },
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A08 — pedalling the floating pedals; the bike leaves without him  (26–27 s)
// =====================================================================================================================
const A08_GO = 0.5
export const A08 = {
  events: [
    { t: 0.04, type: 'whoosh', gain: 0.22, dur: 0.18, pan: -0.2 }, { t: 0.2, type: 'whoosh', gain: 0.22, dur: 0.18, pan: 0.1 }, { t: 0.36, type: 'whoosh', gain: 0.25, dur: 0.18, pan: 0.2 },
    { t: 0.5, type: 'whoosh', gain: 0.55, dur: 0.5, pan: 0.5 },
    { t: 0.58, type: 'flop', gain: 0.85, pan: -0.2 }, { t: 0.6, type: 'sand', gain: 0.6, pan: -0.2 },
    { t: 0.71, type: 'clunk', gain: 0.75, pan: 0.4 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 4, sunDir: [-0.7, 0.28, -0.5], fill: 1.0 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1), bike = makeBike(S, { seed: 3 })
    bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0 })
    const FLAT = () => ({ y: 0, nx: 0, ny: 1, nz: 0 })
    const sand = makePS(S, 'sand', 800, 41)
    sand.tint.setRGB(1.3, 1.08, 0.82)
    const sch = makeSched()
    let lastM = -1
    const X0 = -0.05, anch = {}, ride = {}, rideFree = {}
    let sim = null
    const frozen = new THREE.Vector3(), fz = { y: 0, v: 0, bounced: false }
    const look = new Lag3(THREE, 0.1), lookT = new THREE.Vector3()
    const gyAt = (x) => S.H(x, 0)
    const mkSim = () => { sim = k.bikesim.createBikeSim({ ground: FLAT, x: X0, z: 0, yaw: PI / 2, roundness: 0, seed: 5, speed: 0 }); fz.y = 0; fz.v = 0; fz.bounced = false }
    sch.add(0.5, (t) => { for (const o of [-0.42, 0.42]) sand.emit(t, new THREE.Vector3(X0 + o, gyAt(X0) + 0.03, 0), new THREE.Vector3(-1, 0.5, 0.3), 90, { area: 0.08, speed: 1.8, size: 2.4, spread: 0.7 }); S.mark.stamp(X0, 0, 0.5, 0.8, 0.1, PI / 2) }) // wheels dig out of the sand
    sch.add(0.6, (t) => { sand.emit(t, new THREE.Vector3(X0 - 0.1, gyAt(X0) + 0.03, 0.05), new THREE.Vector3(-0.3, 0.8, 0.6), 260, { area: 0.3, speed: 1.5, size: 2.8, spread: 1.1 }); S.mark.stamp(X0 - 0.1, 0.0, 0.42, 1.0, 0.3, PI / 2); S.mark.stamp(X0 - 0.45, 0.0, 0.2, 0.7, 0.45, PI / 2 + 0.3) }) // his landing, tail-first
    sch.add(0.71, (t) => { const x = sim.state.x; for (const o of [-0.425, 0.425]) sand.emit(t, new THREE.Vector3(x + o, gyAt(x) + 0.03, 0), new THREE.Vector3(-0.4, 1, 0.3), 70, { area: 0.07, speed: 1.4, size: 2.2 }) })
    let rockPhase = 0
    const stepper = pelStepper(pel, (t, dt) => {
      const s = sim.state
      bike.object.updateMatrixWorld(true); bike.anchors(anch)
      const gone = t >= A08_GO
      if (!gone) {
        pel.object.position.copy(bike.object.position); pel.object.quaternion.copy(bike.object.quaternion)
        frozen.copy(anch.seat)
        Object.assign(ride, { seat: anch.seat, pedalL: anch.pedalL, pedalR: anch.pedalR, gripL: anch.gripL, gripR: anch.gripR })
        lookT.set(s.x + 2, gyAt(X0) + 0.6, 0)
        return { action: 'ride', ride, phase: t * 20, emotion: { anger: 0.5, hunger: 0.3 }, bill: 0.15, look: look.step(lookT, dt), lean: 0.12, wing: { L: { spread: 0.25, flap: 0.2 * Math.sin(t * 26) }, R: { spread: 0.25, flap: -0.2 * Math.sin(t * 26) } } }
      }
      // the seat leaves: he drops onto the sand where he was, legs still going
      const u = t - A08_GO
      const g0 = gyAt(X0)
      fz.y = Math.max(0, 0.62 - 4.9 * u * u * 1.1 * 1.0) // freefall of the seat height
      const m = sm(rg(u, 0.0, 0.16))
      pel.object.position.set(X0 - 0.1 * sm(rg(u, 0, 0.3)), g0, 0.0); pel.object.rotation.set(0, PI / 2, 0)
      Object.assign(rideFree, { seat: frozen.set(X0, g0 + 0.2 + 0.43 * (1 - m), 0), gripL: undefined })
      lookT.set(sim.state.x + 0.5, g0 + 0.4, 0)
      return {
        actionMix: { ride: 1 - m, sit: m * 0.8, tumble: m * 0.2 }, phase: t * 20, ride: rideFree, emotion: { shock: 0.9, anger: 0.2 }, bill: 0.35,
        look: look.step(lookT, dt), wing: { L: { spread: 0.5 + 0.2 * Math.sin(t * 25), flap: 0.5 * Math.sin(t * 23) }, R: { spread: 0.5, flap: -0.5 * Math.sin(t * 21) } },
      }
    })
    const reset = () => { mkSim(); pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset(); rockPhase = 0; lastM = -1 }
    reset()
    const camK = camPath([[0, X0 + 1.2, 0.55, 3.3, X0 + 0.1, 0.55, 0, 38], [1, X0 + 1.3, 0.5, 3.2, X0 + 0.5, 0.5, 0, 36]])
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        if (dt > 0) {
          if (t >= A08_GO && !sim.state._go) { sim.state._go = true; sim.state.speed = 2.6 }
          if (t >= A08_GO) sim.step(dt, { pedal: 0, skill: 1, steer: 0 })
          rockPhase += dt
          const qm = Math.floor(t * 60)
          if (t >= A08_GO && qm !== lastM) { lastM = qm; const s0 = sim.state; if (s0.bumpY < 0.03) for (const o of [-0.425, 0.425]) S.mark.track(s0.x + o, 0, PI / 2, 0.06, 0.9) }
        }
        // before he leaves, the bike rocks with every pedal stroke (it cannot go anywhere)
        const s = sim.state
        bike.set({ crank: t * 16, wheelF: s.wheelF, wheelR: s.wheelR, steer: s.steer })
        sim.applyTo(bike)
        bike.set({ crank: t * 16 })
        if (t < A08_GO) { bike.object.position.set(X0, gyAt(X0), 0); bike.object.rotation.set(0, PI / 2, 0.04 * Math.sin(t * 16 + 1)) } else bike.object.position.y += gyAt(s.x)
        bike.update(dt)
        sch.run(t); stepper.step(t, dt, dt === 0); sand.update(t)
      },
      camera(t, cam) { camK(t, cam, kit); kit.handheld(cam, t, 1.4); kit.shake(cam, t, 0.012 * bump(t, 0.58, 0.1), 13, 3) },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      overlay(t, o) { hudBig(o, 'v0.2', clamp(t / 0.08)) },
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// square wheel rolling on its own (A10 and the kick in A11): energy / Lagrangian model on the real wheel outline
// =====================================================================================================================
export function makeWheelRoll(v0 = 2.6, opts = {}) {
  const R = 0.25, tbl = supportTable(0, R), g = 9.81
  const loss = opts.loss ?? 0.68
  const hOf = (th) => axleHeight(tbl, th)
  const dh = (th) => (hOf(th + 0.003) - hOf(th - 0.003)) / 0.006
  const Mf = (th) => { const h = hOf(th), d = dh(th); return R * R * 0.85 + h * h + d * d }
  const w = { th: opts.th0 ?? 0, om: v0 / hOf(opts.th0 ?? 0), x: 0, t: 0, cnt: 0, clunks: [], rest: false, lean: 0.0, leanV: 0.0, flatT: -1, wob: 0, tip: false }
  const h0 = 1 / 960
  w.step = function (dt) {
    const n = Math.max(1, Math.round(dt / h0)), h = dt / n
    for (let i = 0; i < n; i++) {
      w.t += h
      if (!w.rest) {
        const th = w.th, M = Mf(th), dM = (Mf(th + 0.003) - Mf(th - 0.003)) / 0.006
        const acc = -(0.5 * dM * w.om * w.om + g * dh(th)) / M - 0.12 * w.om
        const prev = Math.floor(th / (PI / 2))
        w.om += acc * h
        w.th += w.om * h; w.x += w.om * hOf(w.th) * h
        const now = Math.floor(w.th / (PI / 2))
        if (now > prev) { w.om *= loss; w.cnt++; w.clunks.push(+w.t.toFixed(3)); w.leanV += 0.7 * (hash1(w.cnt * 3.1) - 0.5) }
        if (now < prev) { w.om *= 0.55 }
        if (Math.abs(w.om) < 0.8 && Math.abs(dh(w.th)) < 0.012) { w.rest = true; w.om = 0 }
        if (w.lean > 0.5) w.om *= Math.exp(-6 * h)
      }
      // gyro-stabilised while it spins fast; once it has slowed past a few clunks it is a coin on edge and goes over
      if (!w.tip && w.cnt >= (opts.tipAfter ?? 3) && Math.abs(w.om) < (opts.tipOm ?? 6.0)) { w.tip = true; w.lean = 0.07; w.leanV = 0.55 }
      if (w.tip) w.leanV += ((g / R) * 1.5 * Math.sin(w.lean) - 1.0 * w.leanV) * h
      else w.leanV *= Math.exp(-6 * h)
      w.lean += w.leanV * h
      if (w.lean > 0.35) w.om *= Math.exp(-5 * h)
      const lim = PI / 2 - 0.03
      if (w.lean >= lim) { w.lean = lim; if (w.leanV > 0.8) { w.leanV *= -0.28; w.flatT = w.t; w.clunks.push(+w.t.toFixed(3)) } else w.leanV = 0 }
    }
  }
  w.height = () => hOf(w.th)
  w.dh = () => dh(w.th)
  return w
}

// =====================================================================================================================
// A10 — a square wheel rolls past the lens, clunking, wobbles, falls flat  (28–29 s)
// =====================================================================================================================
const A10_V0 = 5.4
const A10_OPT = { th0: 0.5, loss: 0.78, tipAfter: 3, tipOm: 7 }
export const A10 = {
  events: [{ t: 0.0, type: 'whoosh', gain: 0.25, dur: 0.4 }],  // clunk/thud events are appended below from the wheel model
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 5, sunDir: [-0.7, 0.26, -0.5], fill: 0.9 })
    const { THREE, kit } = S
    const bike = makeBike(S, { seed: 7 })
    bike.set({ wheelRoundness: 0 })
    const parts = bike.parts()
    // pull the front wheel out of the bike; hide the rest
    const wheel = new THREE.Group(); S.W.add(wheel)
    wheel.add(parts.frontWheel)
    parts.frontWheel.position.set(0, 0, 0)
    bike.object.visible = false
    const sand = makePS(S, 'sand', 1400, 51), dust = makePS(S, 'dust', 80, 52)
    sand.tint.setRGB(1.3, 1.08, 0.82); dust.tint.setRGB(1.25, 1.05, 0.82)
    let wm = null, lastM = -1, flatDone = false
    const ZS = 6.0, XS = 7.0 // the dune face: local +x is world -x, the slope drops toward local -x
    const mk = () => { wm = makeWheelRoll(A10_V0, A10_OPT); lastM = -1; flatDone = false }
    mk()
    const sch = makeSched()
    const qz = new THREE.Quaternion(), qx = new THREE.Quaternion(), qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -PI / 2)
    const AXZ = new THREE.Vector3(0, 0, 1), AXX = new THREE.Vector3(1, 0, 0)
    const place = () => {
      const h = wm.height(), phi = wm.lean + wm.wob, wt = 0.03
      const x = XS - wm.x, ground = S.H(x, ZS)
      const ps = Math.atan2(S.H(x + 0.15, ZS) - S.H(x - 0.15, ZS), 0.3) // dune slope under the wheel
      const cy = ground + (h * Math.cos(phi) + wt * Math.sin(phi)) / Math.cos(ps)
      wheel.position.set(x, cy, ZS - h * Math.sin(phi) * 0.9)
      qz.setFromAxisAngle(AXZ, ps); qx.setFromAxisAngle(AXX, -phi)
      wheel.quaternion.copy(qz).multiply(qx).multiply(qy)
      bike.set({ wheelF: wm.th })
    }
    const reset = () => { mk(); sand.reset(); dust.reset(); sch.reset() }
    A10_CLUNKS.forEach((c, i) => sch.add(c, (t) => {
      const x = XS - wm.x, last = i === A10_CLUNKS.length - 1
      sand.emit(t, new THREE.Vector3(x + 0.1, S.H(x, ZS) + 0.03, ZS), new THREE.Vector3(0.7, 0.8, 0.2), last ? 260 : 80, { area: 0.1, speed: last ? 1.5 : 1.1, size: last ? 3 : 2.2, spread: 0.9 })
      if (last) { dust.emit(t, new THREE.Vector3(x, S.H(x, ZS) + 0.08, ZS), new THREE.Vector3(0.3, 0.7, 0.6), 26, { area: 0.25, speed: 0.9, size: 2.0 }); S.mark.stamp(x, ZS, 0.38, 1.0, 0.38, 0); S.mark.stamp(x, ZS + 0.12, 0.3, 0.6, 0.18, PI / 2) }
    }))
    // the wheel shakes the dune face loose: a sand slide pours down the slope behind it
    for (let i = 0; i < 12; i++) sch.add(0.06 + 0.07 * i, (t) => { const x = XS + 0.2 - 0.12 * i; sand.emit(t, new THREE.Vector3(x + 0.3, S.H(x + 0.3, ZS) + 0.12, ZS + (i % 3 - 1) * 0.12), new THREE.Vector3(-1, -0.25, 0.05), 45, { area: 0.55, speed: 1.1, size: 2.4, spread: 0.45 }) })
    reset(); place()
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        if (dt > 0) wm.step(dt)
        place(); sch.run(t)
        const qm = Math.floor(t * 60)
        if (qm !== lastM) { lastM = qm; if (Math.abs(wm.dh()) < 0.08 && wm.lean < 0.2) S.mark.track(XS - wm.x, ZS, -PI / 2, 0.045, 0.9); if (wm.lean > 1.3 && !flatDone) { flatDone = true } }
        sand.update(t); dust.update(t)
      },
      camera(t, cam) {
        const wx = XS - wm.x
        const cx = 6.1, cz = ZS + 1.25, cy = S.H(cx, cz) + 0.28
        kit.aim(cam, [cx, cy, cz], [lerp(wx, wx - 0.4, 0.3), S.H(wx, ZS) + 0.22, ZS], lerp(46, 38, sm(rg(t, 0, 1))))
        kit.handheld(cam, t, 1.6)
        kit.shake(cam, t, 0.008 + 0.02 * bump(t, 0.915, 0.08), 14, 4)
      },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      overlay(t, o) { hudBig(o, 'v0.4', 1) },
      dispose: dispose(S, [{ dispose() { try { wheel.removeFromParent() } catch {} } }]),
    }
  },
}
// the wheel model is deterministic: its clunk times are measured once (tools check) and mirrored here for the sound events
const A10_CLUNKS = []
{
  const w = makeWheelRoll(A10_V0, A10_OPT)
  for (let i = 0; i < 1 * 960; i++) w.step(1 / 960)
  A10_CLUNKS.push(...w.clunks.filter((c) => c < 1.0))
}
A10.events.push(...A10_CLUNKS.map((c, i) => ({ t: c, type: i === A10_CLUNKS.length - 1 && A10_CLUNKS.length > 4 ? 'thud' : 'clunk', gain: 0.9 - 0.04 * i, pan: -0.5 + c * 1.0 })))

// =====================================================================================================================
// A09 — slow-mo faceplant (27–28 s), time ramp
// =====================================================================================================================
const A09_V = 2.4
// warped clock: sim seconds elapsed at shot time t (slow-mo ramps in after the take-off)
const rate9 = (t) => 0.95 - 0.55 * sm(t / 0.28)
const tau9 = (t) => { let a = 0; const n = Math.max(1, Math.round(t * 400)); for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * t; a += rate9(u) * t / n } return a }
const A09_LAND_TAU = 0.42
export const A09 = {
  events: [
    { t: 0.0, type: 'whoosh', gain: 0.5, dur: 0.7 },
    { t: 0.12, type: 'boing', gain: 0.5 },
    { t: 0.58, type: 'thud', gain: 1.0, pan: 0.3 }, { t: 0.6, type: 'sand', gain: 1.0, pan: 0.3 },
    { t: 0.9, type: 'flop', gain: 0.5, pan: 0.3 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 4, sunDir: [-0.7, 0.26, -0.5], fill: 1.0 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1), bike = makeBike(S, { seed: 3 })
    bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0 })
    const FLAT = () => ({ y: 0, nx: 0, ny: 1, nz: 0 })
    const sand = makePS(S, 'sand', 1500, 61), dust = makePS(S, 'dust', 90, 62)
    sand.tint.setRGB(1.3, 1.08, 0.82); dust.tint.setRGB(1.25, 1.05, 0.82)
    let nextDrip = 0, lastM = -1
    let sim = null, tau = 0, landed = false, landTau = 0
    const X0 = -0.5, anch = {}, ride = {}
    const look = new Lag3(THREE, 0.1), lookT = new THREE.Vector3()
    const body = { x: 0, y: 0, vx: 0, vy: 0, pitch: 0, flying: false }
    const gyAt = (x) => S.H(x, 0)
    const mkSim = () => { sim = k.bikesim.createBikeSim({ ground: FLAT, x: X0, z: 0, yaw: PI / 2, roundness: 0, seed: 5, speed: A09_V }); tau = 0; landed = false; body.flying = false; body.pitch = 0; nextDrip = 0; lastM = -1 }
    const sch = makeSched()
    const bikeAnch = new THREE.Vector3()
    const stepper = pelStepper(pel, (t, dt) => {
      const T0 = 0.06 // take-off in sim time
      const s = sim.state
      bike.object.updateMatrixWorld(true); bike.anchors(anch)
      let st
      if (tau < T0) {
        pel.object.position.copy(bike.object.position); pel.object.quaternion.copy(bike.object.quaternion)
        Object.assign(ride, { seat: anch.seat, pedalL: anch.pedalL, pedalR: anch.pedalR, gripL: anch.gripL, gripR: anch.gripR })
        st = { action: 'ride', ride, phase: tau * 8, emotion: { fear: 0.5 }, bill: 0.1, lean: 0.2 }
        body.x = s.x; body.y = gyAt(s.x); body.flying = false
      } else {
        const u = tau - T0
        const g0 = gyAt(s.x)
        const u1 = Math.min(u, A09_LAND_TAU)
        const ax = (x0) => x0
        const x = X0 + A09_V * T0 + 0 + (A09_V * 0.95) * u1 + 0.35 * u1 * u1
        // root height: starts at seat level (body origin = feet), ballistic with a small hop, lands exactly at A09_LAND_TAU
        const yTop = 0.3
        const y0 = 0.0, vy0 = 0.9
        const gA = 2 * (0 - (y0 + vy0 * A09_LAND_TAU)) / (A09_LAND_TAU * A09_LAND_TAU)
        const yy = y0 + vy0 * u1 + 0.5 * gA * u1 * u1 + yTop * (1 - sm(rg(u1, 0, A09_LAND_TAU)))
        const prog = clamp(u1 / A09_LAND_TAU)
        const pitch = 1.32 * Math.pow(sm(rg(u1, 0.02, A09_LAND_TAU)), 0.9)
        const after = rg(u, A09_LAND_TAU, A09_LAND_TAU + 0.45)
        const slide = 0.55 * (1 - Math.pow(1 - after, 2.2))
        pel.object.position.set(x + slide, g0 + Math.max(0, yy) * 1.0, 0)
        pel.object.rotation.set(0, PI / 2, 0)
        // pitch about the lateral axis through the body: nose down is +x rotation in local (z forward) frame
        pel.object.rotateX(pitch * (1 - sm(after) * 0.6))
        const mixLie = sm(after)
        lookT.set(x + 1.0 + slide, g0 - 0.02, 0)
        st = {
          actionMix: { tumble: 1 - mixLie, lie: mixLie }, emotion: { shock: 1, pain: 0.8 * sm(rg(u, A09_LAND_TAU, A09_LAND_TAU + 0.2)) }, bill: 0.55,
          look: look.step(lookT, dt), phase: tau * 10, wing: { L: { spread: 0.9 - 0.5 * mixLie, flap: Math.sin(tau * 38) * 0.5 }, R: { spread: 0.9 - 0.5 * mixLie, flap: -Math.sin(tau * 33) * 0.5 } },
        }
        body.flying = true
      }
      return st
    })
    const reset = () => { mkSim(); pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset(); dust.reset() }
    reset()
    let prevT = 0
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        const dtau = dt * rate9(t)
        if (dt > 0) {
          tau += dtau
          sim.step(dtau, { pedal: tau < 0.06 ? 1 : 0, skill: 1, steer: 0, targetSpeed: tau < 0.06 ? A09_V : undefined })
          if (tau > 0.06 && !landed && tau - 0.06 >= A09_LAND_TAU) {
            landed = true
            const g0 = gyAt(sim.state.x)
            const tip = pel.socket('billTip')
            const p = new THREE.Vector3()
            if (tip) wpos(tip, p); else p.set(pel.object.position.x, g0, 0)
            // crater: bill + breast + the long drag of the body, plus the bike's own tracks led up to it
            S.mark.stamp(p.x, 0, 0.26, 1.0, 0.2, 0); S.mark.stamp(p.x - 0.45, 0, 0.55, 0.85, 0.3, PI / 2); S.mark.stamp(p.x + 0.35, 0, 0.5, 0.9, 0.12, PI / 2); S.mark.stamp(p.x - 1.0, 0, 0.3, 0.5, 0.45, PI / 2)
            nextDrip = tau + 0.12
            sand.emit(tau, new THREE.Vector3(p.x, g0 + 0.03, 0), new THREE.Vector3(0.9, 0.6, 0.35), 620, { area: 0.1, speed: 1.9, size: 3.2, spread: 0.9 })
            sand.emit(tau, new THREE.Vector3(p.x, g0 + 0.03, 0), new THREE.Vector3(0.2, 0.9, -0.4), 280, { area: 0.15, speed: 1.2, size: 2.8, spread: 1.0 })
            dust.emit(tau, new THREE.Vector3(p.x, g0 + 0.05, 0), new THREE.Vector3(0.6, 0.6, 0), 14, { area: 0.2, speed: 0.9, size: 1.5 })
          }
        }
        // sand falling off his face after the plant
        if (landed) { while (nextDrip <= tau && nextDrip < 1.4) { const tp = pel.socket('billTip'), q2 = new THREE.Vector3(); if (tp) wpos(tp, q2); else q2.set(pel.object.position.x, 0, 0); sand.emit(nextDrip, new THREE.Vector3(q2.x, Math.max(q2.y, gyAt(q2.x) + 0.05), q2.z), new THREE.Vector3(0.1, -0.6, 0.2), 9, { area: 0.08, speed: 0.4, size: 1.8, spread: 1.2 }); nextDrip += 0.05 } }
        { const qm = Math.floor(tau * 120); if (qm !== lastM) { lastM = qm; const s0 = sim.state; if (tau < 0.2 && s0.bumpY < 0.03) for (const o of [-0.425, 0.425]) S.mark.track(s0.x + o, 0, PI / 2, 0.06, 0.9) } }
        sim.applyTo(bike); bike.object.position.y += gyAt(sim.state.x)
        bike.update(dt * rate9(t))
        stepper.step(tau, dtau, dt === 0)
        sand.update(tau); dust.update(tau)
      },
      camera(t, cam) {
        const f = sm(rg(t, 0, 0.8))
        kit.aim(cam, [lerp(2.4, 2.1, f), lerp(0.5, 0.25, f), lerp(3.5, 2.9, f)], [lerp(0.7, 1.1, f), lerp(0.6, 0.3, f), 0], lerp(40, 33, f))
        kit.handheld(cam, t, 1.2)
        kit.shake(cam, t, 0.012 * bump(t, 0.6, 0.12), 8, 5)
      },
      post: (t) => ({ bars: 0.1, grain: 0.04, aberr: 0.0012 + 0.003 * bump(t, 0.6, 0.15) }),
      overlay(t, o) { hudBig(o, 'v0.3', 1) },
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A11 — he kicks the wheel; hops on one foot  (29–30 s)
// =====================================================================================================================
const A11_KICK = 0.36
const A11_V0 = 3.8
export const A11 = {
  events: [
    { t: 0.02, type: 'swoosh', gain: 0.3, pan: -0.2 },
    { t: A11_KICK, type: 'thud', gain: 0.9, pan: 0.2 }, { t: A11_KICK + 0.04, type: 'clunk', gain: 0.85, pan: 0.3 },
    { t: 0.5, type: 'boing', gain: 0.5, pan: -0.1 }, { t: 0.66, type: 'boing', gain: 0.5, pan: -0.1 }, { t: 0.82, type: 'boing', gain: 0.45, pan: -0.1 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 4, sunDir: [-0.7, 0.26, -0.5], fill: 1.0 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1)
    const bike = makeBike(S, { seed: 7 }); bike.set({ wheelRoundness: 0 })
    const wheel = new THREE.Group(); S.W.add(wheel); wheel.add(bike.parts().frontWheel); bike.parts().frontWheel.position.set(0, 0, 0); bike.object.visible = false
    const sand = makePS(S, 'sand', 700, 71)
    sand.tint.setRGB(1.3, 1.08, 0.82)
    let lastM = -1
    const sch = makeSched()
    sch.add(0.0, () => { S.mark.foot(-0.3, 0.115, PI / 2, 0.2, 0.9); S.mark.foot(-0.3, -0.115, PI / 2, 0.2, 0.9) })
    sch.add(A11_KICK - 0.02, (t) => { S.mark.stamp(-0.1, 0.2, 0.3, 0.7, 0.1, PI / 2); sand.emit(t, new THREE.Vector3(-0.1, S.H(-0.1, 0.2) + 0.03, 0.2), new THREE.Vector3(1, 0.4, 0.1), 80, { area: 0.12, speed: 1.6, size: 2.4, spread: 0.7 }) })
    for (const [k2, tt] of [[0, 0.57], [1, 0.78], [2, 0.99]]) sch.add(tt, (t) => { S.mark.foot(-0.3, -0.115, PI / 2, 0.2, 0.95); sand.emit(t, new THREE.Vector3(-0.3, S.H(-0.3, 0) + 0.03, -0.1), new THREE.Vector3(0, 1, -0.2), 50, { area: 0.12, speed: 1.2, size: 2.2, spread: 1.0 }) })
    sch.add(A11_KICK, (t) => sand.emit(t, new THREE.Vector3(0.55, S.H(0.55, 0.1) + 0.03, 0.1), new THREE.Vector3(1, 0.5, 0.1), 90, { area: 0.1, speed: 1.4, size: 2.2 }))
    let wm = null, kicked = false
    const wz = 0.1, wx0 = 0.55
    const look = new Lag3(THREE, 0.08), lookT = new THREE.Vector3()
    const feet = { L: new THREE.Vector3(), R: new THREE.Vector3() }, feetPost = { R: feet.R }
    const px = -0.3, gyP = S.H(px, 0)
    const stepper = pelStepper(pel, (t, dt) => {
      pel.object.position.set(px, gyP, 0); pel.object.rotation.set(0, PI / 2 + 0.08, 0)
      // right foot (nearer the camera, +Z side when facing +X) kicks; after the kick he hops on the left, right foot held up
      const rz = 0.115
      const wind = sm(rg(t, 0.05, 0.28)), swing = sm(rg(t, 0.28, A11_KICK + 0.02))
      const kickX = px + lerp(-0.15, 0.62, swing) - 0.3 * wind * (1 - swing)
      const kickY = gyP + 0.04 + 0.16 * Math.sin(PI * swing)
      const post = sm(rg(t, A11_KICK + 0.06, A11_KICK + 0.25))
      feet.R.set(lerp(kickX, px + 0.18, post), lerp(kickY, gyP + 0.36 + 0.03 * Math.sin(t * 30), post), rz * 2.4 * (1 - post) + rz * 1.2 * post)
      feet.L.set(px, gyP + 0.0, -rz)
      const hop = Math.max(0, Math.sin(clamp((t - 0.45) / 0.17, 0, 99) * PI * 1.0)) * (t > 0.45 ? 1 : 0)
      const hopy = 0.0
      lookT.set(wm.x + wx0, gyP + 0.1, wz)
      return {
        actionMix: { stand: 1 - post, hop: post }, phase: (t - A11_KICK) * 15, feet: post > 0.5 ? feetPost : feet, look: look.step(lookT, dt),
        emotion: { anger: 0.8 * (1 - post), pain: post, shock: 0.4 * post }, bill: 0.15 + 0.7 * post, lean: 0.25 * swing * (1 - post) - 0.2 * post,
        wing: { L: { spread: 0.1 + 0.8 * post, flap: 0.6 * Math.sin(t * 34) * post }, R: { spread: 0.1 + 0.8 * post, flap: -0.6 * Math.sin(t * 31) * post } },
      }
    })
    const place = () => {
      const h = wm.height(), phi = wm.lean + wm.wob, wt = 0.03
      const x = wx0 + wm.x, ground = S.H(x, wz)
      wheel.position.set(x, ground + h * Math.cos(phi) + wt * Math.sin(phi), wz - h * Math.sin(phi) * 0.9)
      wheel.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), phi).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 2))
      bike.set({ wheelF: wm.th })
    }
    const reset = () => { lastM = -1; wm = makeWheelRoll(0.0001, { th0: 0.0 }); kicked = false; pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset() }
    reset(); place()
    const camK = camPath([[0, 0.2, 0.7, 3.5, 0.2, 0.5, 0, 36], [1, 0.6, 0.65, 3.3, 0.5, 0.5, 0.1, 34]])
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        if (!kicked && t >= A11_KICK) { kicked = true; wm.om = A11_V0 / wm.height() }
        if (dt > 0 && kicked) wm.step(dt)
        place(); sch.run(t); stepper.step(t, dt, dt === 0); sand.update(t)
        const qm = Math.floor(t * 60)
        if (kicked && qm !== lastM) { lastM = qm; if (Math.abs(wm.dh()) < 0.08 && wm.lean < 0.2) S.mark.track(wx0 + wm.x, wz, PI / 2, 0.045, 0.9) }
      },
      camera(t, cam) { camK(t, cam, kit); kit.handheld(cam, t, 1.5); kit.shake(cam, t, 0.014 * bump(t, A11_KICK + 0.02, 0.07) + 0.006 * bump(t, 0.6, 0.2), 12, 2) },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      overlay(t, o) { hudBig(o, 'v0.5', 1) },
      dispose: dispose(S, [{ dispose() { try { wheel.removeFromParent() } catch {} } }]),
    }
  },
}

// =====================================================================================================================
// A12 — hunger: a gold fish falls, he lunges, eats sand  (30–32 s)
// =====================================================================================================================
const FISH = { spawn: 0.5, land: 1.0, x0: 0.62, z0: 0.5 }
// scripted fish: ballistic fall, then two flops away from him
function fishAt(t, gy, out) {
  const { spawn, land, x0, z0 } = FISH
  if (t < spawn) { out.vis = false; return out }
  out.vis = true; out.flop = 0
  if (t < land) { const u = (t - spawn) / (land - spawn); out.x = x0 - 0.1 * (1 - u); out.z = z0; out.y = gy + 0.06 + 2.2 * (1 - u * u) ; out.rx = u * 6; out.ry = 0.6; out.rz = 0.0; return out }
  const hops = [[1.1, 1.42, 0.52, 0.22], [1.55, 1.85, 0.5, 0.18], [2.0, 2.3, 0.4, 0.12]]
  let x = x0, z = z0, y = gy + 0.04, yaw = 0.6
  for (const [a, b, dx, hh] of hops) {
    if (t >= b) { x += dx; z -= 0.05; yaw += 0.7; continue }
    if (t >= a) { const u = (t - a) / (b - a); x += dx * u; z -= 0.05 * u; y += hh * 4 * u * (1 - u); yaw += 0.7 * u; out.flop = 1; break }
  }
  out.x = x; out.z = z; out.y = y; out.rx = 0; out.ry = yaw; out.rz = Math.PI / 2 * 0.9 + 0.2 * Math.sin(t * 20); out.flop = out.flop || 0.6
  return out
}
export const A12 = {
  events: [
    { t: 0.1, type: 'growl', gain: 0.9, dur: 0.7 },
    { t: 0.5, type: 'chirp', gain: 0.35, pan: 0.3 },
    { t: 1.0, type: 'thud', gain: 0.55, pan: 0.3 }, { t: 1.12, type: 'flop', gain: 0.65, pan: 0.35 },
    { t: 1.2, type: 'sand', gain: 0.8, pan: 0.2 },
    { t: 1.57, type: 'flop', gain: 0.5, pan: 0.45 }, { t: 2.02, type: 'flop', gain: 0.3, pan: 0.5 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 4, sunDir: [-0.7, 0.27, -0.5], fill: 1.0 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1)
    const gy = S.H(0, 0)
    const fish = k.particles.createFishInstances(1, 0.36); S.W.add(fish); S.disposables.push({ dispose() { fish.userData.dispose() } })
    const glow = new THREE.PointLight(0xffc040, 0, 1.6, 2); S.W.add(glow)
    const sand = makePS(S, 'sand', 900, 81), sparks = makePS(S, 'embers', 60, 82)
    sand.tint.setRGB(1.3, 1.08, 0.82)
    fish.material.emissiveIntensity = 0.22; fish.scale.setScalar(1.35)
    let nextDrip = 0
    const tipP = new THREE.Vector3()
    const sch = makeSched()
    const bill = new THREE.Vector3()
    sch.add(0.0, () => { S.mark.foot(-0.1, 0.0, 0.45, 0.2, 0.9); S.mark.foot(0.1, 0.0, 0.45, 0.2, 0.9) })
    sch.add(1.0, (t) => { S.mark.stamp(0.62, 0.5, 0.09, 0.9, 0.05, 0.5); sand.emit(t, new THREE.Vector3(0.62, S.H(0.62, 0.5) + 0.03, 0.5), new THREE.Vector3(0, 1, 0), 40, { area: 0.05, speed: 0.9, size: 1.8, spread: 1.0 }) })
    for (const [x, z, tt] of [[1.14, 0.45, 1.42], [1.64, 0.4, 1.85], [2.04, 0.35, 2.3]]) sch.add(tt, (t) => { S.mark.stamp(x, z, 0.08, 0.85, 0.04, 0.5); sand.emit(t, new THREE.Vector3(x, S.H(x, z) + 0.03, z), new THREE.Vector3(0, 1, 0), 24, { area: 0.04, speed: 0.8, size: 1.6 }) })
    for (let i = 0; i < 9; i++) sch.add(1.04 + i * 0.05, () => { // belly drag as he skids into the lunge
      const u = Math.min(1, i / 7), x = 0.42 * u + 0.1 * (i > 7 ? 1 : 0), z = 0.32 * u + 0.08 * (i > 7 ? 1 : 0); S.mark.stamp(x, z, 0.3, 0.75, 0.16, 0.45)
    })
    sch.add(1.24, () => { S.mark.foot(0.42, 0.28, 0.25, 0.2, 0.9); S.mark.foot(0.55, 0.38, 0.25, 0.2, 0.9) })
    sch.add(1.2, (t) => sand.emit(t, new THREE.Vector3(0.62, gy + 0.03, 0.45), new THREE.Vector3(0.7, 0.7, 0.1), 380, { area: 0.15, speed: 1.6, size: 3.0, spread: 1.0 }))
    for (let i = 0; i < 18; i++) sch.add(FISH.spawn + 0.025 * i, (t) => { const f = fishAt(t, gy, {}); sparks.emit(t, new THREE.Vector3(f.x, f.y, f.z), new THREE.Vector3(0, 1, 0), 3, { area: 0.05, speed: 0.4, size: 1.2 }) })
    for (let i = 0; i < 6; i++) sch.add(1.55 + i * 0.04, (t) => sparks.emit(t, new THREE.Vector3(1.1, gy + 0.05, 0.5), new THREE.Vector3(0, 1, 0), 2, { area: 0.08, speed: 0.5 }))
    const F = {}
    const look = new Lag3(THREE, 0.07), lookT = new THREE.Vector3()
    const stepper = pelStepper(pel, (t, dt) => {
      fishAt(t, gy, F)
      const lunge = sm(rg(t, 0.98, 1.17)) * (1 - sm(rg(t, 1.3, 1.8)))
      const dive = sm(rg(t, 0.98, 1.2)) * (1 - sm(rg(t, 1.45, 1.95)))
      pel.object.position.set(0.0 + 0.42 * lunge, S.H(0.42 * lunge, 0.32 * lunge), 0.0 + 0.32 * lunge); pel.object.rotation.set(0, 0.45 - 0.2 * lunge, 0)
      const sky = sm(rg(t, 0.45, 0.62)) * (1 - sm(rg(t, 0.62, 0.9)))
      if (F.vis && t < 1.0) lookT.set(F.x, F.y, F.z); else if (F.vis) lookT.set(F.x, F.y, F.z); else lookT.set(0.8, 2.5, 1.0)
      const lk = look.step(lookT, dt)
      const eat = sm(rg(t, 1.2, 1.35)) // he has a mouthful of sand
      return {
        action: 'stand', look: lk, phase: 0,
        emotion: { hunger: 1 - 0.6 * eat, sad: 0.9 * sm(rg(t, 1.3, 1.7)), shock: 0.5 * pulse(t, 0.48, 0.3), pain: 0.0 },
        bill: Math.max(0.12 + 0.12 * Math.sin(t * 9) * (t < 0.5 ? 1 : 0), 1.0 * lunge * (t < 1.3 ? 1 : 0)) * (t < 1.3 ? 1 : 1 - sm(rg(t, 1.3, 1.5))) + 0.05,
        pouch: -0.2 + 0.2 * sm(rg(t, 0.8, 1.0)) + 0.85 * eat * (1 - sm(rg(t, 1.9, 2.0))), pouchStretch: 0.7 * lunge,
        lean: 0.5 * dive, crouch: 0.5 * dive, wing: { L: { spread: 0.02 + 0.3 * lunge }, R: { spread: 0.02 + 0.3 * lunge } },
        blink: pulse(t, 1.65, 0.16),
      }
    })
    const reset = () => { pel.reset(); stepper.reset(); look.reset(); sch.reset(); sand.reset(); sparks.reset(); nextDrip = 1.3 }
    reset()
    const camK = camPath([[0, 0.55, 0.85, 3.9, 0.35, 0.78, 0, 36], [1, 0.9, 0.7, 3.5, 0.7, 0.5, 0.4, 34], [2, 1.05, 0.6, 3.3, 0.95, 0.4, 0.45, 32]])
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1)
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        fishAt(t, gy, F)
        if (F.vis) F.y += S.H(F.x, F.z) - gy
        fish.visible = F.vis
        if (F.vis) {
          e.set(F.rx || 0, F.ry || 0, F.rz || 0, 'YXZ'); q.setFromEuler(e); p.set(F.x, F.y, F.z)
          m.compose(p, q, sc.set(1.35, 1.35, 1.35)); fish.setMatrixAt(0, m); fish.instanceMatrix.needsUpdate = true
          fish.userData.flop.array[0] = F.flop; fish.userData.flop.needsUpdate = true; fish.userData.uTime.value = t
          glow.position.set(F.x, F.y + 0.1, F.z + 0.1); glow.intensity = 0.35
        } else glow.intensity = 0
        sch.run(t); stepper.step(t, dt, dt === 0)
        while (nextDrip <= t && nextDrip < 2.0) { const tp = pel.socket('billTip'); if (tp) { wpos(tp, tipP); sand.emit(nextDrip, new THREE.Vector3(tipP.x, tipP.y, tipP.z), new THREE.Vector3(0.1, -0.5, 0.1), 7, { area: 0.06, speed: 0.3, size: 1.8, spread: 1.0 }) } nextDrip += 0.05 }
        sand.update(t); sparks.update(t)
      },
      camera(t, cam) { camK(t, cam, kit); kit.handheld(cam, t, 1.4); kit.shake(cam, t, 0.014 * bump(t, 1.0, 0.07) + 0.016 * bump(t, 1.2, 0.08), 14, 7) },
      post: () => ({ bars: 0.1, grain: 0.04 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A13 — ANGER: the scream against the low sun  (32–35 s)
// =====================================================================================================================
export const A13 = {
  events: [
    { t: 0.0, type: 'scream', gain: 1.0, dur: 2.7 },
    { t: 0.12, type: 'sand', gain: 0.9 },
    { t: 0.0, type: 'wind', gain: 0.5, dur: 3 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 5, sunDir: [-0.216, 0.276, -0.937], sun: 4.5, fill: 0.28, fillDir: [1.2, 0.8, 6], hemi: 0.18, env: 0.55 })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1)
    const gy = S.H(0, 0)
    const sand = makePS(S, 'sand', 2200, 91), dust = makePS(S, 'dust', 120, 92), feath = makePS(S, 'feathers', 80, 93)
    sand.tint.setRGB(1.3, 1.08, 0.82); dust.tint.setRGB(1.25, 1.05, 0.82)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 96, 1), ringMat); ring.rotation.x = -PI / 2; S.W.add(ring)
    S.disposables.push({ dispose() { ring.geometry.dispose(); ringMat.dispose() } })
    const sch = makeSched()
    const SH = 0.12
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * PI * 2
      sch.add(SH, (t) => { const d = new THREE.Vector3(Math.cos(a), 0.12, Math.sin(a)); sand.emit(t, new THREE.Vector3(Math.cos(a) * 0.55, gy + 0.03, Math.sin(a) * 0.55), d, 16, { area: 0.05, speed: 2.8, size: 2.6, spread: 0.35 }) })
    }
    // the scream is a pressure wave: the dune is shoved outward ring after ring, a ribbon of sand streams down-wind, feathers are torn off
    for (let i = 0; i < 9; i++) sch.add(SH + 0.07 * i, () => S.mark.ring(0, 0, 0.7 + 0.62 * i, 20 + 4 * i, 0.2 + 0.02 * i, Math.max(0.25, 0.8 - 0.07 * i)))
    for (let i = 0; i < 14; i++) sch.add(0.18 + 0.2 * i, (t) => sand.emit(t, new THREE.Vector3(2.4 - 0.2 * i % 2, gy + 0.06, -1.5 + (i * 0.37) % 3), new THREE.Vector3(-1, 0.1, 0.12), 70, { area: 1.3, speed: 2.4, size: 2.4, spread: 0.3 }))
    for (const tt of [0.1, 0.45, 0.9]) sch.add(tt, (t) => feath.emit(t, new THREE.Vector3(0, gy + 0.9, 0.1), new THREE.Vector3(-0.8, 0.7, 0.5), 20, { area: 0.25, speed: 1.6 }))
    sch.add(0.0, () => { S.mark.foot(-0.12, 0.0, 0.95, 0.2, 0.9); S.mark.foot(0.12, 0.0, 0.95, 0.2, 0.9) })
    sch.add(SH, (t) => dust.emit(t, new THREE.Vector3(0, gy + 0.05, 0), new THREE.Vector3(0, 0.4, 0), 12, { area: 0.7, speed: 2.0, size: 1.2, spread: 1.4 }))
    const stepper = pelStepper(pel, (t, dt) => {
      pel.object.position.set(0, gy, 0); pel.object.rotation.set(0, 0.95, 0)
      const w = sm(rg(t, 0.0, 0.1))
      return {
        actionMix: { stand: 1 - w, scream: w }, phase: 0, emotion: { anger: 1 }, lean: -0.1 * w,
        pouchStretch: 1, bill: 1, wing: { L: { spread: 0.45 + 0.1 * Math.sin(t * 7), raise: 0.6 }, R: { spread: 0.45 + 0.1 * Math.sin(t * 6.2 + 1), raise: 0.6 } }, fluff: 0.6,
      }
    })
    const reset = () => { pel.reset(); stepper.reset(); sch.reset(); sand.reset(); dust.reset(); feath.reset() }
    reset()
    const camK = camPath([[0, 2.0, 0.3, 5.2, 0, 1.2, 0, 27], [3, 1.6, 0.3, 4.4, 0, 1.3, 0, 24]])
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        const u = t - SH
        if (u > 0) { const r = 0.4 + 5.2 * (1 - Math.exp(-u * 1.8)) * 1.35; ring.position.set(0, gy + 0.04, 0); ring.scale.set(r, r, r); ringMat.opacity = 0.18 * Math.exp(-u * 1.9) } else ringMat.opacity = 0
        sch.run(t); stepper.step(t, dt, dt === 0); sand.update(t); dust.update(t); feath.update(t)
      },
      camera(t, cam) {
        camK(t, cam, kit); kit.handheld(cam, t, 1.2)
        kit.shake(cam, t, 0.03 * Math.exp(-t * 2.2) + 0.004, 17, 8)
      },
      post: (t) => ({ bars: 0.1, grain: 0.05, flash: 0.2 * Math.exp(-t * 13), aberr: 0.002 + 0.005 * Math.exp(-t * 3), vignette: 0.36 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A14 — night: pushing the bike up the dune, bandaged and spent  (35–37 s)
// =====================================================================================================================
const NIGHT = { exposure: 0.4, sat: 0.62, lift: [-0.004, 0.0, 0.012], gain: [0.78, 0.95, 1.3] }
function nightStage(k, shot, focus) {
  const S = makeStage(k, shot, { focus, shadow: 5, sunColor: 0x8fa8ff, sun: 2.0, sunDir: [-0.5, 0.65, -0.55], fill: 0.35, fillColor: 0x7f98ff, hemi: 0.4 })
  return S
}
export const A14 = {
  events: [
    { t: 0.0, type: 'wind', gain: 0.4, dur: 2 },
    { t: 0.3, type: 'heart', gain: 0.6 }, { t: 1.05, type: 'heart', gain: 0.55 }, { t: 1.8, type: 'heart', gain: 0.5 },
    { t: 0.42, type: 'sand', gain: 0.25 }, { t: 0.9, type: 'sand', gain: 0.25 }, { t: 1.38, type: 'sand', gain: 0.25 }, { t: 1.86, type: 'sand', gain: 0.25 },
    { t: 0.62, type: 'clunk', gain: 0.45 }, { t: 1.12, type: 'clunk', gain: 0.45 }, { t: 1.62, type: 'clunk', gain: 0.45 },
  ],
  build(k, shot) {
    // the dune face: shot-frame (3, 8) = world (-3, -8). He climbs toward world -x/-z where the real dune steepens; the camera waits ahead on
    // the slope (so it looks toward world +z, the hero direction) and we see his tired face with the whole trail running back behind him.
    const P0 = { x: 3.0, z: 8.0 }, YAW = 0.46
    const S = nightStage(k, shot, [P0.x, 0, P0.z])
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1); pel.setBandage({ wingL: true })
    const bike = makeBike(S, { seed: 3 }); bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0 })
    const dust = makePS(S, 'dust', 80, 101), sand = makePS(S, 'sand', 900, 102)
    sand.tint.setRGB(1.5, 1.3, 1.1); dust.tint.setRGB(1.4, 1.25, 1.1)
    const warm = new THREE.PointLight(0xffa860, 0, 4, 1.6); S.W.add(warm)
    let sim = null
    const V = 0.6
    const anch = {}, ride = {}
    const look = new Lag3(THREE, 0.2), lookT = new THREE.Vector3()
    const hd = new THREE.Vector3(Math.sin(YAW), 0, Math.cos(YAW)), pp = new THREE.Vector3(hd.z, 0, -hd.x)
    let lastStep = -1, lastM = -1
    const mkSim = () => { sim = k.bikesim.createBikeSim({ ground: S.ground, accel: 9, maxSpeed: 1.2, x: P0.x, z: P0.z, yaw: YAW, roundness: 0, seed: 5, speed: V }); lastStep = -1; lastM = -1 }
    const laidTrail = () => { // everything he has already done: a long staggered footprint trail and the square-wheel dashes, running back down the dune
      for (let i = 1; i < 34; i++) {
        const d = i * 0.52 + 0.62, side = i & 1 ? 1 : -1
        S.mark.foot(P0.x - hd.x * d + pp.x * 0.13 * side, P0.z - hd.z * d + pp.z * 0.13 * side, YAW + (side * 0.12), 0.22, 0.95)
      }
      for (let d = 0.1; d < 17; d += 0.1) if ((d % 0.5) < 0.36) S.mark.track(P0.x - hd.x * d, P0.z - hd.z * d, YAW, 0.055, 0.9)
    }
    const stepper = pelStepper(pel, (t, dt) => {
      const s = sim.state
      bike.object.updateMatrixWorld(true); bike.anchors(anch)
      const hx = Math.sin(s.yaw), hz = Math.cos(s.yaw)
      pel.object.position.set(s.x - hx * 0.62, 0, s.z - hz * 0.62)
      pel.object.position.y = S.H(pel.object.position.x, pel.object.position.z)
      pel.object.rotation.set(0, s.yaw, 0)
      Object.assign(ride, { gripL: anch.gripL, gripR: anch.gripR })
      lookT.set(s.x + hx * 0.4, S.H(s.x, s.z) + 0.15 + 0.08 * Math.sin(t * 1.5), s.z + hz * 0.4 + 0.9) // eyes on the next metre of dune, then up at us
      const up = sm(rg(t, 1.1, 1.6))
      lookT.lerp(new THREE.Vector3(s.x + 1.6, S.H(s.x, s.z) + 0.55, s.z + 2.6), up * 0.5)
      return { action: 'push', phase: Math.abs(s.z - P0.z) / 0.52 * PI, ride, look: look.step(lookT, dt), emotion: { tired: 1, sad: 0.5 }, bill: 0.04, lids: 0.2, lean: 0.14 + 0.05 * Math.sin(t * 2.8), wing: { R: { spread: 0.1 } } }
    })
    const sch = makeSched()
    for (let i = 0; i < 9; i++) sch.add(0.1 + 0.22 * i, (t) => { // wind lifting ribbons of sand across the trail: the dune starts to erase him
      const s = sim.state; sand.emit(t, new THREE.Vector3(s.x + 1.0 - 0.7 * (i % 3), S.H(s.x, s.z) + 0.06, s.z - 1.2 - 1.1 * (i % 4)), new THREE.Vector3(-1, 0.06, 0.1), 26, { area: 1.2, speed: 2.1, size: 1.5, spread: 0.3 })
    })
    const reset = () => { mkSim(); pel.reset(); stepper.reset(); look.reset(); sch.reset(); dust.reset(); sand.reset(); laidTrail() }
    reset()
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        if (dt > 0) sim.step(dt, { targetSpeed: V, skill: 1, steer: 0 })
        const s = sim.state
        sim.applyTo(bike); bike.update(dt)
        const hx = Math.sin(s.yaw), hz = Math.cos(s.yaw)
        const step = Math.floor(Math.abs(s.z - P0.z) / 0.45)
        if (step !== lastStep && dt > 0) { lastStep = step; const side = step & 1 ? 1 : -1; const fx = s.x - hx * 0.62 + pp.x * 0.13 * side, fz = s.z - hz * 0.62 + pp.z * 0.13 * side; S.mark.foot(fx, fz, YAW + side * 0.12, 0.22, 1.0); sand.emit(t, new THREE.Vector3(fx, S.H(fx, fz) + 0.03, fz), new THREE.Vector3(-0.4, 0.8, -0.2), 14, { area: 0.08, speed: 0.9, size: 1.4 }) }
        const qm = Math.floor(t * 60)
        if (qm !== lastM && dt > 0) { lastM = qm; if (s.bumpY < 0.03) for (const o of [-0.425, 0.425]) S.mark.track(s.x + hx * o, s.z + hz * o, s.yaw, 0.055, 0.95) }
        warm.position.set(s.x + 0.4, S.H(s.x, s.z) + 0.55, s.z + 0.2); warm.intensity = 0.0
        sch.run(t); stepper.step(t, dt, dt === 0); dust.update(t); sand.update(t)
      },
      camera(t, cam) {
        const s = sim.state, hx = Math.sin(YAW), hz = Math.cos(YAW), px = hz, pz = -hx
        const ahead = lerp(2.6, 2.3, t / 2), side = lerp(2.0, 1.7, t / 2)
        const cx = s.x + hx * ahead + px * side, cz = s.z + hz * ahead + pz * side
        const lx = s.x - hx * 0.2, lz = s.z - hz * 0.2
        kit.aim(cam, [cx, S.H(cx, cz) + 1.15, cz], [lx - hx * 0.3, S.H(lx, lz) + 0.8, lz - hz * 0.3], 38)
        cam.rotateZ(0.08); kit.handheld(cam, t, 2.2)
      },
      post: () => ({ bars: 0.1, grain: 0.07, ...NIGHT, exposure: 0.62, vignette: 0.4 }),
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A15 — macro: the fix  (37–39 s): wheels round, chain links assemble, pedals click on
// =====================================================================================================================
export const A15 = {
  events: [
    { t: 0.06, type: 'clunk', gain: 0.5 }, { t: 0.34, type: 'boing', gain: 0.45, pan: 0.2 },
    { t: 0.52, type: 'chain', gain: 0.6, pan: -0.2 }, { t: 0.7, type: 'chain', gain: 0.65, pan: -0.1 }, { t: 0.88, type: 'chain', gain: 0.7 },
    { t: 1.02, type: 'chain', gain: 0.65, pan: 0.15 }, { t: 1.2, type: 'chain', gain: 0.65, pan: 0.2 }, { t: 1.4, type: 'chain', gain: 0.7, pan: 0.2 },
    { t: 1.5, type: 'clunk', gain: 0.8 }, { t: 1.78, type: 'clunk', gain: 1.0 }, { t: 1.78, type: 'spark', gain: 0.7, dur: 0.35 },
  ],
  build(k, shot) {
    const S = nightStage(k, shot, [0, 0, 0])
    const { THREE, kit } = S
    const warm = new THREE.PointLight(0xffb070, 5.0, 4, 1.7); warm.position.set(0.35, 0.55, 0.8); S.W.add(warm)
    const bike = makeBike(S, { seed: 3 })
    bike.set({ wheelRoundness: 0, chainLinks: 0, pedalAttach: 0, kickstand: 1 })
    const gy = S.H(0, 0)
    bike.object.position.set(0, gy, 0); bike.object.rotation.set(0, PI / 2, 0)
    const sparks = makePS(S, 'sparks', 80, 111), sand = makePS(S, 'sand', 60, 112)
    const sch = makeSched()
    const BB = new THREE.Vector3(0.0, gy + 0.27, 0.0)
    sch.add(1.78, (t) => sparks.emit(t, BB.clone().add(new THREE.Vector3(0.0, 0.0, 0.08)), new THREE.Vector3(0.1, 0.6, 1), 26, { area: 0.02, speed: 0.55, size: 1.2 }))
    sch.add(0.06, (t) => sand.emit(t, new THREE.Vector3(0.43, gy + 0.02, 0.1), new THREE.Vector3(0.3, 0.8, 0.5), 10, { area: 0.12, speed: 0.6 }))
    const state = (t) => {
      const round = sm(rg(t, 0.04, 0.42))
      const chain = rg(t, 0.5, 1.45)
      const pedal = Math.pow(sm(rg(t, 1.3, 1.78)), 2.4)
      return { round, chain, pedal }
    }
    const reset = () => { sch.reset(); sparks.reset(); sand.reset() }
    reset()
    // four macro set-ups, hard cuts on the beats (0.5 s = 1 beat at 120 BPM)
    const cut = [
      camPath([[0, 0.9, 0.34, 0.65, 0.43, 0.26, 0.0, 38], [0.5, 0.85, 0.32, 0.58, 0.43, 0.26, 0.0, 33]]),
      camPath([[0.5, -0.12, 0.45, 0.62, -0.22, 0.36, 0.0, 32], [1.0, -0.2, 0.43, 0.5, -0.26, 0.36, 0.0, 27]]),
      camPath([[1.0, -0.2, 0.3, 0.48, -0.43, 0.28, 0.0, 28], [1.5, -0.3, 0.27, 0.42, -0.43, 0.27, 0.0, 24]]),
      camPath([[1.5, 0.55, 0.45, 0.85, 0.0, 0.3, 0.12, 34], [2.0, 0.42, 0.4, 0.7, 0.0, 0.28, 0.1, 28]]),
    ]
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        const st = state(t)
        bike.set({ wheelRoundness: st.round, chainLinks: st.chain, pedalAttach: st.pedal, wheelF: 0.25 + t * 0.5, wheelR: t * 0.5 })
        bike.update(dt)
        sch.run(t); sparks.update(t); sand.update(t)
      },
      camera(t, cam) { const i = Math.min(3, Math.floor(t / 0.5)); cut[i](t, cam, kit); kit.handheld(cam, t, 1.6); kit.shake(cam, t, 0.008 * bump(t, 1.78, 0.06), 12, 2) },
      post: (t) => { const b = [0, 0.5, 1.0, 1.5].map((c) => (t >= c && t < c + 0.09 ? 0.16 * (1 - (t - c) / 0.09) : 0)); return { bars: 0.1, grain: 0.06, ...NIGHT, exposure: 0.55, vignette: 0.4, flash: Math.max(...b) + 0.3 * bump(t, 1.78, 0.04) } },
      dispose: dispose(S),
    }
  },
}

// =====================================================================================================================
// A16 — dawn: he rolls a few metres, wobbling, starts to tip as we cut to black  (39–40 s)
// =====================================================================================================================
const A16_T0 = 0.5
export const A16 = {
  events: [
    { t: 0.0, type: 'chain', gain: 0.55, pan: -0.1 }, { t: 0.22, type: 'chain', gain: 0.5, pan: 0.0 }, { t: 0.44, type: 'chain', gain: 0.5 }, { t: 0.66, type: 'chain', gain: 0.45, pan: 0.1 }, { t: 0.88, type: 'chain', gain: 0.4, pan: 0.1 },
    { t: 0.12, type: 'whoosh', gain: 0.3, dur: 0.6 },
    { t: 0.78, type: 'swoosh', gain: 0.35, pan: 0.2 },
  ],
  build(k, shot) {
    const S = makeStage(k, shot, { shadow: 5, sunDir: [-0.35, 0.3, -0.85], sun: 3.6, fill: 0.8, focus: [0, 0, 1] })
    const { THREE, kit } = S
    const pel = makePel(S, 'hero', 1); pel.setBandage({ wingL: true })
    const bike = makeBike(S, { seed: 3 })
    bike.set({ wheelRoundness: 1, chainLinks: 1, pedalAttach: 1 })
    const dust = makePS(S, 'dust', 60, 121), sand = makePS(S, 'sand', 500, 122)
    sand.tint.setRGB(1.3, 1.08, 0.82)
    let lastM = -1
    const FLAT = () => ({ y: 0, nx: 0, ny: 1, nz: 0 })
    let sim = null, injected = false
    const anch = {}, ride = {}
    const look = new Lag3(THREE, 0.1), lookT = new THREE.Vector3()
    const Z0 = -0.2
    const mkSim = () => { sim = k.bikesim.createBikeSim({ ground: FLAT, x: 0, z: Z0, yaw: 0, roundness: 1, seed: 9, speed: 0.4 }); injected = false }
    const stepper = pelStepper(pel, (t, dt) => {
      const s = sim.state
      bike.object.updateMatrixWorld(true); bike.anchors(anch)
      pel.object.position.copy(bike.object.position); pel.object.quaternion.copy(bike.object.quaternion)
      Object.assign(ride, { seat: anch.seat, pedalL: anch.pedalL, pedalR: anch.pedalR, gripL: anch.gripL, gripR: anch.gripR })
      lookT.set(s.x * 0.3, 0.45, s.z + 3)
      return { action: 'ride', ride, phase: s.crank, look: look.step(lookT, dt), emotion: { fear: 0.25 + 0.7 * sm(rg(t, 0.55, 0.95)), hunger: 0.2, desire: 0.35 * (1 - sm(rg(t, 0.5, 0.9))) }, bill: 0.12, lean: s.lean * 0.4, wing: { L: { spread: 0.06 + 0.3 * sm(rg(t, 0.6, 1.0)) }, R: { spread: 0.06 + 0.3 * sm(rg(t, 0.6, 1.0)) } } }
    })
    const reset = () => { mkSim(); pel.reset(); stepper.reset(); look.reset(); dust.reset(); sand.reset(); lastM = -1 }
    reset()
    const camK = camPath([[0, 0.7, 0.62, 5.6, 0.0, 0.85, 0.3, 38], [1, 0.55, 0.55, 5.0, 0.1, 0.8, 1.4, 38]])
    return {
      scene: S.scene, reset,
      update(t, dt) {
        S.set.update(shot.start + t)
        if (dt > 0) {
          if (!injected && t >= A16_T0) { sim.state.leanRate += 0.35; injected = true }
          sim.step(dt, { pedal: 1, skill: t < A16_T0 ? 0.3 : 0.12, steer: 0 })
        }
        const s = sim.state
        sim.applyTo(bike); bike.object.position.y += S.H(s.x, s.z); bike.update(dt)
        const qm = Math.floor(t * 60)
        if (qm !== lastM && dt > 0) { // round wheels now: an unbroken, wobbling tyre line, sand flicked off the rear tyre
          lastM = qm; const hx = Math.sin(s.yaw), hz = Math.cos(s.yaw)
          for (const o of [-0.425, 0.425]) S.mark.track(s.x + hx * o, s.z + hz * o, s.yaw, 0.045, 0.85)
          if (qm % 6 === 0) sand.emit(t, new THREE.Vector3(s.x - hx * 0.425, S.H(s.x, s.z) + 0.03, s.z - hz * 0.425), new THREE.Vector3(-hx, 0.9, -hz), 18, { area: 0.04, speed: 1.0 + s.speed * 0.4, size: 1.8, spread: 0.5 })
        }
        stepper.step(t, dt, dt === 0); dust.update(t); sand.update(t)
      },
      camera(t, cam) { camK(t, cam, kit); kit.handheld(cam, t, 1.5) },
      post: (t) => ({ bars: 0.1, grain: 0.04, exposure: 1.05, sat: 1.05, gain: [1.04, 1.0, 0.94] }),
      dispose: dispose(S),
    }
  },
}

// ---- the hero view now lies toward world +Z: turn every camera by PI about Y (the foreground group W is turned the same way)
for (const d of [A02, A03, A04, A05, A06, A07, A08, A09, A10, A11, A12, A13, A14, A15, A16]) {
  const b = d.build
  d.build = (k, shot) => {
    const r = b(k, shot), c = r.camera, q = new k.THREE.Quaternion().setFromAxisAngle(new k.THREE.Vector3(0, 1, 0), PI)
    const st = lastStage
    if (c) r.camera = (t, cam) => {
      c(t, cam); cam.position.x = -cam.position.x; cam.position.z = -cam.position.z; cam.quaternion.premultiply(q)
      const gy = st.set.heightAt(cam.position.x, cam.position.z) + 0.25 // never under the sand
      if (cam.position.y < gy) cam.position.y = gy
    }
    const rs = r.reset
    r.reset = () => { st.set.reset?.(); rs?.() }
    return r
  }
}
