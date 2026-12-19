// SWITCHBACK — mountain road high on a slope. Centre-line weaves in x along z; road falls 5% toward -Z.
// Valley (steep scree/grass slope) is on -X (the sun side), rock cut wall on +X. Asphalt 7.4 m with worn
// centre line and edge lines, gravel shoulders, W-beam guard rail + posts on the valley side.
// Ride direction -Z (down the hill). Road corridor: z in [-80, 120]. Everything is sampled from H(d,z).
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, scatter, bladeClump, windPatch, driftPoints, rockGeometry, sweepGeometry, mulberry32, smooth, clamp, lerp, TAU, h2 } from './common.js'

const N = makeNoise(61)
const XC0 = () => 0
const xcRaw = (z) => 5.5 * Math.sin(z * 0.022 + 0.3) + 2.5 * Math.sin(z * 0.057 + 1.0)
const xc = (z) => xcRaw(z) - xcRaw(0)
const dxc = (z) => 5.5 * 0.022 * Math.cos(z * 0.022 + 0.3) + 2.5 * 0.057 * Math.cos(z * 0.057 + 1.0)
const yr = (z) => 0.05 * z + 0.22 * Math.sin(z * 0.04)
const dyr = (z) => 0.05 + 0.22 * 0.04 * Math.cos(z * 0.04)
const RW = 3.7, SH_V = 5.0, SH_C = 4.9 // road half width, valley-side/cut-side shoulder edge

// H(d,z): d = x - xc(z). Valley = d<0 (-X). Cut wall d>0 (+X).
function H(d, z) {
  const r = yr(z), ad = Math.abs(d)
  if (ad <= RW) return r + 0.025 * (1 - (d / RW) * (d / RW))
  if (d < 0 && ad <= SH_V) return r - 0.04 * (ad - RW) - 0.01 * N.noise(z * 3, d * 3)
  if (d > 0 && d <= SH_C) return r - 0.02 * (d - RW) - 0.008 * N.noise(z * 3, d * 3)
  if (d < 0) { // valley slope
    const t = ad - SH_V
    const drop = 0.55 * t + 0.011 * t * t
    const rough = 0.9 * N.fbm(z * 0.08 + 3, d * 0.08, 3) * Math.min(t, 10) / 10 + 0.25 * N.noise(z * 0.7, d * 0.7) * Math.min(t, 6) / 6
    const gully = 2.4 * (N.ridged(z * 0.035 + 9, d * 0.02, 3) - 0.55) * smooth(4, 30, t)
    return r - 0.0816 - (170 * (1 - Math.exp(-drop / 170))) + rough + gully
  }
  const t = d - SH_C // cut wall
  const ditch = -0.1 * Math.exp(-(((t - 0.45) / 0.4) ** 2))
  const wall = 16 * (1 - Math.exp(-t / 1.6)) + 0.5 * t
  const rough = (0.7 * N.fbm(z * 0.5, t * 0.7, 3) + 0.25 * N.noise(z * 2.5, t * 3)) * (1 - Math.exp(-t / 0.8))
  const terr = Math.sin(wall * 1.3 + N.noise(z * 0.2, 1) * 2) * 0.18 * (1 - Math.exp(-t))
  return r - 0.038 + ditch + wall + rough + terr
}
const heightAt = (x, z) => H(x - xc(z), z)

const T_ARR = [0, 0.15, 0.3, 0.5, 0.8, 1.2, 1.7, 2.3, 3, 4, 5.2, 6.6, 8.2, 10, 12, 15, 19, 24, 30, 38, 48, 60, 75, 95, 120, 150, 190, 240, 300]
const S_ARR = (() => { const a = []; for (let s = -300; s < -80; s += 6) a.push(s); for (let s = -80; s <= 120; s += 1) a.push(s); for (let s = 126; s <= 300; s += 6) a.push(s); return a })()

export function build() {
  const root = new THREE.Group()
  // ---------------- textures
  const asphalt = bakeSurface({
    size: 1024, tile: 6.6, normalGain: 1.1,
    height: (u, v) => {
      const agg = 0.0018 * N.noise(u * 380, v * 380, 0, 380) + 0.0009 * N.noise(u * 140, v * 140, 0, 140)
      const crack = N.ridged(u * 3 + 5, v * 12, 0, 12) > 0.965 ? -0.004 : 0
      const crack2 = N.ridged(u * 11, v * 30 + 3, 0, 30) > 0.975 ? -0.003 : 0
      return agg + crack + crack2
    },
    color: (u, v, h, cav, slope, o) => {
      const d = (u - 0.5) * 7.4 // metres across
      const sp = N.noise(u * 380, v * 380, 0, 380), sp2 = N.noise(u * 130, v * 130, 0, 130)
      const tr = Math.exp(-(((Math.abs(d) - 1.45) / 0.45) ** 2)) // wheel tracks
      const centreOil = Math.exp(-(((Math.abs(d) - 0.0) / 0.5) ** 2))
      let k = 0.26 + 0.05 * sp + 0.03 * sp2 + 0.04 * tr + 0.8 * cav - 0.03 * centreOil
      k *= 0.9 + 0.25 * (0.5 + 0.5 * N.fbm(u * 3, v * 9, 3, 0, 9))
      if (sp > 0.55) k += 0.05 * (sp - 0.55) // lighter chips
      const cell = h2(Math.floor(u * 4), Math.floor(v * 8), 3)
      let rep = 0
      if (cell > 0.9) { rep = 1; k *= 0.62 }
      let r = k * 0.98, g = k, b = k * 1.05
      const worn = 0.25 + 0.75 * smooth(0.0, 0.7, 0.5 + 0.5 * N.fbm(u * 20, v * 30, 3, 0, 30))
      // centre dashes: 3 m on, 3 m off, 12 cm wide
      const dash = (v % 1) < 0.5 ? 1 : 0
      if (Math.abs(d) < 0.075) { const m = dash * worn * (1 - rep * 0.4); r = lerp(r, 0.78, m); g = lerp(g, 0.62, m); b = lerp(b, 0.12, m) }
      // edge lines
      if (Math.abs(Math.abs(d) - 3.45) < 0.06) { const m = worn * 0.8 * (0.5 + 0.5 * N.noise(u * 40, v * 60, 0, 60)); r = lerp(r, 0.8, m); g = lerp(g, 0.8, m); b = lerp(b, 0.78, m) }
      const wob = 0.012 * N.noise(u * 8, v * 30, 0, 30)
      const seam = Math.max(1 - smooth(0.0, 0.006, Math.abs(((v + wob) % 1) - 0.3)), 1 - smooth(0.0, 0.005, Math.abs(((v * 2 + 0.2 * N.noise(u * 5, v * 9, 0, 9)) % 1) - 0.62)) * 0.6 * smooth(0.5, 0.8, N.noise(u * 4 + 2, v * 4, 0, 4) + 0.5))
      r = lerp(r, 0.04, seam * 0.8); g = lerp(g, 0.04, seam * 0.8); b = lerp(b, 0.045, seam * 0.8)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.78 - 0.18 * tr + 0.15 * (sp > 0.6 ? 1 : 0)
    },
  })
  const asphaltMat = groundMaterial(asphalt, { key: 'sb-asphalt', mix: 0, single: true, normalScale: 0.9, envMapIntensity: 0.9, spec: 0.5, edge: [0, 0, 60, 280], edgeAdd: 500 })
  asphalt.map.wrapS = THREE.ClampToEdgeWrapping; asphalt.normal.wrapS = THREE.ClampToEdgeWrapping; asphalt.rough.wrapS = THREE.ClampToEdgeWrapping
  const gravel = bakeSurface({
    size: 512, tile: 1.2, normalGain: 1.6,
    height: (u, v) => { const c = N.cell(u * 22, v * 22, 22, 22); const c2 = N.cell(u * 48 + 1, v * 48, 48, 48); return 0.02 * Math.pow(Math.max(0, 1 - c[0] * 1.15), 0.6) + 0.007 * Math.max(0, 1 - c2[0] * 1.3) },
    color: (u, v, h, cav, slope, o) => {
      const c = N.cell(u * 22, v * 22, 22, 22), c2 = N.cell(u * 48 + 1, v * 48, 48, 48)
      const id = c[2] / 255, id2 = c2[2] / 255
      const k = 0.42 + 0.2 * id + 0.12 * id2 + 1.6 * cav
      o[0] = k * (1.0 + 0.1 * (id - 0.5)); o[1] = k * 0.96; o[2] = k * (0.9 - 0.12 * id); o[3] = 0.95
    },
  })
  const gravelMat = groundMaterial(gravel, { key: 'sb-gravel', normalScale: 1.0, envMapIntensity: 0.6, spec: 0.35, edge: [0, 0, 60, 280], edgeAdd: 500 })
  const rock = bakeSurface({
    size: 1024, tile: 5, normalGain: 1.5,
    height: (u, v) => {
      const big = 0.12 * N.ridged(u * 3 + 1, v * 4, 4, 3, 4)
      const mid = 0.06 * N.ridged(u * 8, v * 8 + 2, 3, 8, 8)
      const frac = 0.05 * Math.pow(N.ridged(u * 5 + 4, v * 3, 3, 5, 3), 4)
      return big + mid + frac + 0.006 * N.noise(u * 140, v * 140, 140, 140) + 0.003 * N.noise(u * 60, v * 60, 60, 60)
    },
    color: (u, v, h, cav, slope, o) => {
      const n = N.fbm(u * 6, v * 6, 4, 6, 6), n2 = N.fbm(u * 15 + 3, v * 15, 3, 15, 15), fine = N.noise(u * 200, v * 200, 200, 200)
      const lich = smooth(0.35, 0.7, N.noise(u * 9 + 7, v * 9, 9, 9)) * 0.5
      const k = 0.36 + 0.12 * n + 0.07 * n2 + 0.04 * fine + 2.2 * cav + 0.22 * h
      o[0] = k * (1.0 + 0.9 * lich * 0.2); o[1] = k * (0.97 + lich * 0.18); o[2] = k * (0.93 - 0.1 * lich); o[3] = 0.92
    },
  })
  const rockMat = groundMaterial(rock, { key: 'sb-rock', tri: true, tile: 5, normalScale: 1.1, envMapIntensity: 0.7, spec: 0.4, edge: [0, 0, 60, 290], edgeAdd: 700 })

  const cutRock = bakeSurface({
    size: 1024, tile: 5, normalGain: 1.8,
    height: (u, v) => {
      const warp = 0.04 * N.fbm(u * 3, v * 2, 3, 3, 2)
      const bands = 14, vv = (v + warp) * bands, f = vv - Math.floor(vv)
      const step = 0.05 * Math.pow(f, 0.6) - 0.02 * Math.pow(1 - f, 3)
      const joint = Math.pow(N.ridged(u * 7 + 3, v * 1.5, 3, 7, 2), 5) * -0.1
      const jag = 0.05 * N.ridged(u * 5, v * 7, 3, 5, 7)
      return step + joint + jag + 0.008 * N.noise(u * 90, v * 90, 90, 90) + 0.003 * N.noise(u * 260, v * 260, 260, 260)
    },
    color: (u, v, h, cav, slope, o) => {
      const warp = 0.04 * N.fbm(u * 3, v * 2, 3, 3, 2), bi = Math.floor((v + warp) * 14), bh = h2(bi, 5, 2), f = ((v + warp) * 14) % 1
      const n = N.fbm(u * 6, v * 6, 4, 6, 6), fine = N.noise(u * 200, v * 200, 200, 200)
      let k = 0.27 + 0.16 * (bh - 0.5) + 0.1 * n + 0.05 * fine + 2.4 * cav + 0.1 * f
      let r = k * (1.0 + 0.06 * bh), g = k * 0.98, b = k * (0.93 - 0.06 * bh)
      const crack = Math.pow(N.ridged(u * 7 + 3, v * 1.5, 3, 7, 2), 5)
      r *= 1 - 0.7 * crack; g *= 1 - 0.7 * crack; b *= 1 - 0.7 * crack
      const lich = smooth(0.72, 0.9, N.noise(u * 14 + 5, v * 14, 14, 14)); r = lerp(r, 0.55, lich * 0.4); g = lerp(g, 0.42, lich * 0.4); b = lerp(b, 0.1, lich * 0.4)
      const streak = smooth(0.55, 0.9, N.noise(u * 12, v * 1.2, 12, 1)) * 0.35; r *= 1 - streak; g *= 1 - streak; b *= 1 - streak
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.92
    },
  })
  const cutMat = groundMaterial(cutRock, { key: 'sb-cut', tri: true, tile: 5, normalScale: 1.5, envMapIntensity: 0.7, spec: 0.4, edge: [0, 0, 60, 290], edgeAdd: 700 })
  // ---------------- geometry sweeps (valley slope, cut wall, shoulders, road)
  const cs = (s) => [xc(s), s]
  const tint = (d, z, c) => {
    const e = 0.6, g = Math.abs(H(d + e, z) - H(d - e, z)) / (2 * e)
    const steep = smooth(0.55, 1.3, g)
    const gr = smooth(0.35, 0.7, 0.5 + 0.5 * N.fbm(z * 0.09 + 4, d * 0.09, 4)) * (1 - steep)
    const dry = 0.85 + 0.3 * N.fbm(z * 0.12, d * 0.12, 3)
    // rock hue vs alpine grass/lichen tint
    c[0] = lerp(dry * 0.95, 0.6, gr * 0.55); c[1] = lerp(dry * 0.95, 0.75, gr * 0.55); c[2] = lerp(dry * 0.95, 0.42, gr * 0.55)
    const stain = smooth(0.6, 0.9, N.noise(z * 0.9, d * 0.15)) * 0.35 * steep
    c[0] *= 1 - stain; c[1] *= 1 - stain; c[2] *= 1 - stain
  }
  const outer = (sign) => {
    const ds = T_ARR.map((t) => sign * (t + (sign < 0 ? SH_V : SH_C)))
    ds.sort((a, b) => a - b)
    const g = sweepGeometry({
      ss: S_ARR, ds, cs, lateral: true, y: (s, d) => H(d, s),
      uv: (s, d, px, pz) => [px / 5, pz / 5], col: (s, d, c) => tint(d, s, c),
    })
    const m = new THREE.Mesh(g, sign > 0 ? cutMat : rockMat); m.receiveShadow = m.castShadow = true; m.frustumCulled = false; return m
  }
  root.add(outer(-1), outer(1))
  const shoulderV = new THREE.Mesh(sweepGeometry({ ss: S_ARR, ds: [-SH_V, -4.6, -4.2, -3.9, -RW], cs, lateral: true, y: (s, d) => H(d, s), uv: (s, d) => [d / 1.2, s / 1.2], col: (s, d, c) => { const k = 0.85 + 0.3 * N.fbm(s * 0.3, d * 0.5, 3); c[0] = c[1] = c[2] = k } }), gravelMat)
  const shoulderC = new THREE.Mesh(sweepGeometry({ ss: S_ARR, ds: [RW, 4.0, 4.4, SH_C], cs, lateral: true, y: (s, d) => H(d, s), uv: (s, d) => [d / 1.2, s / 1.2], col: (s, d, c) => { const k = 0.85 + 0.3 * N.fbm(s * 0.3, d * 0.5, 3); c[0] = c[1] = c[2] = k } }), gravelMat)
  const dsR = []; for (let i = 0; i <= 30; i++) dsR.push(-RW + (i / 30) * 2 * RW)
  const road = new THREE.Mesh(sweepGeometry({ ss: S_ARR.filter((s) => s >= -140 && s <= 180 || true), ds: dsR, cs, lateral: true, y: (s, d) => H(d, s), uv: (s, d) => [(d + RW) / (2 * RW), s / 6.6], col: (s, d, c) => { const k = 0.9 + 0.2 * N.fbm(s * 0.05, 3, 2) ; c[0] = c[1] = c[2] = k } }), asphaltMat)
  ;[shoulderV, shoulderC, road].forEach((m) => { m.receiveShadow = true; m.frustumCulled = false; root.add(m) })

  // ---------------- guard rail on the valley side (W-beam + posts)
  const railMat = new THREE.MeshStandardMaterial({ color: 0xa4a9ad, roughness: 0.42, metalness: 0.85, envMapIntensity: 0.9 })
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8c8f90, roughness: 0.5, metalness: 0.7 })
  const rg = []
  const addB = (w, h, l, x, y) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, 0); rg.push(g) }
  addB(0.014, 0.12, 3.96, 0, 0.5); addB(0.014, 0.12, 3.96, 0, 0.7); addB(0.034, 0.1, 3.96, -0.012, 0.6); addB(0.014, 0.08, 3.96, 0, 0.6)
  const railGeo = mergeAll(rg)
  const postGeo = (() => { const a = new THREE.BoxGeometry(0.09, 0.95, 0.11); a.translate(0.08, 0.38, 0); const b = new THREE.BoxGeometry(0.12, 0.28, 0.05); b.translate(0.03, 0.62, 0); return mergeAll([a, b]) })()
  const nSeg = 51
  const rr = mulberry32(5)
  const placeRail = (i, d, c, post) => {
    const z = -80 + i * 4 + (post ? 0 : 2)
    const dd = -SH_V + 0.45
    const x = xc(z) + dd, y = H(dd, z)
    d.position.set(x, y, z)
    d.rotation.order = 'YXZ'
    d.rotation.y = Math.atan2(dxc(z), 1); d.rotation.x = -Math.atan(dyr(z))
    d.rotation.z = post ? (rr() - 0.5) * 0.03 : 0
    const k = 0.8 + 0.3 * rr(); const rust = rr() < 0.35 ? 0.35 + rr() * 0.4 : 0; c.setRGB(k * (1 - rust * 0.1 + rust * 0.25), k * (0.98 - 0.06 * rr() - rust * 0.45), k * (0.96 - 0.1 * rr() - rust * 0.7)); return true
  }
  const rails = scatter(railGeo, railMat, nSeg, (i, d, c) => placeRail(i, d, c, false), { cast: true })
  const posts = scatter(postGeo, postMat, nSeg, (i, d, c) => placeRail(i, d, c, true), { cast: true })
  root.add(rails, posts)

  // ---------------- tufts, boulders, loose scree
  const tuftGeo = bladeClump({ blades: 26, h: 0.3, hVar: 0.5, w: 0.016, spread: 0.09, lean: 0.5, seed: 4, base: [0.1, 0.12, 0.05], tip: [0.62, 0.62, 0.32] })
  const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const wu = windPatch(tuftMat, { amp: 0.2, speed: 1.7, dir: [-0.7, 0.5], key: 'sb-tuft', height: 0.32 })
  const tr = mulberry32(9)
  root.add(scatter(tuftGeo, tuftMat, 520, (i, d) => {
    const z = -75 + tr() * 190, side = tr() < 0.6 ? -1 : 1
    const dd = side < 0 ? -(SH_V - 0.3 + Math.pow(tr(), 1.6) * 14) : SH_C + 0.4 + Math.pow(tr(), 1.5) * 5
    const x = xc(z) + dd
    d.position.set(x, H(dd, z) - 0.01, z); d.rotation.y = tr() * TAU; const s = 0.6 + tr() * 1.2; d.scale.set(s, s * (0.7 + tr() * 0.7), s)
  }, { cast: true }))
  const bGeo = rockGeometry(N, { seed: 6, detail: 2, rough: 0.5, flat: 0.75, strata: 0.25, base: [0.2, 0.18, 0.16], hi: [0.5, 0.45, 0.4] })
  const bMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  root.add(scatter(bGeo, bMat, 90, (i, d) => {
    const z = -78 + tr() * 195, cut = tr() < 0.7
    const dd = cut ? SH_C + 0.2 + Math.pow(tr(), 2) * 6 : -(SH_V + 0.5 + tr() * 8)
    const s = 0.08 + Math.pow(tr(), 3) * 0.9
    d.position.set(xc(z) + dd, H(dd, z) + s * 0.1, z); d.rotation.set(tr() * 0.4, tr() * 6, tr() * 0.4); d.scale.set(s * (0.8 + tr() * 0.6), s * 0.8, s * (0.8 + tr() * 0.6))
  }, { cast: true }))
  const pg = new THREE.IcosahedronGeometry(1, 0)
  const pMat = new THREE.MeshStandardMaterial({ roughness: 0.9 })
  root.add(scatter(pg, pMat, 1400, (i, d, c) => {
    const z = -78 + tr() * 195, dd = tr() < 0.5 ? -(3.3 + tr() * 1.6) : (3.3 + tr() * 1.5)
    const s = 0.01 + Math.pow(tr(), 2) * 0.02
    d.position.set(xc(z) + dd, H(dd, z) + s * 0.4, z); d.rotation.set(tr() * 6, tr() * 6, tr() * 6); d.scale.set(s, s * 0.6, s * 0.8)
    const g = 0.22 + tr() * 0.25; c.setRGB(g, g * 0.95, g * 0.88); return true
  }))

  // ---------------- cut-wall ledges, overhang slabs, scrub on ledges, rock-fall at the foot
  const slabGeo = rockGeometry(N, { seed: 12, detail: 2, rough: 0.5, flat: 0.45, strata: 0.5, stretch: [1.4, 1, 1], base: [0.3, 0.26, 0.2], hi: [0.62, 0.55, 0.45] })
  const slabMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.6 })
  const ledgeSpots = []
  const lr = mulberry32(61)
  root.add(scatter(slabGeo, slabMat, 150, (i, d) => {
    const z = -75 + lr() * 190, t = 0.8 + Math.pow(lr(), 1.2) * 14, dd = SH_C + t
    const y = H(dd, z)
    const s = 0.7 + lr() * 1.6
    d.position.set(xc(z) + dd - s * 0.35, y + 0.15, z); d.rotation.set((lr() - 0.5) * 0.15, lr() * 6, (lr() - 0.5) * 0.2); d.scale.set(s * 1.5, s * 0.5, s * 1.1)
    if (lr() < 0.6) ledgeSpots.push([xc(z) + dd - s * 0.35, y + 0.15 + s * 0.2, z])
  }, { cast: true }))
  const scrubGeo = bladeClump({ blades: 20, h: 0.5, hVar: 0.6, w: 0.02, spread: 0.1, lean: 0.9, seed: 14, base: [0.07, 0.08, 0.03], tip: [0.5, 0.5, 0.2] })
  const sMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const swu2 = windPatch(sMat, { amp: 0.14, speed: 1.8, dir: [-0.7, 0.5], key: 'sb-ledge-scrub', height: 0.5 })
  root.add(scatter(scrubGeo, sMat, Math.max(1, ledgeSpots.length), (i, d) => { const p = ledgeSpots[i] || [0, -50, 0]; d.position.set(...p); d.rotation.y = lr() * 6; const k = 0.8 + lr() * 1.3; d.scale.set(k, k, k) }, { cast: true }))
  const fallGeo = rockGeometry(N, { seed: 22, detail: 1, rough: 0.5, flat: 0.8, base: [0.22, 0.2, 0.17], hi: [0.55, 0.5, 0.42] })
  root.add(scatter(fallGeo, bMat, 420, (i, d) => {
    const z = -78 + lr() * 195, dd = SH_C + 0.05 + Math.pow(lr(), 2.2) * 5, s = 0.03 + Math.pow(lr(), 3) * 0.4
    d.position.set(xc(z) + dd, H(dd, z) + s * 0.1, z); d.rotation.set(lr() * 6, lr() * 6, lr() * 6); d.scale.set(s * 1.2, s * 0.8, s)
  }, { cast: true }))
  // bolts on the rail (instanced), rust streaks via colour
  const boltGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6); boltGeo.rotateZ(Math.PI / 2)
  const boltMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.6, metalness: 0.7 })
  root.add(scatter(boltGeo, boltMat, nSeg * 6, (i, d) => {
    const seg = Math.floor(i / 6), k = i % 6, z0 = -80 + seg * 4 + 2, z = z0 - 1.9 + k * 0.76 + (k > 2 ? 0 : 0)
    const dd = -SH_V + 0.45 - 0.012
    d.position.set(xc(z) + dd - 0.02, H(dd, z) + 0.6, z); d.rotation.order = 'YXZ'; d.rotation.y = Math.atan2(dxc(z), 1); d.rotation.x = -Math.atan(dyr(z))
  }, { cast: false }))
  // ---------------- valley mist drifting up the slope, dust motes
  const mist = driftPoints({ count: 420, area: [180, 40, 220], center: [-80, -25, 30], wind: [-0.6, 0, 0.9], rise: 0.35, size: 9, color: [0.82, 0.88, 0.95], opacity: 0.075, seed: 3, swirl: 0.5, key: 'sb-mist' })
  const motes = driftPoints({ count: 700, area: [30, 4, 60], center: [0, yr(10), 10], wind: [-0.8, 0.1, 0.7], size: 0.011, color: [1.0, 0.85, 0.65], opacity: 0.5, seed: 7, swirl: 0.7, key: 'sb-mote' })
  root.add(mist, motes)

  const update = (t) => { wu.uTime.value = t; swu2.uTime.value = t; mist.userData.u.uTime.value = t; motes.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [-0.9, 1.5, -10], look: [-0.6, 0.55, 14], fov: 34 }, sun: { half: 24 }, info: { centreX: 'xc(z)=' + '5.5sin(.022z+.3)+2.5sin(.057z+1)-const', valley: '-X', cut: '+X', grade: '5% down toward -Z' } }
}

function mergeAll(list) {
  let nv = 0, ni = 0
  list.forEach((g) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count })
  const out = new THREE.BufferGeometry()
  for (const a of ['position', 'normal', 'uv']) {
    const sz = list[0].attributes[a].itemSize, arr = new Float32Array(nv * sz)
    let o = 0; list.forEach((g) => { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length })
    out.setAttribute(a, new THREE.BufferAttribute(arr, sz))
  }
  const idx = new Uint32Array(ni); let o = 0, base = 0
  list.forEach((g) => { const n = g.attributes.position.count; if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base; else for (let i = 0; i < n; i++) idx[o++] = i + base; base += n })
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}
