// Bicycle dynamics for a ridden bike on a heightfield, with a hand-off to rigid.js for crashes.
// State: {x,y,z,yaw,pitch,lean,leanRate,steer,speed,crank,wheelF,wheelR,bumpY,fallen}.
// Conventions: bike faces +Z (yaw 0), left = +X. lean > 0 leans to the rider's RIGHT (rotation about +Z). steer > 0 turns LEFT.
import * as THREE from 'three'
import { mulberry32 } from './prng.js'
import { supportTable, axleHeight } from './wheelshape.js'
import { RigidWorld, Shapes } from './rigid.js'
const { Vector3, Quaternion } = THREE
export const BIKESIM_DT = 1 / 240
const G = 9.81
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t

export function createBikeSim(o = {}) {
  const p = {
    wheelRadius: o.wheelRadius ?? 0.25, wheelbase: o.wheelbase ?? 0.85, comHeight: o.comHeight ?? 0.62, comBack: o.comBack ?? 0.42,
    gear: o.gear ?? 2.0, // wheel revs per crank rev
    maxSpeed: o.maxSpeed ?? 6.5, accel: o.accel ?? 2.6, fixed: o.fixed ?? false, seed: o.seed ?? 1,
    maxSteer: 0.62,
  }
  const rand = mulberry32(p.seed * 7919 + 13)
  const ground = o.ground || (() => FLAT)
  const FLAT = { y: 0, nx: 0, ny: 1, nz: 0 }
  const S = {
    x: o.x ?? 0, y: 0, z: o.z ?? 0, yaw: o.yaw ?? 0, pitch: 0, lean: o.lean ?? 0, leanRate: 0, steer: 0, speed: o.speed ?? 0,
    crank: 0, wheelF: o.phaseF ?? 0, wheelR: 0, bumpY: 0, bumpV: 0, pitchBump: 0, fallen: false, clunk: 0, time: 0, roundness: o.roundness ?? 1, yawRate: 0,
  }
  // sensing delay line
  const BUF = 128
  const bufPhi = new Float32Array(BUF), bufW = new Float32Array(BUF)
  let bi = 0
  let noise = 0, steerCmd = 0, acc = 0
  let tbl = supportTable(S.roundness, p.wheelRadius)
  const sim = {
    state: S, params: p, onClunk: null,
    setRoundness(r) { S.roundness = r; tbl = supportTable(r, p.wheelRadius) },
    reset(st = {}) { Object.assign(S, { leanRate: 0, steer: 0, fallen: false, bumpY: 0, bumpV: 0, clunk: 0 }, st); bufPhi.fill(0); bufW.fill(0); noise = 0; steerCmd = 0 },
    step(dt, inp = {}) { acc += dt; let n = 0; while (acc >= BIKESIM_DT - 1e-9) { sub(BIKESIM_DT, inp); acc -= BIKESIM_DT; n++ } return n },
    applyTo, toRigid, headingVector,
  }
  function headingVector(out = new Vector3()) { return out.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)) }

  function sub(h, inp) {
    S.time += h
    const skill = inp.skill ?? 1
    const v = S.speed
    const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), L = p.wheelbase
    const gR = ground(S.x - fx * L / 2, S.z - fz * L / 2), gF = ground(S.x + fx * L / 2, S.z + fz * L / 2)
    S.y = (gR.y + gF.y) / 2
    S.pitch = Math.atan2(gF.y - gR.y, L)
    // ---- speed ----
    let pedal = inp.pedal ?? 0, brake = inp.brake ?? 0
    if (inp.targetSpeed !== undefined) { pedal = clamp((inp.targetSpeed - v) * 1.2, 0, 1); brake = Math.max(brake, clamp((v - inp.targetSpeed) * 0.9, 0, 1)) }
    if (S.fallen) { pedal = 0; brake = Math.max(brake, 0.4) }
    const sl = Math.sin(S.pitch)
    let a = pedal * p.accel * clamp(1 - v / p.maxSpeed, 0, 1) - 0.012 * v * Math.abs(v) - (v > 0.01 ? 0.07 : 0) - G * sl - brake * 4.2 * (v > 0 ? 1 : 0)
    S.speed = Math.max(0, v + a * h)
    if (S.speed < 0.003 && a <= 0) S.speed = 0
    // ---- balance ----
    const vv = S.speed
    if (!S.fallen) {
      const kappa = (inp.steer ?? 0) * 0.5
      const dEq = Math.atan(kappa * L)
      const phiDes = clamp(-(vv * vv / (G * L)) * dEq, -0.5, 0.5)
      // sensing delay
      const delay = Math.round(lerp(0.22, 0.015, skill) / h)
      const k = (bi - Math.min(delay, BUF - 1) + BUF) % BUF
      bufPhi[bi] = S.lean; bufW[bi] = S.leanRate; bi = (bi + 1) % BUF
      const phiS = bufPhi[k], wS = bufW[k]
      const kp = lerp(0.9, 4.4, skill), kd = lerp(0.05, 0.95, skill)
      // noise (OU process), bigger for unskilled riders
      noise += (-noise * 6 + (rand() - 0.5) * 80) * h
      const cmd = dEq - (kp * (phiS - phiDes) + kd * wS) + noise * (1 - skill) * 0.55
      steerCmd = clamp(cmd, -p.maxSteer, p.maxSteer)
      const tau = lerp(0.3, 0.05, skill)
      let ds = (steerCmd - S.steer) / tau
      ds = clamp(ds, -9, 9)
      const prevSteer = S.steer
      S.steer = clamp(S.steer + ds * h, -p.maxSteer, p.maxSteer)
      const dd = (S.steer - prevSteer) / h
      const hh = p.comHeight
      const A = G / hh, B = (vv * vv) / (hh * L), C = (0.4 * vv) / (hh * L)
      let acc2 = A * Math.sin(S.lean) + (B * S.steer + C * dd) * Math.cos(S.lean)
      // a trained rider puts a foot down when nearly stopped
      if (vv < 0.5 && skill > 0.35) acc2 -= (34 * S.lean + 9 * S.leanRate) * (1 - vv / 0.5)
      // disturbance from skill-dependent wobble + rough ground
      acc2 += noise * (1 - skill) * 0.9
      S.leanRate += acc2 * h; S.lean += S.leanRate * h
      S.leanRate *= 1 - 0.1 * h
      if (Math.abs(S.lean) > 1.22) S.fallen = true
    } else {
      // after falling the sim only coasts; toRigid() should have taken over
      S.leanRate += (G / p.comHeight) * Math.sin(S.lean) * h; S.lean += S.leanRate * h
    }
    // ---- heading / position ----
    S.yawRate = S.fallen ? 0 : (S.speed * Math.tan(S.steer * 0.9)) / L
    S.yaw += S.yawRate * h
    S.x += Math.sin(S.yaw) * S.speed * h; S.z += Math.cos(S.yaw) * S.speed * h
    // ---- wheels, bump (square wheels) ----
    const HR = axleHeight(tbl, S.wheelR), HF = axleHeight(tbl, S.wheelF)
    S.wheelR += (S.speed / HR) * h; S.wheelF += (S.speed / HF) * h
    const minH = tbl[0] < tbl[tbl.length >> 1] ? tbl[0] : tbl[tbl.length >> 1]
    const dR = HR - minH, dF = HF - minH
    const T = (dR + dF) * 0.5
    if (T < 1e-4 && Math.abs(S.bumpY) < 1e-4) { S.bumpY = 0; S.bumpV = 0; S.pitchBump = 0 }
    else {
      let aV = -G
      if (S.bumpY < T) {
        const kc = 26000, cd = 150
        if (S.bumpV < -0.25) { const imp = -S.bumpV; if (imp > S.clunk) { S.clunk = imp; sim.onClunk && sim.onClunk(imp, S) } }
        aV += kc * (T - S.bumpY) - cd * S.bumpV * (S.bumpV < 0 ? 1 : 0.5)
      }
      S.bumpV += aV * h; S.bumpY += S.bumpV * h
      if (S.bumpY < 0) { S.bumpY = 0; if (S.bumpV < 0) S.bumpV = 0 }
      S.pitchBump = (dF - dR) / L * 0.8
    }
    S.clunk *= 1 - 12 * h
    // crank
    if (p.fixed) S.crank = S.wheelF
    else if (pedal > 0.05) S.crank += (S.speed / HR / p.gear) * h
  }

  // ---- write onto a bike (createBike result) or any Object3D ----
  const qYaw = new Quaternion(), qPitch = new Quaternion(), qRoll = new Quaternion(), AX = new Vector3(1, 0, 0), AZ = new Vector3(0, 0, 1), AY = new Vector3(0, 1, 0)
  function applyTo(target) {
    const obj = target.object || target
    obj.position.set(S.x, S.y + S.bumpY, S.z)
    qYaw.setFromAxisAngle(AY, S.yaw); qPitch.setFromAxisAngle(AX, -(S.pitch + S.pitchBump)); qRoll.setFromAxisAngle(AZ, S.lean)
    obj.quaternion.copy(qYaw).multiply(qPitch).multiply(qRoll)
    if (target.set) target.set({ steer: S.steer, crank: S.crank, wheelF: S.wheelF, wheelR: S.wheelR, wheelRoundness: S.roundness })
  }

  // ---- crash hand-off ----
  // Creates rigid bodies for the bike (rear frame, front frame+fork+bars, two wheels) and optionally a rider.
  // Bodies are expressed in the bike root frame (origin = ground point under the bike), so detached bike parts can be synced 1:1.
  function toRigid(world, opts = {}) {
    const spec = opts.spec || KID_SPEC
    obj0.position.set(S.x, S.y + S.bumpY, S.z)
    qYaw.setFromAxisAngle(AY, S.yaw); qPitch.setFromAxisAngle(AX, -(S.pitch + S.pitchBump)); qRoll.setFromAxisAngle(AZ, S.lean)
    obj0.quaternion.copy(qYaw).multiply(qPitch).multiply(qRoll)
    obj0.updateMatrix()
    const fwd = new Vector3(0, 0, 1).applyQuaternion(obj0.quaternion), axle = new Vector3(1, 0, 0).applyQuaternion(obj0.quaternion)
    const vC = fwd.clone().multiplyScalar(S.speed)
    const wBody = new Vector3(0, S.yawRate, 0).addScaledVector(fwd, S.leanRate)
    const mk = (name, shapes, mass, extra = {}) => {
      const b = world.addBody({ name, shapes, mass, pos: obj0.position.clone(), quat: obj0.quaternion.clone(), object: opts.objects?.[name], restitution: 0.3, friction: 0.55, linDamp: 0.05, angDamp: 0.1, ...extra })
      const r = b.pos.clone().sub(obj0.position)
      b.vel.copy(vC).add(new Vector3().crossVectors(wBody, r)); b.ang.copy(wBody)
      return b
    }
    const wheelShape = (z) => Shapes.wheel(p.wheelRadius - 0.026, 0.026, 'x', new Vector3(0, p.wheelRadius, z))
    const rear = mk('rear', spec.rear.map((c) => Shapes.capsule(new Vector3(...c.a), new Vector3(...c.b), c.r)), 3.2)
    const front = mk('front', spec.front.map((c) => Shapes.capsule(new Vector3(...c.a), new Vector3(...c.b), c.r)), 2.0)
    const wheelR = mk('wheelR', [wheelShape(-p.wheelbase / 2)], 1.4, { restitution: 0.4, friction: 0.9, rollRes: 0.2, linDamp: 0.01, angDamp: 0.01 })
    const wheelF = mk('wheelF', [wheelShape(p.wheelbase / 2)], 1.4, { restitution: 0.4, friction: 0.9, rollRes: 0.2, linDamp: 0.01, angDamp: 0.01 })
    const spin = (S.speed / p.wheelRadius)
    wheelR.ang.addScaledVector(axle, spin); wheelF.ang.addScaledVector(axle, spin)
    const W = (x, y, z) => new Vector3(x, y, z).applyQuaternion(obj0.quaternion).add(obj0.position)
    const bodies = { rear, front, wheelR, wheelF }
    const joints = {}
    joints.weld = world.addJoint('weld', rear, front, W(0, 0.46, 0.0), null, { breakForce: opts.weldBreak ?? Infinity, breakTorque: opts.weldTorque ?? Infinity })
    joints.hR = world.addJoint('hinge', rear, wheelR, W(0, p.wheelRadius, -p.wheelbase / 2), axle, { breakForce: opts.axleBreak ?? Infinity })
    joints.hF = world.addJoint('hinge', front, wheelF, W(0, p.wheelRadius, p.wheelbase / 2), axle, { breakForce: opts.axleBreak ?? Infinity })
    if (opts.rider) {
      const rd = opts.rider
      const h = rd.height ?? 0.7, r = rd.radius ?? 0.13
      const base = new Vector3(0, 0.66, -0.2)
      const bodyShapes = [Shapes.capsule(new Vector3(0, 0, 0), new Vector3(0, h * 0.55, 0.05), r), Shapes.capsule(new Vector3(0, h * 0.55, 0.05), new Vector3(0, h * 0.8, 0.12), r * 0.8)]
      const rider = mk('rider', bodyShapes, rd.mass ?? 18, { friction: 0.7, restitution: 0.15 })
      // place at saddle (rider shapes are in bike frame: translate body)
      rider.pos.copy(rider.com).applyQuaternion(obj0.quaternion).add(base.clone().applyQuaternion(obj0.quaternion)).add(obj0.position)
      const rr = rider.pos.clone().sub(obj0.position)
      rider.vel.copy(vC).add(new Vector3().crossVectors(wBody, rr))
      rider._updateDerived()
      joints.seat = world.addJoint('ball', rear, rider, W(base.x, base.y, base.z), null, { breakForce: rd.breakForce ?? 650, beta: 0.15 })
      bodies.rider = rider
    }
    if (opts.kick) { // collision hand-off: impulse (N s) applied to the front frame and the rider
      front.applyImpulse(front.pos, opts.kick); if (bodies.rider) bodies.rider.applyImpulse(bodies.rider.pos, opts.kick.clone().multiplyScalar(0.5))
    }
    return { bodies, joints, snap() { joints.weld.break() }, bike: opts.bike }
  }
  const obj0 = new THREE.Object3D()
  return sim
}

// Kid bike collision proxies in bike-root coordinates (metres).
export const KID_SPEC = {
  rear: [
    { a: [0, 0.27, -0.095], b: [0, 0.60, -0.19], r: 0.022 },   // seat tube + post
    { a: [0, 0.25, -0.425], b: [0, 0.27, -0.095], r: 0.02 },    // chain stays
    { a: [0, 0.625, -0.13], b: [0, 0.625, -0.30], r: 0.05 },    // saddle
    { a: [0.12, 0.27, -0.095], b: [-0.12, 0.27, -0.095], r: 0.02 }, // cranks
  ],
  front: [
    { a: [0, 0.66, 0.235], b: [0, 0.25, 0.425], r: 0.022 },     // head tube + fork
    { a: [0.26, 0.85, 0.17], b: [-0.26, 0.85, 0.17], r: 0.02 }, // bars
    { a: [0, 0.60, 0.25], b: [0, 0.85, 0.17], r: 0.02 },        // stem
    { a: [0, 0.58, 0.26], b: [0, 0.49, -0.12], r: 0.02 },       // top tube
    { a: [0, 0.52, 0.28], b: [0, 0.38, 0.1], r: 0.022 },        // down tube (front half)
  ],
}

// keyboard helper for the interactive RIDE mode: WASD / arrows, space = brake
export function createKeyInput(target = window) {
  const keys = new Set()
  const down = (e) => { keys.add(e.code); if (e.code === 'Space') e.preventDefault() }
  const up = (e) => keys.delete(e.code)
  target.addEventListener('keydown', down); target.addEventListener('keyup', up)
  const inp = {
    skill: 1, pedal: 0, steer: 0, brake: 0,
    poll() {
      inp.pedal = keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0
      inp.brake = keys.has('ArrowDown') || keys.has('KeyS') || keys.has('Space') ? 1 : 0
      inp.steer = (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0) - (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0)
      return inp
    },
    detach() { target.removeEventListener('keydown', down); target.removeEventListener('keyup', up) },
  }
  return inp
}
