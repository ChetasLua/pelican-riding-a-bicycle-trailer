// VIADUCT — forest dirt road at night under a steel viaduct. Road runs along Z (ride -Z), packed dirt with two
// wheel ruts (water in the low spots), needle-covered forest floor, pines (instanced, swaying), stumps, logs,
// ferns; fireflies, ground mist and falling needles. Road corridor |x|<3.2 following xc(z).
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, scatter, bladeClump, windPatch, driftPoints, rockGeometry, sweepGeometry, mulberry32, smooth, clamp, lerp, TAU, h2 } from './common.js'

const N = makeNoise(91)
const xc = (z) => 4.2 * Math.sin(z * 0.03 + 0.5) + 1.8 * Math.sin(z * 0.081) - (4.2 * Math.sin(0.5))
const dxc = (z) => 4.2 * 0.03 * Math.cos(z * 0.03 + 0.5) + 1.8 * 0.081 * Math.cos(z * 0.081)
const yr = (z) => 0.7 * Math.sin(z * 0.028 + 1.0) - 0.7 * Math.sin(1.0) + 0.02 * z
const RW = 3.0
function H(d, z) {
  const r = yr(z), ad = Math.abs(d)
  const crown = -0.05 * (d / RW) * (d / RW) // dirt roads slump to the sides
  const ruts = -0.075 * (Math.exp(-(((ad - 0.9) / 0.28) ** 2))) // two wheel ruts at +-0.9
  if (ad <= RW) return r + crown + ruts + 0.02 * N.fbm(z * 1.3, d * 1.3, 2)
  const t = ad - RW
  const bank = 0.35 * smooth(0, 4, t) + 0.4 * N.fbm(z * 0.06 + 5, d * 0.06, 3) * smooth(0, 6, t) + 0.1 * N.noise(z * 0.7, d * 0.7) * smooth(0, 3, t)
  const far = 1.2 * N.fbm(z * 0.02, d * 0.02 + 4, 3) * smooth(10, 60, t) + 0.01 * t * (d > 0 ? 1 : 0.4)
  return r + crown * 1.0 - 0.0 + bank + far - 0.03 * (1 - smooth(0, 1.0, t)) // tiny verge ditch
}
const heightAt = (x, z) => H(x - xc(z), z)
const T_ARR = [0, 0.3, 0.7, 1.2, 2, 3, 4.5, 6.5, 9, 12, 16, 21, 27, 35, 45, 58, 75, 95, 120, 150, 190, 240, 300]
const S_ARR = (() => { const a = []; for (let s = -300; s < -100; s += 6) a.push(s); for (let s = -100; s <= 150; s += 1.5) a.push(s); for (let s = 156; s <= 300; s += 6) a.push(s); return a })()

export function build() {
  const root = new THREE.Group()
  // ---- road cross-section texture (non-periodic in u, periodic in v)
  const dirt = bakeSurface({
    size: 1024, tile: 6.2, normalGain: 1.4,
    height: (u, v) => {
      const d = (u - 0.5) * 2 * RW
      const gr = 0.006 * N.noise(u * 200, v * 200, 0, 200) + 0.004 * N.noise(u * 70, v * 70, 0, 70)
      const peb = Math.pow(Math.max(0, 1 - N.cell(u * 30, v * 30, 0, 30)[0] * 1.5), 1.5) * 0.02 * smooth(-0.3, 0.7, N.noise(u * 6, v * 6, 0, 6))
      const ruts = -0.01 * Math.exp(-(((Math.abs(d) - 0.9) / 0.3) ** 2)) * (0.5 + 0.5 * N.noise(u * 3, v * 14, 0, 14))
      const tread = 0.0022 * Math.exp(-(((Math.abs(d) - 0.9) / 0.35) ** 2)) * Math.sin(v * TAU * 62 + u * 5)
      return gr + peb + ruts + tread + 0.012 * N.fbm(u * 8, v * 8, 3, 0, 8)
    },
    color: (u, v, h, cav, slope, o) => {
      const d = (u - 0.5) * 2 * RW, ad = Math.abs(d)
      const n = N.fbm(u * 5, v * 5, 4, 0, 5), fine = N.noise(u * 260, v * 260, 0, 260), peb = N.cell(u * 30, v * 30, 0, 30)
      let k = 0.5 + 0.08 * n + 0.05 * fine + 2.4 * cav
      let r = k * 1.08, g = k * 0.93, b = k * 0.78
      const pm = (1 - smooth(0.1, 0.35, peb[0])) * smooth(-0.3, 0.6, N.noise(u * 6, v * 6, 0, 6))
      const pk = 0.45 + 0.3 * (peb[2] / 255)
      r = lerp(r, pk * 1.0, pm * 0.7); g = lerp(g, pk * 0.97, pm * 0.7); b = lerp(b, pk * 0.92, pm * 0.7)
      // rut puddles: dark wet where ruts are deepest, edges
      const rut = Math.exp(-(((ad - 0.9) / 0.3) ** 2))
      const wet = smooth(0.35, 0.75, rut * (0.5 + 0.5 * N.fbm(u * 4, v * 10, 3, 0, 10)))
      r *= 1 - 0.5 * wet; g *= 1 - 0.48 * wet; b *= 1 - 0.4 * wet
      // grass strip in the centre + verge
      const gs = smooth(0.0, 1.0, 0.5 + 0.5 * N.fbm(u * 8 + 3, v * 12, 3, 0, 12)) * (1 - smooth(0.2, 0.6, ad)) * 0.75 + smooth(2.6, 3.0, ad) * 0.7
      r = lerp(r, 0.17, gs * 0.7); g = lerp(g, 0.24, gs * 0.7); b = lerp(b, 0.08, gs * 0.7)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.9 - 0.7 * wet
    },
  })
  ;[dirt.map, dirt.normal, dirt.rough].forEach((t) => (t.wrapS = THREE.ClampToEdgeWrapping))
  const roadMat = groundMaterial(dirt, { key: 'via-road', mix: 0, single: true, normalScale: 1.1, envMapIntensity: 1.0, spec: 0.5, edge: [0, 0, 60, 280], edgeAdd: 400 })
  // ---- forest floor: needles, moss, twigs
  const floor = bakeSurface({
    size: 1024, tile: 3.5, normalGain: 1.4,
    height: (u, v) => {
      let h = 0.02 * N.fbm(u * 6, v * 6, 4, 6, 6) + 0.012 * N.noise(u * 70, v * 70, 70, 70)
      for (let k = 0; k < 3; k++) { const a = k * 1.05 + 0.3, ca = Math.cos(a), sa = Math.sin(a); const x = (u * ca - v * sa) * 190, y = (u * sa + v * ca) * 12; const n = N.noise(Math.round(x) , y, 0, 0); h += 0.004 * Math.max(0, N.noise(x * 0.35 + k * 9, y * 3.0 + k * 4) - 0.5) }
      return h
    },
    color: (u, v, h, cav, slope, o) => {
      const n = N.fbm(u * 4, v * 4, 4, 4, 4), fine = N.noise(u * 240, v * 240, 240, 240)
      let k = 0.3 + 0.08 * n + 0.05 * fine + 2.8 * cav + 3 * h
      let r = k * 1.12, g = k * 0.92, b = k * 0.7
      let nl = 0; for (let q = 0; q < 3; q++) { const a = q * 1.05 + 0.3, x = (u * Math.cos(a) - v * Math.sin(a)) * 170, y = (u * Math.sin(a) + v * Math.cos(a)) * 11; nl = Math.max(nl, smooth(0.55, 0.8, N.noise(x * 0.3 + q * 9, y * 2.6 + q * 4))) }
      r = lerp(r, 0.34, nl * 0.5); g = lerp(g, 0.18, nl * 0.5); b = lerp(b, 0.07, nl * 0.5)
      const moss = smooth(0.15, 0.6, N.fbm(u * 5 + 7, v * 5, 4, 5, 5))
      r = lerp(r, 0.07, moss * 0.6); g = lerp(g, 0.17 + 0.05 * fine, moss * 0.6); b = lerp(b, 0.04, moss * 0.6)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.95
    },
  })
  const floorMat = groundMaterial(floor, { key: 'via-floor', normalScale: 1.2, envMapIntensity: 0.8, spec: 0.35, edge: [0, 0, 60, 280], edgeAdd: 500 })

  const cs = (s) => [xc(s), s]
  const outer = (sign) => {
    const ds = T_ARR.map((t) => sign * (t + RW)).sort((a, b) => a - b)
    const g = sweepGeometry({ ss: S_ARR, ds, cs, lateral: true, y: (s, d) => H(d, s), uv: (s, d, px, pz) => [px / 3.5, pz / 3.5], col: (s, d, c) => { const m = 0.85 + 0.3 * N.fbm(s * 0.1, d * 0.1, 3); c[0] = m; c[1] = m * (0.97 + 0.06 * N.noise(s * 0.2, d * 0.2)); c[2] = m * 0.95 } })
    const m = new THREE.Mesh(g, floorMat); m.receiveShadow = true; m.frustumCulled = false; return m
  }
  root.add(outer(-1), outer(1))
  const dsR = []; for (let i = 0; i <= 36; i++) dsR.push(-RW + (i / 36) * 2 * RW)
  const road = new THREE.Mesh(sweepGeometry({ ss: S_ARR.filter((s) => s > -150 && s < 200), ds: dsR, cs, lateral: true, y: (s, d) => H(d, s), uv: (s, d) => [(d + RW) / (2 * RW), s / 6.2], col: (s, d, c) => { const m = 0.9 + 0.2 * N.fbm(s * 0.05, 3, 2); c[0] = c[1] = c[2] = m } }), roadMat)
  road.receiveShadow = true; road.frustumCulled = false; root.add(road)

  // ---- pines: trunk + drooping skirts with an alpha-cut needle texture. Three variants, instanced
  // needle spray card: a stem with ~70 short needles each side, drawn on a canvas (seeded), alpha-cut
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256
  {
    const g = cv.getContext('2d'), rr = mulberry32(777)
    g.clearRect(0, 0, 256, 256); g.lineCap = 'round'
    for (let i = 0; i < 78; i++) {
      const t = i / 78, y = 250 - t * 236, len = 92 * Math.sin(Math.PI * (0.12 + 0.88 * t) * 0.92) * (0.75 + 0.3 * rr()) + 8
      for (const sg of [-1, 1]) {
        const ang = (0.95 - 0.35 * t) + (rr() - 0.5) * 0.3
        const x1 = 128 + sg * Math.sin(ang) * len, y1 = y - Math.cos(ang) * len * 0.55
        const k = 150 + Math.floor(rr() * 105)
        g.strokeStyle = `rgb(${k},${k},${k})`; g.lineWidth = 2.2 - t * 0.9
        g.beginPath(); g.moveTo(128, y); g.quadraticCurveTo(128 + sg * len * 0.6, y - len * 0.1, x1, y1); g.stroke()
      }
    }
    g.strokeStyle = 'rgb(120,110,100)'; g.lineWidth = 3; g.beginPath(); g.moveTo(128, 256); g.lineTo(128, 12); g.stroke()
  }
  const needleTex = new THREE.CanvasTexture(cv); needleTex.colorSpace = THREE.SRGBColorSpace; needleTex.anisotropy = 4; needleTex.generateMipmaps = true; needleTex.minFilter = THREE.LinearMipmapLinearFilter
  // conifer: trunk with root flare + whorls of drooping branches, each carrying crossed needle-spray cards.
  // Vertex colour: dark inside near the trunk, brighter toward the tips (light through the needles).
  const pineGeo = (seed, hgt, rad) => {
    const rng = mulberry32(seed)
    const pos = [], col = [], idx = [], nor = [], uv = []
    const V = new THREE.Vector3()
    const card = (ox, oy, oz, dx, dy, dz, len, wid, roll, tip0, tip1) => {
      // spray along direction d with droop, two crossed quads (roll and roll+90deg)
      const d = new THREE.Vector3(dx, dy, dz).normalize()
      const side0 = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)); if (side0.lengthSq() < 1e-4) side0.set(1, 0, 0); side0.normalize()
      const up0 = new THREE.Vector3().crossVectors(side0, d).normalize()
      for (let q = 0; q < 2; q++) {
        const a = roll + q * Math.PI / 2, sd = side0.clone().multiplyScalar(Math.cos(a)).addScaledVector(up0, Math.sin(a))
        const v0 = pos.length / 3
        for (let r = 0; r <= 2; r++) {
          const t = r / 2, droop = 0.22 * len * t * t
          for (const sg of [-1, 1]) {
            pos.push(ox + d.x * len * t + sd.x * wid * 0.5 * sg, oy + d.y * len * t + sd.y * wid * 0.5 * sg - droop, oz + d.z * len * t + sd.z * wid * 0.5 * sg)
            const k = lerp(tip0, tip1, t)
            col.push(0.03 * k, 0.085 * k, 0.035 * k); nor.push(0, 1, 0); uv.push(sg < 0 ? 0 : 1, t)
          }
        }
        for (let r = 0; r < 2; r++) { const k = v0 + r * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
      }
    }
    // trunk (tapered) + 5 roots
    const parts = []
    const tr = new THREE.CylinderGeometry(rad * 0.018, rad * 0.055, hgt, 8, 3); tr.translate(0, hgt / 2, 0); parts.push(tr)
    for (let r = 0; r < 5; r++) {
      const ro = new THREE.CylinderGeometry(rad * 0.012, rad * 0.035, rad * 0.55, 5, 1); ro.translate(0, rad * 0.27, 0)
      ro.rotateZ(1.25 + rng() * 0.15); ro.rotateY(rng() * TAU + r * 1.2); ro.translate(0, rad * 0.02, 0); parts.push(ro)
    }
    let nv = 0, ni = 0; parts.forEach((g) => { g = g.index ? g : g; nv += g.attributes.position.count; ni += g.index.count })
    const tp = [], tn = [], tc = [], ti = [], tu = []; let base = 0
    parts.forEach((g) => { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { tp.push(p.getX(i), p.getY(i), p.getZ(i)); tn.push(n.getX(i), n.getY(i), n.getZ(i)); tc.push(0.09, 0.065, 0.045); tu.push(0, 0) } for (let i = 0; i < g.index.count; i++) ti.push(g.index.array[i] + base); base += p.count })
    const trunk = new THREE.BufferGeometry()
    trunk.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); trunk.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3)); trunk.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3)); trunk.setIndex(ti)
    const whorls = 13
    for (let w = 0; w < whorls; w++) {
      const t = w / (whorls - 1), y = hgt * (0.1 + 0.86 * t), reach = rad * (1.05 - 0.9 * t) * (0.85 + 0.3 * rng()), n = 5 + (t < 0.5 ? 1 : 0)
      for (let b = 0; b < n; b++) {
        const a = (b / n) * TAU + w * 2.4 + rng() * 0.5, dy = -0.28 + 0.55 * t * 0.4 - 0.12 * (1 - t) + (rng() - 0.5) * 0.15
        const dx = Math.cos(a), dz = Math.sin(a)
        const bl = reach
        card(dx * 0.05, y, dz * 0.05, dx, dy, dz, bl * 0.55, bl * 0.55, rng() * TAU, 0.25, 0.8)
        card(dx * bl * 0.45, y + dy * bl * 0.45 - 0.05, dz * bl * 0.45, dx + (rng() - 0.5) * 0.4, dy - 0.05, dz + (rng() - 0.5) * 0.4, bl * 0.7, bl * 0.75, rng() * TAU, 0.6, 1.5)
      }
    }
    card(0, hgt * 0.94, 0, 0, 1, 0, hgt * 0.1, rad * 0.25, 0.4, 0.7, 1.4)
    const f = new THREE.BufferGeometry()
    f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); f.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); f.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); f.setIndex(idx)
    return { trunk, foliage: f }
  }
  const pineMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: needleTex, alphaTest: 0.45, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.5 })
  const pwu = windPatch(pineMat, { amp: 0.28, speed: 1.1, dir: [1, 0.3], key: 'via-pine', height: 14, gust: 0.8 })
  { const wp = pineMat.onBeforeCompile; pineMat.onBeforeCompile = (sh, r) => { wp(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.3;') } }
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  const twu = windPatch(trunkMat, { amp: 0.28, speed: 1.1, dir: [1, 0.3], key: 'via-trunk', height: 14, gust: 0.8 })
  const pr = mulberry32(17)
  const variants = [[1, 14, 2.4], [2, 11, 2.0], [3, 17, 2.9]]
  variants.forEach(([sd, hg, rd], vi) => {
    const { trunk, foliage } = pineGeo(sd, hg, rd)
    const place = (i, d) => {
      for (let k = 0; k < 30; k++) {
        const z = -90 + pr() * 230, side = pr() < 0.5 ? -1 : 1, dd = side * (RW + 3.5 + Math.pow(pr(), 1.7) * 70)
        const x = xc(z) + dd
        d.position.set(x, H(dd, z) - 0.15, z); d.rotation.y = pr() * TAU; const s = 0.75 + pr() * 0.55; d.scale.set(s, s * (0.85 + pr() * 0.4), s); return
      }
    }
    const st = pr.state ? 0 : 0
    const seedState = 1000 + vi
    const r0 = mulberry32(seedState)
    const mk = (geo, mat) => scatter(geo, mat, 60, (i, d) => { const save = pr; place(i, d) }, { cast: true })
    // same placements for trunk and foliage: place once, copy matrices
    const fol = mk(foliage, pineMat)
    const trk = new THREE.InstancedMesh(trunk, trunkMat, 60); trk.instanceMatrix.copy(fol.instanceMatrix); trk.castShadow = trk.receiveShadow = true; trk.frustumCulled = false
    root.add(fol, trk)
  })
  // ---- stumps, logs, rocks, ferns, needle drift
  const stumpGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.5, 10, 1); stumpGeo.translate(0, 0.25, 0)
  const sp = stumpGeo.attributes.position, sc = []
  for (let i = 0; i < sp.count; i++) { const top = sp.getY(i) > 0.4; sc.push(top ? 0.13 : 0.045, top ? 0.09 : 0.032, top ? 0.055 : 0.022) }
  stumpGeo.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3))
  const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  ;[[4.4, 4], [-5.0, 11], [5.8, -12], [-4.6, -4], [6.8, 22]].forEach(([dd, z], i) => {
    const m = new THREE.Mesh(stumpGeo, barkMat); const x = xc(z) + dd
    m.position.set(x, H(dd, z) - 0.05, z); m.rotation.set((pr() - 0.5) * 0.12, pr() * 6, (pr() - 0.5) * 0.12); const s = 0.8 + pr() * 0.8; m.scale.set(s, s * (0.7 + pr() * 0.8), s); m.castShadow = m.receiveShadow = true; root.add(m)
  })
  const logGeo = new THREE.CylinderGeometry(0.17, 0.2, 3.4, 9, 1); logGeo.rotateZ(Math.PI / 2)
  const lc = []; for (let i = 0; i < logGeo.attributes.position.count; i++) lc.push(0.1, 0.075, 0.055)
  logGeo.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
  ;[[6.5, 7, 0.6], [-7.2, -9, -0.3], [8.0, 30, 1.0]].forEach(([dd, z, a]) => { const m = new THREE.Mesh(logGeo, barkMat); const x = xc(z) + dd; m.position.set(x, H(dd, z) + 0.14, z); m.rotation.y = a; m.castShadow = m.receiveShadow = true; root.add(m) })
  const rg = rockGeometry(N, { seed: 4, detail: 2, rough: 0.45, flat: 0.7, base: [0.12, 0.12, 0.11], hi: [0.28, 0.28, 0.25] })
  const rm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  root.add(scatter(rg, rm, 60, (i, d) => {
    const z = -80 + pr() * 200, side = pr() < 0.5 ? -1 : 1, dd = side * (RW + 0.5 + Math.pow(pr(), 1.5) * 30), s = 0.1 + Math.pow(pr(), 2.5) * 0.7
    d.position.set(xc(z) + dd, H(dd, z) + s * 0.05, z); d.rotation.y = pr() * 6; d.scale.set(s * 1.2, s * 0.8, s)
  }, { cast: true }))
  const fern = bladeClump({ blades: 16, h: 0.55, hVar: 0.3, w: 0.07, spread: 0.12, lean: 1.4, seed: 6, segs: 3, base: [0.03, 0.07, 0.02], tip: [0.12, 0.26, 0.07] })
  const fmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const fwu = windPatch(fmat, { amp: 0.14, speed: 1.6, dir: [1, 0.4], key: 'via-fern', height: 0.5 })
  root.add(scatter(fern, fmat, 330, (i, d) => {
    const z = -70 + pr() * 190, side = pr() < 0.5 ? -1 : 1, dd = side * (RW - 0.1 + Math.pow(pr(), 1.8) * 20)
    d.position.set(xc(z) + dd, H(dd, z) - 0.02, z); d.rotation.y = pr() * 6; const s = 0.7 + pr() * 1.0; d.scale.set(s, s, s)
  }, { cast: false }))
  const needlesFall = driftPoints({ count: 500, area: [34, 12, 60], center: [0, 0, 10], wind: [0.5, 0, 0.3], fall: 0.5, size: 0.02, color: [0.45, 0.32, 0.18], opacity: 0.8, seed: 44, swirl: 0.8, key: 'via-needles' })
  const flies = driftPoints({ count: 90, area: [26, 3.5, 50], center: [0, 0.4, 10], wind: [0.15, 0, 0.1], size: 0.03, color: [0.85, 1.0, 0.35], opacity: 1.0, additive: true, flicker: 0.95, seed: 45, swirl: 1.4, key: 'via-flies' })
  const mist = driftPoints({ count: 220, area: [70, 1.6, 90], center: [0, 0.3, 10], wind: [0.4, 0, 0.2], size: 2.2, color: [0.55, 0.62, 0.75], opacity: 0.05, seed: 46, swirl: 0.6, key: 'via-mist' })
  // light shafts: crossed additive planes along the sun ray, softly shimmering
  const gc = document.createElement('canvas'); gc.width = 64; gc.height = 128
  { const g = gc.getContext('2d'); const im = g.createImageData(64, 128); for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const a = Math.pow(Math.sin(Math.PI * (x + 0.5) / 64), 2) * Math.pow(Math.sin(Math.PI * (y + 0.5) / 128), 1.2); const k = (y * 64 + x) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 255; im.data[k + 3] = a * 255 } g.putImageData(im, 0, 0) }
  const shaftTex = new THREE.CanvasTexture(gc)
  const shaftMat = new THREE.MeshBasicMaterial({ map: shaftTex, color: new THREE.Color(1.0, 0.82, 0.55), transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true })
  shaftMat.customProgramCacheKey = () => 'via-shaft'
  const shafts = []
  const sunDir = new THREE.Vector3(-0.4, -0.5, -0.6).normalize()
  const sr = mulberry32(88)
  for (let i = 0; i < 9; i++) {
    const z = -6 + i * 7 + sr() * 4, dd = (i % 2 ? 1 : -1) * (2 + sr() * 9), x = xc(z) + dd
    for (let c = 0; c < 2; c++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2 + sr() * 2, 16), shaftMat.clone())
      const top = new THREE.Vector3(x, H(dd, z) + 12, z), bot = top.clone().addScaledVector(sunDir, 12 / -sunDir.y)
      m.position.copy(top.clone().add(bot).multiplyScalar(0.5))
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir.clone().negate().multiplyScalar(-1))
      m.rotateY(c * Math.PI / 2 + 0.3 * i)
      m.scale.y = 1.0; m.renderOrder = 3; m.userData.ph = sr() * 6; m.userData.b = 0.1 + sr() * 0.12
      root.add(m); shafts.push(m)
    }
  }
  root.add(needlesFall, flies, mist)
  const update = (t) => { for (const m of shafts) m.material.opacity = m.userData.b * (0.7 + 0.3 * Math.sin(t * 0.4 + m.userData.ph)); pwu.uTime.value = t; twu.uTime.value = t; fwu.uTime.value = t; needlesFall.userData.u.uTime.value = t; flies.userData.u.uTime.value = t; mist.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0.3, 1.5, -7], look: [-1, 2.4, 14], fov: 36 }, sun: { half: 22 }, info: { road: 'x = xc(z) (xc(0)=0), width 6 m, z -100..150' } }
}

function merge2(a, b) {
  const g = new THREE.BufferGeometry()
  const ai = a.index ? a.toNonIndexed() : a
  const bi = b.index ? b.toNonIndexed() : b
  for (const k of ['position', 'color', 'normal']) {
    const A = ai.attributes[k], B = bi.attributes[k]
    const arr = new Float32Array(A.array.length + B.array.length); arr.set(A.array); arr.set(B.array, A.array.length)
    g.setAttribute(k, new THREE.BufferAttribute(arr, 3))
  }
  return g
}
