// NIGHTFALL — skyscraper rooftop 195 m above the city at dusk. Concrete deck with tar seams, low parapet
// (rideable cap), AC units with spinning fans, wooden water tower, lattice antenna with blinking aviation
// lights, ballast gravel, reflective puddles with moving ripples, lit facade below the edge.
// Roof: x in [-30,30], z in [-16,10.5]. Parapet cap runs along z=10.25 (and the other three edges).
import * as THREE from 'three'
import { driftPoints } from './common.js'
import { makeNoise, bakeSurface, groundMaterial, makeTerrain, scatter, mulberry32, smooth, clamp, lerp, TAU, worldUV, beams, radialAlpha, blobGeometry, tex, h2, colorGeo } from './common.js'

const N = makeNoise(31)
const X0 = -30, X1 = 30, Z0 = -16, Z1 = 10.5, PH = 0.55, PW = 0.5 // parapet height / width

export function build() {
  const root = new THREE.Group()
  const tile = 4.8

  // ---- concrete with tar expansion joints every 2.4 m
  const surf = bakeSurface({
    size: 1024, tile, normalGain: 1.2,
    height: (u, v) => {
      const pores = Math.max(0, N.noise(u * 240, v * 240, 240, 240) - 0.45) * -0.0016
      const agg = 0.0012 * N.noise(u * 120, v * 120, 120, 120)
      const du = Math.min(Math.abs(((u * 2) % 1) - 0.0), Math.abs(((u * 2) % 1) - 1)) * 2.4 // metres from joint
      const dv = Math.min(Math.abs(((v * 2) % 1) - 0.0), Math.abs(((v * 2) % 1) - 1)) * 2.4
      const d = Math.min(du, dv)
      const seam = -0.004 * (1 - smooth(0.0, 0.02, d)) + 0.0015 * smooth(0.02, 0.035, d) * (1 - smooth(0.035, 0.06, d))
      const wave = 0.003 * N.fbm(u * 5, v * 5, 3, 5, 5)
      return pores + agg + seam + wave
    },
    color: (u, v, h, cav, slope, o) => {
      const du = Math.min(((u * 2) % 1), 1 - ((u * 2) % 1)) * 2.4, dv = Math.min(((v * 2) % 1), 1 - ((v * 2) % 1)) * 2.4
      const d = Math.min(du, dv)
      const stain = 0.5 + 0.5 * N.fbm(u * 4 + 3, v * 4, 4, 4, 4)
      const sp = N.noise(u * 300, v * 300, 300, 300)
      const streak = 0.5 + 0.5 * N.noise(u * 6, v * 60, 6, 60)
      let k = 0.3 + 0.22 * stain + 0.06 * sp + 0.04 * N.noise(u * 90, v * 90, 90, 90) + 6 * cav - 0.08 * streak * stain
      const tar = 1 - smooth(0.006, 0.016, d)
      const tarStreak = tar * (0.45 + 0.4 * N.noise(u * 40, v * 40, 40, 40)) * (0.5 + 0.5 * stain)
      const g = k * (1 - tarStreak) + 0.06 * tarStreak
      o[0] = g * 0.95; o[1] = g * 0.97; o[2] = g
      o[3] = lerp(0.82, 0.5, tarStreak) + 0.1 * stain
    },
  })
  const mat = groundMaterial(surf, { key: 'night-roof', normalScale: 1.0, envMapIntensity: 0.7 })
  const puddles = [[3, 3.5, 2.6, 1.3], [-9, 5.5, 1.9, 1.1], [9, 7.6, 3.2, 0.9], [-2, -6, 1.4, 1.0], [15, -3, 2.2, 1.6], [-16, 0, 1.2, 0.7]]
  const heightAt = (x, z) => {
    let h = 0
    // parapet caps (rideable top)
    if (x > X0 - 0.3 && x < X1 + 0.3 && z > Z0 - 0.3 && z < Z1 + 0.3) {
      const wz = z > Z1 - PW && z < Z1 + 0.05, wzb = z < Z0 + PW && z > Z0 - 0.05
      const wx = x > X1 - PW && x < X1 + 0.05, wxb = x < X0 + PW && x > X0 - 0.05
      if (wz || wzb || wx || wxb) h = PH
    }
    return h
  }
  const terr = makeTerrain({
    cx: 0, cz: (Z0 + Z1) / 2, hx: (X1 - X0) / 2, hz: (Z1 - Z0) / 2, nx: 120, nz: 60, ax: 1, az: 1, height: () => 0, tile, material: mat,
    color: (x, z, y, dx, dz, c) => {
      let dark = 0
      for (const [px, pz, rx, rz] of puddles) { const d = Math.hypot((x - px) / (rx * 1.9), (z - pz) / (rz * 1.9)); dark = Math.max(dark, 1 - smooth(0.4, 1, d)) }
      const m = 0.85 + 0.3 * N.fbm(x * 0.07, z * 0.07, 4) + 0.1 * N.noise(x * 0.6, z * 0.6)
      const k = m * (1 - 0.5 * dark)
      c[0] = k; c[1] = k; c[2] = k * 1.02
    },
  })
  terr.receiveShadow = true
  root.add(terr)

  // ---- parapet walls (concrete, world UV), with a lip
  const wallGeos = []
  const addBox = (x0, y0, z0, x1, y1, z1) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
    worldUV(g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tile, [0.85, 0.85, 0.87])
    return g
  }
  const wallMat = groundMaterial(surf, { key: 'night-wall', normalScale: 1.0, mix: 0.5 })
  const parts = [
    addBox(X0 - 0.3, -0.05, Z1 - PW, X1 + 0.3, PH, Z1 + 0.05),
    addBox(X0 - 0.3, -0.05, Z0 - 0.05, X1 + 0.3, PH, Z0 + PW),
    addBox(X0 - 0.05, -0.05, Z0, X0 + PW, PH, Z1),
    addBox(X1 - PW, -0.05, Z0, X1 + 0.05, PH, Z1),
  ]
  const walls = new THREE.Mesh(mergeSimple(parts), wallMat)
  walls.castShadow = walls.receiveShadow = true
  root.add(walls)
  // cap lip (slightly proud, darker) along the front parapet
  const lip = new THREE.Mesh(new THREE.BoxGeometry(X1 - X0 + 0.7, 0.05, PW + 0.1), new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 0.85 }))
  lip.position.set(0, PH + 0.02, Z1 - PW / 2 + 0.03); lip.receiveShadow = true; root.add(lip)

  // ---- facade below the roof edge: dark wall with a window grid, a few lit
  const wd = new Uint8Array(256 * 256 * 4), we = new Uint8Array(256 * 256 * 4)
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const cx = Math.floor(i / 16), cy = Math.floor(j / 16)
    const inWin = i % 16 > 3 && i % 16 < 14 && j % 16 > 4 && j % 16 < 14
    const lit = h2(cx, cy, 9) > 0.78
    const k = (j * 256 + i) * 4
    const base = 28 + 10 * h2(i >> 2, j >> 2, 3)
    wd[k] = base; wd[k + 1] = base + 2; wd[k + 2] = base + 6; wd[k + 3] = 255
    if (inWin) { wd[k] = 10; wd[k + 1] = 14; wd[k + 2] = 22; if (lit) { const w = h2(cx, cy, 4) > 0.5; we[k] = w ? 255 : 170; we[k + 1] = w ? 190 : 200; we[k + 2] = w ? 110 : 255; } }
    we[k + 3] = 255
  }
  const facMap = tex(wd, 256, 256, true), facEm = tex(we, 256, 256, true)
  const facMat = new THREE.MeshStandardMaterial({ map: facMap, emissiveMap: facEm, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.6, metalness: 0.2 })
  const addFacade = (w, rx, ry, px, pz) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 120), facMat.clone())
    m.material.map = facMap.clone(); m.material.emissiveMap = facEm.clone()
    m.material.map.repeat.set(w / 12, 10); m.material.emissiveMap.repeat.set(w / 12, 10)
    m.material.map.needsUpdate = m.material.emissiveMap.needsUpdate = true
    m.position.set(px, -60, pz); m.rotation.y = ry; root.add(m)
  }
  addFacade(X1 - X0 + 0.7, 0, 0, 0, Z1 + 0.05)
  addFacade(X1 - X0 + 0.7, 0, Math.PI, 0, Z0 - 0.05)
  addFacade(Z1 - Z0, 0, Math.PI / 2, X1 + 0.05, (Z0 + Z1) / 2)
  addFacade(Z1 - Z0, 0, -Math.PI / 2, X0 - 0.05, (Z0 + Z1) / 2)

  // ---- tar patches and a worn safety line
  const patchMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const pr = mulberry32(8)
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(blobGeometry(0.5 + pr() * 1.4, 0.3 + pr() * 0.9, N, i, 28, 0.35), patchMat)
    m.position.set(X0 + 3 + pr() * 54, 0.002, Z0 + 2 + pr() * 22); m.rotation.y = pr() * TAU; m.receiveShadow = true; root.add(m)
  }
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xb59a2e, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  for (let i = 0; i < 24; i++) {
    if (h2(i, 3, 1) < 0.25) continue
    const len = 1.4 + h2(i, 5) * 0.9
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.12), lineMat)
    m.rotation.x = -Math.PI / 2; m.position.set(X0 + 2.5 + i * 2.4 + len * 0.1, 0.003, Z1 - 1.8); m.receiveShadow = true; root.add(m)
  }

  // ---- gravel ballast along the parapet foot and around the units
  const gg = new THREE.IcosahedronGeometry(1, 0)
  const gmat = new THREE.MeshStandardMaterial({ roughness: 0.9 })
  const gr = mulberry32(19)
  const gravel = scatter(gg, gmat, 5200, (i, d, c) => {
    const edge = gr() < 0.55
    let x, z
    if (edge) { x = X0 + 1 + gr() * 58; z = Z1 - PW - 0.1 - Math.pow(gr(), 1.8) * 1.8 }
    else { const patch = [[-12, 4], [14, 3], [-20, -8]][Math.floor(gr() * 3)]; x = patch[0] + (gr() - 0.5) * 7; z = patch[1] + (gr() - 0.5) * 5 }
    const s = 0.012 + gr() * 0.016
    d.position.set(x, s * 0.4, z); d.rotation.set(gr() * 6, gr() * 6, gr() * 6); d.scale.set(s, s * (0.6 + gr() * 0.4), s * (0.8 + gr() * 0.4))
    const g = 0.1 + gr() * 0.16; c.setRGB(g * 1.0, g * 0.97, g * 0.92); return true
  }, { cast: false })
  root.add(gravel)

  // ---- puddles with ripples, soft edge
  const ripple = bakeSurface({
    size: 256, tile: 2, normalGain: 1.0,
    height: (u, v) => 0.0016 * (N.fbm(u * 6, v * 6, 3, 6, 6) + 0.6 * N.noise(u * 18, v * 18, 18, 18)),
    color: (u, v, h, c, s, o) => { o[0] = o[1] = o[2] = 0.1 },
  })
  ripple.normal.repeat.set(1.2, 1.2)
  const alpha = radialAlpha(64, 0.5)
  const rc = document.createElement('canvas'); rc.width = 128; rc.height = 128
  { const g = rc.getContext('2d'), rr = mulberry32(5); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 40; i++) { const x = rr() * 128, w = 1 + rr() * 3, len = 20 + rr() * 80, y = rr() * 128; const c = [[255, 170, 90], [120, 160, 255], [255, 240, 210], [255, 90, 60]][Math.floor(rr() * 4)]; const gr = g.createLinearGradient(0, y - len / 2, 0, y + len / 2); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `rgba(${c[0]},${c[1]},${c[2]},${0.4 + rr() * 0.6})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y - len / 2, w, len) } }
  const glowTex = new THREE.CanvasTexture(rc); glowTex.colorSpace = THREE.SRGBColorSpace
  const pMat = new THREE.MeshStandardMaterial({ emissiveMap: glowTex, emissive: new THREE.Color(0.5, 0.5, 0.5), color: 0x04060a, roughness: 0.035, metalness: 0.0, normalMap: ripple.normal, normalScale: new THREE.Vector2(0.2, 0.2), alphaMap: alpha, transparent: true, opacity: 1, envMapIntensity: 1.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  pMat.customProgramCacheKey = () => 'night-puddle'
  puddles.forEach(([x, z, rx, rz], i) => {
    const m = new THREE.Mesh(blobGeometry(rx, rz, N, i + 3, 40, 0.25), pMat)
    m.position.set(x, 0.004, z); m.rotation.y = i * 0.9; m.renderOrder = 2; root.add(m)
  })

  // ---- steel + wood helpers
  const steel = new THREE.MeshStandardMaterial({ color: 0x585c63, roughness: 0.55, metalness: 0.7 })
  const paint = new THREE.MeshStandardMaterial({ color: 0x8a8d91, roughness: 0.5, metalness: 0.5 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.7, metalness: 0.3 })
  const wood = bakeSurface({
    size: 512, tile: 1, normalGain: 1,
    height: (u, v) => { const p = (u * 8) % 1; return -0.004 * Math.pow(1 - Math.min(p, 1 - p) * 2, 6) + 0.002 * N.fbm(u * 3, v * 40, 3, 3, 40) },
    color: (u, v, h, cav, s, o) => { const id = Math.floor(u * 8); const t = 0.5 + 0.5 * N.noise(u * 6, v * 50 + id * 3, 6, 50); const k = 0.2 + 0.14 * t + 0.07 * h2(id, 1); o[0] = k * 1.0; o[1] = k * 0.78; o[2] = k * 0.55; o[3] = 0.85 },
  })
  wood.map.repeat.set(7, 3); wood.normal.repeat.set(7, 3); wood.rough.repeat.set(7, 3)
  const woodMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normal, roughnessMap: wood.rough, roughness: 1 })
  const add = (m, castShadow = true) => { m.castShadow = castShadow; m.receiveShadow = true; root.add(m); return m }

  // water tower at (-15, 5): barrel tank on a steel stand
  const wt = new THREE.Group(); wt.position.set(-16, 0, 4.2); root.add(wt)
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.7, 3.4, 28, 1), woodMat); tank.position.y = 3.4 + 1.7 + 0.0; wt.add(tank)
  const roofC = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.1, 28), new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.9 })); roofC.position.y = 5.1 + 0.55 + 0.0; roofC.position.y = 3.4 + 3.4 + 0.55; wt.add(roofC)
  for (let i = 0; i < 5; i++) { const h = new THREE.Mesh(new THREE.TorusGeometry(1.62 + 0.04 * (i % 2 ? 0 : 1) + (i - 2) * 0.0, 0.035, 6, 40), steel); h.rotation.x = Math.PI / 2; h.position.y = 3.4 + 0.45 + i * 0.7; h.scale.setScalar(1 + (i === 2 ? 0.03 : 0) - Math.abs(i - 2) * 0.012); wt.add(h) }
  const legs = []
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; const px = Math.cos(a) * 1.5, pz = Math.sin(a) * 1.5; legs.push([[px * 1.05, 0, pz * 1.05], [px, 3.4, pz]]) }
  for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU, b = ((i + 1) / 6) * TAU, y0 = 0.3 + k * 1.05, f = (y) => 1.05 - 0.05 * (y / 3.4)
    legs.push([[Math.cos(a) * 1.5 * f(y0), y0, Math.sin(a) * 1.5 * f(y0)], [Math.cos(b) * 1.5 * f(y0 + 1.05), y0 + 1.05, Math.sin(b) * 1.5 * f(y0 + 1.05)]])
    legs.push([[Math.cos(b) * 1.5 * f(y0), y0, Math.sin(b) * 1.5 * f(y0)], [Math.cos(a) * 1.5 * f(y0 + 1.05), y0 + 1.05, Math.sin(a) * 1.5 * f(y0 + 1.05)]])
  }
  wt.add(beams(legs.map(([a, b], i) => [a, b, i < 6 ? 0.07 : 0.025]), 0.07, steel, 6))
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.1, 24), dark); deck.position.y = 3.4; wt.add(deck)
  // ladder
  const lad = []
  lad.push([[1.95, 0, 0.18], [1.75, 5.6, 0.18], 0.03], [[1.95, 0, -0.18], [1.75, 5.6, -0.18], 0.03])
  for (let i = 0; i < 18; i++) { const y = 0.3 + i * 0.3, x = 1.95 - 0.2 * (y / 5.6); lad.push([[x, y, -0.18], [x, y, 0.18], 0.02]) }
  wt.add(beams(lad, 0.03, steel))

  // AC units
  const fans = []
  const acMat = new THREE.MeshStandardMaterial({ color: 0x9a9c9a, roughness: 0.55, metalness: 0.35 })
  const makeAC = (x, z, ry, w, d, hh) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; root.add(g)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.25, d + 0.1), dark); foot.position.y = 0.125; g.add(foot)
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), acMat); body.position.y = 0.25 + hh / 2; g.add(body)
    const slats = []
    for (let i = 0; i < 13; i++) { const y = 0.45 + i * ((hh - 0.4) / 13); slats.push([[-w / 2 + 0.12, y, d / 2 + 0.03], [w / 2 - 0.12, y, d / 2 + 0.03], 0.018], [[-w / 2 + 0.12, y, -d / 2 - 0.03], [w / 2 - 0.12, y, -d / 2 - 0.03], 0.018]) }
    g.add(beams(slats, 0.02, dark, 4))
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, d) * 0.36, 0.04, 8, 28), steel); ring.rotation.x = Math.PI / 2; ring.position.y = 0.25 + hh + 0.01; g.add(ring)
    const grill = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.36, 28), new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.9, side: THREE.DoubleSide })); grill.rotation.x = -Math.PI / 2; grill.position.y = 0.25 + hh - 0.02; g.add(grill)
    const fan = new THREE.Group(); fan.position.y = 0.25 + hh - 0.01; g.add(fan)
    for (let b = 0; b < 5; b++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.01, 0.1), steel); bl.position.set(0.2, 0, 0); const holder = new THREE.Group(); holder.rotation.y = (b / 5) * TAU; bl.rotation.x = 0.25; holder.add(bl); fan.add(holder) }
    fans.push({ fan, dir: ry > 1 ? -1 : 1, spd: 14 + x * 0.1 })
    const bars = []
    for (let i = 0; i < 5; i++) bars.push([[-w * 0.3 + i * 0.0, 0.25 + hh, 0], [0, 0, 0]])
    g.children.forEach((c) => { c.castShadow = true; c.receiveShadow = true })
    return g
  }
  makeAC(12, 0.5, 0.12, 3.0, 1.8, 1.7)
  makeAC(17, 3.6, -0.2, 2.2, 1.6, 1.4)
  makeAC(-21, -4, 1.57, 2.6, 1.7, 1.5)
  // pipe run along the back parapet foot
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x70757a, roughness: 0.5, metalness: 0.6 })
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 22, 10), pipeMat); pipe.rotation.z = Math.PI / 2; pipe.position.set(6, 0.3, Z1 - PW - 0.35); add(pipe)
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.12), steel); s.position.set(-4 + i * 4, 0.15, Z1 - PW - 0.35); add(s) }
  // stair bulkhead with a lit door and a warm lamp
  const bulk = new THREE.Group(); bulk.position.set(-24, 0, -9); root.add(bulk)
  const bb = new THREE.Mesh(new THREE.BoxGeometry(5, 3.0, 3.6), wallMat); worldUV(bb.geometry, new THREE.Matrix4().makeTranslation(-24, 1.5, -9), tile, [0.8, 0.8, 0.82]); bb.position.set(0, 0, 0); bb.position.set(0, 0, 0)
  root.add((() => { const m = new THREE.Mesh(bb.geometry, wallMat); m.castShadow = m.receiveShadow = true; return m })())
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 1.1), new THREE.MeshStandardMaterial({ color: 0x2c3a2c, roughness: 0.6, metalness: 0.3 })); door.position.set(-21.5, 1.05, -9); add(door)
  const lampM = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.2, 1.4) })); lampM.position.set(-21.4, 2.5, -9); root.add(lampM)
  const lamp = new THREE.PointLight(0xffb060, 90, 22, 2); lamp.position.set(-20.8, 2.5, -9); root.add(lamp)
  const lamp2 = new THREE.PointLight(0xffa860, 60, 18, 2); lamp2.position.set(-13.5, 3.0, 6); root.add(lamp2)

  // antenna mast (triangular lattice) with two blinking aviation lights, plus the dish
  const mx = 24, mz = 6.6, MH = 26
  const mastP = []
  const tri = (y, r) => [0, 1, 2].map((i) => { const a = (i / 3) * TAU + 0.3; return [mx + Math.cos(a) * r, y, mz + Math.sin(a) * r] })
  const lvls = []
  for (let k = 0; k <= 13; k++) { const y = k * (MH / 13); lvls.push(tri(y, 0.7 - 0.45 * (y / MH))) }
  for (let k = 0; k < 13; k++) for (let i = 0; i < 3; i++) {
    mastP.push([lvls[k][i], lvls[k + 1][i], 0.035])
    mastP.push([lvls[k][i], lvls[k + 1][(i + 1) % 3], 0.014]); mastP.push([lvls[k][i], lvls[k][(i + 1) % 3], 0.014])
  }
  root.add(beams(mastP, 0.035, steel, 4))
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.05, 6, 6), steel); spire.position.set(mx, MH + 3, mz); add(spire)
  const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.05, 0.03) })
  const red1 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), redMat); red1.position.set(mx, MH + 6.1, mz); root.add(red1)
  const redMat2 = redMat.clone(); const red2 = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), redMat2); red2.position.set(mx, MH * 0.5, mz); root.add(red2)
  const redL = new THREE.PointLight(0xff1a10, 0, 45, 2); redL.position.set(mx, MH * 0.5 + 0.4, mz); root.add(redL)
  const redL2 = new THREE.PointLight(0xff1a10, 0, 45, 2); redL2.position.set(mx, MH + 5.8, mz); root.add(redL2)
  // guy wires
  const wires = []
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 1.1; wires.push([[mx, MH * 0.82, mz], [mx + Math.cos(a) * 9, 0.05, mz + Math.sin(a) * 9], 0.008]) }
  root.add(beams(wires.filter((w) => w[1][2] < Z1 - 0.5), 0.008, steel, 3))
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 2.2), dark); base.position.set(mx, 0.15, mz); add(base)

  // vent stacks
  for (let i = 0; i < 4; i++) {
    const x = -6 + i * 1.9, z = -10 + (i % 2) * 0.7
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.0 + (i % 3) * 0.3, 10), pipeMat); st.position.set(x, 0.55 + (i % 3) * 0.15, z); add(st)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.12, 12), steel); cap.position.set(x, 1.1 + (i % 3) * 0.3, z); add(cap)
  }


  // ---- grime: soot gradients at the parapet foot and under units, rust streaks below the pipe
  const gcv = document.createElement('canvas'); gcv.width = 8; gcv.height = 64
  { const g = gcv.getContext('2d'); const im = g.createImageData(8, 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 8; x++) { const a = Math.pow(1 - y / 63, 1.7); const k = (y * 8 + x) * 4; im.data[k + 3] = a * 255 } g.putImageData(im, 0, 0) }
  const grimeTex = new THREE.CanvasTexture(gcv)
  const grimeMat = new THREE.MeshBasicMaterial({ map: grimeTex, color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  grimeMat.customProgramCacheKey = () => 'night-grime'
  const grime = (cx, cz, len, wid, rotY) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), grimeMat); m.rotation.set(-Math.PI / 2, 0, rotY); m.position.set(cx, 0.004, cz); m.renderOrder = 1; root.add(m); return m }
  grime(0, Z1 - PW - 0.55, X1 - X0, 1.1, 0)
  grime(0, Z0 + PW + 0.55, X1 - X0, 1.1, Math.PI)
  ;[[12, 0.5, 4.6, 3.4], [17, 3.6, 4, 3.2], [-21, -4, 3.4, 4], [-16, 4.2, 4.8, 4.8]].forEach(([x, z, w, d]) => { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24), grimeMat); m.rotation.x = -Math.PI / 2; m.scale.set(w * 0.8, d * 0.8, 1); m.position.set(x, 0.004, z); m.renderOrder = 1; root.add(m) })

  // ---- cables: roof conduit runs on the deck, a sagging line tower->bulkhead, mast stay
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.6, metalness: 0.2 })
  const cable = (pts, r, seg = 40) => { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 5, false), cableMat); m.castShadow = true; root.add(m) }
  const sag = (a, b, drop, n = 6) => { const out = []; for (let i = 0; i <= n; i++) { const t = i / n; out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t) - drop * 4 * t * (1 - t), lerp(a[2], b[2], t)]) } return out }
  cable(sag([-16, 6.7, 4.2], [-24, 3.0, -9], 1.2), 0.012)
  cable(sag([-16, 6.2, 4.2], [-22, 3.0, -9], 0.9), 0.01)
  cable(sag([24, 20, 6.6], [30, 0.6, 10.5], 0.4), 0.008)
  cable([[12, 0.4, -0.5], [13, 0.03, -3], [4, 0.03, -6], [-8, 0.03, -8.5], [-19, 0.03, -9], [-21.4, 0.9, -9]], 0.03, 60)
  cable([[17, 0.4, 3], [16, 0.03, -1.5], [14, 0.03, -3], [13, 0.03, -3.4]], 0.025, 20)
  cable([[-6, 0.03, -9.5], [-4, 0.03, -9.3], [-2, 0.03, -9.8]], 0.02, 10)

  // ---- steam from the vent stacks, lit by the lamps
  const steams = []
  for (let i = 0; i < 4; i++) {
    const x = -6 + i * 1.9, z = -10 + (i % 2) * 0.7, y = 1.2 + (i % 3) * 0.3
    const st = driftPoints({ count: 70, area: [0.5, 3.2, 0.5], center: [x, y, z], wind: [0.5, 0, 0.1], rise: 1.1, size: 0.55, color: [0.8, 0.82, 0.88], opacity: 0.16, seed: 300 + i, swirl: 0.25, key: 'night-steam' })
    root.add(st); steams.push(st)
  }

  const reds = { a: 0, b: 0 }
  const update = (t) => {
    for (const f of fans) f.fan.rotation.y = f.dir * (t * f.spd)
    const pulse = (ph) => { const f = ((t / 1.6) + ph) % 1; return smooth(0, 0.04, f) * (1 - smooth(0.22, 0.34, f)) }
    reds.a = pulse(0); reds.b = pulse(0.5)
    redMat.color.setRGB(0.04 + 14 * reds.a, 0.0 + 0.4 * reds.a, 0.01 + 0.3 * reds.a)
    redMat2.color.setRGB(0.04 + 10 * reds.b, 0.0 + 0.3 * reds.b, 0.01 + 0.2 * reds.b)
    redL2.intensity = 520 * reds.a; redL.intensity = 380 * reds.b; for (const st of steams) st.userData.u.uTime.value = t
    ripple.normal.offset.set((t * 0.011) % 1, (t * 0.007) % 1)
  }
  return { root, heightAt, update, riding: [1, 0, 0], camHint: { pos: [-5, 1.7, 0.5], look: [3, 0.1, 10.5], fov: 36 }, sun: { half: 18 }, info: { roof: [X0, X1, Z0, Z1], parapetTop: PH } }
}

function mergeSimple(list) {
  let nv = 0, ni = 0
  list.forEach((g) => { nv += g.attributes.position.count; ni += g.index.count })
  const out = new THREE.BufferGeometry()
  for (const a of ['position', 'normal', 'uv', 'color']) {
    const sz = list[0].attributes[a].itemSize, arr = new Float32Array(nv * sz)
    let o = 0; list.forEach((g) => { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length })
    out.setAttribute(a, new THREE.BufferAttribute(arr, sz))
  }
  const idx = new Uint32Array(ni); let o = 0, base = 0
  list.forEach((g) => { for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base; base += g.attributes.position.count })
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}
