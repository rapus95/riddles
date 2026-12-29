import { describe, expect, it } from 'vitest';
import { checkVictory } from '../src/model/conflicts.ts';
import { computeSetupChecksums } from '../src/model/parser.ts';
import {
  createDocumentFromSetup,
  createEmptySetup,
  createMiniDemo,
  createPreset168,
  getMiniDemoSolution,
} from '../src/model/presets.ts';

describe('Zeitungs-Rätsel #168 preset', () => {
  it('has exact dimensions, fixed letters, barriers, word counts and balanced multisets', () => {
    const setup = createPreset168();
    expect(setup.rows).toBe(12);
    expect(setup.cols).toBe(14);
    expect(setup.fixedLetters).toEqual({
      '1,5': 'L',
      '9,3': 'R',
      '10,10': 'E',
    });
    expect(setup.vBarriers).toEqual(['3,1']);
    expect(setup.hBarriers).toEqual(['0,3', '4,4']);
    expect(createDocumentFromSetup(setup).schemaVersion).toBe(3);

    const cs = computeSetupChecksums(setup);
    expect(cs.gridCells).toBe(168);
    expect(cs.countH).toBe(35);
    expect(cs.countV).toBe(37);
    expect(cs.sumH).toBe(168);
    expect(cs.sumV).toBe(168);
    expect(cs.letterBalanceDiffs).toEqual([]);
    expect(cs.isBalanced).toBe(true);
  });
});

describe('Mini-Demo preset (4x4)', () => {
  it('is balanced and its included solution satisfies victory check', () => {
    const setup = createMiniDemo();
    expect(setup.rows).toBe(4);
    expect(setup.cols).toBe(4);
    const cs = computeSetupChecksums(setup);
    expect(cs.isBalanced).toBe(true);
    expect(cs.gridCells).toBe(16);

    const solution = getMiniDemoSolution();
    expect(solution.length).toBe(setup.words.length);

    const doc = {
      ...createDocumentFromSetup(setup),
      placements: solution,
    };
    const victory = checkVictory(doc);
    expect(victory.solved).toBe(true);
    expect(victory.conflictCount).toBe(0);
    expect(victory.uncoveredCells).toBe(0);
    expect(victory.totalCells).toBe(16);
  });
});

describe('Empty preset', () => {
  it('creates an empty grid with specified dimensions', () => {
    const empty = createEmptySetup(10, 12);
    expect(empty.rows).toBe(10);
    expect(empty.cols).toBe(12);
    expect(empty.words).toEqual([]);
    expect(empty.vBarriers).toEqual([]);
    expect(empty.hBarriers).toEqual([]);
    expect(empty.fixedLetters).toEqual({});
  });
});
