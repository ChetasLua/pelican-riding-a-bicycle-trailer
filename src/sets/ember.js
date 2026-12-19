// EMBER — desert dune top at dawn. Sand with asymmetric wind ripples, soft dune undulation, dry tufts,
// pebbles, a few wind-cut rocks, saltating sand in the low sun. Wind blows toward +X.
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, bladeClump, windPatch, driftPoints, rockGeometry, mulberry32, smooth, clamp, lerp, TAU } from './common.js'

const N = makeNoise(11)

export function build() {
  const root = new THREE.Group()
  const tile = 2.5
  // broad dune form: gentle near the origin, a real dune climbing on the far +Z side and a lip to -Z
  const heightAt = (x, z) => {
    const a = 0.55 * N.fbm(x * 0.028 + 4.1, z * 0.028 - 1.7, 3)
    const b = 0.07 * N.fbm(x * 0.21, z * 0.21 + 9, 3)
    const crest = smooth(10, 70, z) * (2.6 + 1.2 * N.noise(x * 0.02, 5))
    const side = 0.35 * Math.sin(x * 0.05 + 0.6) * smooth(-6, 20, z)
    const far = smooth(120, 260, Math.abs(x) + Math.abs(z) * 0.6) * -2.0
    return a + b + crest + side + far
  }

  // ---- ripple texture (periodic): wind along +X so crests run along Z
  const surf = bakeSurface({
    size: 1024, tile, normalGain: 1.5,
    height: (u, v) => {
      const warp = 0.4 * N.fbm(u * 3, v * 3, 3, 3, 3) + 0.1 * N.noise(u * 9, v * 9, 9, 9)
      const ph = u * 22 + warp * 2.4
      const s = ph - Math.floor(ph)
      const prof = s < 0.72 ? Math.pow(s / 0.72, 1.5) : Math.pow((1 - s) / 0.28, 0.9)
      const amp = 0.0042 * (0.65 + 0.7 * (0.5 + 0.5 * N.noise(u * 4, v * 4, 4, 4)))
      const grains = 0.0004 * N.noise(u * 200, v * 200, 200, 200)
      return prof * amp + grains
    },
    color: (u, v, h, cav, slope, o) => {
      const g = N.noise(u * 380, v * 380, 380, 380), g2 = N.noise(u * 140, v * 140, 140, 140)
      const crest = clamp(h / 0.0045, 0, 1)
      let k = 1 + 0.07 * g + 0.05 * g2 + 0.1 * (crest - 0.5) - 3.5 * cav
      const spk = N.noise(u * 330 + 7, v * 330, 330, 330) > 0.82 ? 0.78 : 1
      const q = N.noise(u * 3 + 4, v * 3, 3, 3) * 0.04
      o[0] = 0.92 * k * spk + q; o[1] = 0.78 * k * spk + q * 0.5; o[2] = 0.5 * k * spk
      if (g > 0.93 && g2 > 0.2) { o[0] = 1; o[1] = 0.9; o[2] = 0.7 }
      o[3] = 0.78 + 0.15 * crest - 0.1 * (g > 0.9 ? 1 : 0)
    },
  })
  const mat = groundMaterial(surf, { key: 'ember', normalScale: 0.7, edge: [0, 0, 14, 150], edgeAdd: 650, envMapIntensity: 0.8 })
  const tint = [0, 0, 0]
  const terrain = makeTerrain({
    hx: 330, hz: 330, nx: 260, nz: 260, ax: 0.1, az: 0.1, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const m = N.fbm(x * 0.03 + 20, z * 0.03, 3)
      const m2 = N.noise(x * 0.4, z * 0.4)
      const lee = clamp(dx * 0.8, -0.3, 0.3)
      c[0] = 1 + 0.06 * m + 0.02 * m2 - lee * 0.15; c[1] = 1 + 0.07 * m + 0.02 * m2; c[2] = 1 + 0.1 * m - 0.03 * m2 + lee * 0.1
    },
  })
  root.add(terrain)

  // ---- dry tufts: clumps of straw-coloured blades, clustered by noise, swaying in gusts
  const clumpGeo = bladeClump({ blades: 34, h: 0.45, hVar: 0.5, w: 0.026, spread: 0.1, lean: 0.55, seed: 3, base: [0.28, 0.2, 0.1], tip: [1.0, 0.86, 0.5] })
  const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const wu = windPatch(tuftMat, { amp: 0.16, speed: 1.8, dir: [1, 0.15], key: 'ember-tuft', height: 0.4 })
  const rng = mulberry32(77)
  const tufts = scatter(clumpGeo, tuftMat, 260, (i, d) => {
    for (let k = 0; k < 20; k++) {
      const x = (rng() - 0.5) * 50, z = -16 + rng() * 55
      if (Math.hypot(x, z + 1) < 1.4) continue
      const dens = 0.5 + 0.5 * N.noise(x * 0.09 + 3, z * 0.09)
      if (rng() > dens * dens + 0.05) continue
      d.position.set(x, heightAt(x, z) - 0.015, z)
      d.rotation.y = rng() * TAU
      const s = 0.55 + rng() * 0.9
      d.scale.set(s, s * (0.7 + rng() * 0.6), s)
      return
    }
    d.position.set(40, heightAt(40, 40) - 5, 40)
  }, { cast: true })
  root.add(tufts)

  // ---- pebbles and wind-cut rocks
  const peb = new THREE.IcosahedronGeometry(1, 1)
  const pebMat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: false })
  const pr = mulberry32(5)
  const pebbles = scatter(peb, pebMat, 420, (i, d, c) => {
    const x = (pr() - 0.5) * 60, z = -20 + pr() * 55
    const s = 0.012 + Math.pow(pr(), 3) * 0.06
    d.position.set(x, heightAt(x, z) + s * 0.25, z)
    d.rotation.set(pr() * 6, pr() * 6, pr() * 6)
    d.scale.set(s * (1 + pr() * 0.6), s * 0.55, s * (0.8 + pr() * 0.5))
    c.setRGB(0.32 + pr() * 0.14, 0.2 + pr() * 0.08, 0.13 + pr() * 0.05)
    return true
  }, { cast: true })
  root.add(pebbles)
  const rocks = [[-7.5, 9, 0.7, 1], [11, 14, 0.5, 2], [5.5, -13, 0.28, 3], [-13, -6, 0.38, 4], [2, 26, 1.3, 5]]
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  rocks.forEach(([x, z, s, sd]) => {
    const m = new THREE.Mesh(rockGeometry(N, { seed: sd, detail: 3, rough: 0.5, flat: 0.62, stretch: [1.3, 1, 0.9], strata: 0.3, base: [0.26, 0.15, 0.1], hi: [0.72, 0.45, 0.28] }), rockMat)
    m.position.set(x, heightAt(x, z) + s * 0.1, z); m.scale.setScalar(s); m.rotation.y = sd * 1.7
    m.castShadow = m.receiveShadow = true; root.add(m)
    // wind scour: a little drift tail of sand behind the rock (downwind +X)
    const tail = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshStandardMaterial({ map: surf.map, normalMap: surf.normal, roughness: 0.85 }))
    tail.position.set(x + s * 1.6, heightAt(x + s * 1.6, z) - s * 0.15, z); tail.scale.set(s * 2.4, s * 0.38, s * 0.85); tail.receiveShadow = true
    tail.material.map = surf.map; root.add(tail)
  })
  // a dead branch half-buried near the edge of the play area
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 1.4, 6), new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.95 }))
  stick.position.set(-4.2, heightAt(-4.2, 2.5) + 0.05, 2.5); stick.rotation.set(1.45, 0.4, 0.1); stick.castShadow = true; root.add(stick)

  // ---- saltating sand in the low sun, plus a high faint dust veil
  const sand = driftPoints({ count: 3800, area: [60, 1.4, 70], center: [0, heightAt(0, 5) - 0.05, 5], wind: [3.4, 0, 0.5], hop: 0.5, size: 0.014, color: [1.0, 0.8, 0.52], opacity: 0.6, seed: 21, swirl: 0.15, key: 'ember-sand' })
  const dust = driftPoints({ count: 500, area: [70, 6, 70], center: [0, heightAt(0, 5) + 0.5, 5], wind: [2.2, 0.1, 0.3], size: 0.35, color: [1.0, 0.82, 0.58], opacity: 0.05, seed: 4, key: 'ember-dust' })
  root.add(sand, dust)

  const update = (t) => {
    wu.uTime.value = t
    sand.userData.u.uTime.value = t
    dust.userData.u.uTime.value = t
  }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0, 1.3, -6.5], look: [0.4, 0.9, 0], fov: 32 }, sun: { half: 14 }, info: { wind: '+X' } }
}
