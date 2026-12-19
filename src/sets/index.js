// Sets: buildSet(worldId, scene, opts) -> { root, heightAt(x,z), normalAt(x,z,out), update(t), camHint, riding, dispose() }
// Riding direction is -Z unless set.riding says otherwise. Everything is deterministic: update(t) is a pure
// function of t (wind, lava pulse, blinking light), so the film can seek by calling update(t) directly.
import * as THREE from 'three'
import { normalFrom, disposeTree, triCount } from './common.js'
import * as ember from './ember.js'
import * as frost from './frost.js'
import * as switchback from './switchback.js'
import * as observatory from './observatory.js'
import * as viaduct from './viaduct.js'
import * as nightfall from './nightfall.js'
import * as basilica from './basilica.js'
import * as crossing from './crossing.js'
import * as caldera from './caldera.js'
import * as towers from './towers.js'
import * as rift from './rift.js'
import * as citadel from './citadel.js'

import { WORLDS } from '../core/worlds.js'

// Worlds with a real-terrain ground (see src/core/ground.js): the silverscreen landscape itself is the floor.
let groundFactory = null
export function setGroundFactory(fn) { groundFactory = fn }
const HINTS = {
  ember: { pos: [0, 1.3, -6.5], look: [0.4, 0.9, 0], fov: 32 },
  caldera: { pos: [2, 1.2, -8], look: [0, 1.2, 12], fov: 36 },
  crossing: { pos: [0.6, 1.3, -7], look: [0, 0.9, 8], fov: 36 },
  rift: { pos: [1.4, 1.5, -6], look: [0.2, 2.2, 22], fov: 36 },
  basilica: { pos: [0.2, 1.45, -6], look: [0.8, 0.9, 8], fov: 36 },
}

const MODULES = { ember, frost, switchback, observatory, viaduct, nightfall, basilica, crossing, caldera, towers, rift, citadel }
export const SET_IDS = Object.keys(MODULES)

export function buildSet(worldId, scene, opts = {}) {
  if (WORLDS[worldId]?.terrain && groundFactory && !opts.ownFloor) {
    const g = groundFactory(worldId, opts.ground || {})
    if (worldId === 'basilica') { const b = MODULES.basilica.build(opts); b.root.traverse((o) => { if (o.isMesh && /floor|ground|slab/i.test(o.name + (o.material?.name || ''))) o.visible = false }); g.root.add(b.root); g.props = b }
    if (scene) scene.add(g.root)
    return {
      id: worldId, root: g.root, ground: g, heightAt: g.heightAt, normalAt: g.normalAt,
      update: (t) => { g.props?.update?.(t); g.update() }, reset: () => g.reset(),
      camHint: HINTS[worldId] || { pos: [0, 1.4, -6], look: [0, 1, 6], fov: 36 }, riding: [0, 0, -1], sun: null, info: { terrain: true },
      triangles: () => triCount(g.root), dispose() { g.dispose(); if (g.root.parent) g.root.parent.remove(g.root) },
    }
  }
  const mod = MODULES[worldId]
  if (!mod) throw Error('no set for world ' + worldId)
  const s = mod.build(opts)
  s.root.name = 'set-' + worldId
  if (scene) scene.add(s.root)
  const nrm = normalFrom(s.heightAt)
  const set = {
    id: worldId,
    root: s.root,
    heightAt: s.heightAt,
    normalAt: s.normalAt || nrm,
    update: s.update || (() => {}),
    camHint: s.camHint,
    riding: s.riding || [0, 0, -1],
    sun: s.sun || null, // optional shadow camera hint { half, far }
    info: s.info || {},
    triangles: () => triCount(s.root),
    dispose() { s.dispose?.(); if (s.root.parent) s.root.parent.remove(s.root); disposeTree(s.root) },
  }
  set.update(opts.t ?? 0)
  return set
}
