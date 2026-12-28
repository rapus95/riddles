import { describe, expect, it } from 'vitest';
import {
  checkVictory,
  evaluateBubbleMultisetOnLine,
  evaluateBubbleOnLine,
  evaluateGridState,
  evaluatePlacementCandidate,
  getActiveSlotCells,
  getCellSlotOptions,
} from '../src/model/conflicts.ts';
import { summarizeLineWorldlines } from '../src/model/exclusions.ts';
import {
  createDocumentFromSetup,
  createMiniDemo,
  createPreset168,
  getMiniDemoSolution,
} from '../src/model/presets.ts';
import type { CombinatoricsBubble, PuzzleDocument } from '../src/model/types.ts';

describe('evaluateBubbleOnLine', () => {
  it('detects barrier conflict for [5,5,4] on row 0 of #168, allows [4,5,5], flags overflow for [6,5,4]', () => {
    const doc = createDocumentFromSetup(createPreset168());
    const badBarrier: CombinatoricsBubble = { id: 'b1', orientation: 'H', slots: [5, 5, 4] };
    const good: CombinatoricsBubble = { id: 'b2', orientation: 'H', slots: [4, 5, 5] };
    const overflow: CombinatoricsBubble = { id: 'b3', orientation: 'H', slots: [6, 5, 4] };

    expect(evaluateBubbleOnLine(doc, badBarrier, 'H', 0).some((c) => c.kind === 'bubble_barrier_conflict')).toBe(true);
    expect(evaluateBubbleOnLine(doc, good, 'H', 0)).toEqual([]);
    expect(evaluateBubbleOnLine(doc, overflow, 'H', 0).some((c) => c.kind === 'bubble_overflow')).toBe(true);
  });

  it('flags bubble_word_conflict when a 6-letter word is already placed on a line tested with [5,4,3]', () => {
    const base = createDocumentFromSetup(createPreset168());
    const doc: PuzzleDocument = {
      ...base,
      placements: [{ wordId: 'H:INSEKT', row: 2, col: 0 }],
    };
    const bubble543: CombinatoricsBubble = { id: 'b543', orientation: 'H', slots: [5, 4, 3] };
    const conflicts = evaluateBubbleOnLine(doc, bubble543, 'H', 2);
    expect(conflicts.some((c) => c.kind === 'bubble_word_conflict')).toBe(true);
  });
});

describe('evaluatePlacementCandidate', () => {
  it('detects direct conflicts: fixed_letter_mismatch, barrier_crossed, out_of_bounds', () => {
    const doc = createDocumentFromSetup(createPreset168());

    // ARNO at (9,0) clashes with fixed R at (9,3) because ARNO[3]='O'
    const fixedClash = evaluatePlacementCandidate(doc, 'H:ARNO', 9, 0);
    expect(fixedClash.hasConflict).toBe(true);
    expect(fixedClash.conflicts.some((c) => c.kind === 'fixed_letter_mismatch')).toBe(true);

    // 5-letter word DARRE at (0,0) crosses vBarrier '0,3'
    const barrierClash = evaluatePlacementCandidate(doc, 'H:DARRE', 0, 0);
    expect(barrierClash.hasConflict).toBe(true);
    expect(barrierClash.conflicts.some((c) => c.kind === 'barrier_crossed')).toBe(true);

    // EINLASS (7) at col 10 exceeds cols=14
    const oob = evaluatePlacementCandidate(doc, 'H:EINLASS', 0, 10);
    expect(oob.hasConflict).toBe(true);
    expect(oob.conflicts.some((c) => c.kind === 'out_of_bounds')).toBe(true);
  });

  it('propagates linked cross-word conflicts and allows valid anchored placement', () => {
    const base = createDocumentFromSetup(createPreset168());
    const doc: PuzzleDocument = {
      ...base,
      links: [
        { id: 'l1', hWordId: 'H:BAHR', vWordId: 'V:EBEN', hIndex: 0, vIndex: 1 },
      ],
    };

    // Valid: BAHR at (9,0) puts EBEN at (8,0) (rows 8..11) and R matches fixed (9,3)
    const ok = evaluatePlacementCandidate(doc, 'H:BAHR', 9, 0);
    expect(ok.hasConflict).toBe(false);
    expect(ok.clusterPlacements).toContainEqual({ wordId: 'H:BAHR', row: 9, col: 0 });
    expect(ok.clusterPlacements).toContainEqual({ wordId: 'V:EBEN', row: 8, col: 0 });

    // Conflict via cross: BAHR at (0,0) puts EBEN at (-1,0) -> out_of_bounds viaCrossWordId
    const bad = evaluatePlacementCandidate(doc, 'H:BAHR', 0, 0);
    expect(bad.hasConflict).toBe(true);
    expect(
      bad.conflicts.some(
        (c) => c.kind === 'out_of_bounds' && c.viaCrossWordId === 'V:EBEN',
      ),
    ).toBe(true);
  });

  it('detects bubble mismatch on a cross-word column when placing an anchored word', () => {
    const base = createDocumentFromSetup(createPreset168());
    const colBubble: CombinatoricsBubble = { id: 'bv', orientation: 'V', slots: [5, 4, 3] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [colBubble],
      lineBubbles: { H: {}, V: { 0: 'bv' } },
      links: [
        { id: 'l1', hWordId: 'H:BAHR', vWordId: 'V:EBEN', hIndex: 0, vIndex: 1 },
      ],
    };

    // BAHR at (9,0) puts EBEN (len 4) at col 0 rows 8..11, which doesn't match slot [9..11] (len 3)
    const clash = evaluatePlacementCandidate(doc, 'H:BAHR', 9, 0);
    expect(clash.hasConflict).toBe(true);
    expect(
      clash.conflicts.some(
        (c) => c.kind === 'bubble_slot_mismatch' && c.viaCrossWordId === 'V:EBEN',
      ),
    ).toBe(true);
  });
});

describe('getCellSlotOptions', () => {
  it('lists matching length words for active row bubble slot with conflicting ones STILL included and flagged', () => {
    const base = createDocumentFromSetup(createPreset168());
    const rowBubble: CombinatoricsBubble = { id: 'bh', orientation: 'H', slots: [4, 5, 5] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [rowBubble],
      lineBubbles: { H: { 0: 'bh' }, V: {} },
      links: [
        // BAHR linked with EBEN at B -> impossible on row 0!
        { id: 'l1', hWordId: 'H:BAHR', vWordId: 'V:EBEN', hIndex: 0, vIndex: 1 },
      ],
    };

    const result = getCellSlotOptions(doc, 0, 1, 'H');
    expect(result.slotLength).toBe(4);
    expect(result.slotStart).toBe(0);
    expect(result.slotIndex).toBe(0);
    expect(result.bubble?.id).toBe('bh');
    expect(result.candidates.every((c) => c.word.length === 4)).toBe(true);

    const bahr = result.candidates.find((c) => c.word.id === 'H:BAHR');
    expect(bahr).toBeDefined();
    expect(bahr!.hasConflict).toBe(true);

    // Valid candidates must appear before conflicting ones
    const firstConflictIdx = result.candidates.findIndex((c) => c.hasConflict);
    expect(firstConflictIdx).toBeGreaterThan(0);
    expect(result.candidates.slice(firstConflictIdx).every((c) => c.hasConflict)).toBe(true);
  });
});

describe('checkVictory', () => {
  it('returns solved=false when incomplete or when conflicts exist, and solved=true when complete and conflict-free', () => {
    const setup = createMiniDemo();
    const solution = getMiniDemoSolution();

    const empty = createDocumentFromSetup(setup);
    expect(checkVictory(empty).solved).toBe(false);

    const partial: PuzzleDocument = {
      ...empty,
      placements: solution.slice(0, solution.length - 1),
    };
    const partialRes = checkVictory(partial);
    expect(partialRes.solved).toBe(false);
    expect(partialRes.uncoveredCells).toBeGreaterThan(0);

    // Introduce 1 conflict by swapping row 0 word to wrong row
    const conflicting: PuzzleDocument = {
      ...empty,
      placements: solution.map((p) =>
        p.wordId === 'H:BALL' ? { ...p, row: 1 } : p,
      ),
    };
    const conflictRes = checkVictory(conflicting);
    expect(conflictRes.solved).toBe(false);
    expect(conflictRes.conflictCount).toBeGreaterThan(0);

    const solvedDoc: PuzzleDocument = { ...empty, placements: solution };
    const solvedRes = checkVictory(solvedDoc);
    expect(solvedRes.solved).toBe(true);
    expect(solvedRes.conflictCount).toBe(0);
    expect(solvedRes.uncoveredCells).toBe(0);
  });
});

describe('charPos1Based filter & claim certainty severity', () => {
  it('filters candidates by 1-based char position and marks out-of-bounds as hard conflict', () => {
    const doc = createDocumentFromSetup(createPreset168());

    // Cell (0, 1) with charPos1Based=3 => startCol = -1 => all hard conflicts
    const oobRes = getCellSlotOptions(doc, 0, 1, 'H', '', 3);
    expect(oobRes.charPos1Based).toBe(3);
    expect(oobRes.candidates.every((c) => c.severity === 'hard')).toBe(true);

    // Cell (9, 3) has fixed letter 'R', charPos1Based=4 => startCol = 0, len >= 4
    const rRes = getCellSlotOptions(doc, 9, 3, 'H', '', 4);
    expect(rRes.candidates.every((c) => c.word.length >= 4)).toBe(true);
    const bahr = rRes.candidates.find((c) => c.word.id === 'H:BAHR');
    const arno = rRes.candidates.find((c) => c.word.id === 'H:ARNO');
    expect(bahr?.startCol).toBe(0);
    expect(bahr?.severity).toBe('none');
    expect(arno?.severity).toBe('hard');
  });

  it('distinguishes soft conflicts against assumptions from hard conflicts against facts', () => {
    const base = createDocumentFromSetup(createPreset168());

    const assumptionDoc: PuzzleDocument = {
      ...base,
      placements: [{ wordId: 'H:DARRE', row: 2, col: 0, certainty: 'assumption' }],
    };
    // V:MILD at (2, 0) puts 'M' against assumption 'D' -> soft
    const softCand = evaluatePlacementCandidate(assumptionDoc, 'V:MILD', 2, 0);
    expect(softCand.hasConflict).toBe(true);
    expect(softCand.severity).toBe('soft');

    const factDoc: PuzzleDocument = {
      ...base,
      placements: [{ wordId: 'H:DARRE', row: 2, col: 0, certainty: 'fact' }],
    };
    const hardCand = evaluatePlacementCandidate(factDoc, 'V:MILD', 2, 0);
    expect(hardCand.hasConflict).toBe(true);
    expect(hardCand.severity).toBe('hard');

    // Bubble certainty: assumption -> soft, fact -> hard
    const bubble: CombinatoricsBubble = { id: 'bh', orientation: 'H', slots: [4, 5, 5] };
    const softBubbleDoc: PuzzleDocument = {
      ...base,
      bubbles: [bubble],
      lineBubbles: { H: { 2: 'bh' }, V: {} },
      lineBubbleCertainty: { H: { 2: 'assumption' }, V: {} },
    };
    expect(evaluatePlacementCandidate(softBubbleDoc, 'H:DARRE', 2, 0).severity).toBe('soft');

    const hardBubbleDoc: PuzzleDocument = {
      ...softBubbleDoc,
      lineBubbleCertainty: { H: { 2: 'fact' }, V: {} },
    };
    expect(evaluatePlacementCandidate(hardBubbleDoc, 'H:DARRE', 2, 0).severity).toBe('hard');
  });
});

describe('multiset evaluation, per-line orders, and worldline exclusions', () => {
  it('evaluates all unique permutations of a multiset on a line', () => {
    const doc = createDocumentFromSetup(createPreset168());
    const b554: CombinatoricsBubble = { id: 'b554', orientation: 'H', slots: [5, 5, 4] };
    const b77: CombinatoricsBubble = { id: 'b77', orientation: 'H', slots: [7, 7] };

    const eval554 = evaluateBubbleMultisetOnLine(doc, b554, 'H', 0);
    expect(eval554.severity).toBe('none');
    expect(eval554.validOrders).toContainEqual([4, 5, 5]);
    expect(eval554.bestOrder).toEqual([4, 5, 5]);

    const eval77 = evaluateBubbleMultisetOnLine(doc, b77, 'H', 0);
    expect(eval77.severity).toBe('hard');
    expect(eval77.validOrders).toEqual([]);
  });

  it('keeps per-line bubble orders completely independent for the same bubble', () => {
    const base = createDocumentFromSetup(createPreset168());
    const b554: CombinatoricsBubble = { id: 'b554', orientation: 'H', slots: [5, 5, 4] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [b554],
      lineBubbles: { H: { 0: 'b554', 1: 'b554' }, V: {} },
      lineBubbleOrders: { H: { 0: [4, 5, 5], 1: [5, 5, 4] }, V: {} },
    };

    expect(evaluateGridState(doc).conflicts).toEqual([]);
    expect(getCellSlotOptions(doc, 0, 0, 'H').slotLength).toBe(4);
    expect(getCellSlotOptions(doc, 1, 0, 'H').slotLength).toBe(5);
  });

  it('computes open worldline counts and naked single without auto-assigning', () => {
    const base = createDocumentFromSetup(createPreset168());
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b77', orientation: 'H', slots: [7, 7] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
    ];
    const doc1: PuzzleDocument = { ...base, bubbles };
    const s1 = summarizeLineWorldlines(doc1, 'H', 0);
    expect(s1.openCount).toBe(2);
    expect(s1.nakedSingleBubbleId).toBeNull();

    const doc2: PuzzleDocument = {
      ...doc1,
      exclusions: {
        lineBubbles: [{ orientation: 'H', lineIndex: 0, bubbleId: 'b644', certainty: 'fact' }],
        wordPlacements: [],
      },
    };
    const s2 = summarizeLineWorldlines(doc2, 'H', 0);
    expect(s2.openCount).toBe(1);
    expect(s2.nakedSingleBubbleId).toBe('b554');
    expect(s2.assignedBubbleId).toBeNull();
  });

  it('attaches exclusions to word candidates and sorts open before excluded before hard', () => {
    const base = createDocumentFromSetup(createPreset168());
    const b554: CombinatoricsBubble = { id: 'b554', orientation: 'H', slots: [5, 5, 4] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [b554],
      lineBubbles: { H: { 0: 'b554' }, V: {} },
      lineBubbleOrders: { H: { 0: [4, 5, 5] }, V: {} },
      exclusions: {
        lineBubbles: [],
        wordPlacements: [
          { wordId: 'H:ARNO', row: 0, col: 0, certainty: 'assumption' },
          { wordId: 'H:DAME', row: 0, col: 0, certainty: 'fact' },
        ],
      },
    };

    const res = getCellSlotOptions(doc, 0, 0, 'H');
    const arno = res.candidates.find((c) => c.word.id === 'H:ARNO');
    const dame = res.candidates.find((c) => c.word.id === 'H:DAME');
    expect(arno?.exclusion?.certainty).toBe('assumption');
    expect(dame?.exclusion?.certainty).toBe('fact');

    const arnoIdx = res.candidates.findIndex((c) => c.word.id === 'H:ARNO');
    const dameIdx = res.candidates.findIndex((c) => c.word.id === 'H:DAME');
    const firstOpenIdx = res.candidates.findIndex((c) => !c.exclusion && c.severity === 'none');
    expect(firstOpenIdx).toBe(0);
    expect(arnoIdx).toBeGreaterThan(firstOpenIdx);
    expect(dameIdx).toBeGreaterThan(arnoIdx);
  });

  it('rolls up per-permutation exclusions into effective bubble exclusion and sorts candidates descending', () => {
    const base = createDocumentFromSetup(createPreset168());
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b77', orientation: 'H', slots: [7, 7] },
    ];

    // Row 2 (Z3) has no barriers
    const doc0: PuzzleDocument = { ...base, bubbles };
    const s0 = summarizeLineWorldlines(doc0, 'H', 2);
    expect(s0.candidates.map((c) => c.bubble.id)).toEqual(['b77', 'b644', 'b554']);
    const c554Init = s0.candidates.find((c) => c.bubble.id === 'b554')!;
    expect(c554Init.viableOrderCount).toBe(3);
    expect(c554Init.openOrderCount).toBe(3);
    expect(c554Init.isOpen).toBe(true);
    expect(s0.openCount).toBe(3);

    // Exclude 2 of 3 permutations of 5+5+4 -> still open with 1 remaining permutation
    const doc1: PuzzleDocument = {
      ...doc0,
      exclusions: {
        lineBubbles: [
          { orientation: 'H', lineIndex: 2, bubbleId: 'b554', order: [5, 5, 4], certainty: 'fact' },
          { orientation: 'H', lineIndex: 2, bubbleId: 'b554', order: [5, 4, 5], certainty: 'fact' },
        ],
        wordPlacements: [],
      },
    };
    const s1 = summarizeLineWorldlines(doc1, 'H', 2);
    const c554Partial = s1.candidates.find((c) => c.bubble.id === 'b554')!;
    expect(c554Partial.openOrderCount).toBe(1);
    expect(c554Partial.isOpen).toBe(true);
    expect(c554Partial.isEffectivelyExcluded).toBe(false);
    expect(s1.openCount).toBe(3);

    // Exclude the 3rd permutation [4,5,5] -> entire 5+5+4 multiset effectively excluded (fact)
    const doc2: PuzzleDocument = {
      ...doc1,
      exclusions: {
        lineBubbles: [
          ...doc1.exclusions!.lineBubbles,
          { orientation: 'H', lineIndex: 2, bubbleId: 'b554', order: [4, 5, 5], certainty: 'fact' },
        ],
        wordPlacements: [],
      },
    };
    const s2 = summarizeLineWorldlines(doc2, 'H', 2);
    const c554All = s2.candidates.find((c) => c.bubble.id === 'b554')!;
    expect(c554All.openOrderCount).toBe(0);
    expect(c554All.isOpen).toBe(false);
    expect(c554All.isEffectivelyExcluded).toBe(true);
    expect(c554All.effectiveExclusionCertainty).toBe('fact');
    expect(s2.openCount).toBe(2);

    // Exclude 6+4+4 wholly -> 7+7 becomes naked single
    const doc3: PuzzleDocument = {
      ...doc2,
      exclusions: {
        lineBubbles: [
          ...doc2.exclusions!.lineBubbles,
          { orientation: 'H', lineIndex: 2, bubbleId: 'b644', certainty: 'assumption' },
        ],
        wordPlacements: [],
      },
    };
    const s3 = summarizeLineWorldlines(doc3, 'H', 2);
    expect(s3.openCount).toBe(1);
    expect(s3.nakedSingleBubbleId).toBe('b77');
  });

  it('couples getActiveSlotCells strictly to the active OrientationFacet', () => {
    const base = createDocumentFromSetup(createPreset168());
    const bH: CombinatoricsBubble = { id: 'bh', orientation: 'H', slots: [5, 5, 4] };
    const bV: CombinatoricsBubble = { id: 'bv', orientation: 'V', slots: [4, 4, 4] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [bH, bV],
      lineBubbles: { H: { 4: 'bh' }, V: { 1: 'bv' } },
      lineBubbleOrders: { H: { 4: [5, 5, 4] }, V: { 1: [4, 4, 4] } },
    };

    const hOnly = getActiveSlotCells(doc, [4, 1], 'H');
    expect(hOnly.size).toBe(5);
    expect(hOnly.has('4,0')).toBe(true);
    expect(hOnly.has('4,4')).toBe(true);
    expect(hOnly.has('5,1')).toBe(false);

    const vOnly = getActiveSlotCells(doc, [4, 1], 'V');
    expect(vOnly.size).toBe(4);
    expect(vOnly.has('4,1')).toBe(true);
    expect(vOnly.has('7,1')).toBe(true);
    expect(vOnly.has('4,0')).toBe(false);
    expect(vOnly.has('4,2')).toBe(false);

    const both = getActiveSlotCells(doc, [4, 1], 'both');
    expect(both.size).toBe(8);
    expect(both.has('4,0')).toBe(true);
    expect(both.has('7,1')).toBe(true);

    expect(getActiveSlotCells(doc, null, 'both').size).toBe(0);
  });
});
