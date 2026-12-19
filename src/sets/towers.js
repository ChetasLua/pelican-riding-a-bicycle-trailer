// TOWERS — wheat field under a storm. ~2700 instanced clumps of 24 stalks with ears (about 130 stalks/m2 over
// the field strip), swaying in travelling gusts (vertex shader), straw-coloured stubble ground so the gaps never
// read as bare soil, and a bare tractor track with two wheel ruts and puddles to ride along (-Z).
// Field strip: x in [-15,15], z in [-14,40]. The track weaves: x = 1.6 sin(0.03 z).
import * as THREE from 'three'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, driftPoints, blobGeometry, rockGeometry, mulberry32, smooth, clamp, lerp, TAU } from './common.js'

const N = makeNoise(121)
const trackX = (z) => 1.6 * Math.sin(z * 0.03) + 0.5 * Math.sin(z * 0.11 + 1)
const TW = 1.7 // half width of the bare track corridor

export function build() {
  const root = new THREE.Group()
  const tile = 3
  const heightAt = (x, z) => {
    const d = x - trackX(z), ad = Math.abs(d)
    const sw = 0.38 * N.fbm(x * 0.03 + 6, z * 0.03, 3) + 0.05 * N.noise(x * 0.4, z * 0.4)
    const rut = -0.09 * Math.exp(-(((ad - 0.9) / 0.24) ** 2)) + 0.025 * Math.exp(-((d / 0.4) ** 2))
    return sw + rut * (1 - smooth(1.4, 2.2, ad))
  }
  const soil = bakeSurface({
    size: 1024, tile, normalGain: 1.4,
    height: (u, v) => {
      const clod = Math.pow(Math.max(0, 1 - N.cell(u * 14, v * 14, 14, 14)[0] * 1.3), 1.3) * 0.02
      let straw = 0
      for (let k = 0; k < 3; k++) { const a = k * 1.1 + 0.4, x = (u * Math.cos(a) - v * Math.sin(a)) * 90, y = (u * Math.sin(a) + v * Math.cos(a)) * 5; straw += Math.max(0, N.noise(x * 0.2 + k * 7, y * 4 + k) - 0.45) * 0.008 }
      return clod + straw + 0.004 * N.fbm(u * 40, v * 40, 3, 40, 40) + 0.002 * N.noise(u * 200, v * 200, 200, 200)
    },
    color: (u, v, h, cav, slope, o) => {
      const n = N.fbm(u * 5, v * 5, 4, 5, 5), fine = N.noise(u * 230, v * 230, 230, 230)
      let k = 0.3 + 0.07 * n + 0.04 * fine + 3 * cav
      let r = k * 1.1, g = k * 0.82, b = k * 0.55
      const strawM = smooth(0.4, 0.8, N.fbm(u * 8 + 3, v * 8, 3, 8, 8) + 0.6 * h * 20)
      r = lerp(r, 0.62, strawM * 0.45); g = lerp(g, 0.46, strawM * 0.45); b = lerp(b, 0.2, strawM * 0.45)
      o[0] = r; o[1] = g; o[2] = b; o[3] = 0.9
    },
  })
  const mat = groundMaterial(soil, { key: 'towers-soil', normalScale: 1.2, envMapIntensity: 0.8, spec: 0.35, edge: [0, 10, 25, 200], edgeAdd: 400 })
  const terrain = makeTerrain({
    cx: 0, cz: 20, hx: 280, hz: 280, nx: 220, nz: 220, ax: 0.07, az: 0.07, height: heightAt, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      const d = Math.abs(x - trackX(z)), inField = smooth(1.4, 2.2, d)
      const m = 0.9 + 0.3 * N.fbm(x * 0.06, z * 0.06, 3)
      // field floor: dry straw gold under the crop (so gaps read as crop, not soil); track: bare dark soil
      const f = inField
      c[0] = m * lerp(0.75, 1.5, f); c[1] = m * lerp(0.7, 1.5, f); c[2] = m * lerp(0.7, 0.9, f)
    },
  })
  root.add(terrain)

  // ---- wheat clump geometry
  const STALKS = 20
  const rng = mulberry32(3)
  const pos = [], col = [], nor = [], idx = []
  for (let s = 0; s < STALKS; s++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * 0.33, ox = Math.cos(a) * r, oz = Math.sin(a) * r
    const dir = rng() * TAU, h = 0.78 + rng() * 0.32, lean = (rng() - 0.3) * 0.16 * h
    const cdx = Math.cos(dir), cdz = Math.sin(dir), sx = -Math.sin(dir), sz = Math.cos(dir)
    const tint = 0.85 + rng() * 0.3
    const rows = [[0, 0.0, 0.007, [0.09, 0.07, 0.02]], [0.5, 0.35, 0.006, [0.3, 0.21, 0.04]], [0.86, 0.9, 0.0045, [0.5, 0.33, 0.06]], [0.9, 0.97, 0.016, [0.7, 0.42, 0.07]], [1.03, 1.3, 0.0, [0.82, 0.5, 0.1]]]
    const v0 = pos.length / 3
    rows.forEach(([t, bendK, w, c], ri) => {
      const bend = lean * bendK * bendK
      const px = ox + cdx * bend, pz = oz + cdz * bend, py = h * t
      if (w > 0) { pos.push(px + sx * w, py, pz + sz * w, px - sx * w, py, pz - sz * w); for (let q = 0; q < 2; q++) { col.push(c[0] * tint, c[1] * tint, c[2] * tint); nor.push(0.2 * cdx, 1, 0.2 * cdz) } }
      else { pos.push(px, py, pz); col.push(c[0] * tint, c[1] * tint, c[2] * tint); nor.push(0.2 * cdx, 1, 0.2 * cdz) }
    })
    // quads between rows 0-1,1-2,2-3 (ear) and a triangle to the tip
    for (let ri = 0; ri < 3; ri++) { const k = v0 + ri * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
    const k = v0 + 6; idx.push(k, k + 1, k + 2)
  }
  const wheatGeo = new THREE.BufferGeometry()
  wheatGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wheatGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); wheatGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); wheatGeo.setIndex(idx)
  const wheatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 1.2, color: 0xffe0b0 })
  const wu = { uTime: { value: 0 }, uFade: { value: new THREE.Vector4(0, 10, 18, 60) } }
  wheatMat.customProgramCacheKey = () => 'towers-wheat'
  wheatMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wu)
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n #ifdef USE_COLOR\n  totalEmissiveRadiance += vColor.rgb * 0.85;\n #endif')
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec4 uFade; varying float vFadeOut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
 {
  vec3 ip = instanceMatrix[3].xyz;
  float hh = clamp(position.y / 1.1, 0.0, 1.3);
  // travelling gust fronts + local flutter
  float g1 = 0.5 + 0.5 * sin(dot(ip.xz, vec2(0.11, 0.07)) * 1.0 - uTime * 1.25);
  float g2 = 0.5 + 0.5 * sin(dot(ip.xz, vec2(-0.05, 0.16)) - uTime * 0.8 + 1.7);
  float fl = sin(uTime * 3.1 + ip.x * 1.9 + ip.z * 1.3) * 0.5 + sin(uTime * 5.3 + ip.z * 2.7) * 0.25;
  float bend = (0.11 + 0.28 * g1 * g2 + 0.04 * fl) * hh * hh;
  transformed.x += bend * 0.92; transformed.z += bend * 0.38 + 0.03 * fl * hh;
  transformed.y -= bend * bend * 0.25;
 }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
 #ifdef USE_FOG
  { vec3 wp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; float ed = length(wp.xz - uFade.xy); float k = clamp((ed - uFade.z) / (uFade.w - uFade.z), 0.0, 1.0); vFogDepth += 500.0 * k * k * (3.0 - 2.0 * k); }
 #endif`)
  }
  const nWheat = 2100
  const cells = []
  // stratified placement over the strip, skipping the track corridor
  const pr = mulberry32(19)
  for (let gz = -14; gz < 40; gz += 0.62) for (let gx = -15; gx < 15; gx += 0.62) {
    const x = gx + pr() * 0.62, z = gz + pr() * 0.62
    if (Math.abs(x - trackX(z)) < TW - 0.15 + 0.3 * pr()) continue
    cells.push([x, z])
  }
  // thin to budget keeping those nearest the camera lane
  cells.sort((a, b) => (Math.hypot(a[0] * 0.9, a[1] - 4) - Math.hypot(b[0] * 0.9, b[1] - 4)))
  const use = cells.slice(0, nWheat)
  const wheat = scatter(wheatGeo, wheatMat, use.length, (i, d) => {
    const [x, z] = use[i], s = 0.88 + pr() * 0.3
    d.position.set(x, heightAt(x, z) - 0.02, z); d.rotation.y = pr() * TAU; d.scale.set(s, s * (0.9 + pr() * 0.25), s)
  }, { cast: true })
  wu.uFade.value.set(0, 10, 12, 34)
  root.add(wheat)

  // ---- puddles in the ruts reflecting the storm sky
  const pMat = new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.04, envMapIntensity: 1.6, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false })
  pMat.customProgramCacheKey = () => 'towers-puddle'
  ;[-6, 4, 11, 23, -12, 31].forEach((z, i) => {
    const side = i % 2 ? 1 : -1, x = trackX(z) + side * 0.9
    const g = blobGeometry(0.28 + 0.1 * (i % 3), 0.9 + 0.5 * (i % 2), N, i + 1, 24, 0.25); const p = g.attributes.position
    for (let k = 0; k < p.count; k++) p.setY(k, heightAt(x + p.getX(k), z + p.getZ(k)) + 0.004)
    g.computeVertexNormals(); const m = new THREE.Mesh(g, pMat); m.position.set(x, 0, z); m.renderOrder = 2; root.add(m)
  })
  // clods and stones along the track
  const cg = rockGeometry(N, { seed: 3, detail: 1, rough: 0.5, flat: 0.7, base: [0.08, 0.05, 0.03], hi: [0.24, 0.16, 0.1] })
  const cm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  root.add(scatter(cg, cm, 220, (i, d) => { const z = -14 + pr() * 54, x = trackX(z) + (pr() - 0.5) * 3.2, s = 0.02 + Math.pow(pr(), 3) * 0.12; d.position.set(x, heightAt(x, z) + s * 0.3, z); d.rotation.y = pr() * 6; d.scale.set(s * 1.3, s * 0.8, s) }, { cast: true }))
  // pollen/dust and chaff blown by the gusts
  const chaff = driftPoints({ count: 1400, area: [40, 4, 60], center: [0, 0.3, 14], wind: [4.5, 0.2, 1.7], size: 0.014, color: [1.0, 0.8, 0.4], opacity: 0.7, seed: 71, swirl: 0.5, hop: 0.4, key: 'towers-chaff' })
  root.add(chaff)
  const update = (t) => { wu.uTime.value = t; chaff.userData.u.uTime.value = t }
  return { root, heightAt, update, riding: [0, 0, -1], camHint: { pos: [0.3, 1.25, -9], look: [0.8, 1.0, 14], fov: 34 }, sun: { half: 18 }, info: { track: 'x = 1.6sin(.03z)+.5sin(.11z+1), half width 1.7', wheat: 'x -15..15, z -14..40' } }
}
