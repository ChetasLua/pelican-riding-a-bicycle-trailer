// FROST — small granite summit ledge above the clouds. ~6x6 m flat-ish shelf around the origin, mountain
// wall rising behind (-Z), humps on the flanks, sheer drop on the +Z edge (edge line z ~ 3.4 + wobble).
// Granite (triplanar), snow pockets (shader), black ice, icicles, frost sparkle and wind-driven spindrift.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, rockGeometry, blobGeometry, snowFragment, worldUV, mulberry32, smooth, clamp, lerp, TAU } from './common.js'

const N = makeNoise(71)
const edgeZ = (x) => 3.5 + 0.9 * Math.sin(x * 0.55 + 0.4) + 0.5 * N.noise(x * 0.35, 4) + 0.15 * N.noise(x * 1.7, 9)

export function build() {
  const root = new THREE.Group()
  const tile = 3
  const heightAt = (x, z) => {
    const e = edgeZ(x)
    // shelf with gentle hollows
    let h = 0.32 * N.fbm(x * 0.33 + 3, z * 0.33, 3) + 0.08 * N.ridged(x * 0.6, z * 0.6, 3) + 0.04 * N.noise(x * 1.3, z * 1.3)
    // wall behind
    const back = smooth(-4.2, -9.0, z)
    h += back * (3.8 + 5.5 * smooth(-7, -16, z)) * (0.75 + 0.5 * N.fbm(x * 0.2, z * 0.2 + 5, 3)) + back * 0.9 * N.ridged(x * 0.7, z * 0.7, 3)
    // side humps
    const side = smooth(5.5, 9.5, Math.abs(x))
    h += side * (1.6 + 1.5 * N.fbm(x * 0.3, z * 0.3 + 9, 3)) * smooth(3.8, -2, z - 0.0 * x)
    // sheer drop at the edge (heightfield approximation of an 80-degree face)
    const t = z - e
    if (t > -0.8) {
      const lip = -0.12 * smooth(-0.8, 0.0, t) // rounded lip
      const fall = 150 * (1 - Math.exp(-Math.max(0, t) / 1.1)) + 0.5 * Math.max(0, t)
      h += lip - fall + 0.35 * N.noise(x * 1.1, t * 1.8) * smooth(0, 1.5, t)
    }
    return h
  }
  // ---- granite
  const granite = bakeSurface({
    size: 1024, tile, normalGain: 1.4,
    height: (u, v) => {
      const wx = 0.35 * N.fbm(u * 3, v * 3, 3, 3, 3), wy = 0.35 * N.fbm(u * 3 + 4, v * 3 + 1, 3, 3, 3)
      const c = N.cell(u * 2 + wx * 0.8, v * 2 + wy * 0.8, 2, 2)
      const block = smooth(0.0, 0.05, c[1] - c[0])
      const tilt = 0.012 * (N.noise(u * 4 + c[2] * 0.1, v * 4, 0, 0) )
      const weather = 0.012 * N.fbm(u * 10, v * 10, 4, 10, 10)
      const grain = 0.0035 * N.noise(u * 150, v * 150, 150, 150) + 0.002 * N.noise(u * 330, v * 330, 330, 330)
      return -0.035 * (1 - block) + 0.015 * block * N.noise(u * 7 + c[2], v * 7, 0, 0) + 2.2 * weather + grain + tilt + 0.03 * N.ridged(u * 5, v * 5, 3, 5, 5)
    },
    color: (u, v, h, cav, slope, o) => {
      const g1 = N.noise(u * 280, v * 280, 280, 280), g2 = N.noise(u * 110 + 4, v * 110, 110, 110), g3 = N.noise(u * 520, v * 520, 520, 520)
      const n = N.fbm(u * 5, v * 5, 4, 5, 5)
      let k = 0.56 + 0.1 * n + 0.06 * g1 + 0.04 * g2 + 1.6 * cav
      let r = k, g = k * 0.985, b = k * 0.97
      if (g2 > 0.3) { r += 0.05; g += 0.015 }
      if (g3 > 0.55) { r *= 0.4; g *= 0.4; b *= 0.42 }
      if (g1 > 0.6) { r += 0.12; g += 0.12; b += 0.12 }
      const rust = smooth(0.55, 0.85, N.fbm(u * 3 + 8, v * 6, 3, 3, 6)) * 0.4
      r = lerp(r, r * 1.12, rust); g = lerp(g, g * 0.9, rust); b = lerp(b, b * 0.75, rust)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.82
    },
  })
  const mat = groundMaterial(granite, {
    key: 'frost-granite', tri: true, tile, normalScale: 1.2, envMapIntensity: 1.5, color: 0xe6eeff, spec: 0.6, edge: [0, 0, 25, 120], edgeAdd: 260,
    fragment: snowFragment({ cover: 0.5, scale: 0.38, gloss: 0.5 }),
  })
  const terrain = makeTerrain({
    hx: 130, hz: 130, nx: 320, nz: 320, ax: 0.05, az: 0.05, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => { const m = 0.9 + 0.25 * N.fbm(x * 0.4, z * 0.4, 3); c[0] = m; c[1] = m * 0.99; c[2] = m * 0.97 },
  })
  root.add(terrain)

  // ---- boulders with snow caps
  const bMat = mat
  const bl = [[-3.4, -1.2, 0.65, 1], [3.9, -2.2, 0.9, 2], [-5.1, 2.0, 0.5, 3], [1.6, -3.4, 0.45, 4], [5.0, 1.2, 0.38, 5], [-1.5, 3.0, 0.22, 6], [-6.5, -4, 1.2, 7]]
  bl.forEach(([x, z, s, sd]) => {
    const g = rockGeometry(N, { seed: sd, detail: 4, rough: 0.45, flat: 0.8, stretch: [1.2, 1, 0.9], base: [0.8, 0.8, 0.8], hi: [1.0, 1.0, 1.0], snow: 0.0, pits: 0.1 })
    worldUV(g, new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) + s * 0.12, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, sd * 2.1, 0)), new THREE.Vector3(s, s, s)), tile)
    const m = new THREE.Mesh(g, bMat); m.castShadow = m.receiveShadow = true; root.add(m)
  })
  // small frost-shattered pebbles
  const pg = new THREE.IcosahedronGeometry(1, 1), pm = new THREE.MeshStandardMaterial({ roughness: 0.85 })
  const pr = mulberry32(23)
  root.add(scatter(pg, pm, 380, (i, d, c) => {
    const x = (pr() - 0.5) * 12, z = -4 + pr() * 7.5
    const s = 0.012 + Math.pow(pr(), 3) * 0.05
    d.position.set(x, heightAt(x, z) + s * 0.3, z); d.rotation.set(pr() * 6, pr() * 6, pr() * 6); d.scale.set(s * 1.2, s * 0.6, s)
    const g = 0.3 + pr() * 0.3; c.setRGB(g, g * 0.97, g * 0.94); return true
  }, { cast: true }))

  // ---- black ice patches (glossy, bluish), following the ground
  const iceMat = new THREE.MeshPhysicalMaterial({ color: 0x6f95b4, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.82, envMapIntensity: 1.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false })
  iceMat.customProgramCacheKey = () => 'frost-ice'
  ;[[1.2, 0.8, 1.2, 0.8], [-2.2, 1.9, 0.9, 0.55], [3.0, -0.5, 0.7, 0.5]].forEach(([x, z, rx, rz], i) => {
    const g = blobGeometry(rx, rz, N, i + 2, 36, 0.3)
    const p = g.attributes.position
    for (let k = 0; k < p.count; k++) p.setY(k, heightAt(x + p.getX(k), z + p.getZ(k)) + 0.006)
    g.computeVertexNormals()
    const m = new THREE.Mesh(g, iceMat); m.position.set(x, 0, z); m.receiveShadow = true; m.renderOrder = 2; root.add(m)
  })

  // ---- icicles hanging from the lip and under the boulders
  const icicleGeo = new THREE.ConeGeometry(0.035, 1, 7, 1, true); icicleGeo.rotateX(Math.PI); icicleGeo.translate(0, -0.5, 0)
  const icMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f5, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.78, envMapIntensity: 1.7, side: THREE.DoubleSide })
  const ir = mulberry32(45)
  root.add(scatter(icicleGeo, icMat, 34, (i, d) => {
    const x = -7 + ir() * 14, z = edgeZ(x) - 0.12 + ir() * 0.25
    const len = 0.12 + Math.pow(ir(), 2) * 0.75, w = 0.6 + ir() * 1.1
    d.position.set(x, heightAt(x, z) - 0.02, z); d.scale.set(w, len, w); d.rotation.y = ir() * 6
  }, { cast: true, receive: false }))

  // ---- frost glitter (static points that twinkle) and wind-blown spindrift
  const glitter = driftPoints({ count: 900, area: [14, 0.6, 12], center: [0, 0, 0], wind: [0, 0, 0], size: 0.01, color: [1, 1, 1], opacity: 0.9, additive: true, flicker: 1.0, seed: 33, swirl: 0.0, key: 'frost-glitter' })
  glitter.position.y = 0.05
  const drift = driftPoints({ count: 2600, area: [26, 2.2, 22], center: [0, 0.1, 0], wind: [6.2, 0, 1.8], hop: 0.45, size: 0.018, color: [0.95, 0.97, 1.0], opacity: 0.75, seed: 77, swirl: 0.25, key: 'frost-drift' })
  root.add(glitter, drift)

  const update = (t) => { glitter.userData.u.uTime.value = t; drift.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0.8, 1.45, -6.3], look: [0.5, 1.0, 3], fov: 32 }, sun: { half: 12 }, info: { edge: 'z = 3.5+0.9sin(.55x+.4)+..., sheer drop beyond', flat: 'x -5..5, z -4..3' } }
}
