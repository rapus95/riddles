import type {
  BubbleMaxInfo,
  BubbleScenario,
  CombinatoricsBubble,
  Orientation,
  PuzzleSetup,
  ScenarioColumnEval,
  ScenarioInvariant,
  ScenarioMatrixEvaluation,
} from './types.ts';

const MAX_UNIQUE_PERMUTATIONS = 120;

export function canonicalizeSlots(slots: readonly number[]): readonly number[] {
  return slots
    .map((n) => Math.trunc(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => b - a);
}

export function compareBubbleMultisets(
  a: readonly number[],
  b: readonly number[],
): number {
  const ca = canonicalizeSlots(a);
  const cb = canonicalizeSlots(b);
  if (ca.length === 0 && cb.length === 0) return 0;
  if (ca.length === 0) return 1;
  if (cb.length === 0) return -1;
  const minLen = Math.min(ca.length, cb.length);
  for (let i = 0; i < minLen; i += 1) {
    const diff = (cb[i] ?? 0) - (ca[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return cb.length - ca.length;
}

export function sortBubblesCanonical(
  bubbles: readonly CombinatoricsBubble[],
): readonly CombinatoricsBubble[] {
  return [...bubbles].sort((a, b) => {
    if (a.orientation !== b.orientation) {
      return a.orientation === 'V' ? -1 : 1;
    }
    const cmp = compareBubbleMultisets(a.slots, b.slots);
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id);
  });
}

export function bubbleMultisetKey(
  orientation: Orientation,
  slots: readonly number[],
): string {
  return `${orientation}:${canonicalizeSlots(slots).join('+')}`;
}

export function sameMultiset(
  a: readonly number[],
  b: readonly number[],
): boolean {
  const ca = canonicalizeSlots(a);
  const cb = canonicalizeSlots(b);
  if (ca.length !== cb.length) return false;
  for (let i = 0; i < ca.length; i += 1) {
    if (ca[i] !== cb[i]) return false;
  }
  return true;
}

export function uniquePermutations(
  slots: readonly number[],
): readonly (readonly number[])[] {
  const canon = canonicalizeSlots(slots);
  if (canon.length <= 1) return [canon];

  const counts = new Map<number, number>();
  for (const len of canon) {
    counts.set(len, (counts.get(len) ?? 0) + 1);
  }
  const distinctDesc = Array.from(counts.keys()).sort((a, b) => b - a);
  const results: (readonly number[])[] = [];
  const current: number[] = [];

  const backtrack = (): void => {
    if (results.length >= MAX_UNIQUE_PERMUTATIONS) return;
    if (current.length === canon.length) {
      results.push([...current]);
      return;
    }
    for (const val of distinctDesc) {
      const rem = counts.get(val) ?? 0;
      if (rem <= 0) continue;
      counts.set(val, rem - 1);
      current.push(val);
      backtrack();
      current.pop();
      counts.set(val, rem);
      if (results.length >= MAX_UNIQUE_PERMUTATIONS) return;
    }
  };

  backtrack();
  return results;
}

function sameOrder(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function nextUniquePermutation(
  slots: readonly number[],
  currentOrder: readonly number[],
  direction: 1 | -1 = 1,
): readonly number[] {
  const perms = uniquePermutations(slots);
  if (perms.length <= 1) return perms[0] ?? canonicalizeSlots(slots);
  const idx = perms.findIndex((p) => sameOrder(p, currentOrder));
  if (idx === -1) return perms[0]!;
  const nextIdx = (idx + direction + perms.length) % perms.length;
  return perms[nextIdx]!;
}

function getLengthCounts(
  setup: PuzzleSetup,
  orientation: 'H' | 'V',
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const w of setup.words) {
    if (w.orientation !== orientation) continue;
    counts.set(w.length, (counts.get(w.length) ?? 0) + 1);
  }
  return counts;
}

export function computeBubbleMaxOccurrences(
  setup: PuzzleSetup,
  bubble: CombinatoricsBubble,
): BubbleMaxInfo {
  const lineCap = bubble.orientation === 'H' ? setup.rows : setup.cols;
  if (bubble.slots.length === 0) {
    return { maxCount: 0, wordCap: 0, lineCap, bottleneckLengths: [] };
  }

  const available = getLengthCounts(setup, bubble.orientation);
  const need = new Map<number, number>();
  for (const len of bubble.slots) {
    need.set(len, (need.get(len) ?? 0) + 1);
  }

  let wordCap = Infinity;
  let bottleneckLengths: number[] = [];

  for (const [len, req] of Array.from(need.entries()).sort((a, b) => a[0] - b[0])) {
    const have = available.get(len) ?? 0;
    const cap = Math.floor(have / req);
    if (cap < wordCap) {
      wordCap = cap;
      bottleneckLengths = [len];
    } else if (cap === wordCap) {
      bottleneckLengths.push(len);
    }
  }

  if (!Number.isFinite(wordCap)) wordCap = 0;
  const maxCount = Math.max(0, Math.min(wordCap, lineCap));

  return {
    maxCount,
    wordCap,
    lineCap,
    bottleneckLengths,
  };
}

export function evaluateBubbleScenario(
  setup: PuzzleSetup,
  bubbles: readonly CombinatoricsBubble[],
  scenario: BubbleScenario,
): ScenarioMatrixEvaluation {
  const targetMap = getLengthCounts(setup, scenario.orientation);
  const orientBubbles = bubbles.filter((b) => b.orientation === scenario.orientation);
  const allLengthsSet = new Set<number>(targetMap.keys());
  for (const b of orientBubbles) {
    for (const s of b.slots) allLengthsSet.add(s);
  }
  const allLengths = Array.from(allLengthsSet).sort((a, b) => a - b);

  const usedByLength = new Map<number, number>();
  let totalLinesUsed = 0;

  for (const b of orientBubbles) {
    const rawCount = scenario.counts[b.id] ?? 0;
    const count = Math.max(0, Math.trunc(rawCount));
    if (count === 0) continue;
    totalLinesUsed += count;
    for (const len of b.slots) {
      usedByLength.set(len, (usedByLength.get(len) ?? 0) + count);
    }
  }

  const totalLinesTarget = scenario.orientation === 'H' ? setup.rows : setup.cols;
  const columns: ScenarioColumnEval[] = allLengths.map((length) => {
    const used = usedByLength.get(length) ?? 0;
    const target = targetMap.get(length) ?? 0;
    return { length, used, target, delta: used - target };
  });

  const hasOverflow =
    totalLinesUsed > totalLinesTarget || columns.some((col) => col.delta > 0);
  const isExact =
    totalLinesUsed === totalLinesTarget &&
    columns.every((col) => col.delta === 0);

  return {
    totalLinesUsed,
    totalLinesTarget,
    columns,
    isExact,
    hasOverflow,
  };
}

export function computeScenarioInvariants(
  bubbles: readonly CombinatoricsBubble[],
  scenarios: readonly BubbleScenario[],
  setup: PuzzleSetup,
): readonly ScenarioInvariant[] {
  if (scenarios.length < 2) return [];
  const exactScenarios = scenarios.filter(
    (s) => evaluateBubbleScenario(setup, bubbles, s).isExact,
  );
  const pool = exactScenarios.length >= 2 ? exactScenarios : scenarios;
  const orientation = pool[0]?.orientation;
  if (!orientation) return [];

  const relevantBubbles = bubbles.filter((b) => b.orientation === orientation);
  const invariants: ScenarioInvariant[] = [];

  for (const b of relevantBubbles) {
    const first = Math.max(0, Math.trunc(pool[0]?.counts[b.id] ?? 0));
    const allMatch = pool.every((s) => Math.max(0, Math.trunc(s.counts[b.id] ?? 0)) === first);
    if (allMatch) {
      invariants.push({ bubbleId: b.id, count: first });
    }
  }

  return invariants;
}
