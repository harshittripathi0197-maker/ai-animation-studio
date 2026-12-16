/**
 * Deterministic seeded randomness.
 *
 * Rendering must never consume Math.random(): every procedural value is derived
 * from a named seed, so the same project + timestamp always yields the same frame.
 */

export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: small, fast, well-distributed 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RandomStream {
  private readonly nextValue: () => number;

  constructor(seed: string | number) {
    this.nextValue = mulberry32(typeof seed === 'number' ? seed >>> 0 : hashString(seed));
  }

  next(): number {
    return this.nextValue();
  }

  range(min: number, max: number): number {
    return min + this.nextValue() * (max - min);
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.min(items.length - 1, Math.floor(this.nextValue() * items.length))];
  }
}

/** Smooth, frame-rate independent 0..1 pulse used by idle breathing / blinking. */
export function pingPong(time: number, period: number): number {
  const cycle = (time % period) / period;
  return cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
}
