// CALDERA — black volcanic plain with glowing lava cracks (emissive, pulsing), two lava channels, spatter
// cones with glowing craters, rising embers and ash. Chase strip: x in [-22,22], z from +40 to -75 (ride -Z).
// A lava river crosses at z~28 (behind the start) and another runs along x~-19 (left of the strip).
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, rockGeometry, lavaMaterial, mulberry32, smooth, clamp, lerp, TAU, tex } from './common.js'

const N = makeNoise(41)

export function build() {
  const root = new THREE.Group()
  const tile = 6
  // ---- river centre-lines (lava sits in a trench)
  const r1z = (x) => 29 + 3.2 * Math.sin(x * 0.07 + 0.4) + 1.2 * Math.sin(x * 0.23)
  const r2x = (z) => -19.5 + 2.4 * Math.sin(z * 0.05 + 1.0)
  const trench = (x, z) => {
    const d1 = (z - r1z(x)) * 0.97, d2 = (x - r2x(z)) * 0.98
    const g1 = Math.exp(-(d1 * d1) / 1.6), g2 = Math.exp(-(d2 * d2) / 1.4)
    const l1 = Math.exp(-((Math.abs(d1) - 2.2) ** 2) / 1.5), l2 = Math.exp(-((Math.abs(d2) - 2.1) ** 2) / 1.5)
    return -0.42 * Math.max(g1, g2) + 0.16 * Math.max(l1, l2)
  }
  const heightAt = (x, z) => {
    const ax = smooth(10, 40, Math.abs(x))
    const big = 0.55 * N.fbm(x * 0.045 + 8, z * 0.045, 3) * (0.35 + 0.65 * ax)
    const ridges = 0.16 * (N.ridged(x * 0.12 + 3, z * 0.12, 3) - 0.6) * (0.5 + 0.5 * ax)
    const slope = 0.012 * z + 0.9 * smooth(60, 300, Math.abs(x) + Math.max(0, z))
    const fine = 0.025 * N.fbm(x * 1.3, z * 1.3, 2)
    return big + ridges + slope + fine + trench(x, z)
  }

  // ---- crust texture + emissive crack map (same Voronoi drives height, albedo and emission)
  const SZ = 1024
  const emis = new Uint8Array(SZ * SZ * 4)
  const crackField = (u, v) => {
    const wx = 0.42 * N.fbm(u * 3, v * 3, 3, 3, 3), wy = 0.42 * N.fbm(u * 3 + 5.3, v * 3 + 1.7, 3, 3, 3)
    const wx2 = 0.2 * N.fbm(u * 8, v * 8, 2, 8, 8), wy2 = 0.2 * N.fbm(u * 8 + 2.2, v * 8 + 6.1, 2, 8, 8)
    const a = N.cell(u * 5 + wx + wx2, v * 5 + wy + wy2, 5, 5), b = N.cell(u * 14 + wy * 2 + 3, v * 14 + wx * 2 + 3, 14, 14)
    const mask = smooth(-0.05, 0.4, N.noise(u * 6 + 1, v * 6 + 4, 6, 6) + 0.5 * N.noise(u * 17, v * 17, 17, 17))
    const w1 = 0.022 + 0.085 * mask * (0.6 + 0.4 * N.noise(u * 21, v * 21, 21, 21)), w2 = 0.03 + 0.03 * N.noise(u * 23, v * 23, 23, 23)
    const c1 = 1 - smooth(0, w1, a[1] - a[0]), c2 = (1 - smooth(0, w2, b[1] - b[0])) * 0.55 * smooth(-0.1, 0.5, mask + 0.25)
    return Math.max(c1 * (0.25 + 0.75 * mask), c2) 
  }
  const surf = bakeSurface({
    size: SZ, tile, normalGain: 1.6,
    height: (u, v) => {
      const warp = N.noise(u * 6, v * 6, 6, 6) * 0.6
      const ropes = 0.5 + 0.5 * Math.sin((N.fbm(u * 9, v * 9, 3, 9, 9) * 5 + u * 40 + v * 24 + warp * 6))
      const wrinkles = N.ridged(u * 20, v * 20, 3, 20, 20)
      const crack = crackField(u, v)
      const plate = N.cell(u * 5, v * 5, 5, 5)
      const dome = smooth(0, 0.5, plate[0]) * 0.012
      return 0.006 * ropes * (0.4 + wrinkles) + 0.008 * N.fbm(u * 40, v * 40, 3, 40, 40) - 0.028 * crack + dome * 0.5 + 0.0015 * N.noise(u * 220, v * 220, 220, 220)
    },
    color: (u, v, h, cav, slope, o) => {
      const i = Math.min(SZ - 1, Math.floor(u * SZ)), j = Math.min(SZ - 1, Math.floor(v * SZ))
      const crack = crackField(u, v)
      const k = (j * SZ + i) * 4
      // emission: white-yellow core -> orange -> red rim, only inside the crack
      const core = Math.pow(crack, 3.2), mid = Math.pow(crack, 1.5)
      emis[k] = Math.min(255, 255 * (mid * 0.95 + core * 0.3)); emis[k + 1] = 255 * (core * 0.75 + mid * 0.16); emis[k + 2] = 255 * core * 0.28; emis[k + 3] = 255
      const sp = N.noise(u * 210, v * 210, 210, 210), g = N.noise(u * 70, v * 70, 70, 70)
      const wea = 0.5 + 0.5 * N.fbm(u * 4 + 2, v * 4, 4, 4, 4)
      let b = 0.016 + 0.016 * wea + 0.011 * sp + 0.008 * g + 1.5 * cav
      b *= 1 - 0.8 * crack
      o[0] = b * 0.95; o[1] = b * 1.0; o[2] = b * 1.3
      const ox = smooth(0.62, 0.9, N.noise(u * 11 + 9, v * 11, 11, 11))
      o[0] += 0.04 * ox * wea; o[1] += 0.012 * ox * wea; o[2] += 0.006 * ox
      o[3] = 0.9 - 0.12 * Math.max(0, sp - 0.5)
    },
  })
  const emissiveMap = tex(emis, SZ, SZ, true)
  const mat = groundMaterial(surf, {
    key: 'caldera', normalScale: 1.2, mix: 0.55, sc2: 0.211, edge: [0, 0, 20, 220], edgeAdd: 330, envMapIntensity: 0.25, spec: 0.22,
    fragment: (fs) => fs
      .replace('#include <common>', `#include <common>
float hs(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <emissivemap_fragment>', `
 #ifdef USE_EMISSIVEMAP
  vec2 euv = vEmissiveMapUv;
  vec2 euv2 = mat2(0.82, -0.57, 0.57, 0.82) * euv * 0.37 + vec2(0.21, 0.63);
  vec3 e1 = texture2D(emissiveMap, euv).rgb, e2 = texture2D(emissiveMap, euv2).rgb;
  float zone1 = smoothstep(0.28, 0.62, vn(vWp.xz * 0.035 + 4.0)), zone2 = smoothstep(0.35, 0.7, vn(vWp.xz * 0.05 - 9.0));
  float fdist = 0.0;
  #ifdef USE_FOG
   fdist = exp(-pow(vFogDepth / 42.0, 2.0));
  #endif
  float pulse = 0.72 + 0.28 * sin(uTime * 1.1 + vWp.x * 0.37 - vWp.z * 0.29) + 0.16 * sin(uTime * 2.9 + e1.r * 8.0 + vWp.z * 0.9) + 0.07 * sin(uTime * 7.3 + vWp.x * 2.1);
  totalEmissiveRadiance *= (e1 * zone1 + e2 * 0.8 * zone2) * 2.6 * max(pulse, 0.25) * fdist;
 #endif`),
  })
  mat.emissive.set(0xffffff); mat.emissiveMap = emissiveMap; mat.emissiveIntensity = 1
  const terrain = makeTerrain({
    hx: 300, hz: 300, nx: 300, nz: 300, ax: 0.07, az: 0.07, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const m = N.fbm(x * 0.06 + 3, z * 0.06, 3), a = N.noise(x * 0.5, z * 0.5)
      const ash = smooth(0.2, 0.7, N.fbm(x * 0.03 - 7, z * 0.03 + 2, 3))
      const k = 1 + 0.35 * m + 0.1 * a + 0.5 * ash
      c[0] = k * (1 + 0.1 * ash); c[1] = k; c[2] = k * (1 + 0.1 * ash)
    },
  })
  root.add(terrain)

  // ---- lava channels (ribbons in the trenches)
  const lavaMat = lavaMaterial({ key: 'caldera-river', speed: 0.18, scale: 0.55, bright: 2.6, crust: 0.52 })
  const ribbon = (centerFn, along, a0, a1, step, halfW, lift) => {
    const pts = [], uv = [], idx = []
    const n = Math.ceil((a1 - a0) / step)
    let len = 0, prev = null
    for (let i = 0; i <= n; i++) {
      const s = a0 + i * step
      const [x, z, tx, tz] = centerFn(s)
      if (prev) len += Math.hypot(x - prev[0], z - prev[1]); prev = [x, z]
      const nx = -tz, nz = tx
      const wv = halfW * (0.8 + 0.4 * N.noise(s * 0.11, 3))
      for (const sg of [-1, 1]) { const px = x + nx * wv * sg, pz = z + nz * wv * sg; pts.push(px, heightAt(x, z) + lift + 0.0, pz); uv.push(len, sg < 0 ? 0 : 1) }
      if (i < n) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    const m = new THREE.Mesh(g, lavaMat); m.frustumCulled = false; return m
  }
  const r1 = ribbon((x) => { const d = 0.01, z0 = r1z(x), z1 = r1z(x + d); const l = Math.hypot(d, z1 - z0); return [x, z0, d / l, (z1 - z0) / l] }, 'x', -260, 260, 1.2, 1.35, 0.27)
  const r2 = ribbon((z) => { const d = 0.01, x0 = r2x(z), x1 = r2x(z + d); const l = Math.hypot(x1 - x0, d); return [x0, z, (x1 - x0) / l, d / l] }, 'z', -260, 260, 1.2, 1.2, 0.27)
  root.add(r1, r2)
  // the ribbons ride on the trench floor: lower the geometry to the actual trench bottom
  ;[r1, r2].forEach((m) => { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)) + 0.12) })

  // ---- spatter cones with glowing craters
  const cones = [[8.5, 12, 1.5, 1.7], [-11, -22, 1.0, 1.2], [14, -48, 1.9, 2.2], [-8, 52, 1.3, 1.5], [26, 8, 1.2, 1.4], [-30, -60, 1.6, 1.9]]
  const coneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.25 })
  const craterMat = lavaMaterial({ key: 'caldera-crater', speed: 0.1, scale: 1.2, bright: 3.4, crust: 0.4 })
  const lights = []
  cones.forEach(([x, z, r, h], idx) => {
    const prof = []
    for (let i = 0; i <= 14; i++) { const t = i / 14; prof.push(new THREE.Vector2(r * (0.28 + 0.72 * Math.pow(1 - t, 1.9)) * (1 + 0.08 * Math.sin(t * 9)), h * t)) }
    prof.push(new THREE.Vector2(r * 0.22, h * 0.93))
    const g = new THREE.LatheGeometry(prof, 36)
    const p = g.attributes.position, col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i)
      const n = N.fbm(px * 2.2 + idx * 5, pz * 2.2 + py * 2.4, 4)
      const k = 1 + 0.28 * n
      p.setXYZ(i, px * k, py, pz * k)
      const hot = smooth(0.75, 1, py / h) * (0.4 + 0.6 * smooth(0.0, 0.6, N.noise(px * 4, pz * 4 + idx)))
      const b = 0.02 + 0.025 * (0.5 + 0.5 * n)
      col[i * 3] = b + 0.25 * hot; col[i * 3 + 1] = b * 0.95 + 0.04 * hot; col[i * 3 + 2] = b * 1.15
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals()
    const cone = new THREE.Mesh(g, coneMat); cone.position.set(x, heightAt(x, z) - 0.08, z); cone.castShadow = cone.receiveShadow = true; root.add(cone)
    const cr = new THREE.Mesh(new THREE.CircleGeometry(r * 0.26, 20), craterMat); cr.rotation.x = -Math.PI / 2; cr.position.set(x, heightAt(x, z) - 0.08 + h * 0.935, z)
    const uvs = cr.geometry.attributes.uv; for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * 2, uvs.getY(i)); root.add(cr)
    const L = new THREE.PointLight(0xff5a14, 60, 26, 2); L.position.set(x, heightAt(x, z) + h + 0.6, z); root.add(L); lights.push([L, idx])
  })
  // lights along the rivers (cheap fill so the plate edges glow)
  ;[[-4, r1z(-4) - 1.5], [30, r1z(30) - 1.5]].forEach(([x, z], i) => { const L = new THREE.PointLight(0xff4a10, 70, 34, 2); L.position.set(x, heightAt(x, z) + 1.2, z); root.add(L); lights.push([L, 10 + i]) })
  const L2 = new THREE.PointLight(0xff4a10, 55, 30, 2); L2.position.set(r2x(-15) + 1.5, heightAt(r2x(-15), -15) + 1.2, -15); root.add(L2); lights.push([L2, 12])

  // ---- scattered loose basalt blocks
  const rocks = []
  const rr = mulberry32(6)
  const blockGeo = rockGeometry(N, { seed: 2, detail: 2, rough: 0.55, flat: 0.7, stretch: [1.2, 1, 0.9], base: [0.02, 0.02, 0.026], hi: [0.09, 0.085, 0.1] })
  const blockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.3 })
  const blocks = scatter(blockGeo, blockMat, 130, (i, d) => {
    let x, z
    do { x = (rr() - 0.5) * 70; z = -70 + rr() * 110 } while (Math.hypot(x - 0, z) < 2 && false)
    const s = 0.05 + Math.pow(rr(), 3) * 0.55
    d.position.set(x, heightAt(x, z) + s * 0.1, z); d.rotation.y = rr() * TAU; d.scale.set(s * (0.8 + rr()), s * 0.7, s * (0.8 + rr()))
  }, { cast: true })
  root.add(blocks)

  // ---- embers and ash
  const embers = driftPoints({ count: 1800, area: [70, 16, 90], center: [0, heightAt(0, -10) + 0.2, -10], wind: [-0.4, 0, 0.7], rise: 1.6, size: 0.03, color: [1.0, 0.45, 0.12], opacity: 1.0, additive: true, seed: 12, flicker: 0.7, swirl: 0.6, key: 'caldera-ember' })
  const ash = driftPoints({ count: 900, area: [70, 12, 90], center: [0, heightAt(0, -10) + 0.4, -10], wind: [0.6, 0, -0.4], fall: 0.25, size: 0.05, color: [0.55, 0.52, 0.55], opacity: 0.35, seed: 13, swirl: 0.8, key: 'caldera-ash' })
  root.add(embers, ash)

  const update = (t) => {
    mat.userData.u.uTime.value = t
    lavaMat.userData.u.uTime.value = t
    craterMat.userData.u.uTime.value = t
    embers.userData.u.uTime.value = t; ash.userData.u.uTime.value = t
    for (const [L, i] of lights) L.intensity = (L.userData.base ??= L.intensity) * (0.82 + 0.18 * Math.sin(t * 2.3 + i * 1.7) + 0.08 * Math.sin(t * 7.1 + i * 3.1))
  }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [2, 1.2, -8], look: [0, 1.2, 12], fov: 34 }, sun: { half: 16 }, info: { strip: 'x -22..22, z +40..-75', rivers: 'z~29 (x-run), x~-19.5 (z-run)' } }
}
