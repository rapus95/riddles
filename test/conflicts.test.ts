import { describe, expect, it } from 'vitest';
import {
  checkVictory,
  computeGridPencilMarks,
  evaluateBubbleMultisetOnLine,
  evaluateBubbleOnLine,
  evaluateGridState,
  evaluatePlacementCandidate,
  getActiveSlotCells,
  getCellSlotOptions,
} from '../src/model/conflicts.ts';
import {
  getLinePinnableSlots,
  isLinePermutationSoleOpen,
  summarizeLineWorldlines,
} from '../src/model/exclusions.ts';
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

    // Exclude 6+4+4 wholly -> 7+7 becomes naked single (only 1 permutation)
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
    expect(s3.openPermutationCount).toBe(1);
    expect(s3.soleOpenBubbleId).toBe('b77');
    expect(s3.nakedSingleBubbleId).toBe('b77');
    expect(s3.nakedSingleOrder).toEqual([7, 7]);
  });

  it('requires exactly 1 open permutation for nakedSingleBubbleId (Z5 case with 2 open permutations)', () => {
    const base = createDocumentFromSetup(createPreset168());
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b77', orientation: 'H', slots: [7, 7] },
    ];
    // Z5 (row 4) has hBarrier at 4,4 -> valid orders for 5+5+4 are [5,5,4] and [5,4,5]; 6+4+4 & 7+7 are blocked
    const doc: PuzzleDocument = { ...base, bubbles };
    const s = summarizeLineWorldlines(doc, 'H', 4);
    expect(s.openCount).toBe(1);
    expect(s.openPermutationCount).toBe(2);
    expect(s.soleOpenBubbleId).toBe('b554');
    expect(s.nakedSingleBubbleId).toBeNull();
    expect(s.nakedSingleOrder).toBeNull();

    // Pinnable slots: 5er at S1-S5 is guaranteed in ALL open permutations!
    const pinnable = getLinePinnableSlots(doc, 'H', 4, 1);
    const left5 = pinnable.find((p) => p.start === 0 && p.length === 5);
    expect(left5).toBeDefined();
    expect(left5?.inAllOpenPerms).toBe(true);

    // Excluding [5,4,5] leaves only [5,5,4] -> now truly 1!
    const docOnePerm: PuzzleDocument = {
      ...doc,
      exclusions: {
        lineBubbles: [
          { orientation: 'H', lineIndex: 4, bubbleId: 'b554', order: [5, 4, 5], certainty: 'fact' },
        ],
        wordPlacements: [],
      },
    };
    const sOne = summarizeLineWorldlines(docOnePerm, 'H', 4);
    expect(sOne.openPermutationCount).toBe(1);
    expect(sOne.nakedSingleBubbleId).toBe('b554');
    expect(sOne.nakedSingleOrder).toEqual([5, 5, 4]);
    expect(sOne.hasDerivableHint).toBe(true);
  });

  it('tracks totalPermutationCount and set-spanning commonUnpinnedSlots for derivable yellow hints', () => {
    const base = createDocumentFromSetup(createPreset168());
    const bubbles: readonly CombinatoricsBubble[] = [
      { id: 'b77', orientation: 'H', slots: [7, 7] },
      { id: 'b644', orientation: 'H', slots: [6, 4, 4] },
      { id: 'b554', orientation: 'H', slots: [5, 5, 4] },
    ];
    // Z10 (row 9): exclude 7+7 + one permutation of 6+4+4 -> 2 sets, 5/7 perms open, no common slot yet
    const docZ10: PuzzleDocument = {
      ...base,
      bubbles,
      exclusions: {
        lineBubbles: [
          { orientation: 'H', lineIndex: 9, bubbleId: 'b77', certainty: 'fact' },
          { orientation: 'H', lineIndex: 9, bubbleId: 'b644', order: [6, 4, 4], certainty: 'assumption' },
        ],
        wordPlacements: [],
      },
    };
    const sZ10 = summarizeLineWorldlines(docZ10, 'H', 9);
    expect(sZ10.openCount).toBe(2);
    expect(sZ10.openPermutationCount).toBe(5);
    expect(sZ10.totalPermutationCount).toBe(7);
    expect(sZ10.commonUnpinnedSlots).toEqual([]);
    expect(sZ10.hasDerivableHint).toBe(false);

    // Narrow to [4,6,4] (from b644) and [4,5,5] (from b554) -> BOTH share 4er at S1-S4 across different sets!
    const docShared: PuzzleDocument = {
      ...base,
      bubbles,
      exclusions: {
        lineBubbles: [
          { orientation: 'H', lineIndex: 9, bubbleId: 'b77', certainty: 'fact' },
          { orientation: 'H', lineIndex: 9, bubbleId: 'b644', order: [6, 4, 4], certainty: 'fact' },
          { orientation: 'H', lineIndex: 9, bubbleId: 'b644', order: [4, 4, 6], certainty: 'fact' },
          { orientation: 'H', lineIndex: 9, bubbleId: 'b554', order: [5, 5, 4], certainty: 'fact' },
          { orientation: 'H', lineIndex: 9, bubbleId: 'b554', order: [5, 4, 5], certainty: 'fact' },
        ],
        wordPlacements: [],
      },
    };
    const sShared = summarizeLineWorldlines(docShared, 'H', 9);
    expect(sShared.openCount).toBe(2);
    expect(sShared.openPermutationCount).toBe(2);
    expect(sShared.commonUnpinnedSlots).toEqual([{ start: 0, length: 4, end: 3 }]);
    expect(sShared.hasDerivableHint).toBe(true);

    // Once pinned, no unpinned derivable hint remains
    const docPinned: PuzzleDocument = {
      ...docShared,
      pinnedSlots: [{ orientation: 'H', lineIndex: 9, start: 0, length: 4, certainty: 'fact' }],
    };
    const sPinned = summarizeLineWorldlines(docPinned, 'H', 9);
    expect(sPinned.commonUnpinnedSlots).toEqual([]);
    expect(sPinned.hasDerivableHint).toBe(false);

    // Z5 unpinned has common 5er at S1-S5 -> derivable; after pinning -> not derivable
    const docZ5: PuzzleDocument = { ...base, bubbles };
    const sZ5 = summarizeLineWorldlines(docZ5, 'H', 4);
    expect(sZ5.commonUnpinnedSlots).toEqual([{ start: 0, length: 5, end: 4 }]);
    expect(sZ5.hasDerivableHint).toBe(true);
    const sZ5Pinned = summarizeLineWorldlines(
      { ...docZ5, pinnedSlots: [{ orientation: 'H', lineIndex: 4, start: 0, length: 5, certainty: 'fact' }] },
      'H',
      4,
    );
    expect(sZ5Pinned.commonUnpinnedSlots).toEqual([]);
    expect(sZ5Pinned.hasDerivableHint).toBe(false);
  });

  it('filters slots, highlights cells, and checks conflicts for pinnedSlots', () => {
    const base = createDocumentFromSetup(createPreset168());
    const b644: CombinatoricsBubble = { id: 'b644', orientation: 'H', slots: [6, 4, 4] };
    const b554: CombinatoricsBubble = { id: 'b554', orientation: 'H', slots: [5, 5, 4] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [b644, b554],
      pinnedSlots: [{ orientation: 'H', lineIndex: 4, start: 0, length: 5, certainty: 'fact' }],
    };

    // Incompatible bubble flagged hard
    const conflicts644 = evaluateBubbleOnLine(doc, b644, 'H', 4, [6, 4, 4]);
    expect(conflicts644.some((c) => c.kind === 'bubble_slot_mismatch' && c.severity === 'hard')).toBe(true);
    // Compatible bubble clean
    const conflicts554 = evaluateBubbleOnLine(doc, b554, 'H', 4, [5, 5, 4]);
    expect(conflicts554.some((c) => c.kind === 'bubble_slot_mismatch')).toBe(false);

    // Highlight active slot cells for pinned slot
    const active = getActiveSlotCells(doc, [4, 2], 'H');
    expect(active.size).toBe(5);
    expect(active.has('4,0')).toBe(true);
    expect(active.has('4,4')).toBe(true);

    // Candidate options filter to 5-letter H words at startCol=0
    const opts = getCellSlotOptions(doc, 4, 2, 'H');
    expect(opts.bubble).toBeNull();
    expect(opts.slotLength).toBe(5);
    expect(opts.slotStart).toBe(0);
    expect(opts.candidates.every((c) => c.word.length === 5 && c.startCol === 0)).toBe(true);

    // Overlapping wrong-length word triggers conflict
    const docBadWord: PuzzleDocument = {
      ...doc,
      placements: [{ wordId: 'H:ARNO', row: 4, col: 0, certainty: 'assumption' }],
    };
    expect(
      evaluateGridState(docBadWord).conflicts.some((c) => c.kind === 'bubble_slot_mismatch'),
    ).toBe(true);
  });

  it('computes 4-corner pencil marks only for open sections with 1..4 compatible words', () => {
    const base = createDocumentFromSetup(createPreset168());
    // Preset #168 has ONLY 2 seven-letter H words (EINLASS, SEMINAR) and 13 four-letter H words
    const b77: CombinatoricsBubble = { id: 'b77', orientation: 'H', slots: [7, 7] };
    const b444: CombinatoricsBubble = { id: 'b444', orientation: 'H', slots: [4, 4, 4] };
    const doc: PuzzleDocument = {
      ...base,
      bubbles: [b77, b444],
      lineBubbles: { H: { 2: 'b77' }, V: {} },
      lineBubbleOrders: { H: { 2: [7, 7] }, V: {} },
      pinnedSlots: [{ orientation: 'H', lineIndex: 5, start: 0, length: 4, certainty: 'assumption' }],
    };

    const marks = computeGridPencilMarks(doc, 'H');
    // 7er section on Z3 S1-S7 has 2 words: EINLASS, SEMINAR
    const m0 = marks.get('2,0');
    expect(m0).toBeDefined();
    expect(m0?.wordCount).toBe(2);
    expect(m0?.words).toEqual(['EINLASS', 'SEMINAR']);
    expect(m0?.letters).toEqual(['E', 'S', null, null]);
    expect(marks.get('2,6')?.letters).toEqual(['S', 'R', null, null]);

    // 4er pinned section has > 4 words -> no pencil marks
    expect(marks.get('5,0')).toBeUndefined();

    // Respects facet 'V'
    expect(computeGridPencilMarks(doc, 'V').size).toBe(0);

    // Excluding EINLASS leaves only SEMINAR (wordCount=1)
    const docExcl: PuzzleDocument = {
      ...doc,
      exclusions: {
        lineBubbles: [],
        wordPlacements: [{ wordId: 'H:EINLASS', row: 2, col: 0, certainty: 'fact' }],
      },
    };
    expect(computeGridPencilMarks(docExcl, 'H').get('2,0')?.words).toEqual(['SEMINAR']);

    // Placing SEMINAR clears pencil marks for that section
    const docPlaced: PuzzleDocument = {
      ...doc,
      placements: [{ wordId: 'H:SEMINAR', row: 2, col: 0, certainty: 'fact' }],
    };
    expect(computeGridPencilMarks(docPlaced, 'H').get('2,0')).toBeUndefined();
  });

  it('sorts getCellSlotOptions deterministically by (length asc, lex) and supports negative end-alignment', () => {
    const base = createDocumentFromSetup(createPreset168());
    const doc: PuzzleDocument = { ...base, links: [{ id: 'l1', hWordId: 'H:DEMUT', vWordId: 'V:DAHEIM', hIndex: 0, vIndex: 0 }] };
    // Row 5 (no barriers, no bubbles), col 0: open candidates must be sorted 4er lex before 5er lex before 6er before 7er
    const allOpts = getCellSlotOptions(doc, 5, 0, 'H');
    const openWords = allOpts.candidates
      .filter((c) => c.severity === 'none')
      .map((c) => c.word);
    for (let i = 1; i < openWords.length; i += 1) {
      const prev = openWords[i - 1]!;
      const cur = openWords[i]!;
      expect(
        prev.length < cur.length ||
          (prev.length === cur.length && prev.text.localeCompare(cur.text) <= 0),
        `expected ${prev.text}(${prev.length}) <= ${cur.text}(${cur.length})`,
      ).toBe(true);
    }

    // Negative charPos -1 at Z10·S4 (row 9, col 3, fixed 'R'): last letter lands on col 3
    const end1 = getCellSlotOptions(base, 9, 3, 'H', '', -1);
    expect(end1.charPos1Based).toBe(-1);
    const bahrEnd = end1.candidates.find((c) => c.word.id === 'H:BAHR');
    expect(bahrEnd?.startCol).toBe(0);
    expect(bahrEnd?.severity).toBe('none');
    // 5-letter H word with -1 at col 3 -> startCol = -1 (hard out_of_bounds)
    const darreEnd = end1.candidates.find((c) => c.word.id === 'H:DARRE');
    expect(darreEnd?.startCol).toBe(-1);
    expect(darreEnd?.severity).toBe('hard');

    // Negative charPos -3 at Z5·S3 (row 4, col 2): 3rd-from-last lands on col 2 -> word ends at col 4 (flush with barrier 4,4!)
    const end3 = getCellSlotOptions(base, 4, 2, 'H', '', -3);
    expect(end3.charPos1Based).toBe(-3);
    for (const c of end3.candidates) {
      expect(c.startCol + c.word.length - 1).toBe(4);
    }
    const darre3 = end3.candidates.find((c) => c.word.id === 'H:DARRE');
    expect(darre3?.startCol).toBe(0);
    expect(darre3?.severity).toBe('none');
    const arno3 = end3.candidates.find((c) => c.word.id === 'H:ARNO');
    expect(arno3?.startCol).toBe(1);
    expect(arno3?.severity).toBe('none');

    // Vertical negative charPos -1 at Z12·S1 (row 11, col 0): last letter lands on row 11
    const vEnd1 = getCellSlotOptions(base, 11, 0, 'V', '', -1);
    for (const c of vEnd1.candidates) {
      expect(c.startRow + c.word.length - 1).toBe(11);
    }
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

  it('evaluates 1! permutation singles strictly against the full line reference frame', () => {
    const base = createDocumentFromSetup(createPreset168());
    const b644: CombinatoricsBubble = { id: 'b644', orientation: 'H', slots: [6, 4, 4] };
    const b554: CombinatoricsBubble = { id: 'b554', orientation: 'H', slots: [5, 5, 4] };
    const docOpen: PuzzleDocument = {
      ...base,
      bubbles: [b644, b554],
    };

    // Row 0 of #168 has a horizontal barrier after col 4 -> 6+4+4 has 2 viable perms, 5+5+4 has 1 (4+5+5)
    const summaryOpen = summarizeLineWorldlines(docOpen, 'H', 0);
    const c644 = summaryOpen.candidates.find((c) => c.bubble.id === b644.id)!;
    const c554 = summaryOpen.candidates.find((c) => c.bubble.id === b554.id)!;
    expect(c644.openOrderCount).toBe(2);
    expect(c554.openOrderCount).toBe(1);
    expect(summaryOpen.openPermutationCount).toBe(3);
    expect(isLinePermutationSoleOpen(summaryOpen, b554.id, [4, 5, 5])).toBe(false);

    // Excluding 6+4+4 on row 0 leaves 4+5+5 as the sole open permutation in Z1
    const docOnly554: PuzzleDocument = {
      ...docOpen,
      exclusions: {
        lineBubbles: [{ orientation: 'H', lineIndex: 0, bubbleId: b644.id, certainty: 'fact' }],
        wordPlacements: [],
      },
    };
    const summarySingle = summarizeLineWorldlines(docOnly554, 'H', 0);
    expect(summarySingle.openPermutationCount).toBe(1);
    expect(isLinePermutationSoleOpen(summarySingle, b554.id, [4, 5, 5])).toBe(true);
    expect(isLinePermutationSoleOpen(summarySingle, b554.id, [5, 5, 4])).toBe(false);
  });

  it('highlights full unbounded lines and stops at nearest known boundaries per axis', () => {
    const base = createDocumentFromSetup(createPreset168());

    // 1. Unbounded cell Z6·S6 (row 5, col 5) — no barriers/bubbles/pins/words
    const vFull = getActiveSlotCells(base, [5, 5], 'V');
    expect(vFull.size).toBe(12);
    expect(vFull.has('0,5')).toBe(true);
    expect(vFull.has('11,5')).toBe(true);
    expect(vFull.has('5,4')).toBe(false);
    expect(vFull.has('5,6')).toBe(false);

    const hFull = getActiveSlotCells(base, [5, 5], 'H');
    expect(hFull.size).toBe(14);
    expect(hFull.has('5,0')).toBe(true);
    expect(hFull.has('5,13')).toBe(true);
    expect(hFull.has('4,5')).toBe(false);
    expect(hFull.has('6,5')).toBe(false);

    const bothFull = getActiveSlotCells(base, [5, 5], 'both');
    expect(bothFull.size).toBe(25);

    // 2. Barrier-bounded cell Z5·S2 (row 4, col 1 — vBarrier at 3,1; hBarrier at 4,4)
    const vBarrier = getActiveSlotCells(base, [4, 1], 'V');
    expect(vBarrier.size).toBe(8);
    expect(vBarrier.has('4,1')).toBe(true);
    expect(vBarrier.has('11,1')).toBe(true);
    expect(vBarrier.has('3,1')).toBe(false);
    expect(vBarrier.has('4,0')).toBe(false);
    expect(vBarrier.has('4,2')).toBe(false);

    const hBarrier = getActiveSlotCells(base, [4, 1], 'H');
    expect(hBarrier.size).toBe(5);
    expect(hBarrier.has('4,0')).toBe(true);
    expect(hBarrier.has('4,4')).toBe(true);
    expect(hBarrier.has('4,5')).toBe(false);
    expect(hBarrier.has('5,1')).toBe(false);

    const bothBarrier = getActiveSlotCells(base, [4, 1], 'both');
    expect(bothBarrier.size).toBe(12);

    // 3. Outside a placed word in the same orientation: stops at word edge
    const docWord: PuzzleDocument = {
      ...base,
      placements: [{ wordId: 'H:ARNO', row: 5, col: 0, certainty: 'fact' }],
    };
    const hAfterWord = getActiveSlotCells(docWord, [5, 6], 'H');
    expect(hAfterWord.size).toBe(10);
    expect(hAfterWord.has('5,3')).toBe(false);
    expect(hAfterWord.has('5,4')).toBe(true);
    expect(hAfterWord.has('5,13')).toBe(true);
  });
});
