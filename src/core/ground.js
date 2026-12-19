// Real-terrain ground: riders stand on the silverscreen landscape itself, not on a set floor.
// 1) A GPU probe evaluates the film's own height function (e.g. ember's dunes(), caldera's ground())
//    on a grid in our coordinates, so heightAt() is exactly the surface the backdrop draws.
// 2) An invisible proxy mesh on that surface catches the characters' shadows.
// 3) A trail map on the same surface records interaction: tyre tracks, footprints, craters, body
//    imprints, scorch, drag marks. It is lit by the sun direction so grooves and ridges read.
import * as THREE from 'three'
import { WORLDS, NOVA } from './worlds.js'

const probePrograms = {}
const heightCache = new Map()
async function text(p) { if (globalThis.__INLINE?.[p] != null) return globalThis.__INLINE[p]; const r = await fetch((globalThis.__VENDOR || '/vendor/silverscreen/') + p); return r.text() }

const HEADER = `precision highp float;
precision highp int;
uniform vec2 iResolution, jitter;
uniform float weight, iTime, filmTime, shotProgress, iSeed;
uniform int shotIndex, iDebug;
uniform float camOv, camF;
uniform vec3 camPos;
uniform mat3 camRot;
out vec4 vesperColor;
uniform vec2 pOrigin; uniform float pStep; uniform vec4 pMap; uniform vec3 pAnchor;
`
// Our (x,z) -> shader xz, exactly as backdrop.setCamera maps positions.
const MAIN = (fn) => `
void main(){
 vec2 c=floor(gl_FragCoord.xy);
 vec2 q=pOrigin+c*pStep;
 float sx=pAnchor.x+pMap.z*(pMap.x*q.x+pMap.y*q.y);
 float sz=pAnchor.z-pMap.z*(-pMap.y*q.x+pMap.x*q.y);
 float H=${fn}(vec2(sx,sz));
 vesperColor=vec4((H-pAnchor.y)/pMap.z,0.,0.,1.);
}`

export async function prepareProbe(stage, id) {
  const w = WORLDS[id]
  if (!w.terrain || probePrograms[id]) return
  if (w.terrain === 'flat') { probePrograms[id] = 'flat'; return }
  let src = await text('films/' + id + '.glsl')
  if (NOVA.includes(id)) src = (await text('src/material.glsl')) + '\n' + (await text('src/aerosol.glsl')) + '\n' + src
  const u = stage.backdrop.u
  const pu = { pOrigin: { value: new THREE.Vector2() }, pStep: { value: 1 }, pMap: { value: new THREE.Vector4() }, pAnchor: { value: new THREE.Vector3() } }
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: { ...u, ...pu },
    vertexShader: 'in vec3 position;void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: HEADER + src + MAIN(w.terrain),
  })
  probePrograms[id] = { mat, pu }
}

// Evaluate heights (our metres) on an nx*nz grid starting at (x0,z0) with spacing step.
export function probe(stage, id, x0, z0, step, nx, nz) {
  const w = WORLDS[id], P = probePrograms[id]
  if (!P) throw Error('probe not prepared for ' + id)
  if (P === 'flat') return new Float32Array(nx * nz)
  const r = stage.renderer
  const rt = new THREE.WebGLRenderTarget(nx, nz, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false })
  const c = Math.cos(w.yaw || 0), s = Math.sin(w.yaw || 0)
  P.pu.pOrigin.value.set(x0, z0); P.pu.pStep.value = step
  P.pu.pMap.value.set(c, s, w.scale, 0); P.pu.pAnchor.value.set(...w.anchor)
  const scene = new THREE.Scene(), cam = new THREE.Camera()
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), P.mat); q.frustumCulled = false; scene.add(q)
  const prev = r.getRenderTarget()
  r.setRenderTarget(rt); r.render(scene, cam)
  const px = new Float32Array(nx * nz * 4)
  r.readRenderTargetPixels(rt, 0, 0, nx, nz, px)
  r.setRenderTarget(prev)
  rt.dispose(); q.geometry.dispose()
  const out = new Float32Array(nx * nz)
  for (let i = 0; i < nx * nz; i++) out[i] = px[i * 4]
  return out
}

// Shift the world's anchor so the terrain under our origin sits at y = 0 (once per world).
export function calibrate(stage, id) {
  const w = WORLDS[id]
  if (!w.terrain || w._calibrated) return
  const h = probe(stage, id, 0, 0, 1, 1, 1)[0]
  w.anchor = [w.anchor[0], w.anchor[1] + h * w.scale, w.anchor[2]]
  w._calibrated = true
}

export function createGround(stage, id, opts = {}) {
  const w = WORLDS[id]
  const size = opts.size ?? 240, step = opts.step ?? 0.3
  const cx = opts.center?.[0] ?? 0, cz = opts.center?.[1] ?? 0
  const n = Math.round(size / step) + 1
  const x0 = cx - size / 2, z0 = cz - size / 2
  const key = [id, x0, z0, step, n, w.anchor.join()].join('|')
  const H = heightCache.get(key) || probe(stage, id, x0, z0, step, n, n)
  heightCache.set(key, H)
  const heightAt = (x, z) => {
    let fx = (x - x0) / step, fz = (z - z0) / step
    fx = Math.max(0, Math.min(n - 1.001, fx)); fz = Math.max(0, Math.min(n - 1.001, fz))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
    const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i], d = H[(j + 1) * n + i + 1]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
  const normalAt = (x, z, out = new THREE.Vector3()) => {
    const e = step
    return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize()
  }
  const root = new THREE.Group(); root.name = 'ground:' + id
  // proxy surface (shared by the shadow catcher and the trail layer)
  const ps = opts.proxySize ?? Math.min(size, 200), pr = opts.proxyStep ?? 0.5
  const pn = Math.round(ps / pr)
  const geo = new THREE.PlaneGeometry(ps, ps, pn, pn); geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const pcx = opts.proxyCenter?.[0] ?? cx, pcz = opts.proxyCenter?.[1] ?? cz
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) + pcx, z = pos.getZ(i) + pcz; pos.setXYZ(i, x, heightAt(x, z) + 0.004, z) }
  geo.computeVertexNormals(); geo.computeBoundingSphere()
  const shadowMat = new THREE.ShadowMaterial({ color: new THREE.Color(...(w.shadowTint || [0.08, 0.06, 0.1])), opacity: w.shadowOpacity ?? 0.62, depthWrite: false })
  const catcher = new THREE.Mesh(geo, shadowMat); catcher.receiveShadow = true; catcher.renderOrder = -2
  root.add(catcher)
  // trail map
  const TR = opts.trailRes ?? 3072, tx0 = pcx - ps / 2, tz0 = pcz - ps / 2
  const trail = new Uint8Array(TR * TR)
  const tex = new THREE.DataTexture(trail, TR, TR, THREE.RedFormat, THREE.UnsignedByteType)
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true
  const sun = new THREE.Vector3(...(w.sun || [0, 1, 0])).normalize()
  const tu = {
    tTrail: { value: tex }, tArea: { value: new THREE.Vector4(tx0, tz0, ps, TR) },
    sunXZ: { value: new THREE.Vector2(sun.x, sun.z) }, // sun azimuth in our frame (same vector as the shot's DirectionalLight)
    groove: { value: new THREE.Color(...(w.grooveTint || [0.12, 0.07, 0.04])) },
    ridge: { value: new THREE.Color(...(w.ridgeTint || [1.0, 0.86, 0.66])) },
    strength: { value: w.trailStrength ?? 1 },
  }
  const trailMat = new THREE.ShaderMaterial({
    uniforms: tu, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 vXZ; void main(){ vec4 wp = modelMatrix*vec4(position,1.); vXZ = wp.xz; gl_Position = projectionMatrix*viewMatrix*wp; }',
    fragmentShader: `uniform sampler2D tTrail; uniform vec4 tArea; uniform vec2 sunXZ; uniform vec3 groove, ridge; uniform float strength; varying vec2 vXZ;
      void main(){
        vec2 uv = (vXZ - tArea.xy) / tArea.z;
        if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) discard;
        float px = 1. / tArea.w;
        float g = texture2D(tTrail, uv).r;
        float gx = texture2D(tTrail, uv + vec2(px, 0.)).r - texture2D(tTrail, uv - vec2(px, 0.)).r;
        float gz = texture2D(tTrail, uv + vec2(0., px)).r - texture2D(tTrail, uv - vec2(0., px)).r;
        // groove floor is dark, the wall facing away from the sun darker, the wall facing it bright
        float lit = dot(normalize(vec2(gx, gz) + 1e-5), normalize(sunXZ + 1e-5)) * length(vec2(gx, gz)) * 6.;
        float dark = clamp(g * 0.55 + max(-lit, 0.) * 0.5, 0., 0.75) * strength;
        float hi = clamp(max(lit, 0.) * 0.6, 0., 0.5) * strength;
        if (dark + hi < 0.004) discard;
        vec3 col = hi > dark ? ridge : groove;
        gl_FragColor = vec4(col, max(dark, hi));
      }`,
  })
  const trailMesh = new THREE.Mesh(geo, trailMat); trailMesh.renderOrder = -1
  root.add(trailMesh)
  let dirty = false
  function splat(x, z, rx, rz, depth, angle = 0) {
    const sx = (x - tx0) / ps * TR, sz = (z - tz0) / ps * TR
    const pxs = TR / ps, Rx = Math.max(0.6, rx * pxs), Rz = Math.max(0.6, rz * pxs)
    const R = Math.ceil(Math.max(Rx, Rz) * 1.6)
    const ca = Math.cos(angle), sa = Math.sin(angle)
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = Math.round(sx) + i, Z = Math.round(sz) + j
      if (X < 0 || Z < 0 || X >= TR || Z >= TR) continue
      const dx = X - sx, dz = Z - sz
      const u = (dx * ca + dz * sa) / Rx, v = (-dx * sa + dz * ca) / Rz
      const f = Math.exp(-(u * u + v * v) * 1.6)
      if (f < 0.02) continue
      const k = Z * TR + X, val = Math.min(255, depth * 255 * f)
      if (val > trail[k]) trail[k] = val
    }
    dirty = true
  }
  const api = {
    root, heightAt, normalAt, grid: { x0, z0, step, n, H },
    // tyre track (call every step the wheel touches): x,z contact, heading yaw (rad), width m, depth 0..1
    track(x, z, yaw = 0, width = 0.05, depth = 0.6) { splat(x, z, width, width * 1.4, depth, -yaw) },
    // footprint: webbed foot = three toe gouges
    foot(x, z, yaw = 0, size = 0.09, depth = 0.7) {
      const ca = Math.cos(yaw), sa = Math.sin(yaw)
      for (const a of [-0.5, 0, 0.5]) { const d = size * 0.9, fx = x + Math.sin(yaw + a) * d, fz = z + Math.cos(yaw + a) * d; splat(fx, fz, size * 0.18, size * 0.6, depth, -(yaw + a)) }
      splat(x, z, size * 0.35, size * 0.3, depth * 0.8, -yaw)
    },
    // crater / body imprint / scorch: radius m (rz for ellipses), depth 0..1
    stamp(x, z, r = 0.3, depth = 0.8, rz = r, yaw = 0) { splat(x, z, r, rz, depth, -yaw) },
    reset() { trail.fill(0); dirty = true },
    update() { if (dirty) { tex.needsUpdate = true; dirty = false } },
    dispose() { geo.dispose(); shadowMat.dispose(); trailMat.dispose(); tex.dispose() },
  }
  return api
}
