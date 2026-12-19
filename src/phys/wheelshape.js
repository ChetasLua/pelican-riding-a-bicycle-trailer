// Wheel outline family shared by the bike mesh and the bike simulation.
// roundness 1 = circle, 0 = rounded square. Outline is a superellipse |x/R|^n + |y/R|^n = 1 where R is the
// half-width (flat side distance), so a square wheel still has the same "tyre radius" on its flats and its
// corners stick out to R * 2^(1/2 - 1/n).
export function roundnessToN(roundness) {
  const r = Math.min(1, Math.max(0, roundness))
  const s = r * r * (3 - 2 * r)
  return 2 + (1 - s) * 7.5 // n: 9.5 (squarish) .. 2 (circle)
}
export function radialAt(alpha, n, R) {
  const c = Math.abs(Math.cos(alpha)), s = Math.abs(Math.sin(alpha))
  return R / Math.pow(Math.pow(c, n) + Math.pow(s, n), 1 / n)
}
// support function: distance from the wheel centre to its lowest point when the wheel is rotated by theta
// (this is the axle height above flat ground).
const TAB = 256
const cache = new Map()
export function supportTable(roundness, R) {
  const key = (Math.round(roundness * 1000)) + ':' + R
  let t = cache.get(key)
  if (t) return t
  const n = roundnessToN(roundness)
  t = new Float32Array(TAB + 1)
  const M = 360
  for (let i = 0; i <= TAB; i++) {
    const th = (i / TAB) * (Math.PI / 2) // square symmetry; circle is constant
    let best = 0
    for (let k = 0; k < M; k++) {
      const a = (k / M) * Math.PI * 2
      const v = radialAt(a, n, R) * Math.cos(a - th)
      if (v > best) best = v
    }
    t[i] = best
  }
  if (cache.size > 64) cache.clear()
  cache.set(key, t)
  return t
}
export function axleHeight(table, theta) {
  const q = Math.PI / 2
  let u = ((theta % q) + q) % q
  const f = (u / q) * TAB
  const i = Math.floor(f)
  const fr = f - i
  return table[i] * (1 - fr) + table[Math.min(TAB, i + 1)] * fr
}
