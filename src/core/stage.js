// Stage: one WebGL2 renderer. Per sample: backdrop film shader -> scene over it (fog dissolves into the
// backdrop pixels) -> weighted accumulate. Then the print stage (bloom, grade, letterbox, overlay).
import * as THREE from 'three'
import { Backdrop } from './backdrop.js'
import { WORLDS } from './worlds.js'
import { makePost } from './post.js'

const fogU = { tBackdropFog: { value: null }, uBackdropInv: { value: new THREE.Vector2(1, 1) } }
function patchMaterial(m) {
  if (!m || m.userData.__fog) return
  m.userData.__fog = true
  const prev = m.onBeforeCompile
  m.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(m, shader, r)
    shader.uniforms.tBackdropFog = fogU.tBackdropFog
    shader.uniforms.uBackdropInv = fogU.uBackdropInv
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform sampler2D tBackdropFog; uniform vec2 uBackdropInv;')
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
  #ifdef FOG_EXP2
   float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
   float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 bgFog = texture2D( tBackdropFog, gl_FragCoord.xy * uBackdropInv ).rgb;
  gl_FragColor.rgb = mix( gl_FragColor.rgb, mix(fogColor, bgFog, 0.85), fogFactor );
 #endif`)
  }
  const key = m.customProgramCacheKey?.bind(m)
  m.customProgramCacheKey = () => (key ? key() : '') + '|bgfog'
  m.needsUpdate = true
}

export class Stage {
  constructor(canvas, width = 1920, height = 1080) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false }))
    if (!r.extensions.has('EXT_color_buffer_float')) throw Error('Float render targets unavailable')
    r.autoClear = false
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    r.toneMapping = THREE.NoToneMapping
    r.outputColorSpace = THREE.LinearSRGBColorSpace
    this.backdrop = new Backdrop(r)
    this.post = makePost(r)
    this.copy = this.makeCopy()
    this.pmrem = new THREE.PMREMGenerator(r)
    this.envCache = {}
    this.resize(width, height)
    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 4000)
  }
  resize(w, h) {
    this.w = w; this.h = h
    this.renderer.setSize(w, h, false)
    const opt = { type: THREE.HalfFloatType, depthBuffer: false }
    this.bgRT?.dispose(); this.sceneRT?.dispose(); this.accRT?.dispose()
    this.bgRT = new THREE.WebGLRenderTarget(w, h, opt)
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true, samples: 4 })
    this.accRT = new THREE.WebGLRenderTarget(w, h, { ...opt, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    fogU.uBackdropInv.value.set(1 / w, 1 / h)
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix() }
  }
  makeCopy() {
    const u = { src: { value: null }, weight: { value: 1 } }
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, uniforms: u,
      vertexShader: 'in vec3 position;out vec2 st;void main(){st=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'precision highp float;uniform sampler2D src;uniform float weight;in vec2 st;out vec4 o;void main(){o=vec4(texture(src,st).rgb*weight,1.);}',
    })
    const scene = new THREE.Scene(), cam = new THREE.Camera()
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); q.frustumCulled = false; scene.add(q)
    return { u, scene, cam, mat }
  }
  async loadWorld(id) { await this.backdrop.load(id) }
  // Environment map from the backdrop itself, so characters are lit by the world they stand in.
  envFor(id, pos = new THREE.Vector3(0, 1.5, 0), key = id) {
    if (this.envCache[key]) return this.envCache[key]
    const size = 96
    const cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType })
    const cc = new THREE.CubeCamera(0.1, 1000, cubeRT)
    cc.coordinateSystem = this.renderer.coordinateSystem; cc.updateCoordinateSystem()
    cc.position.copy(pos); cc.updateMatrixWorld(true)
    const r = this.renderer
    const faceRT = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false })
    const tmp = { width: size, height: size }
    cc.children.forEach((cam, i) => {
      cam.updateMatrixWorld(true)
      // render into the cube face
      this.backdrop.mesh.material = this.backdrop.materials[id]
      this.backdrop.setCamera(cam, WORLDS[id])
      const u = this.backdrop.u
      u.iResolution.value.set(size, size); u.jitter.value.set(0, 0)
      u.filmTime.value = WORLDS[id].time; u.iTime.value = WORLDS[id].time * 0.4
      r.setRenderTarget(cubeRT, i)
      r.clear()
      r.render(this.backdrop.scene, this.backdrop.cam)
    })
    faceRT.dispose()
    r.setRenderTarget(null)
    const env = this.pmrem.fromCubemap(cubeRT.texture).texture
    cubeRT.dispose()
    return (this.envCache[key] = env)
  }
  prepare(scene) {
    scene.traverse((o) => {
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(patchMaterial)
    })
  }
  // Render one picture. job = { world, scene, camera, time, samples, shutter, step(t) }
  // step(t) poses the scene for time t (called once per sample, times increase within a frame).
  render(job, post = {}) {
    const r = this.renderer
    const n = Math.max(1, job.samples || 1)
    const shutter = job.shutter ?? 0
    r.setRenderTarget(this.accRT); r.setClearColor(0x000000, 1); r.clear()
    const jit = n > 1 ? Array.from({ length: n }, (_, i) => [((i * 0.618034) % 1) - 0.5, ((i + 0.5) / n) - 0.5]) : [[0, 0]]
    for (let i = 0; i < n; i++) {
      const dt = n > 1 ? shutter * ((i + 0.5) / n - 0.5) : 0
      const t = job.time + dt
      job.step?.(t)
      const cam = job.camera
      cam.updateMatrixWorld(true)
      // sub-pixel jitter on both passes (the projection offset keeps geometry and backdrop aligned)
      const [jx, jy] = jit[i]
      if (n > 1) cam.setViewOffset(this.w, this.h, jx, jy, this.w, this.h); else cam.clearViewOffset()
      if (job.world) this.backdrop.render(job.world, cam, t, this.bgRT, jx, -jy)
      else { r.setRenderTarget(this.bgRT); r.setClearColor(job.clear ?? 0x000000, 1); r.clear() }
      if (job.scene) {
        fogU.tBackdropFog.value = this.bgRT.texture
        job.scene.background = this.bgRT.texture
        this.prepare(job.scene)
        r.setRenderTarget(this.sceneRT); r.clear()
        r.render(job.scene, cam)
        this.copy.u.src.value = this.sceneRT.texture
      } else this.copy.u.src.value = this.bgRT.texture
      this.copy.u.weight.value = 1 / n
      r.setRenderTarget(this.accRT)
      r.render(this.copy.scene, this.copy.cam)
    }
    job.camera.clearViewOffset()
    // mips for bloom
    r.setRenderTarget(null)
    const tex = this.accRT.texture
    Object.entries(post).forEach(([k, v]) => {
      const pu = this.post.u[k]; if (!pu) return
      if (pu.value?.set && Array.isArray(v)) pu.value.set(...v); else pu.value = v
    })
    this.post.render(tex, this.w, this.h)
  }
  genMips() {
    const gl = this.renderer.getContext()
    const p = this.renderer.properties.get(this.accRT.texture)
    if (!p.__webglTexture) return
    gl.bindTexture(gl.TEXTURE_2D, p.__webglTexture)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.bindTexture(gl.TEXTURE_2D, null)
    this.renderer.state.reset()
  }
}
