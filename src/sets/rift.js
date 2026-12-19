// RIFT — rocky canyon edge with a natural rock ramp at the lip and a fissure ("vein of fire") to jump.
// Ride +Z (toward the glow in the backdrop): flat approach z<6, ramp rises to a 2.6 m lip at z=18.5, fissure
// z 18.5..30 (9.5 m deep, lava at y=-8.2, bright and pulsing), landing at z>30 (0.6 m, easing down to 0).
// Canyon rim on -X (x<-14 falls away). Embers and smoke rise out of the fissure; fissure light flickers.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, rockGeometry, lavaMaterial, mulberry32, smooth, clamp, lerp, TAU } from './common.js'

const N = makeNoise(131)
const Z_LIP = 18.5, Z_FAR = 30, DEPTH = 9.5, RAMP_H = 2.6

export function build() {
  const root = new THREE.Group()
  const tile = 4
  const base = (x, z) => 0.3 * N.fbm(x * 0.06 + 2, z * 0.06, 3) + 0.06 * N.fbm(x * 0.5, z * 0.5, 3) + 0.012 * N.noise(x * 3, z * 3)
  const heightAt = (x, z) => {
    let b = base(x, z)
    const rim = smooth(-13, -17, x) // canyon rim on -X
    // approach + ramp (natural rock slab)
    const rt = clamp((z - 6) / (Z_LIP - 6), 0, 1)
    const ramp = RAMP_H * Math.pow(rt, 1.6) * (1 - smooth(8, 16, Math.abs(x) - 1)) // ramp only in the lane, merges into rubble outside
    const lipCrag = 0.2 * N.fbm(x * 0.8, z * 0.8, 2) * rt
    const outside = smooth(6, 14, Math.abs(x)) * (1.2 * N.fbm(x * 0.1, z * 0.1 + 7, 3) + 0.4) * smooth(0, 14, z) // rubble banks flanking the lane
    // fissure
    const t1 = smooth(Z_LIP - 0.2, Z_LIP + 1.1, z), t2 = smooth(Z_FAR - 0.9, Z_FAR + 0.4, z)
    const floor = -DEPTH + 0.5 * N.fbm(x * 0.3, z * 0.3, 3)
    let h = b + ramp + lipCrag + outside * 0.7
    const landing = 0.6 * (1 - smooth(Z_FAR, Z_FAR + 18, z)) + b
    const gapMask = t1 * (1 - t2)
    h = lerp(h, floor, gapMask)
    h = lerp(h, landing, t2 * (z > Z_FAR - 1 ? 1 : 0))
    // canyon rim on -X falls away
    h += -60 * (1 - Math.exp(-rim * 3.2)) - 25 * rim
    return h
  }
  // ---- basalt / ash texture
  const rock = bakeSurface({
    size: 1024, tile, normalGain: 1.5,
    height: (u, v) => {
      const w = 0.5 * N.fbm(u * 3, v * 3, 3, 3, 3), w2 = 0.2 * N.fbm(u * 9 + 2, v * 9, 3, 9, 9)
      const c = N.cell(u * 2 + w + w2, v * 2 + w * 0.7 - w2, 2, 2)
      const plate = smooth(0, 0.035, c[1] - c[0])
      return -0.012 * (1 - plate) + 0.07 * N.ridged(u * 4 + w, v * 4, 4, 4, 4) + 0.03 * N.fbm(u * 12, v * 12, 3, 12, 12) + 0.006 * N.noise(u * 120, v * 120, 120, 120) + 0.003 * N.noise(u * 300, v * 300, 300, 300)
    },
    color: (u, v, h, cav, slope, o) => {
      const n = N.fbm(u * 5, v * 5, 4, 5, 5), fine = N.noise(u * 220, v * 220, 220, 220), ash = smooth(0.35, 0.7, N.fbm(u * 4 + 3, v * 4, 3, 4, 4))
      let k = 0.3 + 0.16 * n + 0.07 * fine + 2.0 * cav + 1.4 * h
      let r = k * 0.98, g = k * 0.96, b = k * 1.04
      r = lerp(r, 0.4, ash * 0.3); g = lerp(g, 0.39, ash * 0.3); b = lerp(b, 0.4, ash * 0.3)
      const rust = smooth(0.7, 0.9, N.fbm(u * 8 + 9, v * 8, 3, 8, 8)); r += 0.06 * rust; g += 0.015 * rust
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.88
    },
  })
  const mat = groundMaterial(rock, { key: 'rift-rock', tri: true, tile, normalScale: 1.2, envMapIntensity: 0.55, spec: 0.35, edge: [0, 10, 25, 150], edgeAdd: 350 })
  const terrain = makeTerrain({
    cx: 0, cz: 10, hx: 240, hz: 260, nx: 260, nz: 280, ax: 0.07, az: 0.07, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const m = 0.75 + 0.6 * N.fbm(x * 0.07, z * 0.07, 3) + 0.2 * N.noise(x * 0.8, z * 0.8)
      // heat-scorch near the fissure: warmer, darker; fissure walls darker still
      const near = 1 - smooth(0, 9, Math.abs(z - (Z_LIP + Z_FAR) / 2) - 5.5)
      c[0] = m * (1 + 0.2 * near); c[1] = m * (1 + 0.05 * near); c[2] = m * (1 - 0.1 * near)
    },
  })
  root.add(terrain)

  // ---- lava at the bottom of the fissure (wide plane, bright), plus the rift glow light
  const lavaMat = lavaMaterial({ key: 'rift-lava', speed: 0.35, scale: 0.55, bright: 3.0, crust: 0.45 })
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(140, Z_FAR - Z_LIP + 2.0, 1, 1), lavaMat)
  lava.rotation.x = -Math.PI / 2; lava.rotation.z = Math.PI / 2
  lava.position.set(0, -DEPTH + 1.3, (Z_LIP + Z_FAR) / 2)
  const uv = lava.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 140, uv.getY(i))
  root.add(lava)
  const mid = (Z_LIP + Z_FAR) / 2
  const lights = []
  ;[-14, 0, 14].forEach((x, i) => { const L = new THREE.PointLight(0xff5a14, 420, 42, 2); L.position.set(x, -DEPTH + 3.4, mid); root.add(L); lights.push([L, i]) })
  const topLight = new THREE.PointLight(0xff7a30, 120, 26, 2); topLight.position.set(0, 2.5, mid); root.add(topLight); lights.push([topLight, 5])

  // ---- loose boulders and scree, jagged rim stones around the lip
  const bGeo = rockGeometry(N, { seed: 5, detail: 3, rough: 0.55, flat: 0.75, strata: 0.15, stretch: [1.2, 1, 1], base: [0.07, 0.068, 0.072], hi: [0.3, 0.28, 0.27] })
  const bMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.5 })
  const br = mulberry32(14)
  root.add(scatter(bGeo, bMat, 260, (i, d) => {
    const z = -22 + br() * 66, side = br() < 0.5 ? -1 : 1, x = side * (2.8 + Math.pow(br(), 1.2) * 20)
    if (z > Z_LIP - 2 && z < Z_FAR + 1) { d.position.set(0, -80, 0); return }
    const s = 0.1 + Math.pow(br(), 2.6) * 1.1
    d.position.set(x, heightAt(x, z) + s * 0.1, z); d.rotation.set(br() * 0.4, br() * 6, br() * 0.4); d.scale.set(s * 1.3, s * 0.55, s)
  }, { cast: true }))
  const pg = new THREE.IcosahedronGeometry(1, 0)
  root.add(scatter(pg, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 1400, (i, d, c) => {
    const z = -20 + br() * 60, x = (br() - 0.5) * 24
    if (z > Z_LIP - 0.5 && z < Z_FAR + 0.5) { d.position.set(0, -80, 0); return }
    const s = 0.012 + Math.pow(br(), 2) * 0.035
    d.position.set(x, heightAt(x, z) + s * 0.3, z); d.rotation.set(br() * 6, br() * 6, br() * 6); d.scale.set(s, s * 0.6, s * 0.8)
    const g = 0.06 + br() * 0.18; c.setRGB(g, g * 0.95, g * 0.95); return true
  }, { cast: true }))

  // ---- embers and smoke out of the fissure, ash drifting on the plateau
  const embers = driftPoints({ count: 1600, area: [60, 16, 14], center: [0, -DEPTH + 1.5, mid], wind: [0.8, 0, 0.4], rise: 3.4, size: 0.035, color: [1.0, 0.45, 0.1], opacity: 1.0, additive: true, seed: 81, flicker: 0.7, swirl: 0.7, key: 'rift-ember' })
  const smoke = driftPoints({ count: 180, area: [50, 18, 16], center: [0, -DEPTH + 2, mid], wind: [1.6, 0, 0.7], rise: 1.8, size: 3.2, color: [0.12, 0.1, 0.1], opacity: 0.12, seed: 82, swirl: 0.8, key: 'rift-smoke' })
  const ash = driftPoints({ count: 700, area: [40, 8, 70], center: [0, 0.3, 8], wind: [1.2, 0, 0.5], fall: 0.2, size: 0.028, color: [0.5, 0.48, 0.5], opacity: 0.4, seed: 83, swirl: 0.8, key: 'rift-ash' })
  root.add(embers, smoke, ash)
  const update = (t) => {
    lavaMat.userData.u.uTime.value = t
    embers.userData.u.uTime.value = t; smoke.userData.u.uTime.value = t; ash.userData.u.uTime.value = t
    for (const [L, i] of lights) L.intensity = (L.userData.b ??= L.intensity) * (0.8 + 0.2 * Math.sin(t * 2.1 + i * 2.3) + 0.1 * Math.sin(t * 6.3 + i))
  }
  return { root, heightAt, update, riding: [0, 0, 1], camHint: { pos: [1.4, 1.5, -6], look: [0.2, 2.2, 22], fov: 34 }, sun: { half: 22 }, info: { ramp: `rises z 6..${Z_LIP}, lip ${RAMP_H} m`, fissure: `z ${Z_LIP}..${Z_FAR}, depth ${DEPTH}`, landing: `z>${Z_FAR}, 0.6 m` } }
}
