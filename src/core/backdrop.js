// Backdrop renderer: one silverscreen film shader per world, driven by our camera.
import * as THREE from 'three'
import { WORLDS, NOVA, patchFilm } from './worlds.js'

export const VENDOR = (globalThis.__VENDOR || '/vendor/silverscreen/')
const fetchText = async (p) => {
  if (globalThis.__INLINE && globalThis.__INLINE[p] != null) return globalThis.__INLINE[p]
  const r = await fetch(VENDOR + p); if (!r.ok) throw Error('missing ' + p); return r.text()
}
const fetchBin = async (p) => {
  if (globalThis.__INLINE_BIN && globalThis.__INLINE_BIN[p]) return globalThis.__INLINE_BIN[p]
  const r = await fetch(VENDOR + p); if (!r.ok) throw Error('missing ' + p); return r.arrayBuffer()
}

const HEADER = `precision highp float;
precision highp int;
uniform vec2 iResolution, jitter;
uniform float weight, iTime, filmTime, shotProgress, iSeed;
uniform int shotIndex, iDebug;
uniform float camOv, camF;
uniform vec3 camPos;
uniform mat3 camRot;
out vec4 vesperColor;
`
const LENS = `
void main(){
 vec2 fc=gl_FragCoord.xy+jitter;
 mainImage(vesperColor,fc);
 vec3 rgb=clamp(vesperColor.rgb,0.,1.);
 vesperColor=vec4(rgb*rgb,1.);
}`

export class Backdrop {
  constructor(renderer) {
    this.renderer = renderer
    this.scene = new THREE.Scene()
    this.cam = new THREE.Camera()
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    const u = (this.u = {})
    for (const k of ['iTime', 'filmTime', 'shotProgress', 'iSeed', 'weight', 'divider', 'camOv', 'camF', 'shotIndex', 'iDebug'])
      u[k] = { value: 0 }
    u.hazeGain = { value: 1 }
    u.weight.value = 1
    u.camOv.value = 1
    u.iResolution = { value: new THREE.Vector2(1, 1) }
    u.jitter = { value: new THREE.Vector2() }
    u.camPos = { value: new THREE.Vector3() }
    u.camRot = { value: new THREE.Matrix3() }
    this.materials = {}
    this.tex = {}
    this.material = null
    this.world = null
  }
  async texture(name) {
    if (this.tex[name]) return this.tex[name]
    return (this.tex[name] = (async () => {
      let t
      if (name === 'airVolume') {
        const data = await fetchBin('assets/mist.bin')
        t = new THREE.Data3DTexture(new Uint8Array(data), 64, 64, 64)
        t.format = THREE.RedFormat
        t.minFilter = t.magFilter = THREE.LinearFilter
        t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
        t.needsUpdate = true
      } else {
        const url = globalThis.__INLINE_IMG?.['assets/' + name + '.png'] || VENDOR + 'assets/' + name + '.png'
        t = await new THREE.TextureLoader().loadAsync(url)
        if (name === 'geology') t.wrapS = t.wrapT = THREE.RepeatWrapping
        else t.premultiplyAlpha = true
        t.generateMipmaps = true
        t.minFilter = THREE.LinearMipmapLinearFilter
      }
      this.u[name] = { value: t }
      return t
    })())
  }
  async load(id) {
    if (this.materials[id]) return this.materials[id]
    const w = WORLDS[id]
    let src = await fetchText('films/' + id + '.glsl')
    if (NOVA.includes(id)) src = (await fetchText('src/material.glsl')) + '\n' + (await fetchText('src/aerosol.glsl')) + '\n' + src
    src = patchFilm(id, src)
    const deps = []
    if (src.includes('airVolume')) deps.push(this.texture('airVolume'))
    if (src.includes('sampler2D geology')) deps.push(this.texture('geology'))
    for (const key of ['deciduous', 'evergreen'])
      if (src.includes('stand(' + key) || src.includes('textureLod(' + key) || src.includes('texture(' + key)) deps.push(this.texture(key))
    await Promise.all(deps)
    // Unused samplers still need a binding or WebGL complains: bind tiny placeholders.
    for (const k of ['geology', 'evergreen', 'deciduous']) if (!this.u[k]) this.u[k] = { value: new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1) }
    if (!this.u.airVolume) {
      const t = new THREE.Data3DTexture(new Uint8Array([128]), 1, 1, 1); t.format = THREE.RedFormat; t.needsUpdate = true
      this.u.airVolume = { value: t }
    }
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: this.u,
      vertexShader: 'in vec3 position;void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: HEADER + '\n' + src + '\n' + LENS,
    })
    this.materials[id] = mat
    this.mesh.material = mat
    await this.renderer.compileAsync(this.scene, this.cam)
    return mat
  }
  // camera: THREE.PerspectiveCamera with an up-to-date matrixWorld. t: seconds of film clock for the world.
  setCamera(camera, w) {
    const e = camera.matrixWorld.elements
    // Our world -> shader world: rotate by w.yaw about +Y, mirror z, scale, anchor.
    // camRot maps the shader-style camera ray (uv.x, uv.y, f) to a shader-world direction.
    const c = Math.cos(w.yaw || 0), sn = Math.sin(w.yaw || 0)
    const map = (x, y, z, out, o) => { out[o] = c * x + sn * z; out[o + 1] = y; out[o + 2] = -(-sn * x + c * z) }
    const m = this.u.camRot.value.elements // column-major: col0 = right, col1 = up, col2 = forward
    map(e[0], e[1], e[2], m, 0)
    map(e[4], e[5], e[6], m, 3)
    map(-e[8], -e[9], -e[10], m, 6)
    const s = w.scale * w.parallax, a = w.anchor, tmp = [0, 0, 0]
    map(e[12], e[13], e[14], tmp, 0)
    const p = this.u.camPos.value
    p.set(a[0] + s * tmp[0], a[1] + s * tmp[1], a[2] + s * tmp[2])
    if (w.minY != null) p.y = Math.max(p.y, w.minY)
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    this.u.camF.value = (w.uvByX ? 0.5 / camera.aspect : 0.5) / half
  }
  render(id, camera, time, target, jitterX = 0, jitterY = 0) {
    const w = WORLDS[id]
    this.mesh.material = this.materials[id]
    this.setCamera(camera, w)
    const u = this.u
    u.iResolution.value.set(target.width, target.height)
    u.jitter.value.set(jitterX, jitterY)
    const ft = (w.time ?? 0) + time
    u.filmTime.value = ft
    u.iTime.value = ft * 0.4
    u.shotIndex.value = 0
    u.shotProgress.value = 0.5
    const r = this.renderer
    r.setRenderTarget(target)
    r.render(this.scene, this.cam)
  }
}
