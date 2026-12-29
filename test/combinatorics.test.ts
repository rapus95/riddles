import { describe, expect, it } from 'vitest';
import {
  bubbleMultisetKey,
  canonicalizeSlots,
  compareBubbleMultisets,
  computeBubbleMaxOccurrences,
  computeScenarioInvariants,
  evaluateBubbleScenario,
  nextUniquePermutation,
  sameMultiset,
  sortBubblesCanonical,
  uniquePermutations,
} from '../src/model/combinatorics.ts';
import { createPreset168 } from '../src/model/presets.ts';
import type { BubbleScenario, CombinatoricsBubble } from '../src/model/types.ts';

describe('bubble combinatorics helpers', () => {
  it('computes max occurrences and bottleneck lengths on preset #168', () => {
    const setup = createPreset168();
    const b455: CombinatoricsBubble = { id: 'b455', orientation: 'H', slots: [4, 5, 5] };
    const b77: CombinatoricsBubble = { id: 'b77', orientation: 'H', slots: [7, 7] };
    const b644: CombinatoricsBubble = { id: 'b644', orientation: 'H', slots: [6, 4, 4] };
    const v444: CombinatoricsBubble = { id: 'v444', orientation: 'V', slots: [4, 4, 4] };

    // H has 13x4, 18x5, 2x6, 2x7, 12 rows
    expect(computeBubbleMaxOccurrences(setup, b455)).toEqual({
      maxCount: 9,
      wordCap: 9,
      lineCap: 12,
      bottleneckLengths: [5],
    });
    expect(computeBubbleMaxOccurrences(setup, b77)).toEqual({
      maxCount: 1,
      wordCap: 1,
      lineCap: 12,
      bottleneckLengths: [7],
    });
    expect(computeBubbleMaxOccurrences(setup, b644)).toEqual({
      maxCount: 2,
      wordCap: 2,
      lineCap: 12,
      bottleneckLengths: [6],
    });
    // V has 21x4, 14 cols
    expect(computeBubbleMaxOccurrences(setup, v444)).toEqual({
      maxCount: 7,
      wordCap: 7,
      lineCap: 14,
      bottleneckLengths: [4],
    });
  });

  it('evaluates exact and overflowing bubble count scenarios', () => {
    const setup = createPreset168();
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b77', orientation: 'H', slots: [7, 7] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
    ];

    const exactScenario: BubbleScenario = {
      id: 's1',
      name: 'Option A',
      orientation: 'H',
      counts: { b77: 1, b644: 2, b554: 9 },
    };
    const exactEval = evaluateBubbleScenario(setup, bubbles, exactScenario);
    expect(exactEval.totalLinesUsed).toBe(12);
    expect(exactEval.totalLinesTarget).toBe(12);
    expect(exactEval.isExact).toBe(true);
    expect(exactEval.hasOverflow).toBe(false);
    expect(exactEval.columns).toEqual([
      { length: 4, used: 13, target: 13, delta: 0 },
      { length: 5, used: 18, target: 18, delta: 0 },
      { length: 6, used: 2, target: 2, delta: 0 },
      { length: 7, used: 2, target: 2, delta: 0 },
    ]);

    const overflowScenario: BubbleScenario = {
      ...exactScenario,
      counts: { b77: 1, b644: 2, b554: 10 },
    };
    const overEval = evaluateBubbleScenario(setup, bubbles, overflowScenario);
    expect(overEval.isExact).toBe(false);
    expect(overEval.hasOverflow).toBe(true);
    expect(overEval.columns.find((c) => c.length === 5)?.delta).toBe(2);
  });

  it('finds shared invariants across exact scenarios', () => {
    const setup = createPreset168();
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b77', orientation: 'H', slots: [7, 7] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
      { id: 'b653', orientation: 'H', slots: [6, 4, 4] },
    ];
    const s1: BubbleScenario = {
      id: 's1',
      name: 'Option A',
      orientation: 'H',
      counts: { b77: 1, b644: 2, b554: 9, b653: 0 },
    };
    const s2: BubbleScenario = {
      id: 's2',
      name: 'Option B',
      orientation: 'H',
      counts: { b77: 1, b644: 1, b554: 9, b653: 1 },
    };
    const inv = computeScenarioInvariants(bubbles, [s1, s2], setup);
    expect(inv).toContainEqual({ bubbleId: 'b77', count: 1 });
    expect(inv).toContainEqual({ bubbleId: 'b554', count: 9 });
    expect(inv.some((x) => x.bubbleId === 'b644')).toBe(false);
    expect(inv.some((x) => x.bubbleId === 'b653')).toBe(false);
  });

  it('canonicalizes unordered multisets and computes unique permutations', () => {
    expect(canonicalizeSlots([4, 5, 0, -2, 5])).toEqual([5, 5, 4]);
    expect(bubbleMultisetKey('H', [4, 5, 5])).toBe(bubbleMultisetKey('H', [5, 4, 5]));
    expect(bubbleMultisetKey('H', [5, 5, 4])).not.toBe(bubbleMultisetKey('V', [5, 5, 4]));
    expect(sameMultiset([4, 5, 5], [5, 4, 5])).toBe(true);
    expect(sameMultiset([5, 5, 4], [5, 4, 4])).toBe(false);

    expect(uniquePermutations([5, 5, 4])).toEqual([
      [5, 5, 4],
      [5, 4, 5],
      [4, 5, 5],
    ]);
    expect(uniquePermutations([7, 7])).toEqual([[7, 7]]);
    expect(uniquePermutations([5, 4, 3]).length).toBe(6);

    const p1 = nextUniquePermutation([5, 5, 4], [5, 5, 4], 1);
    expect(p1).toEqual([5, 4, 5]);
    const p2 = nextUniquePermutation([5, 5, 4], p1, 1);
    expect(p2).toEqual([4, 5, 5]);
    const p3 = nextUniquePermutation([5, 5, 4], p2, 1);
    expect(p3).toEqual([5, 5, 4]);
    expect(nextUniquePermutation([5, 5, 4], [5, 5, 4], -1)).toEqual([4, 5, 5]);
  });

  it('sorts bubble multisets canonically descending with empty bubbles last', () => {
    expect(compareBubbleMultisets([7, 7], [6, 5, 3])).toBeLessThan(0);
    expect(compareBubbleMultisets([6, 5, 3], [6, 4, 4])).toBeLessThan(0);
    expect(compareBubbleMultisets([], [4, 4, 4, 2])).toBeGreaterThan(0);

    const unsorted: readonly CombinatoricsBubble[] = [
      { id: 'b5', orientation: 'H', slots: [4, 4, 4, 2] },
      { id: 'be', orientation: 'H', slots: [] },
      { id: 'b3', orientation: 'H', slots: [5, 5, 4] },
      { id: 'b2', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b4', orientation: 'H', slots: [6, 5, 3] },
      { id: 'b1', orientation: 'H', slots: [7, 7] },
      { id: 'bv', orientation: 'V', slots: [4, 4, 4] },
    ];
    const sorted = sortBubblesCanonical(unsorted);
    expect(sorted.map((b) => [b.orientation, b.slots])).toEqual([
      ['V', [4, 4, 4]],
      ['H', [7, 7]],
      ['H', [6, 5, 3]],
      ['H', [6, 4, 4]],
      ['H', [5, 5, 4]],
      ['H', [4, 4, 4, 2]],
      ['H', []],
    ]);
  });
});
