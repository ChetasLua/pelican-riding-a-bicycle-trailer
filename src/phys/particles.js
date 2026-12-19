// Deterministic particle systems. const ps = createParticles(preset, { max, seed }); ps.emit(t, origin, dir, count, opts); ps.update(t)
// Every particle is a pure function of (seed, emission index, particle index, absolute time): update(t) simulates each live
// particle from its birth at a fixed 1/120 s step (cached while time moves forward, re-run from birth when seeking back).
// Presets: sand dust sparks feathers snow embers lava shards splash fish.   ps.object is the THREE object to add to the scene.
import * as THREE from 'three'
import { mulberry32, hash32 } from './prng.js'
const { Vector3, Quaternion } = THREE
const SIM_DT = 1 / 120

const PRESETS = {
  sand:   { kind: 'sprite', blend: 'normal', life: [0.9, 1.9], speed: [0.8, 3.0], spread: 0.75, gravity: -5.0, drag: 2.2, size: [0.035, 0.1], sizeEnd: 0.8, settle: true,
            color: [[0, 0.78, 0.6, 0.36, 0.0], [0.06, 0.82, 0.64, 0.4, 0.9], [0.7, 0.8, 0.62, 0.38, 0.8], [1, 0.8, 0.62, 0.38, 0]] },
  dust:   { kind: 'sprite', blend: 'normal', life: [1.2, 2.8], speed: [0.3, 1.3], spread: 1.1, gravity: 0.15, drag: 3.0, size: [0.25, 0.5], sizeEnd: 2.6, rot: true,
            color: [[0, 0.72, 0.65, 0.55, 0], [0.12, 0.72, 0.65, 0.55, 0.38], [1, 0.72, 0.65, 0.55, 0]] },
  sparks: { kind: 'sprite', blend: 'add', life: [0.45, 1.3], speed: [2.0, 7.0], spread: 0.9, gravity: -9.0, drag: 0.25, size: [0.012, 0.024], sizeEnd: 0.5, stretch: 0.11, bounce: 0.45, fric: 0.5,
            color: [[0, 1.7, 1.55, 1.25, 1], [0.15, 1.6, 0.8, 0.22, 1], [0.55, 1.2, 0.26, 0.04, 0.85], [1, 0.25, 0.03, 0, 0]] },
  embers: { kind: 'sprite', blend: 'add', life: [2, 4.5], speed: [0.3, 1.2], spread: 1.2, gravity: 0.7, drag: 0.8, size: [0.015, 0.035], sizeEnd: 0.4, flicker: true, sway: 0.5,
            color: [[0, 1.5, 0.55, 0.1, 0], [0.1, 1.9, 0.7, 0.12, 1], [0.7, 0.95, 0.22, 0.03, 0.8], [1, 0.2, 0.03, 0, 0]] },
  lava:   { kind: 'sprite', blend: 'add', life: [1.0, 2.2], speed: [3, 8], spread: 0.55, gravity: -9.8, drag: 0.1, size: [0.08, 0.2], sizeEnd: 0.45, splat: true,
            color: [[0, 2.4, 1.0, 0.18, 1], [0.5, 1.6, 0.4, 0.05, 1], [1, 0.3, 0.04, 0.01, 0]] },
  snow:   { kind: 'sprite', blend: 'normal', life: [5, 9], speed: [0.0, 0.3], spread: 3.14, gravity: -0.7, drag: 1.5, size: [0.012, 0.03], sizeEnd: 1, sway: 0.35, settle: true,
            color: [[0, 1, 1, 1, 0], [0.05, 1, 1, 1, 0.9], [0.9, 1, 1, 1, 0.9], [1, 1, 1, 1, 0]] },
  splash: { kind: 'sprite', blend: 'normal', life: [0.5, 1.1], speed: [1.5, 4.5], spread: 0.6, gravity: -9.8, drag: 0.2, size: [0.02, 0.045], sizeEnd: 0.7, stretch: 0.07,
            color: [[0, 0.9, 0.97, 1, 0.9], [0.8, 0.8, 0.92, 1, 0.8], [1, 0.8, 0.92, 1, 0]] },
  feathers: { kind: 'mesh', mesh: 'feather', life: [5, 8], speed: [0.8, 3.2], spread: 1.3, gravity: -2.2, drag: 1.7, size: [0.7, 1.3], settle: true, flutter: 1 },
  shards:   { kind: 'mesh', mesh: 'shard', life: [3, 5], speed: [2, 7], spread: 1.4, gravity: -9.8, drag: 0.1, size: [0.6, 1.8], bounce: 0.35, fric: 0.6, settle: true, tumble: 9 },
  fish:     { kind: 'mesh', mesh: 'fish', life: [6, 9], speed: [1.5, 3.5], spread: 0.5, gravity: -9.8, drag: 0.05, size: [0.85, 1.15], bounce: 0.2, fric: 0.5, flop: true },
}

let softTex = null
function getSoftTex() {
  if (softTex) return softTex
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64)
  softTex = new THREE.CanvasTexture(c)
  return softTex
}

// ---------- fish geometry (shared by particles, rigid piles) ----------
export function createFishGeometry(len = 0.2) {
  const rings = 16, sides = 10
  const pos = [], col = [], idx = []
  const body = (t) => Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)), 0.7) * (1 - 0.35 * t) // t=0 nose .. 1 tail
  const gold = new THREE.Color(0.9, 0.36, 0.03), belly = new THREE.Color(1.0, 0.62, 0.16), fin = new THREE.Color(0.7, 0.16, 0.02)
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, z = len * (0.5 - t)
    const r = body(t) * len * 0.15
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2
      pos.push(Math.cos(a) * r * 0.62, Math.sin(a) * r * 1.0, z)
      const c = Math.sin(a) < -0.2 ? belly : gold
      col.push(c.r, c.g, c.b)
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = i * sides + (j + 1) % sides, c = a + sides, d = b + sides
    idx.push(a, b, c, b, d, c)
  }
  // nose + tail pinch caps handled by tiny radius at ends; tail fin
  const tz = -len * 0.5
  const v0 = pos.length / 3
  const add = (x, y, z, c) => { pos.push(x, y, z); col.push(c.r, c.g, c.b) }
  add(0, 0, tz + len * 0.1, fin); add(0.0, len * 0.2, tz - len * 0.16, fin); add(0, len * 0.04, tz - len * 0.08, fin); add(0, -len * 0.2, tz - len * 0.16, fin); add(0, -len * 0.04, tz - len * 0.08, fin)
  idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0 + 3, v0 + 2, v0 + 4, v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2, v0 + 3, v0 + 4, v0 + 2)
  // dorsal fin
  const v1 = pos.length / 3
  add(0, len * 0.14, len * 0.1, fin); add(0, len * 0.27, -len * 0.06, fin); add(0, len * 0.13, -len * 0.14, fin)
  idx.push(v1, v1 + 1, v1 + 2, v1, v1 + 2, v1 + 1)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
export function createFishInstances(count, len = 0.2) {
  const geo = createFishGeometry(len)
  const flop = new THREE.InstancedBufferAttribute(new Float32Array(count), 1), phase = new THREE.InstancedBufferAttribute(new Float32Array(count), 1)
  geo.setAttribute('iFlop', flop); geo.setAttribute('iPhase', phase)
  const uTime = { value: 0 }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.32, emissive: new THREE.Color(1.0, 0.42, 0.04), emissiveIntensity: 0.6, side: THREE.DoubleSide })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iFlop; attribute float iPhase; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n float wt = clamp(-position.z / ${(len * 0.5).toFixed(4)}, 0.0, 1.4); transformed.x += sin(uTime * 17.0 + iPhase - position.z * 22.0) * iFlop * wt * wt * ${(len * 0.2).toFixed(4)};`)
  }
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.castShadow = true; mesh.frustumCulled = false
  mesh.userData = { uTime, flop, phase, len, dispose() { geo.dispose(); mat.dispose() } }
  return mesh
}

function featherGeometry() {
  const L = 0.14, W = 0.03, seg = 8
  const pos = [], idx = [], nor = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, w = W * Math.sin(Math.PI * Math.pow(t, 0.7) * 0.98 + 0.05) * (1 - 0.2 * t)
    const bend = -0.02 * t * t
    pos.push(-w, bend, t * L, 0, bend + 0.004, t * L, w, bend, t * L)
  }
  for (let i = 0; i < seg; i++) { const a = i * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
function shardGeometry() {
  const s = new THREE.Shape(); s.moveTo(0, 0.05); s.lineTo(-0.012, -0.02); s.lineTo(0.018, -0.03); s.closePath()
  return new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: false })
}

export function createParticles(preset, { max = 512, seed = 1 } = {}) {
  const cfg = typeof preset === 'string' ? PRESETS[preset] : preset
  if (!cfg) throw Error('unknown particle preset ' + preset)
  const name = typeof preset === 'string' ? preset : 'custom'
  if (cfg.blend === 'normal' && !cfg._lin) { cfg.color = cfg.color.map(([t, r, g, b, a]) => [t, Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2), a]); cfg._lin = true }
  const ps = { cfg, max, seed, ground: null, emissions: [], count: 0, cursor: 0, name, tint: new THREE.Color(1, 1, 1), windX: 0, windZ: 0 }
  // per-slot state
  const S = {
    live: new Uint8Array(max), birth: new Float32Array(max), life: new Float32Array(max), em: new Int32Array(max), j: new Int32Array(max),
    p: new Float32Array(max * 3), v: new Float32Array(max * 3), simAge: new Float32Array(max), size: new Float32Array(max), r: new Float32Array(max * 4),
    flag: new Uint8Array(max), land: new Float32Array(max), nextFlop: new Float32Array(max), yaw: new Float32Array(max), roll: new Float32Array(max), q: new Float32Array(max * 4), w: new Float32Array(max * 3),
  }
  ps.S = S
  const gY = (x, z) => (ps.ground ? ps.ground(x, z).y : 0)
  let object, mesh = null, geo = null, mat = null, fishMesh = null
  const tmpM = new THREE.Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(), tmpP = new Vector3(), tmpE = new THREE.Euler()
  if (cfg.kind === 'sprite') {
    const base = new THREE.PlaneGeometry(1, 1)
    geo = new THREE.InstancedBufferGeometry(); geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv)
    geo.instanceCount = max
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    const iVel = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    const iData = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) // size, stretch, rot, -
    const iCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('iPos', iPos); geo.setAttribute('iVel', iVel); geo.setAttribute('iData', iData); geo.setAttribute('iCol', iCol)
    mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: cfg.blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { tex: { value: getSoftTex() }, tint: { value: ps.tint } },
      vertexShader: `attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iData; attribute vec4 iCol; varying vec4 vCol; varying vec2 vUv;
        void main(){ vUv = uv; vCol = iCol; vec4 mv = modelViewMatrix * vec4(iPos,1.0); vec2 q = position.xy; float s = iData.x;
          vec3 vv = (modelViewMatrix * vec4(iVel,0.0)).xyz; float sp = length(vv.xy);
          if (iData.y > 0.0 && sp > 0.01) { vec2 d = vv.xy / sp; vec2 pd = vec2(-d.y, d.x); float L = s * (1.0 + iData.y * sp * 20.0); mv.xy += d * q.x * L + pd * q.y * s; }
          else { float c = cos(iData.z), sn = sin(iData.z); mv.xy += vec2(c*q.x - sn*q.y, sn*q.x + c*q.y) * s; }
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D tex; uniform vec3 tint; varying vec4 vCol; varying vec2 vUv;
        void main(){ float a = texture2D(tex, vUv).a * vCol.a; if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb * ${cfg.blend === 'add' ? '1.0' : 'tint'}, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10
    object = mesh
    ps._attr = { iPos, iVel, iData, iCol }
  } else if (cfg.mesh === 'fish') {
    fishMesh = createFishInstances(max, 0.2)
    object = fishMesh; ps.fish = fishMesh
  } else {
    if (cfg.mesh === 'feather') {
      geo = featherGeometry(); mat = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.85, side: THREE.DoubleSide })
    } else {
      geo = shardGeometry()
      mat = [new THREE.MeshStandardMaterial({ color: 0x0a0a0c, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }),
        new THREE.MeshStandardMaterial({ color: 0xffc233, metalness: 1, roughness: 0.2, emissive: 0x6a4200, emissiveIntensity: 0.8 })]
    }
    mesh = new THREE.InstancedMesh(geo, mat, max); mesh.frustumCulled = false; mesh.castShadow = true
    object = mesh
  }
  ps.object = object

  // ---- emission ----
  ps.emit = function (t, origin, dir, count = 1, opts = {}) {
    const em = { t, origin: origin.clone(), dir: (dir ? dir.clone() : new Vector3(0, 1, 0)).normalize(), count, opts, idx: ps.emissions.length }
    ps.emissions.push(em)
    for (let k = 0; k < count; k++) {
      const s = ps.cursor; ps.cursor = (ps.cursor + 1) % max
      S.live[s] = 1; S.em[s] = em.idx; S.j[s] = k; S.birth[s] = t + (opts.stagger ? (k / count) * opts.stagger : 0)
      initParticle(s, em)
    }
    return em
  }
  function initParticle(s, em) {
    const o = em.opts
    const R = mulberry32(hash32(seed, em.idx, S.j[s], 7))
    const r = [R(), R(), R(), R(), R(), R(), R(), R()]
    S.r[s * 4] = r[0]; S.r[s * 4 + 1] = r[1]; S.r[s * 4 + 2] = r[2]; S.r[s * 4 + 3] = r[3]
    const lerp = (a, b, t) => a + (b - a) * t
    const lf = o.life ?? 1
    S.life[s] = lerp(cfg.life[0], cfg.life[1], r[0]) * lf
    const spread = (o.spread ?? cfg.spread)
    // direction in cone around em.dir
    const ca = Math.cos(spread * Math.sqrt(r[1])), sa = Math.sqrt(1 - ca * ca), ph = r[2] * Math.PI * 2
    const d = em.dir
    const up = Math.abs(d.y) < 0.95 ? _up : _fw
    const u = _u1.crossVectors(d, up).normalize(), w = _u2.crossVectors(d, u)
    const sp = lerp(cfg.speed[0], cfg.speed[1], r[3]) * (o.speed ?? 1)
    const vx = (d.x * ca + (u.x * Math.cos(ph) + w.x * Math.sin(ph)) * sa) * sp
    const vy = (d.y * ca + (u.y * Math.cos(ph) + w.y * Math.sin(ph)) * sa) * sp
    const vz = (d.z * ca + (u.z * Math.cos(ph) + w.z * Math.sin(ph)) * sa) * sp
    const area = o.area ?? 0
    const ax = (r[4] - 0.5) * 2 * area, az = (r[5] - 0.5) * 2 * area
    S.p[s * 3] = em.origin.x + ax; S.p[s * 3 + 1] = em.origin.y + (o.height ? r[6] * o.height : 0); S.p[s * 3 + 2] = em.origin.z + az
    S.v[s * 3] = vx + (o.vel ? o.vel.x : 0); S.v[s * 3 + 1] = vy + (o.vel ? o.vel.y : 0); S.v[s * 3 + 2] = vz + (o.vel ? o.vel.z : 0)
    S.size[s] = lerp(cfg.size[0], cfg.size[1], r[6]) * (o.size ?? 1)
    S.simAge[s] = 0; S.flag[s] = 0; S.land[s] = -1; S.nextFlop[s] = 0.15 + r[7] * 0.4; S.yaw[s] = r[5] * Math.PI * 2; S.roll[s] = 0
    // orientation / spin for mesh types
    if (cfg.kind === 'mesh') {
      tmpQ.setFromEuler(tmpE.set(r[0] * 6.28, r[1] * 6.28, r[2] * 6.28))
      S.q[s * 4] = tmpQ.x; S.q[s * 4 + 1] = tmpQ.y; S.q[s * 4 + 2] = tmpQ.z; S.q[s * 4 + 3] = tmpQ.w
      const tb = (cfg.tumble ?? 3)
      S.w[s * 3] = (r[3] - 0.5) * tb * 2; S.w[s * 3 + 1] = (r[4] - 0.5) * tb * 2; S.w[s * 3 + 2] = (r[7] - 0.5) * tb * 2
      if (cfg.mesh === 'fish') { S.yaw[s] = Math.atan2(vx, vz) + (r[5] - 0.5) * 0.8 }
    }
  }
  const _up = new Vector3(0, 1, 0), _fw = new Vector3(0, 0, 1), _u1 = new Vector3(), _u2 = new Vector3()

  // ---- simulation of one slot to a given age (fixed steps) ----
  function step(s, dt, age) {
    const k = s * 3
    const p = S.p, v = S.v
    const cf = cfg
    let drag = cf.drag
    if (S.flag[s] === 1) { // settled on the ground
      return
    }
    let ay = cf.gravity
    // wind / sway
    let ax = ps.windX, az = ps.windZ
    if (cf.sway) { const ph = S.r[s * 4 + 2] * 6.28; ax += Math.sin(age * 1.7 + ph) * cf.sway * 2; az += Math.cos(age * 1.3 + ph * 1.3) * cf.sway * 2 }
    if (cf.flutter) { // feathers: lateral rocking + terminal velocity
      const ph = S.r[s * 4 + 2] * 6.28
      ax += Math.sin(age * 5.3 + ph) * 5 * cf.flutter; az += Math.cos(age * 4.1 + ph * 2) * 5 * cf.flutter; ay += Math.sin(age * 9 + ph) * 1.2
    }
    const e = Math.exp(-drag * dt)
    // semi-implicit with analytic drag
    v[k] = (v[k] + ax * dt) * e; v[k + 1] = (v[k + 1] + ay * dt) * e; v[k + 2] = (v[k + 2] + az * dt) * e
    p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt
    const gy = gY(p[k], p[k + 2]) + (cf.mesh === 'fish' ? 0.025 : cf.mesh === 'shard' ? 0.006 : cf.mesh === 'feather' ? 0.004 : 0.01 * S.size[s] / 0.05)
    if (p[k + 1] < gy) {
      p[k + 1] = gy
      if (cf.bounce !== undefined && Math.abs(v[k + 1]) > 0.9) {
        v[k + 1] = -v[k + 1] * cf.bounce; const f = 1 - (cf.fric ?? 0.5) * 0.5; v[k] *= f; v[k + 2] *= f
        if (cf.tumble) { S.w[s * 3] *= -0.6; S.w[s * 3 + 1] *= 0.8; S.w[s * 3 + 2] *= -0.6 }
      } else if (cf.flop) {
        // fish on ground: slide + flop cycle
        v[k + 1] = 0; const f = Math.exp(-6 * dt); v[k] *= f; v[k + 2] *= f
        if (S.land[s] < 0) S.land[s] = age
        if (age > S.nextFlop[s]) {
          const R = mulberry32(hash32(seed, S.em[s], S.j[s], Math.floor(age * 100)))
          const a = R() * 6.28, str = 0.7 + R() * 0.9
          v[k + 1] = 1.4 + R() * 1.8; v[k] += Math.sin(a) * str; v[k + 2] += Math.cos(a) * str
          S.yaw[s] += (R() - 0.5) * 2.2; S.roll[s] = S.roll[s] + (R() < 0.5 ? Math.PI : -Math.PI) * 0.5
          S.nextFlop[s] = age + 0.28 + R() * 0.35 + Math.min(1.2, (age - S.land[s]) * 0.15) // flops slow down as it tires
        }
      } else if (cf.settle || cf.splat) {
        v[k] = v[k + 1] = v[k + 2] = 0; S.flag[s] = 1; S.land[s] = age
      } else { v[k + 1] = Math.abs(v[k + 1]) * 0.1 }
    }
    if (cf.mesh === 'shard' && S.flag[s] === 0) {
      // integrate orientation
      qx = S.q[s * 4]; qy = S.q[s * 4 + 1]; qz = S.q[s * 4 + 2]; qw = S.q[s * 4 + 3]
      tmpQ.set(qx, qy, qz, qw)
      const wx = S.w[s * 3], wy = S.w[s * 3 + 1], wz = S.w[s * 3 + 2]
      const h = 0.5 * dt
      tmpQ.set(qx + h * (wx * qw + wy * qz - wz * qy), qy + h * (wy * qw + wz * qx - wx * qz), qz + h * (wz * qw + wx * qy - wy * qx), qw + h * (-wx * qx - wy * qy - wz * qz)).normalize()
      S.q[s * 4] = tmpQ.x; S.q[s * 4 + 1] = tmpQ.y; S.q[s * 4 + 2] = tmpQ.z; S.q[s * 4 + 3] = tmpQ.w
      if (p[k + 1] <= gy + 1e-4 && Math.abs(v[k + 1]) < 0.9 && Math.hypot(v[k], v[k + 2]) < 0.4) { S.flag[s] = 1; S.land[s] = age }
    }
  }
  let qx, qy, qz, qw
  // ---- update ----
  ps.update = function (t) {
    let aliveN = 0
    const A = ps._attr
    const cols = cfg.color
    for (let s = 0; s < max; s++) {
      if (!S.live[s]) { hide(s); continue }
      const age = t - S.birth[s]
      if (age < 0 || age > S.life[s]) { hide(s); continue }
      if (age < S.simAge[s] - 1e-6) initParticle(s, ps.emissions[S.em[s]])
      while (S.simAge[s] + SIM_DT <= age) { S.simAge[s] += SIM_DT; step(s, SIM_DT, S.simAge[s]) }
      const rem = age - S.simAge[s], k = s * 3
      const px = S.p[k] + (S.flag[s] ? 0 : S.v[k] * rem), py = S.p[k + 1] + (S.flag[s] ? 0 : S.v[k + 1] * rem), pz = S.p[k + 2] + (S.flag[s] ? 0 : S.v[k + 2] * rem)
      const f = age / S.life[s]
      aliveN++
      if (cfg.kind === 'sprite') {
        // colour stops
        let i = 0; while (i < cols.length - 2 && f > cols[i + 1][0]) i++
        const a = cols[i], b = cols[i + 1], u = Math.min(1, Math.max(0, (f - a[0]) / (b[0] - a[0])))
        let al = a[4] + (b[4] - a[4]) * u
        if (cfg.flicker) al *= 0.65 + 0.35 * Math.sin(age * 23 + S.r[s * 4 + 1] * 40)
        let size = S.size[s] * (1 + (cfg.sizeEnd - 1) * f)
        if (cfg.splat && S.flag[s]) size *= 1.3
        if (cfg.settle && S.flag[s] && !cfg.sway) { al *= 1 }
        A.iPos.array[k] = px; A.iPos.array[k + 1] = py; A.iPos.array[k + 2] = pz
        A.iVel.array[k] = S.flag[s] ? 0 : S.v[k]; A.iVel.array[k + 1] = S.flag[s] ? 0 : S.v[k + 1]; A.iVel.array[k + 2] = S.flag[s] ? 0 : S.v[k + 2]
        const d = s * 4
        A.iData.array[d] = size; A.iData.array[d + 1] = cfg.stretch || 0; A.iData.array[d + 2] = cfg.rot ? S.r[d + 1] * 6.28 + age * (S.r[d + 2] - 0.5) * 0.8 : 0; A.iData.array[d + 3] = 0
        A.iCol.array[d] = a[1] + (b[1] - a[1]) * u; A.iCol.array[d + 1] = a[2] + (b[2] - a[2]) * u; A.iCol.array[d + 2] = a[3] + (b[3] - a[3]) * u; A.iCol.array[d + 3] = al
      } else {
        const m = object
        let scl = S.size[s] * (f > 0.9 ? (1 - f) * 10 : 1)
        if (cfg.mesh === 'feather') {
          const ph = S.r[s * 4 + 2] * 6.28, settled = S.flag[s], la = settled ? Math.exp(-(age - S.land[s]) * 7) : 1
          tmpE.set(Math.PI / 2 * (settled ? 1 : 0) + Math.sin(age * 6 + ph) * 0.9 * la + (settled ? 0 : Math.PI / 2 * 0), S.r[s * 4 + 1] * 6.28 + (settled ? 0 : age * (S.r[s * 4 + 3] - 0.5) * 3), Math.sin(age * 4.4 + ph * 2) * 0.8 * la, 'YXZ')
          tmpE.set(Math.sin(age * 6 + ph) * 0.9 * la, S.r[s * 4 + 1] * 6.28 + (settled ? 0 : age * (S.r[s * 4 + 3] - 0.5) * 3), Math.sin(age * 4.4 + ph * 2) * 0.8 * la, 'YXZ')
          // feather lies in XZ plane (length along z) => already flat; lift lies on ground
          tmpQ.setFromEuler(tmpE)
          tmpM.compose(tmpP.set(px, py, pz), tmpQ, tmpS.set(scl, scl, scl)); m.setMatrixAt(s, tmpM)
        } else if (cfg.mesh === 'shard') {
          if (S.flag[s]) tmpQ.set(S.q[s * 4], S.q[s * 4 + 1], S.q[s * 4 + 2], S.q[s * 4 + 3]) // frozen where it landed
          else { const hh = 0.5 * rem; tmpQ.set(S.q[s * 4] , S.q[s * 4 + 1], S.q[s * 4 + 2], S.q[s * 4 + 3]) }
          const r0 = S.r[s * 4 + 3]
          tmpM.compose(tmpP.set(px, py, pz), tmpQ, tmpS.set(scl * (0.6 + r0), scl * (0.8 + S.r[s * 4 + 1]), scl)); m.setMatrixAt(s, tmpM)
        } else { // fish
          const R = fishMesh.userData
          const onG = S.land[s] >= 0
          const yaw = S.yaw[s]
          // roll about the long axis eases toward target (flop spin)
          const tgt = S.roll[s]
          const air = py > gY(px, pz) + 0.03
          const rl = (air ? tgt : tgt) + (air ? 0 : 0)
          const pitch = air ? Math.atan2(-S.v[k + 1], Math.hypot(S.v[k], S.v[k + 2]) + 0.5) * 0.6 : 0
          tmpE.set(pitch, yaw, onG ? Math.PI / 2 * (Math.round(rl / Math.PI) % 2 === 0 ? 1 : -1) * 0.9 + (air ? rl * 0.2 : 0) : Math.sin(age * 8) * 0.3 + rl * 0.3, 'YXZ')
          tmpQ.setFromEuler(tmpE)
          tmpM.compose(tmpP.set(px, py, pz), tmpQ, tmpS.set(scl, scl, scl)); m.setMatrixAt(s, tmpM)
          R.flop.array[s] = onG ? 1.0 - Math.min(0.85, Math.max(0, (age - S.land[s]) * 0.12)) : 0.6
          R.phase.array[s] = S.r[s * 4 + 1] * 6.28
        }
      }
    }
    if (cfg.kind === 'sprite') { for (const a of Object.values(A)) a.needsUpdate = true }
    else {
      object.instanceMatrix.needsUpdate = true
      if (cfg.mesh === 'fish') { fishMesh.userData.flop.needsUpdate = true; fishMesh.userData.phase.needsUpdate = true; fishMesh.userData.uTime.value = t }
    }
    ps.count = aliveN
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0)
  function hide(s) {
    if (cfg.kind === 'sprite') { const A = ps._attr; A.iData.array[s * 4] = 0; A.iCol.array[s * 4 + 3] = 0; A.iPos.array[s * 3] = A.iPos.array[s * 3 + 1] = A.iPos.array[s * 3 + 2] = 0 }
    else object.setMatrixAt(s, zero)
  }
  ps.reset = function () { ps.emissions.length = 0; ps.cursor = 0; ps.count = 0; S.live.fill(0) }
  ps.dispose = function () { geo && geo.dispose(); if (mat) { Array.isArray(mat) ? mat.forEach((m) => m.dispose()) : mat.dispose() } fishMesh && fishMesh.userData.dispose(); object.dispose && object.dispose() }
  for (let s = 0; s < max; s++) hide(s)
  return ps
}
export const PARTICLE_PRESETS = Object.keys(PRESETS)
