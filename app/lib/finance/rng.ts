/** Seeded pseudo-random numbers so the sample data is the same on every visit. */

export function seedOf(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export interface Rng {
  next(): number
  int(min: number, max: number): number
  range(min: number, max: number): number
  pick<T>(arr: readonly T[]): T
  weighted<T>(arr: readonly T[], weight: (t: T) => number): T
  chance(p: number): boolean
}

export function rng(seed: number | string): Rng {
  let a = typeof seed === 'string' ? seedOf(seed) : seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min, max) => Math.floor(next() * (max - min + 1)) + min,
    range: (min, max) => next() * (max - min) + min,
    pick: (arr) => arr[Math.floor(next() * arr.length)]!,
    weighted(arr, weight) {
      const total = arr.reduce((s, t) => s + weight(t), 0)
      let x = next() * total
      for (const t of arr) {
        x -= weight(t)
        if (x <= 0) return t
      }
      return arr[arr.length - 1]!
    },
    chance: (p) => next() < p,
  }
}
