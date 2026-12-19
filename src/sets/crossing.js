// CROSSING — flat wind-scoured snow field: drifts (geometry), sastrugi (normal map, wind along +X), ice crust
// patches, ground blizzard (low saltating snow + faint veils), frost glitter. Ride -Z. Everything is flat to a
// few decimetres inside x/z +-30.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, rockGeometry, blobGeometry, mulberry32, smooth, clamp, lerp, TAU } from './common.js'

const N = makeNoise(81)

export function build() {
  const root = new THREE.Group()
  const tile = 4
  const heightAt = (x, z) => {
    // long drifts elongated along the wind (+X): stretch z noise tight, x noise long
    const d = 0.26 * N.fbm(x * 0.045 + 7, z * 0.11, 4) + 0.1 * N.ridged(x * 0.09, z * 0.22 + 3, 3) - 0.06
    const s = 0.018 * N.fbm(x * 0.5, z * 1.6, 3)
    return d * smooth(0, 6, Math.hypot(x, z + 4) ) * 0.8 + d * 0.2 + s
  }
  const surf = bakeSurface({
    size: 1024, tile, normalGain: 1.3,
    height: (u, v) => {
      // sastrugi: streamlined ridges along u (wind along +X), scalloped across v
      const w = 0.45 * N.fbm(u * 4, v * 4, 3, 4, 4)
      const ridges = N.ridged(u * 2.0 + w * 0.5, v * 11 + w * 1.5, 3, 2, 11)
      const scallop = 0.5 + 0.5 * Math.sin(u * TAU * 6 + N.noise(u * 3, v * 9, 3, 9) * 4)
      const crust = 0.012 * Math.pow(ridges, 3) * (0.6 + 0.4 * scallop)
      const ripples = 0.0035 * N.noise(u * 60, v * 180, 60, 180) + 0.0015 * N.noise(u * 200, v * 200, 200, 200)
      return crust + ripples
    },
    color: (u, v, h, cav, slope, o) => {
      const sp = N.noise(u * 300, v * 300, 300, 300), n = N.fbm(u * 6, v * 6, 3, 6, 6)
      const k = 0.8 + 0.05 * sp + 0.04 * n + 4 * cav
      o[0] = k * 0.97; o[1] = k * 0.99; o[2] = k * 1.0
      o[3] = 0.72 + 0.2 * smooth(0.3, 0.7, N.fbm(u * 3, v * 3, 3, 3, 3)) - 0.15 * (sp > 0.7 ? 1 : 0)
    },
  })
  const mat = groundMaterial(surf, { key: 'crossing-snow', normalScale: 1.3, envMapIntensity: 1.0, spec: 0.25, edge: [0, 0, 30, 220], edgeAdd: 600, sc2: 0.131 })
  const terrain = makeTerrain({
    hx: 300, hz: 300, nx: 280, nz: 280, ax: 0.06, az: 0.06, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const lee = clamp(dz * 1.2, -0.3, 0.3), m = 0.5 + 0.5 * N.fbm(x * 0.02, z * 0.04, 3)
      c[0] = 0.96 + 0.04 * m - lee * 0.2; c[1] = 0.98 + 0.02 * m - lee * 0.1; c[2] = 1.0
    },
  })
  root.add(terrain)

  // ice crust patches: glossy wind glaze
  const iceMat = new THREE.MeshPhysicalMaterial({ color: 0xbfd8ee, roughness: 0.1, clearcoat: 0.8, transparent: true, opacity: 0.55, envMapIntensity: 1.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false })
  iceMat.customProgramCacheKey = () => 'crossing-ice'
  ;[[2.5, 2.5, 2.2, 0.9], [-4, 6, 3.0, 1.2], [6, -4, 1.8, 0.8], [-1, 14, 4, 1.4]].forEach(([x, z, rx, rz], i) => {
    const g = blobGeometry(rx, rz, N, i + 5, 36, 0.35); const p = g.attributes.position
    for (let k = 0; k < p.count; k++) p.setY(k, heightAt(x + p.getX(k), z + p.getZ(k)) + 0.004)
    g.computeVertexNormals(); const m = new THREE.Mesh(g, iceMat); m.position.set(x, 0, z); m.renderOrder = 2; m.receiveShadow = true; root.add(m)
  })
  // wind-sculpted ice blocks, half buried
  const blk = rockGeometry(N, { seed: 9, detail: 3, rough: 0.35, flat: 0.8, stretch: [1.6, 1, 0.9], base: [0.72, 0.8, 0.9], hi: [0.95, 0.98, 1.0] })
  const bm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 0.5, envMapIntensity: 1.2 })
  const br = mulberry32(55)
  root.add(scatter(blk, bm, 22, (i, d) => {
    const x = (br() - 0.5) * 50, z = -10 + br() * 50, s = 0.1 + Math.pow(br(), 2.5) * 0.7
    if (Math.hypot(x, z) < 3) { d.position.set(0, -9, 0); return }
    d.position.set(x, heightAt(x, z) - s * 0.12, z); d.rotation.y = br() * 0.5; d.scale.set(s * 1.4, s, s)
  }, { cast: true }))
  // snow lee tails behind each block
  const tail = new THREE.SphereGeometry(1, 16, 10)
  const tm = new THREE.MeshStandardMaterial({ color: 0xf0f4fa, roughness: 0.75 })
  const br2 = mulberry32(55)
  for (let i = 0; i < 22; i++) {
    const x = (br2() - 0.5) * 50, z = -10 + br2() * 50, s = 0.1 + Math.pow(br2(), 2.5) * 0.7; br2(); br2()
    if (Math.hypot(x, z) < 3) continue
    const m = new THREE.Mesh(tail, tm); m.position.set(x + s * 1.9, heightAt(x + s * 1.9, z) - s * 0.15, z); m.scale.set(s * 2.4, s * 0.4, s * 0.8); m.receiveShadow = true; root.add(m)
  }

  // ground blizzard + glitter
  const blow = driftPoints({ count: 5200, area: [50, 1.1, 64], center: [0, 0.02, 8], wind: [7.5, 0, 0.6], hop: 0.35, size: 0.012, color: [0.96, 0.98, 1], opacity: 0.8, seed: 90, swirl: 0.2, key: 'crossing-blow' })
  const veil = driftPoints({ count: 260, area: [70, 1.4, 80], center: [0, 0.3, 10], wind: [6.0, 0, 0.5], size: 0.22, color: [0.94, 0.97, 1.0], opacity: 0.035, seed: 91, swirl: 0.6, key: 'crossing-veil' })
  const glit = driftPoints({ count: 1100, area: [16, 0.5, 18], center: [0, 0.03, 3], wind: [0, 0, 0], size: 0.009, color: [1, 1, 1], opacity: 0.9, additive: true, flicker: 1.0, seed: 92, swirl: 0, key: 'crossing-glit' })
  root.add(blow, veil, glit)
  const update = (t) => { blow.userData.u.uTime.value = t; veil.userData.u.uTime.value = t; glit.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0.6, 1.3, -7], look: [0, 0.9, 8], fov: 32 }, sun: { half: 14 }, info: { wind: '+X', flat: 'x,z +-30' } }
}
