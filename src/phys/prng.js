// Seeded PRNG. mulberry32(seed) -> () => float in [0,1). hash32 mixes several ints into one seed.
export function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function hash32(a, b = 0, c = 0, d = 0) {
  let h = 2166136261 ^ a
  h = Math.imul(h ^ b, 16777619); h ^= h >>> 13
  h = Math.imul(h ^ c, 2246822519); h ^= h >>> 16
  h = Math.imul(h ^ d, 3266489917); h ^= h >>> 15
  return h >>> 0
}
