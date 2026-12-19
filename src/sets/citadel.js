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
      const moss = clamp(joint * (0.7 + 0.9 * (0.5 + 0.5 * N.fbm(u * 9 + 3, v * 9, 3, 9, 9))) + 0.6 * smooth(0.45, 0.75, 0.5 + 0.5 * N.fbm(u * 6 + 8, v * 6, 3, 6, 6)) * (1 - smooth(0.0, 0.06, dEdge)) * 1.2, 0, 1)
      r = lerp(r, 0.07 + 0.05 * fine, moss * 0.75); gg = lerp(gg, 0.17 + 0.07 * g, moss * 0.8); b = lerp(b, 0.045, moss * 0.75)
      const dark = joint * (1 - moss) * 0.5
      o[0] = r * (1 - dark); o[1] = gg * (1 - dark); o[2] = b * (1 - dark)
      o[3] = lerp(0.82, 0.95, moss) - 0.1 * (1 - joint) * smooth(0.5, 0.9, sv)
    },
  })
  const mat = groundMaterial(surf, { key: 'citadel-stone', normalScale: 1.0, envMapIntensity: 0.8, spec: 0.5 })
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

  // ---- mist wisps drifting across the bridge
  const mist = driftPoints({ count: 260, area: [90, 9, 26], center: [(X0 + X1) / 2, -2, 0], wind: [0.4, 0.05, 1.3], size: 3.2, color: [1.0, 0.92, 0.8], opacity: 0.075, seed: 17, swirl: 0.5, key: 'citadel-mist' })
  const motes = driftPoints({ count: 500, area: [60, 6, 14], center: [0, 0.4, 0], wind: [0.6, 0.15, 0.5], size: 0.012, color: [1.0, 0.9, 0.7], opacity: 0.55, seed: 18, swirl: 0.8, key: 'citadel-mote' })
  root.add(mist, motes)

  const update = (t) => {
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
