// CITADEL — the top of the stone aqueduct: 4 m wide paved deck (crowned for drainage), low parapets with
// coping and pedestal posts every 4 m, moss in the joints, wear in the wheel line, tufts at the parapet foot,
// mist drifting past. Deck axis = +X (the castle is ahead on +X), x in [-25,55], z in [-2,2]; parapet cap tops
// the sides (rideable), beyond it the world drops away (heightAt = -40).
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, bladeClump, windPatch, driftPoints, worldUV, mulberry32, smooth, clamp, lerp, TAU, h2, rockGeometry } from './common.js'

const N = makeNoise(51)
const X0 = -25, X1 = 55, HW = 2.0, PW = 0.45, PH = 0.52, POSTS = 4

export function build() {
  const root = new THREE.Group()
  const tile = 2.4
  // ---- flagstone texture: staggered slabs 0.4 m high, joints with moss
  const ROWS = 6
  const slabAt = (u, v) => {
    const row = Math.floor(v * ROWS)
    const off = h2(row, 7, 3)
    const lenN = 2 + Math.floor(h2(row, 1) * 2) // slabs per row (2..3)
    const uu = ((u * lenN + off) % 1 + 1) % 1
    const id = Math.floor(u * lenN + off) + row * 17
    const fy = (v * ROWS) % 1
    return { uu, fy, id, row, lenN }
  }
  const surf = bakeSurface({
    size: 1024, tile, normalGain: 1.3,
    height: (u, v) => {
      const s = slabAt(u, v)
      const dEdge = Math.min(s.uu * (tile / s.lenN), (1 - s.uu) * (tile / s.lenN), s.fy * (tile / ROWS), (1 - s.fy) * (tile / ROWS)) // metres to joint
      const joint = 1 - smooth(0.004, 0.026, dEdge)
      const dome = 0.006 * smooth(0, 0.25, dEdge) * (0.6 + 0.8 * h2(s.id, 5))
      const tilt = (h2(s.id, 9) - 0.5) * 0.012 * (s.uu - 0.5)
      const rough = 0.0022 * N.fbm(u * 60, v * 60, 3, 60, 60) + 0.0007 * N.noise(u * 200, v * 200, 200, 200)
      const chip = Math.max(0, N.noise(u * 24 + 3, v * 24, 24, 24) - 0.5) * -0.006 * smooth(0.0, 0.05, 0.05 - dEdge * 0.3)
      return dome + tilt + rough - 0.018 * joint + chip
    },
    color: (u, v, h, cav, slope, o) => {
      const s = slabAt(u, v)
      const dEdge = Math.min(s.uu * (tile / s.lenN), (1 - s.uu) * (tile / s.lenN), s.fy * (tile / ROWS), (1 - s.fy) * (tile / ROWS))
      const joint = 1 - smooth(0.004, 0.03, dEdge)
      const sv = h2(s.id, 2), sv2 = h2(s.id, 6)
      const g = N.fbm(u * 14, v * 14, 4, 14, 14), fine = N.noise(u * 220, v * 220, 220, 220)
      let k = 0.5 + 0.1 * (sv - 0.5) * 2 + 0.1 * g + 0.035 * fine + 2.5 * cav
      const streak = 0.5 + 0.5 * N.noise(u * 4 + s.id, v * 30, 4, 30)
      k *= 1 - 0.14 * streak * sv2
      let r = k * (1.06 + 0.04 * (sv2 - 0.5)), gg = k * (1.0 + 0.04 * (sv - 0.5)), b = k * (0.84 + 0.05 * sv2)
      const moss = clamp(joint * (1.0 + 0.9 * (0.5 + 0.5 * N.fbm(u * 9 + 3, v * 9, 3, 9, 9))) + 0.6 * smooth(0.45, 0.75, 0.5 + 0.5 * N.fbm(u * 6 + 8, v * 6, 3, 6, 6)) * (1 - smooth(0.0, 0.06, dEdge)) * 1.2, 0, 1)
      r = lerp(r, 0.07 + 0.05 * fine, moss * 0.75); gg = lerp(gg, 0.17 + 0.07 * g, moss * 0.8); b = lerp(b, 0.045, moss * 0.75)
      const lip = smooth(0.008, 0.02, dEdge) * (1 - smooth(0.02, 0.05, dEdge)) * (0.4 + 0.6 * sv2)
      r *= 1 + 0.16 * lip; gg *= 1 + 0.15 * lip; b *= 1 + 0.12 * lip
      const dark = joint * (1 - moss) * 0.5
      o[0] = r * (1 - dark); o[1] = gg * (1 - dark); o[2] = b * (1 - dark)
      o[3] = lerp(0.82, 0.95, moss) - 0.1 * (1 - joint) * smooth(0.5, 0.9, sv)
    },
  })
  const mat = groundMaterial(surf, { key: 'citadel-stone', normalScale: 1.0, envMapIntensity: 0.8, spec: 0.5 })
  mat.color.setRGB(1.08, 0.97, 0.82)
  const crown = (z) => 0.035 * (1 - (z / HW) * (z / HW))
  const heightAt = (x, z) => {
    const az = Math.abs(z)
    if (x < X0 || x > X1) return -40
    if (az <= HW) return crown(z)
    if (az <= HW + PW) return PH
    return -40
  }
  // wheel-line wear: a lighter polished band along the centre (vertex tint) and moss near the edges
  const deck = makeTerrain({
    cx: (X0 + X1) / 2, cz: 0, hx: (X1 - X0) / 2, hz: HW, nx: 160, nz: 8, ax: 1, az: 1, height: (x, z) => crown(Math.max(-HW, Math.min(HW, z))), tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const wear = 1 - smooth(0.2, 1.3, Math.abs(Math.abs(z) - 0.55))
      const edge = smooth(1.2, 2.0, Math.abs(z))
      const m = 0.9 + 0.22 * N.fbm(x * 0.15, z * 0.5, 3)
      const k = m * (1 + 0.18 * wear) * (1 - 0.25 * edge)
      c[0] = k; c[1] = k * (1 + 0.1 * edge); c[2] = k * (1 - 0.06 * edge)
    },
  })
  root.add(deck)

  // ---- parapets: base wall + coping stones (merged), pedestal posts
  const pm = groundMaterial(surf, { key: 'citadel-wall', normalScale: 0.9, mix: 0.55, spec: 0.4 })
  pm.color.setRGB(1.08, 0.97, 0.82)
  const geos = []
  const box = (x0, y0, z0, x1, y1, z1, rgb = [1, 1, 1]) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, Math.max(1, Math.round((x1 - x0) / 2)), 1, 1)
    worldUV(g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tile, rgb)
    return g
  }
  const pr = mulberry32(14)
  for (const sg of [-1, 1]) {
    const zi = sg * HW, zo = sg * (HW + PW)
    // wall body in coping-stone segments with small height/offset jitter
    let x = X0
    while (x < X1) {
      const len = 0.9 + pr() * 0.9, x1 = Math.min(X1, x + len)
      const j = (pr() - 0.5) * 0.012
      const g = 0.7 + 0.3 * pr()
      geos.push(box(x + 0.004, -0.6, Math.min(zi, zo), x1 - 0.004, PH + j, Math.max(zi, zo), [g, g, g]))
      x = x1
    }
    // pedestal posts every POSTS m
    for (let px = X0 + 1; px < X1; px += POSTS) {
      const zc = sg * (HW + PW / 2)
      geos.push(box(px - 0.3, 0, zc - 0.3, px + 0.3, PH + 0.5, zc + 0.3, [0.85, 0.85, 0.85]))
      geos.push(box(px - 0.36, PH + 0.5, zc - 0.36, px + 0.36, PH + 0.58, zc + 0.36, [0.9, 0.9, 0.9]))
    }
  }
  const wall = new THREE.Mesh(mergeIdx(geos), pm)
  wall.castShadow = wall.receiveShadow = true
  root.add(wall)
  // post caps (little 4-sided spires, like the turrets on the painted bridge)
  const capGeo = new THREE.ConeGeometry(0.34, 0.5, 4); capGeo.rotateY(Math.PI / 4)
  const capMat = new THREE.MeshStandardMaterial({ color: 0x4d4a42, roughness: 0.8 })
  const caps = []
  for (const sg of [-1, 1]) for (let px = X0 + 1; px < X1; px += POSTS) caps.push([px, sg * (HW + PW / 2)])
  root.add(scatter(capGeo, capMat, caps.length, (i, d) => { d.position.set(caps[i][0], PH + 0.58 + 0.25, caps[i][1]) }, { cast: true }))

  // ---- bridge body under the deck: side walls with arches (seen from outside views), dark soffit
  const bodyShape = (side) => {
    const sh = new THREE.Shape()
    sh.moveTo(X0, 0); sh.lineTo(X1, 0); sh.lineTo(X1, -14); sh.lineTo(X0, -14); sh.lineTo(X0, 0)
    const pitch = 8
    for (let ax = X0 + 1; ax + pitch - 2 < X1; ax += pitch) {
      const h = new THREE.Path()
      const x0 = ax + 1, x1 = ax + pitch - 1, r = (x1 - x0) / 2
      h.moveTo(x0, -14.5); h.lineTo(x0, -3.6 - 0.0); h.absarc(x0 + r, -3.6, r, Math.PI, 0, true); h.lineTo(x1, -14.5); h.lineTo(x0, -14.5)
      sh.holes.push(h)
    }
    return sh
  }
  const bodyG = new THREE.ExtrudeGeometry(bodyShape(), { depth: 0.8, bevelEnabled: false, curveSegments: 10 })
  const bodyGs = [-1, 1].map((sg) => {
    const g = bodyG.clone()
    worldUV(g, new THREE.Matrix4().makeTranslation(0, 0, sg > 0 ? HW - 0.4 : -HW - 0.4 + 0.0), tile, [0.55, 0.55, 0.55])
    return g
  })
  const body = new THREE.Mesh(mergeIdx(bodyGs.map((g) => (g.index ? g : g))), pm)
  body.castShadow = body.receiveShadow = true; root.add(body)
  const under = new THREE.Mesh(new THREE.BoxGeometry(X1 - X0, 0.6, 2 * HW), new THREE.MeshStandardMaterial({ color: 0x24211d, roughness: 1 }))
  under.position.set((X0 + X1) / 2, -0.35, 0); root.add(under)

  // ---- foot-of-parapet tufts and loose stones
  const tuftGeo = bladeClump({ blades: 18, h: 0.13, hVar: 0.5, w: 0.012, spread: 0.07, lean: 0.4, seed: 8, base: [0.06, 0.1, 0.03], tip: [0.34, 0.45, 0.14] })
  const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const wu = windPatch(tuftMat, { amp: 0.08, speed: 1.6, dir: [0.4, 1], key: 'citadel-tuft', height: 0.25 })
  const tr = mulberry32(31)
  root.add(scatter(tuftGeo, tuftMat, 200, (i, d) => {
    const x = X0 + 1 + tr() * (X1 - X0 - 2), sg = tr() < 0.5 ? -1 : 1
    const z = sg * (HW - 0.08 - Math.pow(tr(), 2) * 0.5)
    d.position.set(x, crown(z) - 0.008, z); d.rotation.y = tr() * TAU; const s = 0.7 + tr() * 1.1; d.scale.set(s, s, s)
  }, { cast: false }))
  const stoneGeo = rockGeometry(N, { seed: 3, detail: 1, rough: 0.35, flat: 0.5, base: [0.3, 0.28, 0.25], hi: [0.5, 0.47, 0.42] })
  const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
  root.add(scatter(stoneGeo, stoneMat, 140, (i, d) => {
    const x = X0 + tr() * (X1 - X0), z = (tr() - 0.5) * 3.8, s = 0.01 + Math.pow(tr(), 3) * 0.05
    d.position.set(x, crown(z) + s * 0.2, z); d.rotation.y = tr() * 6; d.scale.set(s * 1.3, s * 0.7, s)
  }, { cast: true }))


  // ---- pennants on poles: verlet cloth, stepped at a fixed 1/60 s from t=0 (replays when t goes backwards)
  const bc = document.createElement('canvas'); bc.width = 128; bc.height = 64
  { const g = bc.getContext('2d'); g.fillStyle = '#7a1620'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#c9a24a'; g.fillRect(0, 6, 128, 4); g.fillRect(0, 54, 128, 4)
    g.beginPath(); g.moveTo(30, 32); g.lineTo(52, 18); g.lineTo(74, 32); g.lineTo(52, 46); g.closePath(); g.fill(); g.fillStyle = '#7a1620'; g.beginPath(); g.arc(52, 32, 5, 0, 7); g.fill() }
  const banTex = new THREE.CanvasTexture(bc); banTex.colorSpace = THREE.SRGBColorSpace
  const banMat = new THREE.MeshStandardMaterial({ map: banTex, roughness: 0.85, side: THREE.DoubleSide })
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a2c1c, roughness: 0.7 })
  const NU = 9, NV = 4, LEN = 1.5, WID = 0.55
  const flags = []
  for (let k = 0; k < 6; k++) {
    const sg = k % 2 ? 1 : -1, px = X0 + 1 + (k * 3 + 1) * POSTS, pz = sg * (HW + PW / 2)
    if (px > X1 - 2) break
    const top = PH + 0.58 + 0.5 + 2.4
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 2.9, 6), poleMat); pole.position.set(px, PH + 0.58 + 1.45, pz); pole.castShadow = true; root.add(pole)
    const P = [], Q = [], rest = []
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const x = (i / (NU - 1)) * LEN, w = WID * (1 - 0.9 * i / (NU - 1)), y = -((j / (NV - 1)) - 0.5) * w; P.push(new THREE.Vector3(px + x * 0.02, top + y - 0.3, pz + x)); Q.push(P[P.length - 1].clone()) }
    const idx = (i, j) => i * NV + j, cons = []
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { if (i + 1 < NU) cons.push([idx(i, j), idx(i + 1, j), P[idx(i, j)].distanceTo(P[idx(i + 1, j)])]); if (j + 1 < NV) cons.push([idx(i, j), idx(i, j + 1), P[idx(i, j)].distanceTo(P[idx(i, j + 1)])]) }
    const g = new THREE.BufferGeometry(), pos = new Float32Array(NU * NV * 3), uv = new Float32Array(NU * NV * 2), ix = []
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { uv[idx(i, j) * 2] = i / (NU - 1); uv[idx(i, j) * 2 + 1] = 1 - j / (NV - 1) }
    for (let i = 0; i < NU - 1; i++) for (let j = 0; j < NV - 1; j++) { const a = idx(i, j), b = idx(i + 1, j), c = idx(i, j + 1), d = idx(i + 1, j + 1); ix.push(a, b, c, b, d, c) }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix)
    const mesh = new THREE.Mesh(g, banMat); mesh.frustumCulled = false; mesh.castShadow = true; root.add(mesh)
    flags.push({ P, Q, cons, mesh, pin: [px, top - 0.3, pz], ph: k * 1.7, pz, px, top })
  }
  const initFlags = () => { for (const f of flags) { for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const x = (i / (NU - 1)) * LEN, w = WID * (1 - 0.9 * i / (NU - 1)), y = -((j / (NV - 1)) - 0.5) * w; const p = f.P[i * NV + j]; p.set(f.px, f.top + y - 0.3, f.pz + x * 0.0 + x * (f.pz > 0 ? 1 : 1)); f.Q[i * NV + j].copy(p) } } }
  let simT = 0; initFlags()
  const DT = 1 / 60, tmp = new THREE.Vector3()
  const stepFlags = (t) => {
    for (const f of flags) {
      for (let n = 0; n < f.P.length; n++) {
        const p = f.P[n], q = f.Q[n], i = Math.floor(n / NV)
        if (i === 0) { p.set(f.px, f.top - 0.3 - ((n % NV) / (NV - 1) - 0.5) * WID, f.pz); q.copy(p); continue }
        tmp.copy(p).sub(q).multiplyScalar(0.985)
        const wph = t * 1.3 + f.ph + p.x * 0.08 + p.y * 0.3
        const gust = 0.55 + 0.45 * Math.sin(wph) + 0.25 * Math.sin(t * 3.1 + f.ph * 2 + p.z * 0.9)
        q.copy(p); p.add(tmp)
        p.x += (1.6 + 3.4 * gust) * DT * DT * 2.4; p.z += 0.5 * Math.sin(t * 2.1 + i * 0.7 + f.ph) * DT * DT * 3; p.y += (-1.2 + 1.5 * Math.sin(t * 2.7 + i * 0.9 + f.ph)) * DT * DT * 1.6
      }
      for (let it = 0; it < 4; it++) for (const [a, b, L] of f.cons) {
        const pa = f.P[a], pb = f.P[b]; tmp.copy(pb).sub(pa); const d = tmp.length() || 1e-6, diff = (d - L) / d
        const ia = Math.floor(a / NV) === 0, ib = Math.floor(b / NV) === 0
        if (ia && ib) continue
        if (ia) pb.addScaledVector(tmp, -diff); else if (ib) pa.addScaledVector(tmp, diff); else { pa.addScaledVector(tmp, diff * 0.5); pb.addScaledVector(tmp, -diff * 0.5) }
      }
    }
  }
  const writeFlags = () => { for (const f of flags) { const a = f.mesh.geometry.attributes.position; f.P.forEach((p, n) => a.setXYZ(n, p.x, p.y, p.z)); a.needsUpdate = true; f.mesh.geometry.computeVertexNormals() } }
  const simTo = (t) => { if (t < simT - 1e-6) { initFlags(); simT = 0 } let guard = 0; while (simT + DT <= t && guard++ < 20000) { simT += DT; stepFlags(simT) } writeFlags() }
  simTo(0.0)

  // ---- mist wisps drifting across the bridge
  const mist = driftPoints({ count: 260, area: [90, 9, 26], center: [(X0 + X1) / 2, -2, 0], wind: [0.4, 0.05, 1.3], size: 3.2, color: [1.0, 0.92, 0.8], opacity: 0.075, seed: 17, swirl: 0.5, key: 'citadel-mist' })
  const motes = driftPoints({ count: 500, area: [60, 6, 14], center: [0, 0.4, 0], wind: [0.6, 0.15, 0.5], size: 0.012, color: [1.0, 0.9, 0.7], opacity: 0.55, seed: 18, swirl: 0.8, key: 'citadel-mote' })
  root.add(mist, motes)

  const update = (t) => {
    simTo(t)
    wu.uTime.value = t
    mist.userData.u.uTime.value = t; motes.userData.u.uTime.value = t
  }
  return { root, heightAt, update, riding: [1, 0, 0], camHint: { pos: [-14, 1.7, 0.4], look: [20, 2.4, 0], fov: 34 }, sun: { half: 20 }, info: { deck: 'x -25..55, |z|<2, axis +X, castle ahead (+X)', parapetTop: PH, void: -40 } }
}

function mergeIdx(list) {
  let nv = 0, ni = 0
  list.forEach((g) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count })
  const out = new THREE.BufferGeometry()
  for (const a of ['position', 'normal', 'uv', 'color']) {
    const sz = list[0].attributes[a].itemSize, arr = new Float32Array(nv * sz)
    let o = 0; list.forEach((g) => { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length })
    out.setAttribute(a, new THREE.BufferAttribute(arr, sz))
  }
  const idx = new Uint32Array(ni); let o = 0, base = 0
  list.forEach((g) => { const n = g.attributes.position.count; if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base; else for (let i = 0; i < n; i++) idx[o++] = i + base; base += n })
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}
