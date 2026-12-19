// RIDE MODE — after the trailer (or press R): you ride the pelican's bike in the desert with the same
// bicycle dynamics the film uses. W/↑ pedal, S/↓ brake, A/D or ←/→ steer, Space ring the bell,
// 1 = square wheels, 2 = round wheels, Enter = get back up, Esc = back to the film.
import * as THREE from 'three'

export async function startRide(dir, opts = {}) {
  const k = dir.k, kit = k.kit, stage = dir.stage
  const world = 'ember'
  const scene = new THREE.Scene()
  const set = k.sets?.buildSet ? k.sets.buildSet(world, scene, { ride: true }) : null
  const heightAt = set?.heightAt || (() => 0)
  const normalAt = set?.normalAt
  const lights = kit.worldLights(stage, scene, world, { focus: [0, 0, 0], shadowSize: 8 })
  const pel = k.pelican?.createPelican ? k.pelican.createPelican({ variant: 'hero', seed: 3 }) : null
  const bike = k.bike?.createBike ? k.bike.createBike({ kind: 'kid', seed: 3 }) : null
  if (pel) scene.add(pel.object)
  if (bike) scene.add(bike.object)
  const ground = (x, z) => {
    const y = heightAt(x, z)
    const n = new THREE.Vector3(0, 1, 0)
    if (normalAt) normalAt(x, z, n)
    return { y, nx: n.x, ny: n.y, nz: n.z }
  }
  let sim = k.bikesim.createBikeSim({ ground, x: 0, z: -6, yaw: 0, seed: 5 })
  let rigid = null, crashed = null, crashT = 0
  const keys = new Set()
  const onKey = (e) => {
    if (e.type === 'keydown') keys.add(e.code); else keys.delete(e.code)
    if (e.type !== 'keydown') return
    if (e.code === 'Digit1') sim.setRoundness(0)
    if (e.code === 'Digit2') sim.setRoundness(1)
    if (e.code === 'Space') { e.preventDefault(); bellAt = clock }
    if (e.code === 'Enter') respawn()
    if (e.code === 'Escape') stop()
  }
  addEventListener('keydown', onKey); addEventListener('keyup', onKey)
  const ac = new AudioContext()
  let bellAt = -1, clock = 0, lastClunk = 0
  const ping = (f, d = 0.6, g = 0.12) => { const o = ac.createOscillator(), a = ac.createGain(); o.frequency.value = f; a.gain.setValueAtTime(g, ac.currentTime); a.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d); o.connect(a); a.connect(ac.destination); o.start(); o.stop(ac.currentTime + d) }
  sim.onClunk = (imp) => { if (clock - lastClunk > 0.08) { lastClunk = clock; ping(180 + 40 * Math.random(), 0.15, Math.min(0.25, imp * 0.2)) } }
  function respawn() {
    const s = sim.state
    if (rigid) { rigid = null; crashed = null; bike?.reattach() }
    sim = k.bikesim.createBikeSim({ ground, x: s.x, z: s.z, yaw: s.yaw, seed: 5, roundness: s.roundness })
    sim.onClunk = (imp) => { if (clock - lastClunk > 0.08) { lastClunk = clock; ping(180, 0.15, Math.min(0.25, imp * 0.2)) } }
    if (bike) bike.object.visible = true
  }
  let running = true
  function stop() { running = false; removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); ac.close(); opts.onExit?.() }
  const cam = stage.camera
  const camPos = new THREE.Vector3(0, 2, 4), look = new THREE.Vector3()
  const anchors = {}
  let last = performance.now()
  pel?.reset?.()
  const frame = () => {
    if (!running) return
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt
    if (bellAt >= 0 && clock - bellAt < dt * 1.5) { ping(1720, 1.0); setTimeout(() => ping(1720, 1.0), 160) }
    const inp = {
      pedal: keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0,
      brake: keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0,
      steer: (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0),
      skill: 0.92,
    }
    const s = sim.state
    if (!rigid) {
      sim.step(dt, inp)
      if (bike) sim.applyTo(bike)
      if (s.fallen && k.rigid && bike) {
        rigid = new k.rigid.RigidWorld({ ground })
        try { crashed = sim.toRigid(rigid, { objects: bike.detach(scene), rider: { height: 0.7 } }) } catch (e) { console.warn(e); rigid = null }
        crashT = clock
      }
    } else {
      rigid.advance(dt)
      rigid.sync()
      const rb = crashed?.bodies?.rider
      if (rb && pel) { pel.object.position.copy(rb.pos).add(new THREE.Vector3(0, -0.35, 0)); pel.object.quaternion.copy(rb.quat) }
      if (clock - crashT > 3) respawn()
    }
    if (bike && pel) {
      bike.update?.(dt)
      bike.anchors(anchors)
      if (!rigid) { pel.object.position.copy(bike.object.position); pel.object.quaternion.copy(bike.object.quaternion) }
      pel.update(dt, {
        action: rigid ? 'tumble' : 'ride', ride: rigid ? null : anchors, lean: s.lean,
        emotion: rigid ? { pain: 1, shock: 0.6 } : { joy: Math.min(1, s.speed / 4), fear: Math.min(1, Math.abs(s.lean) * 1.5) },
        bill: rigid ? 0.6 : 0.1 + 0.2 * Math.min(1, s.speed / 5), wing: { L: { spread: 0.05 }, R: { spread: 0.05 } },
      })
    }
    set?.update?.(clock)
    // chase camera
    const fwd = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw))
    const target = new THREE.Vector3(s.x, s.y, s.z)
    const want = target.clone().addScaledVector(fwd, -3.6).add(new THREE.Vector3(0, 1.5, 0))
    want.y = Math.max(want.y, heightAt(want.x, want.z) + 0.6)
    camPos.lerp(want, 1 - Math.exp(-dt * 3))
    look.lerp(target.clone().add(new THREE.Vector3(0, 0.7, 0)).addScaledVector(fwd, 1.2), 1 - Math.exp(-dt * 6))
    kit.aim(cam, camPos, look, 42)
    lights.follow(target)
    dir.overlay.begin()
    const g = dir.overlay.g
    g.font = '26px ui-monospace, monospace'; g.fillStyle = 'rgba(255,255,255,0.8)'
    g.fillText('RIDE MODE   W pedal · S brake · A/D steer · Space bell · 1 square wheels · 2 round · Enter get up · Esc film', 120, 1010)
    g.fillText(`${(s.speed * 3.6).toFixed(1)} km/h`, 120, 160)
    dir.overlay.end()
    stage.render({ world, scene, camera: cam, time: clock, samples: 1 }, { overlay: dir.overlay.texture, time: clock, bars: 0.0, exposure: 1, fade: 0, flash: 0, glitch: 0 })
    requestAnimationFrame(frame)
  }
  frame()
  return { stop }
}
