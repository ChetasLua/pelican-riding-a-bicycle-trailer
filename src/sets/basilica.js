// BASILICA — floor of the vast dusty library hall: worn stone slabs (dust film, polished centre line, chips),
// one tall oak bookshelf near the camera (x=+3.6, spines face -X) with ~900 procedural books, a rolling
// ladder, fallen books, scattered papers (some flutter), drifting dust motes. Ride -Z down the nave.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, beams, worldUV, mulberry32, smooth, clamp, lerp, TAU, h2, tex } from './common.js'

const N = makeNoise(111)
const SX = 3.6, SZ0 = -1.2, BAY = 2.25, BAYS = 3, SH = 5.1, SD = 0.5

export function build() {
  const root = new THREE.Group()
  const tile = 4
  // ---- slabs: 1.0 x 0.8 m staggered, hairline joints, dust, wear
  const COLS = 4, ROWS = 5
  const slab = (u, v) => {
    const row = Math.floor(v * ROWS), off = h2(row, 3, 7) * 0.5
    const uu = (((u * COLS + off) % 1) + 1) % 1, id = Math.floor(u * COLS + off) * 31 + row * 7
    return { uu, fy: (v * ROWS) % 1, id }
  }
  const surf = bakeSurface({
    size: 1024, tile, normalGain: 1.3,
    height: (u, v) => {
      const s = slab(u, v), dj = Math.min(s.uu * (tile / COLS), (1 - s.uu) * (tile / COLS), s.fy * (tile / ROWS), (1 - s.fy) * (tile / ROWS))
      const joint = 1 - smooth(0.003, 0.02, dj)
      const dome = 0.004 * smooth(0, 0.3, dj) * (0.5 + h2(s.id, 1))
      const wear = 0.003 * N.fbm(u * 12, v * 12, 3, 12, 12) + 0.0012 * N.noise(u * 140, v * 140, 140, 140)
      const chip = Math.max(0, N.noise(u * 30 + s.id, v * 30, 0, 0) - 0.55) * -0.006 * (1 - smooth(0, 0.08, dj))
      return dome + wear - 0.012 * joint + chip
    },
    color: (u, v, h, cav, slope, o) => {
      const s = slab(u, v), dj = Math.min(s.uu * (tile / COLS), (1 - s.uu) * (tile / COLS), s.fy * (tile / ROWS), (1 - s.fy) * (tile / ROWS))
      const joint = 1 - smooth(0.003, 0.02, dj)
      const sv = h2(s.id, 2), g = N.fbm(u * 9, v * 9, 4, 9, 9), fine = N.noise(u * 240, v * 240, 240, 240)
      let k = 0.5 + 0.1 * (sv - 0.5) * 2 + 0.07 * g + 0.03 * fine + 2.2 * cav
      const vein = smooth(0.7, 0.95, Math.abs(N.noise(u * 5 + s.id * 0.1, v * 12 + sv * 3, 0, 0)))
      k *= 1 - 0.1 * vein
      const dust = clamp(0.25 + 0.5 * (0.5 + 0.5 * N.fbm(u * 6 + 4, v * 6, 3, 6, 6)) + joint * 0.5, 0, 1)
      let r = k * 1.0, gg = k * 0.95, b = k * 0.84
      r = lerp(r, 0.5, dust * 0.4); gg = lerp(gg, 0.43, dust * 0.4); b = lerp(b, 0.33, dust * 0.4)
      o[0] = r * (1 - 0.35 * joint); o[1] = gg * (1 - 0.35 * joint); o[2] = b * (1 - 0.35 * joint)
      o[3] = lerp(0.42, 0.9, dust) + 0.1 * (fine > 0.6 ? 1 : 0)
    },
  })
  const mat = groundMaterial(surf, { key: 'basilica-floor', normalScale: 1.0, envMapIntensity: 1.1, spec: 0.8, edge: [0, 30, 40, 180], edgeAdd: 300 })
  const heightAt = (x, z) => 0
  const terrain = makeTerrain({
    cx: 0, cz: 30, hx: 140, hz: 200, nx: 140, nz: 170, ax: 0.2, az: 0.2, height: () => 0, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const centre = 1 - smooth(1.0, 3.5, Math.abs(x + 0.5)) // polished walking line
      const m = 0.85 + 0.25 * N.fbm(x * 0.12, z * 0.12, 3)
      const k = m * (1 + 0.22 * centre)
      c[0] = k; c[1] = k; c[2] = k * 0.97
    },
  })
  root.add(terrain)

  // ---- oak
  const oak = bakeSurface({
    size: 512, tile: 1, normalGain: 1,
    height: (u, v) => 0.003 * N.fbm(u * 3, v * 40, 3, 3, 40) - 0.002 * Math.pow(N.ridged(u * 2, v * 30, 2, 2, 30), 6),
    color: (u, v, h, cav, s, o) => { const t = 0.5 + 0.5 * N.noise(u * 4, v * 60, 4, 60); const k = 0.13 + 0.08 * t + 0.03 * N.noise(u * 20, v * 8, 20, 8); o[0] = k * 1.05; o[1] = k * 0.68; o[2] = k * 0.42; o[3] = 0.7 },
  })
  const woodMat = new THREE.MeshStandardMaterial({ map: oak.map, normalMap: oak.normal, roughnessMap: oak.rough, roughness: 1, metalness: 0, envMapIntensity: 0.5 })
  const place = (g, cx, cy, cz) => worldUV(g, new THREE.Matrix4().makeTranslation(cx, cy, cz), 1, [1, 1, 1])
  const parts = []
  const box = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); parts.push(place(g, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) }
  const zEnd = SZ0 + BAY * BAYS
  const xf = SX - SD // front of shelf (towards -X)
  for (let i = 0; i <= BAYS; i++) { const z = SZ0 + i * BAY; box(xf, SX, 0, SH, z - 0.05, z + 0.05) } // uprights
  box(xf + 0.46, SX, 0.1, SH - 0.1, SZ0, zEnd) // back
  for (let l = 0; l <= 8; l++) { const y = 0.18 + l * 0.58; box(xf + 0.02, SX - 0.02, y - 0.02, y + 0.02, SZ0, zEnd) } // boards
  box(xf - 0.06, SX + 0.04, 0, 0.16, SZ0 - 0.06, zEnd + 0.06) // plinth
  box(xf - 0.12, SX + 0.06, SH, SH + 0.08, SZ0 - 0.1, zEnd + 0.1); box(xf - 0.06, SX + 0.02, SH + 0.08, SH + 0.2, SZ0 - 0.06, zEnd + 0.06) // cornice
  for (let i = 0; i <= BAYS; i++) { const z = SZ0 + i * BAY; box(xf - 0.03, xf + 0.04, 0.2, SH - 0.1, z - 0.07, z + 0.07) } // pilaster fronts
  const wood = new THREE.Mesh(mergeIdx(parts), woodMat); wood.castShadow = wood.receiveShadow = true; root.add(wood)
  // dust on the boards' fronts: pale film strips
  const dustMat = new THREE.MeshStandardMaterial({ color: 0x6b6150, roughness: 1 })

  // ---- books: instanced boxes + gold bands
  const palette = [[0.12, 0.05, 0.025], [0.15, 0.02, 0.03], [0.03, 0.075, 0.04], [0.025, 0.035, 0.1], [0.02, 0.02, 0.02], [0.3, 0.2, 0.1], [0.4, 0.34, 0.24], [0.075, 0.1, 0.06], [0.2, 0.08, 0.04], [0.09, 0.04, 0.08]]
  const br = mulberry32(5)
  const books = []
  for (let l = 0; l < 8; l++) {
    const yb = 0.2 + l * 0.58
    let z = SZ0 + 0.1
    while (z < zEnd - 0.1) {
      if ((Math.round(z - SZ0 + BAY * 100) % Math.round(BAY * 100)) < 0.1) z += 0.0
      // skip uprights
      const rel = (z - SZ0) % BAY; if (rel < 0.08 || rel > BAY - 0.08) { z += 0.1; continue }
      if (br() < 0.05) { z += 0.12 + br() * 0.5; continue } // gap
      const w = 0.018 + br() * 0.05, h = 0.2 + br() * 0.17, d = 0.18 + br() * 0.06
      const lean = br() < 0.07 ? (br() - 0.5) * 0.5 : 0
      const col = palette[Math.floor(br() * palette.length)], k = 0.4 + br() * 0.5
      books.push({ z: z + w / 2, y: yb + h / 2, w, h, d, lean, col: col.map((c) => c * k), band: br() < 0.75, x: xf + 0.04 + d / 2 - (br() * 0.025) })
      z += w + (lean ? Math.abs(lean) * h * 0.5 : 0) + br() * 0.004
    }
  }
  const unit = new THREE.BoxGeometry(1, 1, 1)
  const bookMat = new THREE.MeshStandardMaterial({ roughness: 0.82, envMapIntensity: 0.35 })
  const bookIM = scatter(unit, bookMat, books.length, (i, d, c) => {
    const b = books[i]
    d.position.set(b.x, b.y, b.z); d.rotation.set(b.lean, 0, 0); d.scale.set(b.d, b.h, b.w); c.setRGB(...b.col); return true
  }, { cast: true })
  root.add(bookIM)
  const gold = new THREE.MeshStandardMaterial({ color: 0x8a6a22, roughness: 0.4, metalness: 0.8 })
  const bands = books.filter((b) => b.band)
  const bandIM = scatter(unit, gold, bands.length * 2, (i, d) => {
    const b = bands[i >> 1], up = (i & 1) ? 0.3 : -0.3
    d.position.set(b.x - b.d / 2 - 0.002, b.y + up * b.h * 0.6, b.z); d.rotation.set(b.lean, 0, 0); d.scale.set(0.006, 0.012, b.w * 1.01)
  }, { cast: false })
  root.add(bandIM)
  // fallen books and a stack on the floor
  const fr = mulberry32(14)
  const fallen = scatter(unit, bookMat, 16, (i, d, c) => {
    const k = palette[Math.floor(fr() * palette.length)], m = 0.8 + fr() * 0.5
    c.setRGB(k[0] * m, k[1] * m, k[2] * m)
    if (i < 5) { d.position.set(xf - 0.55 - fr() * 0.5, 0.025 + i * 0.045, SZ0 + 1.3 + fr() * 0.1); d.rotation.y = (fr() - 0.5) * 0.5; d.scale.set(0.2 - i * 0.01, 0.045, 0.28 - i * 0.012) }
    else { const x = xf - 0.3 - fr() * 2.5, z = SZ0 + fr() * 6; d.position.set(x, 0.02 + (fr() < 0.3 ? 0.03 : 0), z); d.rotation.set(0, fr() * 6, 0); d.scale.set(0.16 + fr() * 0.06, 0.035 + fr() * 0.02, 0.24 + fr() * 0.05) }
    return true
  }, { cast: true })
  root.add(fallen)
  // rolling ladder against the middle bay
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.7 })
  const lad = [[[xf - 0.25, 0, SZ0 + 3.1], [xf - 0.02, 4.1, SZ0 + 3.1], 0.025], [[xf - 0.25, 0, SZ0 + 3.5], [xf - 0.02, 4.1, SZ0 + 3.5], 0.025]]
  for (let i = 0; i < 14; i++) { const t = (i + 0.7) / 14.7, x = lerp(xf - 0.25, xf - 0.02, t), y = t * 4.1; lad.push([[x, y, SZ0 + 3.1], [x, y, SZ0 + 3.5], 0.014]) }
  root.add(beams(lad, 0.025, steel, 6))

  // ---- papers: static instanced sheets + a few flutterers
  const paperBake = (() => {
    const W = 128, Hh = 180, d = new Uint8Array(W * Hh * 4)
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 4, line = (j % 9 === 4 && i > 10 && i < 118 && h2(Math.floor(j / 9), Math.floor(i / 7), 3) > 0.18) ? 1 : 0
      const stain = 0.5 + 0.5 * N.fbm(i * 0.04, j * 0.04, 3)
      const base = 205 - 40 * Math.pow(stain, 2) - (i < 4 || i > 123 || j < 4 || j > 175 ? 25 : 0)
      const v = line ? base * 0.35 : base
      d[k] = v * 1.0; d[k + 1] = v * 0.93; d[k + 2] = v * 0.78; d[k + 3] = 255
    }
    const t = tex(d, W, Hh, true, false); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t
  })()
  const paperMat = new THREE.MeshStandardMaterial({ map: paperBake, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 })
  const pg = new THREE.PlaneGeometry(0.21, 0.297, 4, 6); pg.rotateX(-Math.PI / 2)
  const pp = pg.attributes.position
  for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getZ(i); pp.setY(i, 0.012 * Math.sin(z * 18) * (0.5 + x * 3) + 0.01 * (x * x * 20)) }
  pg.computeVertexNormals()
  const pr = mulberry32(27)
  const nStatic = 46, nFlutter = 7
  const sheets = scatter(pg, paperMat, nStatic, (i, d) => {
    const near = i < 24
    const x = near ? xf - 0.4 - pr() * 2.8 : -3 + pr() * 7, z = near ? SZ0 + pr() * 6.5 : -5 + pr() * 14
    d.position.set(x, 0.006 + (i % 5 === 0 ? 0.006 : 0), z); d.rotation.set(0, pr() * TAU, 0); d.scale.setScalar(0.9 + pr() * 0.4)
  }, { cast: true })
  root.add(sheets)
  const flut = []
  for (let i = 0; i < nFlutter; i++) {
    const m = new THREE.Mesh(pg, paperMat); const x = -1.5 + pr() * 4.5, z = -3 + pr() * 9
    m.position.set(x, 0.012, z); m.rotation.y = pr() * TAU; m.castShadow = true; m.userData = { x, z, ph: pr() * 6, ry: m.rotation.y }; root.add(m); flut.push(m)
  }
  // ---- dust motes in the sun
  const motes = driftPoints({ count: 1800, area: [20, 8, 40], center: [0, 0, 6], wind: [0.12, 0.02, 0.06], fall: 0.015, size: 0.012, color: [1.0, 0.85, 0.55], opacity: 0.8, additive: true, seed: 61, swirl: 0.9, flicker: 0.5, key: 'basilica-motes' })
  root.add(motes)
  const update = (t) => {
    motes.userData.u.uTime.value = t
    for (const m of flut) {
      const u = m.userData, g = Math.max(0, Math.sin(t * 0.9 + u.ph) * Math.sin(t * 0.37 + u.ph * 2.1))
      m.position.y = 0.012 + 0.02 * g; m.rotation.set(0.35 * g * Math.sin(t * 5 + u.ph), u.ry + 0.12 * Math.sin(t * 0.6 + u.ph), 0.25 * g * Math.cos(t * 4 + u.ph))
    }
  }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0.2, 1.45, -6], look: [0.8, 0.9, 8], fov: 34 }, sun: { half: 16 }, info: { shelf: `x=${SX} (spines face -X), z ${SZ0}..${zEnd}, ${SH} m tall`, floor: 'y=0 flat, slabs' } }
}

function mergeIdx(list) {
  let nv = 0, ni = 0
  list.forEach((g) => { nv += g.attributes.position.count; ni += g.index.count })
  const out = new THREE.BufferGeometry()
  for (const a of ['position', 'normal', 'uv', 'color']) {
    const sz = list[0].attributes[a].itemSize, arr = new Float32Array(nv * sz)
    let o = 0; list.forEach((g) => { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length })
    out.setAttribute(a, new THREE.BufferAttribute(arr, sz))
  }
  const idx = new Uint32Array(ni); let o = 0, base = 0
  list.forEach((g) => { for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base; base += g.attributes.position.count })
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}
