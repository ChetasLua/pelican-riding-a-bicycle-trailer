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

const MODULES = { ember, frost, switchback, observatory, viaduct, nightfall, basilica, crossing, caldera, towers, rift, citadel }
export const SET_IDS = Object.keys(MODULES)

export function buildSet(worldId, scene, opts = {}) {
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
