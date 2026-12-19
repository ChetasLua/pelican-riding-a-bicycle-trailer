// Director: maps film time to shots, builds them lazily, steps their simulations deterministically,
// renders through the stage, and draws the overlay.
import * as THREE from 'three'
import { Stage } from './stage.js'
import { Overlay, loadFonts } from './overlay.js'
import { SHOTS, shotAt, DURATION } from '../timeline.js'
import * as kit from './kit.js'
import { prepareProbe, calibrate, createGround } from './ground.js'
import { WORLDS } from './worlds.js'

export const STEP = 1 / 240
const lanes = {}
async function laneModule(name) {
  if (lanes[name] !== undefined) return lanes[name]
  const L = { a: () => import('../shots/a.js'), b: () => import('../shots/b.js'), c: () => import('../shots/c.js'), d: () => import('../shots/d.js'), x: () => import('../shots/x.js') }
  try { lanes[name] = await L[name]() } catch (e) { console.warn('lane', name, e); lanes[name] = null }
  return lanes[name]
}

export class Director {
  constructor(canvas, w = 1920, h = 1080) {
    this.stage = new Stage(canvas, w, h)
    this.overlay = new Overlay()
    this.cache = new Map()   // shot id -> { inst, simT }
    this.k = { THREE, stage: this.stage, kit, overlay: this.overlay, STEP }
    this.rigs = null
  }
  async init(progress = () => {}, onlyWorlds = null) {
    await loadFonts()
    const laneNames = [...new Set(SHOTS.map((s) => s.lane))]
    for (const n of laneNames) await laneModule(n)
    // rigs/sets/phys are optional at init so the film plays while parts are still being built
    const mods = {
      pelican: () => import('../rig/pelican.js'), bike: () => import('../rig/bike.js'), sets: () => import('../sets/index.js'),
      rigid: () => import('../phys/rigid.js'), bikesim: () => import('../phys/bikesim.js'), verlet: () => import('../phys/verlet.js'),
      particles: () => import('../phys/particles.js'), prng: () => import('../phys/prng.js'),
    }
    for (const key in mods) { try { this.k[key] = await mods[key]() } catch (e) { console.warn('module', key, e.message); this.k[key] = null } }
    const worlds = [...new Set(SHOTS.map((s) => s.world).filter(Boolean))].filter((w) => !onlyWorlds || onlyWorlds.includes(w))
    let i = 0
    for (const w of worlds) {
      progress(i++ / worlds.length, w); await this.stage.loadWorld(w)
      if (WORLDS[w].terrain) { await prepareProbe(this.stage, w); calibrate(this.stage, w) }
    }
    this.k.ground = { create: (id, o) => createGround(this.stage, id, o) }
    this.k.sets?.setGroundFactory?.((id, o) => createGround(this.stage, id, o))
    progress(1, 'ready')
  }
  def(shot) { return lanes[shot.lane]?.[shot.id] }
  events() { // all sound events in film time
    const out = []
    for (const s of SHOTS) {
      const d = this.def(s)
      for (const e of d?.events || []) out.push({ ...e, t: s.start + e.t })
    }
    for (const n in lanes) for (const e of lanes[n]?.GLOBAL_EVENTS || []) out.push(e)
    return out.sort((a, b) => a.t - b.t)
  }
  get(shot) {
    let c = this.cache.get(shot.id)
    if (c) return c
    const d = this.def(shot)
    let inst = null
    if (d?.build) {
      try { inst = d.build(this.k, shot) } catch (e) { console.error('build', shot.id, e); inst = null }
    }
    c = { inst, simT: 0, shot }
    this.cache.set(shot.id, c)
    // keep memory bounded: drop shots far from this one
    if (this.cache.size > 5) {
      for (const [id, o] of this.cache) {
        if (Math.abs(o.shot.start - shot.start) > 12) { try { o.inst?.dispose?.() } catch {} ; this.cache.delete(id) }
        if (this.cache.size <= 4) break
      }
    }
    return c
  }
  advance(c, local) {
    if (!c.inst) return
    if (local < c.simT - 1e-9) { c.inst.reset?.(); c.simT = 0; c.started = false }
    if (!c.started) { c.inst.update?.(0, 0); c.started = true }
    while (c.simT + STEP <= local + 1e-9) { c.simT += STEP; c.inst.update?.(c.simT, STEP) }
  }
  // Render film time t. samples > 1 = antialiasing + motion blur over `shutter` seconds.
  frame(t, samples = 1, shutter = 0) {
    t = Math.max(0, Math.min(DURATION - 1e-3, t))
    const shot = shotAt(t)
    const c = this.get(shot)
    const inst = c.inst
    const local = t - shot.start
    const cam = this.stage.camera
    let post = { exposure: 1, flash: 0, fade: 0, shake: [0, 0], glitch: 0, sat: 1, lift: [0, 0, 0], gain: [1, 1, 1], bars: 0.1 }
    const job = {
      world: shot.world, scene: inst?.scene || null, camera: cam, time: local, samples, shutter,
      step: (tt) => {
        const l = Math.max(0, Math.min(shot.dur - 1e-4, tt))
        this.advance(c, l)
        if (inst?.camera) inst.camera(l, cam)
        else kit.aim(cam, [0, 1.5, 6], [0, 1, 0], 35)
      },
    }
    // overlay
    this.overlay.begin()
    if (!inst) {
      const g = this.overlay.g
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '40px monospace'; g.textAlign = 'center'
      g.fillText(shot.id + ' — in production', 960, 560)
    }
    if (inst?.overlay) inst.overlay(local, this.overlay)
    this.overlay.cards(t, !!shot.world)
    this.overlay.end()
    if (inst?.post) Object.assign(post, inst.post(local) || {})
    post.time = t
    post.overlay = this.overlay.texture
    if (!shot.world && !inst?.scene) { job.world = null; job.scene = null }
    this.stage.render(job, post)
    return shot
  }
}
