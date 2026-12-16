/**
 * Deterministic text → viseme track.
 *
 * This is a rule-based lip-sync planner, not an audio aligner: it turns the
 * dialogue string into phonetic mouth shapes and distributes them across the
 * scene's speaking window. The result is a timestamped phoneme track, which the
 * face rig samples every frame — the same text always produces the same mouth.
 */

export type Viseme =
  | 'REST'
  | 'AA'
  | 'EE'
  | 'IH'
  | 'OH'
  | 'OO'
  | 'UH'
  | 'MM'
  | 'FV'
  | 'TH'
  | 'L'
  | 'WQ';

export interface Phoneme {
  viseme: Viseme;
  start: number;
  end: number;
}

export type VisemeWeights = Partial<Record<Viseme, number>>;

const LETTER_VISEME: Record<string, Viseme> = {
  a: 'AA',
  e: 'EE',
  i: 'IH',
  o: 'OH',
  u: 'OO',
  y: 'IH',
  b: 'MM',
  p: 'MM',
  m: 'MM',
  f: 'FV',
  v: 'FV',
  l: 'L',
  w: 'WQ',
  q: 'WQ',
  wq: 'WQ',
  r: 'UH',
  s: 'EE',
  z: 'EE',
  c: 'EE',
  x: 'EE',
  j: 'EE',
  t: 'L',
  d: 'L',
  n: 'L',
  k: 'IH',
  g: 'IH',
  h: 'AA'
};

/** Relative durations: vowels are held longer than consonants. */
function weightOf(viseme: Viseme): number {
  if (viseme === 'REST') return 0.5;
  return viseme === 'AA' || viseme === 'EE' || viseme === 'OH' || viseme === 'OO' ? 1.15 : 0.72;
}

/** Turn text into visemes with unit durations (later scaled into a window). */
export function planVisemes(text: string): { viseme: Viseme; weight: number }[] {
  const plan: { viseme: Viseme; weight: number }[] = [];
  const words = text.toLowerCase().split(/\s+/);

  words.forEach((word, wordIndex) => {
    let index = 0;
    while (index < word.length) {
      const pair = word.slice(index, index + 2);
      let viseme: Viseme | null = null;
      if (pair === 'th') viseme = 'TH';
      else if (pair === 'sh' || pair === 'ch') viseme = 'EE';
      else if (pair === 'oo') viseme = 'OO';
      else if (pair === 'ee') viseme = 'EE';
      else if (pair === 'ea') viseme = 'EE';
      else if (pair === 'ou' || pair === 'ow') viseme = 'OH';
      if (viseme) index += 2;
      else {
        const char = word[index];
        viseme = LETTER_VISEME[char] ?? null;
        index += 1;
      }
      if (!viseme) continue;
      const previous = plan[plan.length - 1];
      if (previous && previous.viseme === viseme) {
        // Merge repeated shapes (double letters) into one longer mouth position.
        previous.weight += 0.25;
        continue;
      }
      plan.push({ viseme, weight: weightOf(viseme) });
    }

    if (wordIndex < words.length - 1) {
      plan.push({ viseme: 'REST', weight: 0.55 });
    }
  });

  return plan;
}

/**
 * Build a phoneme track fitted exactly into [from, to].
 * Word gaps are inserted so the mouth closes between words.
 */
export function buildPhonemeTrack(text: string, from: number, to: number): Phoneme[] {
  const plan = planVisemes(text);
  if (plan.length === 0 || to <= from) return [];

  const totalWeight = plan.reduce((sum, entry) => sum + entry.weight, 0);
  const scale = (to - from) / totalWeight;
  let cursor = from;
  return plan.map((entry) => {
    const start = cursor;
    cursor += entry.weight * scale;
    return { viseme: entry.viseme, start, end: cursor };
  });
}

/**
 * Sample the track at time `t`. Each viseme contributes a triangular window with
 * a short fade, and the weights are normalised, so transitions are smooth and
 * reproducible without any state.
 */
export function sampleVisemes(track: Phoneme[], t: number, fade = 0.045): VisemeWeights {
  if (track.length === 0) return {};
  const weights: VisemeWeights = {};
  let total = 0;

  for (const phoneme of track) {
    const center = (phoneme.start + phoneme.end) / 2;
    const half = Math.max(0.001, (phoneme.end - phoneme.start) / 2 + fade);
    const value = Math.max(0, 1 - Math.abs(t - center) / half);
    if (value <= 0) continue;
    weights[phoneme.viseme] = (weights[phoneme.viseme] ?? 0) + value;
    total += value;
  }

  if (total <= 0) return {};
  for (const key of Object.keys(weights) as Viseme[]) {
    weights[key] = (weights[key] ?? 0) / total;
  }
  return weights;
}

/** Convenience for tests / diagnostics: a compact human-readable track. */
export function describeTrack(track: Phoneme[]): string {
  return track
    .filter((phoneme) => phoneme.viseme !== 'REST')
    .map((phoneme) => `${phoneme.viseme}@${phoneme.start.toFixed(2)}`)
    .join(' ');
}
