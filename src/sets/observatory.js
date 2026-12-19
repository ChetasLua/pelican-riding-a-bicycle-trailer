// OBSERVATORY — cliff-top plateau near the domes at dusk: red iron-rich soil, dusty dirt track, low scrub,
// dry-stone edge wall with the drop on +X (the cloud sea is on the right of the -Z view). Ride -Z along the
// track toward the domes (they sit at -Z, right of the track). The sun is on the horizon at +Z, behind the camera.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, bladeClump, windPatch, driftPoints, rockGeometry, mulberry32, smooth, clamp, lerp, TAU, h2 } from './common.js'

const N = makeNoise(101)
const edgeX = (z) => 10 + 2.2 * Math.sin(z * 0.07 + 0.6) + 1.1 * Math.sin(z * 0.19) + 0.8 * N.noise(z * 0.11, 4)
const pathX = (z) => -0.8 + 2.6 * Math.sin(z * 0.045 + 2.2) + 0.9 * Math.sin(z * 0.11)
const PATH_W = 1.5

export function build() {
  const root = new THREE.Group()
  const tile = 3
  const heightAt = (x, z) => {
    let h = 0.45 * N.fbm(x * 0.045 + 2, z * 0.045, 4) + 0.1 * N.fbm(x * 0.35, z * 0.35, 3) + 0.014 * N.noise(x * 2.5, z * 2.5)
    h += 0.5 * smooth(-30, -90, z) // gentle rise toward the domes (they are at -Z)
    // track: a shallow trough with two wheel lines
    const pd = Math.abs(x - pathX(z))
    h -= 0.07 * (1 - smooth(0.6, 2.2, pd)) + 0.04 * Math.exp(-(((pd - 0.6) / 0.18) ** 2))
    // cliff edge
    const t = x - edgeX(z)
    if (t > -1.2) h += 0.15 * smooth(-1.2, 0, t) - 110 * (1 - Math.exp(-Math.max(0, t) / 2.4)) - 0.3 * Math.max(0, t) + 0.5 * N.noise(z * 0.4, t * 0.8) * smooth(0, 3, t)
    return h
  }
  const soil = bakeSurface({
    size: 1024, tile, normalGain: 1.4,
    height: (u, v) => {
      const peb = Math.pow(Math.max(0, 1 - N.cell(u * 26, v * 26, 26, 26)[0] * 1.4), 1.4) * 0.012 * smooth(-0.2, 0.7, N.noise(u * 5, v * 5, 5, 5))
      const crust = N.cell(u * 7 + 0.3 * N.noise(u * 4, v * 4, 4, 4), v * 7, 7, 7)
      const crack = -0.007 * (1 - smooth(0, 0.07, crust[1] - crust[0])) * smooth(-0.2, 0.5, N.noise(u * 3 + 5, v * 3, 3, 3))
      return peb + crack + 0.01 * N.fbm(u * 10, v * 10, 4, 10, 10) + 0.003 * N.noise(u * 180, v * 180, 180, 180)
    },
    color: (u, v, h, cav, slope, o) => {
      const n = N.fbm(u * 5, v * 5, 4, 5, 5), fine = N.noise(u * 250, v * 250, 250, 250), pc = N.cell(u * 26, v * 26, 26, 26)
      let k = 0.38 + 0.09 * n + 0.05 * fine + 3 * cav
      let r = k * 1.15, g = k * 0.52, b = k * 0.34
      const pm = (1 - smooth(0.1, 0.4, pc[0])) * smooth(-0.2, 0.6, N.noise(u * 5, v * 5, 5, 5)), pk = 0.3 + 0.35 * (pc[2] / 255)
      r = lerp(r, pk * 1.05, pm * 0.65); g = lerp(g, pk * 0.78, pm * 0.65); b = lerp(b, pk * 0.62, pm * 0.65)
      const pale = smooth(0.4, 0.8, N.fbm(u * 3 + 6, v * 3, 3, 3, 3))
      r = lerp(r, 0.6, pale * 0.3); g = lerp(g, 0.42, pale * 0.3); b = lerp(b, 0.32, pale * 0.3)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.9
    },
  })
  const mat = groundMaterial(soil, { key: 'obs-soil', normalScale: 1.2, envMapIntensity: 0.9, spec: 0.35, edge: [0, 0, 12, 100], edgeAdd: 700 })
  mat.emissiveMap = soil.map; mat.emissive.setRGB(0.3, 0.2, 0.24) // dusk sky-fill: ground is lit mostly by the sky, not the horizon sun
  const terrain = makeTerrain({
    cx: 0, cz: -20, hx: 260, hz: 280, nx: 250, nz: 260, ax: 0.07, az: 0.07, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const pd = Math.abs(x - pathX(z))
      const path = 1 - smooth(0.9, 2.0, pd)
      const m = 0.88 + 0.3 * N.fbm(x * 0.05, z * 0.05, 3) + 0.1 * N.noise(x * 0.5, z * 0.5)
      // track: paler, dustier dirt (less red), wheel-lines slightly darker
      const wl = Math.exp(-(((pd - 0.6) / 0.2) ** 2))
      c[0] = m * (1 + 0.28 * path - 0.1 * wl); c[1] = m * (1 + 0.55 * path - 0.1 * wl); c[2] = m * (1 + 0.7 * path - 0.1 * wl)
    },
  })
  root.add(terrain)

  // ---- dry-stone edge wall: three courses of rounded stones following the cliff line
  const stoneGeo = rockGeometry(N, { seed: 3, detail: 1, rough: 0.25, flat: 0.6, base: [0.2, 0.1, 0.075], hi: [0.5, 0.3, 0.22] })
  const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, envMapIntensity: 0.8 })
  const wr = mulberry32(21)
  const stones = []
  for (let z = -110; z < 40; z += 0.34) {
    const ex = edgeX(z) - 0.7
    for (let c = 0; c < 3; c++) {
      const n = c === 0 ? 1 : 1
      const w = 0.28 + wr() * 0.22
      stones.push([ex + (wr() - 0.5) * 0.18 - c * 0.02, z + (wr() - 0.5) * 0.1, c, w])
    }
  }
  root.add(scatter(stoneGeo, stoneMat, stones.length, (i, d, c) => {
    const [x, z, course, w] = stones[i]
    const h0 = heightAt(x, z)
    d.position.set(x, h0 + 0.1 + course * 0.2 + (wr() - 0.5) * 0.02, z + 0)
    d.rotation.set((wr() - 0.5) * 0.2, wr() * 6, (wr() - 0.5) * 0.25)
    d.scale.set(w * (0.9 + wr() * 0.4), 0.13 + wr() * 0.05, w * (0.9 + wr() * 0.5))
    const k = 0.7 + 0.6 * wr(); c.setRGB(k, k * (0.9 + 0.1 * wr()), k * 0.85); return true
  }, { cast: true }))

  // ---- scrub, tufts, boulders, pebbles
  const shrubGeo = rockGeometry(N, { seed: 8, detail: 2, rough: 0.5, flat: 0.8, base: [0.02, 0.028, 0.016], hi: [0.09, 0.1, 0.05], pits: 0.3 })
  const shrubMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.5 })
  const swu = windPatch(shrubMat, { amp: 0.06, speed: 1.9, dir: [-1, 0.2], key: 'obs-shrub', height: 0.9 })
  const sr = mulberry32(31)
  const place = (i, d, fn) => {
    for (let k = 0; k < 40; k++) {
      const z = -150 + sr() * 200, x = -60 + sr() * 70 // plateau side only (x < edge)
      if (x > edgeX(z) - 1.4 || Math.abs(x - pathX(z)) < 1.0) continue
      const dens = 0.5 + 0.5 * N.noise(x * 0.08 + 5, z * 0.08)
      if (sr() > dens * dens + 0.1) continue
      fn(x, z); return
    }
    d.position.set(0, -50, 0)
  }
  root.add(scatter(shrubGeo, shrubMat, 130, (i, d) => place(i, d, (x, z) => { const s = 0.25 + Math.pow(sr(), 2) * 0.7; d.position.set(x, heightAt(x, z) + s * 0.3, z); d.rotation.y = sr() * 6; d.scale.set(s * 1.4, s * 0.9, s * 1.2) }), { cast: true }))
  const tuftGeo = bladeClump({ blades: 30, h: 0.4, hVar: 0.5, w: 0.02, spread: 0.1, lean: 0.55, seed: 5, base: [0.15, 0.1, 0.05], tip: [0.7, 0.5, 0.25] })
  const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const twu = windPatch(tuftMat, { amp: 0.2, speed: 1.7, dir: [-1, 0.2], key: 'obs-tuft', height: 0.4 })
  root.add(scatter(tuftGeo, tuftMat, 380, (i, d) => place(i, d, (x, z) => { const s = 0.6 + sr() * 1.0; d.position.set(x, heightAt(x, z) - 0.01, z); d.rotation.y = sr() * 6; d.scale.set(s, s * (0.7 + sr() * 0.7), s) }), { cast: true }))
  const bGeo = rockGeometry(N, { seed: 11, detail: 3, rough: 0.5, flat: 0.7, strata: 0.2, stretch: [1.3, 1, 1], base: [0.14, 0.07, 0.05], hi: [0.5, 0.28, 0.2] })
  const bMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.8 })
  root.add(scatter(bGeo, bMat, 36, (i, d) => place(i, d, (x, z) => { const s = 0.15 + Math.pow(sr(), 3) * 1.3; d.position.set(x, heightAt(x, z) + s * 0.1, z); d.rotation.y = sr() * 6; d.scale.set(s * 1.2, s * 0.8, s) }), { cast: true }))
  const pg = new THREE.IcosahedronGeometry(1, 0), pmat = new THREE.MeshStandardMaterial({ roughness: 0.9 })
  root.add(scatter(pg, pmat, 1000, (i, d, c) => { const z = -120 + sr() * 160, x = -30 + sr() * 38; if (x > edgeX(z) - 1.2) { d.position.set(0, -50, 0); return } const s = 0.012 + Math.pow(sr(), 2) * 0.03; d.position.set(x, heightAt(x, z) + s * 0.3, z); d.rotation.set(sr() * 6, sr() * 6, sr() * 6); d.scale.set(s, s * 0.6, s * 0.85); const g = 0.12 + sr() * 0.3; c.setRGB(g * 1.2, g * 0.7, g * 0.5); return true }, { cast: true }))

  // ---- backlit dust + a thin ground haze
  const dust = driftPoints({ count: 2200, area: [50, 5, 70], center: [0, 0.2, -10], wind: [-1.4, 0.05, 0.6], size: 0.014, color: [1.0, 0.55, 0.3], opacity: 0.7, seed: 52, swirl: 0.7, key: 'obs-dust' })
  const haze = driftPoints({ count: 200, area: [70, 2.4, 90], center: [0, 0.3, 10], wind: [-0.8, 0, 0.4], size: 1.5, color: [0.9, 0.45, 0.35], opacity: 0.045, seed: 53, swirl: 0.6, key: 'obs-haze' })
  root.add(dust, haze)
  const update = (t) => { swu.uTime.value = t; twu.uTime.value = t; dust.userData.u.uTime.value = t; haze.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [-2.2, 1.4, 7], look: [2.5, 1.5, -20], fov: 34 }, sun: { half: 20 }, info: { track: 'x = -0.8+2.6sin(.045z+2.2)+.9sin(.11z)', edge: 'x = 10+2.2sin(.07z+.6)+..., drop on +X' } }
}
