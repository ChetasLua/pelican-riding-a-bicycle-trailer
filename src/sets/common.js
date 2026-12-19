// Shared toolkit for the sets: noise, runtime texture baking, stretched-grid terrain, ground material with
// anti-tiling + edge fog, instanced scatter, wind foliage, deterministic particle drift, disposal.
// Everything is a pure function of position/time (no Math.random, no wall clock).
import * as THREE from 'three'
import { mulberry32 } from '../phys/prng.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

export { mulberry32 }
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
export const lerp = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
export const TAU = Math.PI * 2

// ---------------------------------------------------------------- noise
export function makeNoise(seed = 1) {
  const rng = mulberry32(seed * 7919 + 13)
  const perm = new Uint8Array(512)
  const p = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]
  const gx = new Float32Array(256), gy = new Float32Array(256)
  for (let i = 0; i < 256; i++) { const a = rng() * TAU; gx[i] = Math.cos(a); gy[i] = Math.sin(a) }
  // gradient noise in about [-1,1]; px,py = lattice period (0 = not periodic) so textures tile
  function noise(x, y, px = 0, py = 0) {
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = x - x0, fy = y - y0
    let X0 = x0, Y0 = y0, X1 = x0 + 1, Y1 = y0 + 1
    if (px) { X0 = ((X0 % px) + px) % px; X1 = ((X1 % px) + px) % px }
    if (py) { Y0 = ((Y0 % py) + py) % py; Y1 = ((Y1 % py) + py) % py }
    X0 &= 255; X1 &= 255; Y0 &= 255; Y1 &= 255
    const i00 = perm[perm[X0] + Y0], i10 = perm[perm[X1] + Y0], i01 = perm[perm[X0] + Y1], i11 = perm[perm[X1] + Y1]
    const n00 = gx[i00] * fx + gy[i00] * fy
    const n10 = gx[i10] * (fx - 1) + gy[i10] * fy
    const n01 = gx[i01] * fx + gy[i01] * (fy - 1)
    const n11 = gx[i11] * (fx - 1) + gy[i11] * (fy - 1)
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    return (n00 + u * (n10 - n00) + v * (n01 - n00 + u * (n00 - n10 - n01 + n11))) * 1.4
  }
  function fbm(x, y, oct = 5, px = 0, py = 0, gain = 0.5) {
    let a = 1, s = 0, n = 0, f = 1
    for (let o = 0; o < oct; o++) { s += a * noise(x * f, y * f, px * f, py * f); n += a; a *= gain; f *= 2 }
    return s / n
  }
  function ridged(x, y, oct = 5, px = 0, py = 0) {
    let a = 1, s = 0, n = 0, f = 1
    for (let o = 0; o < oct; o++) { s += a * (1 - Math.abs(noise(x * f, y * f, px * f, py * f))); n += a; a *= 0.5; f *= 2 }
    return s / n
  }
  // cellular: returns [d1, d2, id] (feature distances in lattice units). period optional.
  function cell(x, y, px = 0, py = 0) {
    const xi = Math.floor(x), yi = Math.floor(y)
    let d1 = 9, d2 = 9, id = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      let cx = xi + i, cy = yi + j
      let wx = cx, wy = cy
      if (px) wx = ((wx % px) + px) % px
      if (py) wy = ((wy % py) + py) % py
      const h = perm[perm[wx & 255] + (wy & 255)]
      const ox = cx + 0.15 + 0.7 * (gx[h] * 0.5 + 0.5), oy = cy + 0.15 + 0.7 * (gy[h] * 0.5 + 0.5)
      const dx = ox - x, dy = oy - y
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < d1) { d2 = d1; d1 = d; id = h } else if (d < d2) d2 = d
    }
    return [d1, d2, id]
  }
  return { noise, fbm, ridged, cell, perm }
}

// ---------------------------------------------------------------- texture baking
export function tex(data, w, h, srgb = false, repeat = true) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType)
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

// Bake a tileable surface from one height function. size px per side, tile = metres per tile.
//   height(u,v) -> metres (u,v in [0,1), must itself be periodic)
//   color(u,v,h,cav,slope,out) writes sRGB 0..1 into out[0..2] and optionally out[3]=roughness (default .9)
// returns { map, normal, rough, mean:[r,g,b] linear, heights }
export function bakeSurface({ size = 1024, tile = 3, height, color, normalGain = 1, cavityR = 3 }) {
  const H = new Float32Array(size * size)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) H[j * size + i] = height((i + 0.5) / size, (j + 0.5) / size)
  const cs = tile / size // metres per pixel
  const alb = new Uint8Array(size * size * 4), nor = new Uint8Array(size * size * 4), rgh = new Uint8Array(size * size * 4)
  const out = [0, 0, 0, 0.9]
  const W = (i) => ((i % size) + size) % size
  let mr = 0, mg = 0, mb = 0
  const toLin = (c) => Math.pow(c, 2.2)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const h = H[j * size + i]
    const hx0 = H[j * size + W(i - 1)], hx1 = H[j * size + W(i + 1)], hy0 = H[W(j - 1) * size + i], hy1 = H[W(j + 1) * size + i]
    let dx = ((hx1 - hx0) / (2 * cs)) * normalGain, dy = ((hy1 - hy0) / (2 * cs)) * normalGain
    const il = 1 / Math.sqrt(dx * dx + dy * dy + 1)
    const k = (j * size + i) * 4
    nor[k] = (-dx * il * 0.5 + 0.5) * 255; nor[k + 1] = (dy * il * 0.5 + 0.5) * 255; nor[k + 2] = (il * 0.5 + 0.5) * 255; nor[k + 3] = 255
    const r = cavityR
    const avg = (H[j * size + W(i - r)] + H[j * size + W(i + r)] + H[W(j - r) * size + i] + H[W(j + r) * size + i]) * 0.25
    const cav = h - avg
    out[3] = 0.9
    color((i + 0.5) / size, (j + 0.5) / size, h, cav, Math.sqrt(dx * dx + dy * dy), out)
    alb[k] = clamp(out[0], 0, 1) * 255; alb[k + 1] = clamp(out[1], 0, 1) * 255; alb[k + 2] = clamp(out[2], 0, 1) * 255; alb[k + 3] = 255
    rgh[k] = 255; rgh[k + 1] = clamp(out[3], 0, 1) * 255; rgh[k + 2] = 255; rgh[k + 3] = 255
    mr += toLin(clamp(out[0], 0, 1)); mg += toLin(clamp(out[1], 0, 1)); mb += toLin(clamp(out[2], 0, 1))
  }
  const n = size * size
  return { map: tex(alb, size, size, true), normal: tex(nor, size, size), rough: tex(rgh, size, size), mean: [mr / n, mg / n, mb / n], tile }
}

// ---------------------------------------------------------------- ground material
// uv attribute = world metres / tile. Albedo is sampled twice (second sample rotated, at another scale) and
// multiplied against its own mean, normals add, so the tile never reads as a repeat. Optional edge fog boost
// pushes far geometry into the backdrop colour. Optional emissive map pulse (lava).
let keyN = 0
export function groundMaterial(surf, o = {}) {
  const M = o.spec != null ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial
  const m = new M({
    map: surf.map, normalMap: surf.normal, roughnessMap: surf.rough, vertexColors: true,
    roughness: 1, metalness: o.metalness ?? 0, color: o.color ?? 0xffffff, envMapIntensity: o.envMapIntensity ?? 1,
  })
  if (o.spec != null) m.specularIntensity = o.spec
  m.normalScale.set(o.normalScale ?? 1, o.normalScale ?? 1)
  const u = {
    uMean: { value: new THREE.Vector3(...surf.mean) },
    uSc2: { value: o.sc2 ?? 0.173 },
    uMix: { value: o.mix ?? 0.75 },
    uEdge: { value: new THREE.Vector4(o.edge?.[0] ?? 0, o.edge?.[1] ?? 0, o.edge?.[2] ?? 1e9, o.edge?.[3] ?? 1e9) }, // cx, cz, r0, r1
    uEdgeAdd: { value: o.edgeAdd ?? 0 },
    uTime: { value: 0 },
    uTile: { value: o.tile ?? surf.tile ?? 3 },
  }
  m.userData.u = u
  const key = 'ground:' + (o.key || (++keyN)) // key only affects program caching, not output
  m.customProgramCacheKey = () => key
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform vec4 uEdge; uniform float uEdgeAdd;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
 vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
 #ifdef USE_FOG
  { float ed = length(vWp.xz - uEdge.xy); float k = clamp((ed - uEdge.z) / max(uEdge.w - uEdge.z, 1.0), 0.0, 1.0); vFogDepth += uEdgeAdd * k * k * (3.0 - 2.0 * k); }
 #endif`)
    let fs = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform vec3 uMean; uniform float uSc2, uMix, uTime, uTile;')
      .replace('#include <map_fragment>', o.tri ? `
 float nMul = 1.0;
 #ifdef USE_MAP
  vec3 nW = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
  vec3 wt = pow(abs(nW), vec3(5.0)); wt /= (wt.x + wt.y + wt.z);
  nMul = clamp(wt.y * 1.6, 0.0, 1.0);
  vec2 uY = vMapUv, uX = vec2(vWp.z, vWp.y) / uTile, uZ = vec2(vWp.x, vWp.y) / uTile;
  mat2 R = mat2(0.82, -0.57, 0.57, 0.82);
  vec3 sA = texture2D(map, uY).rgb * wt.y + texture2D(map, uX).rgb * wt.x + texture2D(map, uZ).rgb * wt.z;
  vec3 sB = texture2D(map, R * uY * uSc2 + vec2(0.37, 0.71)).rgb * wt.y + texture2D(map, R * uX * uSc2 + vec2(0.1, 0.4)).rgb * wt.x + texture2D(map, R * uZ * uSc2 + vec2(0.7, 0.2)).rgb * wt.z;
  diffuseColor.rgb *= sA * mix(vec3(1.0), clamp(sB / max(uMean, vec3(0.002)), 0.35, 2.2), uMix);
 #endif` : `
 float nMul = 1.0;
 #ifdef USE_MAP
  vec2 uvB = mat2(0.82, -0.57, 0.57, 0.82) * vMapUv * uSc2 + vec2(0.37, 0.71);
  vec3 sA = texture2D(map, vMapUv).rgb, sB = texture2D(map, uvB).rgb;
  diffuseColor.rgb *= sA * mix(vec3(1.0), clamp(sB / max(uMean, vec3(0.002)), 0.35, 2.2), uMix);
 #endif`)
    const nm = o.single ? THREE.ShaderChunk.normal_fragment_maps : THREE.ShaderChunk.normal_fragment_maps.replace(
      'texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0',
      '(texture2D( normalMap, vNormalMapUv ).xyz + vec3(texture2D( normalMap, mat2(0.82, -0.57, 0.57, 0.82) * vNormalMapUv * uSc2 * 1.7 + vec2(0.11, 0.53)).xy - 0.5, 0.0)) * 2.0 - 1.0')
    fs = fs.replace('#include <normal_fragment_maps>', nm.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * nMul;'))
    if (o.fragment) fs = o.fragment(fs)
    sh.fragmentShader = fs
    if (o.vertex) sh.vertexShader = o.vertex(sh.vertexShader)
    if (o.extraUniforms) Object.assign(sh.uniforms, o.extraUniforms)
  }
  return m
}

// ---------------------------------------------------------------- terrain on a stretched grid
// Dense near (cx,cz), coarse far; one grid so no seams. height(x,z) must be smooth at the local cell size.
export function makeTerrain({ cx = 0, cz = 0, hx = 200, hz = 200, nx = 200, nz = 200, ax = 0.12, az = 0.12, height, tile = 3, color, material, flat = false }) {
  const stretch = (s, h, a) => h * (a * s + (1 - a) * s * s * s)
  const vx = nx + 1, vz = nz + 1
  const pos = new Float32Array(vx * vz * 3), nrm = new Float32Array(vx * vz * 3), uv = new Float32Array(vx * vz * 2), col = new Float32Array(vx * vz * 3)
  const xs = new Float32Array(vx), zs = new Float32Array(vz)
  for (let i = 0; i < vx; i++) xs[i] = cx + stretch((i / nx) * 2 - 1, hx, ax)
  for (let j = 0; j < vz; j++) zs[j] = cz + stretch((j / nz) * 2 - 1, hz, az)
  const c = [1, 1, 1]
  for (let j = 0; j < vz; j++) for (let i = 0; i < vx; i++) {
    const x = xs[i], z = zs[j], k = j * vx + i
    const y = height(x, z)
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z
    const e = 0.06 + 0.002 * Math.hypot(x - cx, z - cz)
    const dx = (height(x + e, z) - height(x - e, z)) / (2 * e), dz = (height(x, z + e) - height(x, z - e)) / (2 * e)
    const il = 1 / Math.sqrt(dx * dx + dz * dz + 1)
    nrm[k * 3] = -dx * il; nrm[k * 3 + 1] = il; nrm[k * 3 + 2] = -dz * il
    uv[k * 2] = x / tile; uv[k * 2 + 1] = z / tile
    c[0] = c[1] = c[2] = 1
    if (color) color(x, z, y, dx, dz, c)
    col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2]
  }
  const idx = new Uint32Array(nx * nz * 6)
  let q = 0
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * vx + i, b = a + 1, d = a + vx, e = d + 1
    idx[q++] = a; idx[q++] = d; idx[q++] = b; idx[q++] = b; idx[q++] = d; idx[q++] = e
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  g.computeBoundingSphere()
  const mesh = new THREE.Mesh(g, material)
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.name = 'terrain'
  return mesh
}

// ---------------------------------------------------------------- scatter
export function scatter(geo, mat, count, place, { cast = false, receive = true } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, count)
  const d = new THREE.Object3D()
  const c = new THREE.Color()
  let colored = false
  for (let i = 0; i < count; i++) {
    d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.quaternion.identity()
    const col = place(i, d, c)
    d.updateMatrix()
    im.setMatrixAt(i, d.matrix)
    if (col) { im.setColorAt(i, col === true ? c : col); colored = true }
  }
  im.instanceMatrix.needsUpdate = true
  if (colored) im.instanceColor.needsUpdate = true
  im.castShadow = cast; im.receiveShadow = receive
  im.frustumCulled = false
  return im
}

// A clump of curved blades (grass tuft / dry reed). Vertex colours: dark base to light tip. Normals lean up.
export function bladeClump({ blades = 24, h = 0.4, hVar = 0.35, w = 0.012, spread = 0.07, lean = 0.45, segs = 3, seed = 1, base = [0.2, 0.15, 0.08], tip = [0.8, 0.68, 0.4] }) {
  const rng = mulberry32(seed)
  const pos = [], nor = [], col = [], idx = []
  for (let b = 0; b < blades; b++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * spread
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r
    const dirA = a + (rng() - 0.5) * 1.2
    const bh = h * (1 - hVar + rng() * hVar * 1.4)
    const bw = w * (0.7 + rng() * 0.7)
    const lb = lean * (0.4 + rng())
    const tint = 0.8 + rng() * 0.4
    const side = [-Math.sin(dirA), Math.cos(dirA)]
    const v0 = pos.length / 3
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      const bend = lb * t * t * bh
      const px = ox + Math.cos(dirA) * bend, pz = oz + Math.sin(dirA) * bend, py = bh * t - bh * 0.12 * t * t * lb
      const ww = bw * (1 - t * 0.92) * 0.5
      pos.push(px + side[0] * ww, py, pz + side[1] * ww, px - side[0] * ww, py, pz - side[1] * ww)
      const nx = Math.cos(a) * 0.35, nz = Math.sin(a) * 0.35
      const l = Math.hypot(nx, 1, nz)
      nor.push(nx / l, 1 / l, nz / l, nx / l, 1 / l, nz / l)
      const cc = [lerp(base[0], tip[0], t) * tint, lerp(base[1], tip[1], t) * tint, lerp(base[2], tip[2], t) * tint]
      col.push(...cc, ...cc)
      if (s < segs) { const k = v0 + s * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

// vertex wind for instanced foliage: bends with height^2, gusts travel along dir. uniform object returned (update uTime).
export function windPatch(mat, { amp = 0.08, speed = 1.4, dir = [1, 0], gust = 0.6, key = 'wind', height = 1 } = {}) {
  const u = { uTime: { value: 0 }, uAmp: { value: amp }, uSpeed: { value: speed }, uDir: { value: new THREE.Vector2(...dir) }, uGust: { value: gust }, uH: { value: height } }
  mat.customProgramCacheKey = () => key
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime,uAmp,uSpeed,uGust,uH; uniform vec2 uDir;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
 {
  #ifdef USE_INSTANCING
   vec3 ip = instanceMatrix[3].xyz;
  #else
   vec3 ip = vec3(0.0);
  #endif
  float ph = dot(ip.xz, uDir) * 0.35 + ip.x * 0.11 + ip.z * 0.07;
  float g = sin(uTime * uSpeed + ph) * 0.6 + sin(uTime * uSpeed * 2.3 + ph * 1.7) * 0.25 + 0.5 + uGust * sin(uTime * 0.37 + ph * 0.2);
  float hh = clamp(position.y / uH, 0.0, 1.5);
  float bend = uAmp * g * hh * hh;
  transformed.x += uDir.x * bend; transformed.z += uDir.y * bend;
  transformed.y -= abs(bend) * 0.25 * hh;
 }`)
  }
  return u
}

// Deterministic particle drift (dust, snow, embers). Positions are a pure function of time.
//   area [w,h,d] box around centre, wind vector (m/s), fall speed, hop (sand saltation amplitude), additive?
export function driftPoints({ count = 1500, area = [30, 3, 30], center = [0, 0, 0], wind = [3, 0, 0.5], fall = 0, rise = 0, size = 2, color = [1, 0.9, 0.7], opacity = 0.6, hop = 0, additive = false, seed = 5, flicker = 0, swirl = 0.3, key = 'drift' }) {
  const rng = mulberry32(seed)
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) { seeds[i * 4] = rng(); seeds[i * 4 + 1] = rng(); seeds[i * 4 + 2] = rng(); seeds[i * 4 + 3] = rng() }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), Math.max(...area) * 2)
  const u = {
    uTime: { value: 0 }, uArea: { value: new THREE.Vector3(...area) }, uCenter: { value: new THREE.Vector3(...center) },
    uWind: { value: new THREE.Vector3(...wind) }, uFall: { value: fall }, uRise: { value: rise }, uSize: { value: size }, uHop: { value: hop },
    uColor: { value: new THREE.Color(...color) }, uOpacity: { value: opacity }, uFlick: { value: flicker }, uSwirl: { value: swirl }, uScale: { value: 500 },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, u]), fog: true, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `uniform float uTime,uFall,uRise,uSize,uHop,uSwirl,uScale; uniform vec3 uArea,uCenter,uWind;
attribute vec4 seed; varying float vA; varying float vT;
#include <fog_pars_vertex>
void main(){
 vec3 p = seed.xyz;
 vec3 d = uWind + vec3(0.0, uRise - uFall, 0.0) * (0.6 + 0.8 * seed.w);
 vec3 q = p * uArea + d * uTime;
 q.x += sin(uTime * 0.7 + seed.w * 40.0) * uSwirl * uArea.y; q.z += cos(uTime * 0.6 + seed.z * 37.0) * uSwirl * uArea.y;
 vec3 w = mod(q, uArea) - uArea * 0.5;
 float hopY = uHop * abs(sin(uTime * (2.0 + 3.0 * seed.x) + seed.y * 30.0)) * (0.3 + seed.z);
 vec3 wp = uCenter + vec3(w.x, w.y + uArea.y * 0.5 + hopY, w.z);
 vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
 gl_Position = projectionMatrix * mvPosition;
 gl_PointSize = max(1.0, uSize * (0.5 + seed.w) * uScale / max(-mvPosition.z, 0.5));
 float edge = smoothstep(0.0, 0.1, 0.5 - abs(w.x / uArea.x)) * smoothstep(0.0, 0.1, 0.5 - abs(w.z / uArea.z)) * smoothstep(0.0, 0.1, 0.5 - abs(w.y / uArea.y));
 vA = edge; vT = seed.w;
 #ifdef USE_FOG
  vFogDepth = -mvPosition.z;
 #endif
}`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity,uFlick,uTime; varying float vA; varying float vT;
#include <fog_pars_fragment>
void main(){
 vec2 c = gl_PointCoord - 0.5; float r = length(c); if (r > 0.5) discard;
 float a = smoothstep(0.5, 0.05, r) * vA * uOpacity * (1.0 - uFlick + uFlick * (0.5 + 0.5 * sin(uTime * (3.0 + 6.0 * vT) + vT * 50.0)));
 gl_FragColor = vec4(uColor, a);
 #include <fog_fragment>
}`,
  })
  mat.customProgramCacheKey = () => key
  const pts = new THREE.Points(g, mat)
  pts.frustumCulled = false
  const sz = new THREE.Vector2()
  pts.onBeforeRender = (r, sc, cam) => { r.getDrawingBufferSize(sz); u.uScale.value = sz.y / (2 * Math.tan((cam.fov * Math.PI) / 360)) }
  pts.userData.u = mat.uniforms
  return pts
}

// ---------------------------------------------------------------- misc
export function mergeGeos(list) {
  // list of BufferGeometry (non-indexed or indexed) with position/normal/uv/color -> one indexed geometry
  let nv = 0, ni = 0
  const gs = list.map((g) => (g.index ? g : g))
  gs.forEach((g) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count })
  const attrs = ['position', 'normal', 'uv', 'color']
  const have = attrs.filter((a) => gs.every((g) => g.attributes[a]))
  const out = new THREE.BufferGeometry()
  for (const a of have) {
    const sz = gs[0].attributes[a].itemSize
    const arr = new Float32Array(nv * sz)
    let o = 0
    gs.forEach((g) => { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length })
    out.setAttribute(a, new THREE.BufferAttribute(arr, sz))
  }
  const idx = new Uint32Array(ni)
  let o = 0, base = 0
  gs.forEach((g) => {
    const n = g.attributes.position.count
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base
    else for (let i = 0; i < n; i++) idx[o++] = i + base
    base += n
  })
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}

export function colorGeo(g, r, gg, b) {
  const n = g.attributes.position.count
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g
}

export function triCount(root) {
  let n = 0
  root.traverse((o) => {
    if (!o.geometry || !o.visible) return
    const g = o.geometry
    const t = (g.index ? g.index.count : g.attributes.position?.count || 0) / 3
    n += o.isInstancedMesh ? t * o.count : o.isPoints ? 0 : t
  })
  return Math.round(n)
}

export function disposeTree(root) {
  const seen = new Set()
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose()
    if (o.isInstancedMesh) o.dispose()
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []
    ms.forEach((m) => {
      if (seen.has(m)) return
      seen.add(m)
      for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose()
      m.dispose()
    })
  })
}

// normal from heightAt by central difference
export function normalFrom(heightAt) {
  return (x, z, out = new THREE.Vector3()) => {
    const e = 0.05
    const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e)
    const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e)
    return out.set(-dx, 1, -dz).normalize()
  }
}

// cheap deterministic hash in [0,1)
export function h2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// Radial-noise blob geometry on XZ (puddles, patches), y = 0.
export function blobGeometry(rx, rz, noise, seed = 1, seg = 40, wob = 0.3) {
  const pos = [0, 0, 0], uv = [0.5, 0.5], idx = []
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU
    const r = 1 + wob * noise.noise(Math.cos(a) * 1.3 + seed * 17.1, Math.sin(a) * 1.3 + seed * 9.3)
    pos.push(Math.cos(a) * rx * r, 0, Math.sin(a) * rz * r)
    uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5)
    idx.push(0, 1 + ((i + 1) % seg), 1 + i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// Noise-displaced rock: flattened/stretched icosahedron with ridged detail; vertex colours carry strata + AO-ish tint.
export function rockGeometry(noise, { seed = 1, detail = 3, rough = 0.35, flat = 0.7, stretch = [1, 1, 1], strata = 0, base = [0.3, 0.28, 0.26], hi = [0.55, 0.5, 0.45], pits = 0.0, snow = 0 } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail)
  g.deleteAttribute('uv'); g.deleteAttribute('normal')
  g = mergeVertices(g, 1e-4)
  const p = g.attributes.position
  const n = p.count
  const col = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  const s = seed * 13.37
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i)
    const l = v.length(); v.multiplyScalar(1 / l)
    let r = 1 + rough * (0.65 * noise.fbm(v.x * 1.4 + s, v.y * 1.4 + v.z * 0.7, 4) + 0.35 * (noise.ridged(v.x * 3 + s, v.z * 3 + v.y * 2, 3) - 0.6))
    if (pits) r -= pits * Math.max(0, noise.noise(v.x * 6 + s, v.z * 6 + v.y * 6) - 0.3)
    v.multiplyScalar(r)
    v.x *= stretch[0]; v.y *= flat * stretch[1]; v.z *= stretch[2]
    if (v.y < 0) v.y *= 0.35
    p.setXYZ(i, v.x, v.y, v.z)
    let t = 0.5 + 0.5 * noise.fbm(v.x * 5 + s, v.y * 5 + v.z * 2, 3)
    if (strata) t = t * (1 - strata) + strata * (0.5 + 0.5 * Math.sin(v.y * 22 + noise.noise(v.x * 2, v.z * 2) * 3))
    const top = clamp(v.y * 0.5 + 0.5, 0, 1)
    const k = t * (0.55 + 0.45 * top)
    col[i * 3] = lerp(base[0], hi[0], k); col[i * 3 + 1] = lerp(base[1], hi[1], k); col[i * 3 + 2] = lerp(base[2], hi[2], k)
  }
  g.computeVertexNormals()
  if (snow) { const nn = g.attributes.normal; for (let i = 0; i < n; i++) { const m = smooth(0.35, 0.7, nn.getY(i) - 0.15 * noise.noise(p.getX(i) * 4, p.getZ(i) * 4)) * snow; col[i * 3] = lerp(col[i * 3], 0.9, m); col[i * 3 + 1] = lerp(col[i * 3 + 1], 0.93, m); col[i * 3 + 2] = lerp(col[i * 3 + 2], 1.0, m) } }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

// Rewrite a geometry's uv from world-space position (triplanar-lite: dominant normal axis), baking the matrix in.
// Also adds white vertex colours when missing so groundMaterial (vertexColors) works on props.
export function worldUV(geo, matrix, tile = 1, rgb = [1, 1, 1]) {
  geo.applyMatrix4(matrix)
  geo.computeVertexNormals?.()
  const p = geo.attributes.position, n = geo.attributes.normal
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
    if (ay >= ax && ay >= az) { uv[i * 2] = p.getX(i) / tile; uv[i * 2 + 1] = p.getZ(i) / tile }
    else if (ax >= az) { uv[i * 2] = p.getZ(i) / tile; uv[i * 2 + 1] = p.getY(i) / tile }
    else { uv[i * 2] = p.getX(i) / tile; uv[i * 2 + 1] = p.getY(i) / tile }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  if (!geo.attributes.color) colorGeo(geo, ...rgb)
  return geo
}

// Thin cylinders between point pairs as one InstancedMesh (lattice masts, railings, rebar).
export function beams(pairs, r, mat, sides = 5) {
  const g = new THREE.CylinderGeometry(r, r, 1, sides, 1)
  const im = new THREE.InstancedMesh(g, mat, pairs.length)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1)
  const up = new THREE.Vector3(0, 1, 0)
  pairs.forEach(([p, qq, rr], i) => {
    a.set(...p); b.set(...qq)
    const len = a.distanceTo(b)
    q.setFromUnitVectors(up, b.clone().sub(a).normalize())
    s.set(rr ? rr / r : 1, len, rr ? rr / r : 1)
    m.compose(a.clone().add(b).multiplyScalar(0.5), q, s)
    im.setMatrixAt(i, m)
  })
  im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false
  return im
}

// radial alpha for soft-edged decals
export function radialAlpha(size = 64, inner = 0.55) {
  const d = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + 0.5) / size * 2 - 1, y = (j + 0.5) / size * 2 - 1
    const a = 1 - smooth(inner, 1, Math.hypot(x, y))
    const k = (j * size + i) * 4
    d[k] = d[k + 2] = 255; d[k + 1] = a * 255; d[k + 3] = a * 255
  }
  const t = tex(d, size, size, false, false)
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  return t
}

// Flowing lava surface (HDR, fog-aware). uv in metres: u along flow. uniforms: uTime
export function lavaMaterial({ speed = 0.25, scale = 0.7, bright = 2.2, key = 'lava', crust = 0.55 } = {}) {
  const u = { uTime: { value: 0 }, uSpeed: { value: speed }, uScale: { value: scale }, uBright: { value: bright }, uCrust: { value: crust } }
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, u]), fog: true,
    vertexShader: `varying vec2 vUv; varying vec3 vW;
#include <fog_pars_vertex>
void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * mvPosition;
#ifdef USE_FOG
 vFogDepth = -mvPosition.z;
#endif
}`,
    fragmentShader: `uniform float uTime,uSpeed,uScale,uBright,uCrust; varying vec2 vUv; varying vec3 vW;
#include <fog_pars_fragment>
float hs(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
void main(){
 vec2 p = vec2(vUv.x * uScale - uTime * uSpeed, vUv.y * uScale * 2.0);
 float w = fb(p * 1.3 + vec2(0.0, uTime * 0.05));
 float c = fb(p + w * 2.2 + vec2(uTime * 0.03, 0.0));
 float edge = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
 float heat = clamp((c - uCrust * (1.0 - 0.45 * edge)) * 3.2, 0.0, 1.0) + 0.12 * (0.5 + 0.5 * sin(uTime * 1.7 + w * 12.0));
 heat *= 0.35 + 0.65 * edge;
 vec3 col = mix(vec3(0.03, 0.012, 0.01), vec3(0.9, 0.22, 0.03), smoothstep(0.0, 0.55, heat));
 col = mix(col, vec3(1.0, 0.8, 0.3), smoothstep(0.55, 1.0, heat));
 gl_FragColor = vec4(col * (0.15 + uBright * heat), 1.0);
 #include <fog_fragment>
}`,
  })
  m.customProgramCacheKey = () => key
  m.userData.u = m.uniforms
  return m
}


// Sweep a surface along a centre-line: cs(s)->[x,z]; ds = cross offsets (metres, + = left of travel... right-hand normal);
// y(s,d) height; uv(s,d)->[u,v]; col(s,d,out). Returns BufferGeometry (indexed, normals computed).
export function sweepGeometry({ s0, s1, step, ss, ds, cs, y, uv, col, lateral = false }) {
  if (!ss) { ss = []; const n = Math.ceil((s1 - s0) / step); for (let i = 0; i <= n; i++) ss.push(Math.min(s1, s0 + i * step)) }
  const ns = ss.length, nd = ds.length
  const pos = new Float32Array(ns * nd * 3), uvs = new Float32Array(ns * nd * 2), cols = new Float32Array(ns * nd * 3)
  const c = [1, 1, 1]
  for (let i = 0; i < ns; i++) {
    const s = ss[i]
    const [x, z] = cs(s), [x2, z2] = cs(s + 0.05)
    let tx = x2 - x, tz = z2 - z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l
    const nx = lateral ? 1 : tz, nz = lateral ? 0 : -tx // lateral: offsets are plain x offsets
    for (let j = 0; j < nd; j++) {
      const d = ds[j], k = i * nd + j
      const px = x + nx * d, pz = z + nz * d
      pos[k * 3] = px; pos[k * 3 + 1] = y(s, d, px, pz); pos[k * 3 + 2] = pz
      const [u, v] = uv(s, d, px, pz); uvs[k * 2] = u; uvs[k * 2 + 1] = v
      c[0] = c[1] = c[2] = 1; if (col) col(s, d, c, px, pz)
      cols[k * 3] = c[0]; cols[k * 3 + 1] = c[1]; cols[k * 3 + 2] = c[2]
    }
  }
  const idx = new Uint32Array((ns - 1) * (nd - 1) * 6); let q = 0
  for (let i = 0; i < ns - 1; i++) for (let j = 0; j < nd - 1; j++) {
    const a = i * nd + j, b = a + 1, d = a + nd, e = d + 1
    idx[q++] = a; idx[q++] = d; idx[q++] = b; idx[q++] = b; idx[q++] = d; idx[q++] = e
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals()
  return g
}

// Fragment hook for groundMaterial: procedural snow cover on upward facing surfaces, in noise-shaped pockets.
// cover 0..1 = overall amount. Needs o.tri-style world normal (uses vNormal + viewMatrix).
export function snowFragment({ cover = 0.5, scale = 0.35, tint = [0.9, 0.94, 1.0], gloss = 0.5 } = {}) {
  return (fs) => fs
    .replace('#include <common>', `#include <common>
float shs(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float svn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(shs(i), shs(i + vec2(1, 0)), f.x), mix(shs(i + vec2(0, 1)), shs(i + vec2(1, 1)), f.x), f.y); }
float sfb(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * svn(p); p = p * 2.03 + 3.7; a *= 0.5; } return s; }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
 {
  vec3 snW = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
  float up = smoothstep(0.45, 0.85, snW.y);
  float pocket = smoothstep(${(0.62 - cover * 0.5).toFixed(3)}, ${(0.78 - cover * 0.5).toFixed(3)}, sfb(vWp.xz * ${scale.toFixed(3)} + vWp.y * 0.11)) ;
  float sn = clamp(up * pocket * 1.15, 0.0, 1.0);
  float fine = 0.92 + 0.08 * svn(vWp.xz * 38.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${tint.join(',')}) * fine, sn);
  roughnessFactor = mix(roughnessFactor, ${gloss.toFixed(2)}, sn);
  nMul *= 1.0 - 0.7 * sn;
 }`)
}
