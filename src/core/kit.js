// Shared helpers for shot lanes: world lighting, camera moves, easing, noise, springs.
import * as THREE from 'three'
import { WORLDS } from './worlds.js'

export const TAU = Math.PI * 2
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const lerp = (a, b, t) => a + (b - a) * t
export const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
export const smoother = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10) }
export const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3)
export const easeIn = (x) => Math.pow(clamp(x), 3)
export const range = (t, a, b) => clamp((t - a) / (b - a))
export function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
export function noise1(t, seed = 0) { // smooth 1D value noise in [-1,1]
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f)
  return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1
}
// Camera shake: amplitude in radians, frequency in Hz; deterministic.
export function shake(cam, t, amp, freq = 9, seed = 1) {
  if (amp <= 0) return
  cam.rotateX(amp * noise1(t * freq, seed))
  cam.rotateY(amp * noise1(t * freq, seed + 3.1))
  cam.rotateZ(0.5 * amp * noise1(t * freq, seed + 7.7))
}
// Hand-held drift (always on a little, like a real operator).
export function handheld(cam, t, amt = 1, seed = 2) {
  cam.rotateX(0.0025 * amt * noise1(t * 0.7, seed) + 0.0012 * amt * noise1(t * 2.3, seed + 1))
  cam.rotateY(0.003 * amt * noise1(t * 0.6, seed + 2) + 0.0012 * amt * noise1(t * 2.1, seed + 3))
  cam.rotateZ(0.0015 * amt * noise1(t * 0.5, seed + 4))
}
// Place camera at pos looking at target, with fov (deg).
const _v = new THREE.Vector3()
export function aim(cam, pos, target, fov) {
  cam.position.set(...(Array.isArray(pos) ? pos : pos.toArray()))
  cam.up.set(0, 1, 0)
  cam.lookAt(Array.isArray(target) ? _v.set(...target) : target)
  if (fov && cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix() }
}
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
export const mix3 = (a, b, t, out = new THREE.Vector3()) => out.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t))

// Critically damped spring (deterministic, explicit dt).
export class Spring {
  constructor(value = 0, freq = 4, damp = 1) { this.x = value; this.v = 0; this.f = freq; this.d = damp }
  reset(x = 0) { this.x = x; this.v = 0 }
  step(target, dt) {
    const w = TAU * this.f, k = w * w, c = 2 * this.d * w
    this.v += (k * (target - this.x) - c * this.v) * dt
    this.x += this.v * dt
    return this.x
  }
}

// Standard world lighting for a shot scene: sun with shadows around `focus`, sky fill, env from backdrop, fog.
export function worldLights(stage, scene, worldId, opts = {}) {
  const w = WORLDS[worldId]
  const sun = new THREE.DirectionalLight(new THREE.Color(...w.sunColor), opts.sun ?? 3.2)
  const dir = new THREE.Vector3(...(opts.sunDir || w.sun)).normalize()
  const size = opts.shadowSize ?? 6
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.02
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.5, far: 120 })
  sun.shadow.camera.updateProjectionMatrix()
  const focus = new THREE.Vector3(...(opts.focus || [0, 0, 0]))
  const place = (f) => { sun.target.position.copy(f); sun.position.copy(f).addScaledVector(dir, 40) }
  place(focus)
  scene.add(sun, sun.target)
  const hemi = new THREE.HemisphereLight(opts.sky || 0xbfd4ff, opts.groundColor || 0x6b5a48, opts.hemi ?? 0.25)
  scene.add(hemi)
  scene.environment = stage.envFor(worldId)
  scene.environmentIntensity = opts.env ?? 1
  scene.fog = new THREE.FogExp2(new THREE.Color(...(opts.fogColor || w.sunColor)).multiplyScalar(0.6), opts.fog ?? w.fog)
  return { sun, hemi, follow: place }
}
