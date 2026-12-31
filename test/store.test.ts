import { describe, expect, it } from 'vitest';
import { createPreset168 } from '../src/model/presets.ts';
import {
  acceptAllCheckpoints,
  acceptCheckpoint,
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  backtrackToCheckpoint,
  clearCrossToggles,
  clearLineBubble,
  closeAlignDialog,
  coupleCellIntersection,
  createBubble,
  createBubbleScenario,
  createInitialStore,
  cycleLineBubbleOrder,
  deleteBubble,
  deleteBubbleScenario,
  deserializeDocument,
  duplicateBubbleScenario,
  flipOrientationFacet,
  mergeBubbles,
  migrateDocument,
  movePlacedWord,
  openAlignDialog,
  placeWordWithCluster,
  pushCheckpoint,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  serializeDocument,
  setActiveOrientation,
  setCellCharPos,
  setClaimMode,
  setFixedLetter,
  setMatrixPermTarget,
  setPlacementCertainty,
  setPlacementMatrixMode,
  setPlacementTab,
  setScenarioBubbleCount,
  setSelectedCell,
  setStep,
  setVerticalWordLayout,
  toggleCrossLength,
  toggleCrossLetter,
  toggleExpandedPermBubble,
  toggleHBarrier,
  toggleLineBubbleExclusion,
  toggleLineBubbleOrderExclusion,
  toggleOrientationFacet,
  togglePinnedSlot,
  toggleVBarrier,
  toggleWordPlacementExclusion,
  undo,
} from '../src/store/puzzleStore.ts';

describe('puzzleStore lifecycle', () => {
  it('supports setup edits (barriers, fixed letters) with undo/redo', () => {
    let s = createInitialStore(createPreset168());
    s = toggleHBarrier(s, 1, 1);
    expect(s.doc.setup.hBarriers).toContain('1,1');
    s = toggleVBarrier(s, 2, 2);
    expect(s.doc.setup.vBarriers).toContain('2,2');
    s = setFixedLetter(s, 0, 0, 'z');
    expect(s.doc.setup.fixedLetters['0,0']).toBe('Z');

    s = undo(s);
    expect(s.doc.setup.fixedLetters['0,0']).toBeUndefined();
    s = redo(s);
    expect(s.doc.setup.fixedLetters['0,0']).toBe('Z');
  });

  it('treats bubbles as canonical unordered multisets, deduplicates, and isolates per-line orders', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [4, 5]);
    const id = s.activeBubbleId!;
    expect(id).toBeTruthy();
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 4]);

    s = appendBubbleSlot(s, id, 5);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 5, 4]);

    // Creating the same multiset in another order selects existing bubble instead of duplicating
    const beforeLen = s.doc.bubbles.length;
    s = createBubble(s, 'H', [4, 5, 5]);
    expect(s.doc.bubbles.length).toBe(beforeLen);
    expect(s.activeBubbleId).toBe(id);

    // Assign same bubble to Row 0 (auto bestOrder [4,5,5]) and Row 1
    s = assignLineBubble(s, 'H', 0, id);
    s = assignLineBubble(s, 'H', 1, id);
    expect(s.doc.lineBubbleOrders?.H[0]).toEqual([4, 5, 5]);
    const row1Initial = s.doc.lineBubbleOrders?.H[1];
    expect(row1Initial).toEqual([5, 5, 4]);

    // Rotate ONLY Row 1 -> Row 0 and bubble multiset remain untouched!
    s = cycleLineBubbleOrder(s, 'H', 1, 1);
    expect(s.doc.lineBubbleOrders?.H[1]).toEqual([5, 4, 5]);
    expect(s.doc.lineBubbleOrders?.H[0]).toEqual([4, 5, 5]);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 5, 4]);

    s = removeBubbleSlot(s, id, 1);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 4]);
    expect(s.doc.lineBubbleOrders?.H[0]).toBeUndefined();

    s = clearLineBubble(s, 'H', 0);
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();

    s = assignLineBubble(s, 'H', 0, id);
    s = toggleLineBubbleExclusion(s, 'H', 2, id);
    s = deleteBubble(s, id);
    expect(s.doc.bubbles.find((b) => b.id === id)).toBeUndefined();
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();
    expect(s.doc.lineBubbleOrders?.H[0]).toBeUndefined();
    expect(s.doc.exclusions?.lineBubbles).toEqual([]);
  });

  it('places, moves and removes anchored word clusters atomically', () => {
    let s = createInitialStore(createPreset168());
    s = addWordLink(s, 'H:BAHR', 'V:EBEN', 0, 1);
    expect(s.doc.links.length).toBe(1);

    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    expect(s.doc.placements).toContainEqual({ wordId: 'H:BAHR', row: 9, col: 0, certainty: 'assumption' });
    expect(s.doc.placements).toContainEqual({ wordId: 'V:EBEN', row: 8, col: 0, certainty: 'assumption' });

    s = movePlacedWord(s, 'H:BAHR', 8, 2);
    expect(s.doc.placements).toContainEqual({ wordId: 'H:BAHR', row: 8, col: 2, certainty: 'assumption' });
    expect(s.doc.placements).toContainEqual({ wordId: 'V:EBEN', row: 7, col: 2, certainty: 'assumption' });

    // Remove single word only
    s = removePlacement(s, 'H:BAHR', false);
    expect(s.doc.placements.some((p) => p.wordId === 'H:BAHR')).toBe(false);
    expect(s.doc.placements.some((p) => p.wordId === 'V:EBEN')).toBe(true);

    // Re-place and remove whole cluster
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = removePlacement(s, 'H:BAHR', true);
    expect(s.doc.placements.length).toBe(0);

    const linkId = s.doc.links[0]!.id;
    s = removeWordLink(s, linkId);
    expect(s.doc.links.length).toBe(0);
  });

  it('round-trips JSON serialization and rejects malformed JSON', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [4, 5, 5]);
    s = addWordLink(s, 'H:BAHR', 'V:EBEN', 0, 1);
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);

    const json = serializeDocument(s.doc);
    const parsed = deserializeDocument(json);
    expect(parsed).toEqual(s.doc);
    expect(deserializeDocument('{invalid')).toBeNull();
    expect(deserializeDocument('{"foo": 1}')).toBeNull();
  });

  it('merges same-orientation bubbles, remaps lineBubbles, supports undo, and rejects mismatches', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [5, 5]);
    const srcId = s.activeBubbleId!;
    s = createBubble(s, 'H', [4]);
    const targetId = s.activeBubbleId!;
    s = createBubble(s, 'V', [4, 4]);
    const vId = s.activeBubbleId!;

    s = assignLineBubble(s, 'H', 0, srcId);

    // Mismatch H on V or self-drop -> no-op
    const unchangedCross = mergeBubbles(s, srcId, vId);
    expect(unchangedCross.doc.bubbles.length).toBe(3);
    const unchangedSelf = mergeBubbles(s, srcId, srcId);
    expect(unchangedSelf.doc.bubbles.length).toBe(3);

    // Valid dual-composed merge: [4] + [5, 5] -> canonical [5, 5, 4]
    s = mergeBubbles(s, srcId, targetId);
    expect(s.doc.bubbles.find((b) => b.id === srcId)).toBeUndefined();
    expect(s.doc.bubbles.find((b) => b.id === targetId)?.slots).toEqual([5, 5, 4]);
    expect(s.doc.lineBubbles.H[0]).toBe(targetId);
    expect(s.activeBubbleId).toBe(targetId);

    s = undo(s);
    expect(s.doc.bubbles.find((b) => b.id === srcId)?.slots).toEqual([5, 5]);
    expect(s.doc.bubbles.find((b) => b.id === targetId)?.slots).toEqual([4]);
    expect(s.doc.lineBubbles.H[0]).toBe(srcId);
  });

  it('opens, closes, and auto-closes align dialog on addWordLink', () => {
    let s = createInitialStore(createPreset168());
    s = openAlignDialog(s, 'H:BAHR', 'V:EBEN');
    expect(s.pendingAlignDialog).toEqual({
      pieceAWordId: 'H:BAHR',
      pieceBWordId: 'V:EBEN',
    });

    s = closeAlignDialog(s);
    expect(s.pendingAlignDialog).toBeNull();

    s = openAlignDialog(s, 'H:BAHR', 'V:EBEN');
    s = addWordLink(s, 'H:BAHR', 'V:EBEN', 0, 1);
    expect(s.pendingAlignDialog).toBeNull();
    expect(s.doc.links.length).toBe(1);
  });

  it('tracks global claimMode on placements, links, and lineBubbles, and toggles certainty', () => {
    let s = createInitialStore(createPreset168());
    s = setClaimMode(s, 'fact');
    expect(s.claimMode).toBe('fact');

    s = createBubble(s, 'H', [4, 5, 5]);
    const bId = s.activeBubbleId!;
    s = assignLineBubble(s, 'H', 0, bId);
    expect(s.doc.lineBubbleCertainty?.H[0]).toBe('fact');

    s = addWordLink(s, 'H:BAHR', 'V:EBEN', 0, 1);
    expect(s.doc.links[0]?.certainty).toBe('fact');

    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    expect(s.doc.placements.find((p) => p.wordId === 'H:BAHR')?.certainty).toBe('fact');

    s = setPlacementCertainty(s, 'H:BAHR', 'assumption');
    expect(s.doc.placements.find((p) => p.wordId === 'H:BAHR')?.certainty).toBe('assumption');
  });

  it('supports nested multi-step checkpoints with branch-off action labels, direct jump, undo, and accept', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [4, 5, 5]);
    const bId = s.activeBubbleId!;

    // Push CP 1 and make first move
    s = pushCheckpoint(s, 'CP 1');
    expect(s.checkpoints).toHaveLength(1);
    expect(s.checkpoints[0]?.branchAction).toBeNull();
    expect(s.checkpoints[0]?.stepsSince).toBe(0);

    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    expect(s.checkpoints[0]?.branchAction).toBe('BAHR @ Z10·S1');
    expect(s.checkpoints[0]?.stepsSince).toBe(1);

    // Undo first move resets branchAction to null so next move replaces it
    s = undo(s);
    expect(s.checkpoints[0]?.stepsSince).toBe(0);
    expect(s.checkpoints[0]?.branchAction).toBeNull();

    // Redo / place again, switch to Fact mode inside checkpoint, assign bubble
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = setClaimMode(s, 'fact');
    s = assignLineBubble(s, 'H', 0, bId, [4, 5, 5]);
    expect(s.doc.lineBubbleCertainty?.H[0]).toBe('fact');
    expect(s.checkpoints[0]?.stepsSince).toBe(2);
    expect(s.checkpoints[0]?.branchAction).toBe('BAHR @ Z10·S1');

    // Push nested CP 2 and make a diverging exclusion
    s = pushCheckpoint(s, 'CP 2');
    expect(s.checkpoints).toHaveLength(2);
    s = toggleWordPlacementExclusion(s, 'H:ARNO', 0, 0);
    expect(s.checkpoints[1]?.branchAction).toBe('≠ ARNO @ Z1·S1');
    expect(s.checkpoints[1]?.stepsSince).toBe(1);
    expect(s.checkpoints[0]?.stepsSince).toBe(3);

    // Backtrack once -> rolls back CP 2 only, preserves CP 1 state & label
    s = backtrackToCheckpoint(s);
    expect(s.checkpoints).toHaveLength(1);
    expect(s.checkpoints[0]?.branchAction).toBe('BAHR @ Z10·S1');
    expect(s.checkpoints[0]?.stepsSince).toBe(2);
    expect(s.doc.placements.map((p) => p.wordId)).toEqual(['H:BAHR']);
    expect(s.doc.lineBubbles.H[0]).toBe(bId);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(0);

    // Backtrack itself is undoable (and restores BOTH the nested checkpoint stack AND branch-off labels!)
    s = undo(s);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(1);
    expect(s.checkpoints).toHaveLength(2);
    expect(s.checkpoints[0]?.branchAction).toBe('BAHR @ Z10·S1');
    expect(s.checkpoints[0]?.stepsSince).toBe(3);
    expect(s.checkpoints[1]?.branchAction).toBe('≠ ARNO @ Z1·S1');
    expect(s.checkpoints[1]?.stepsSince).toBe(1);
    s = redo(s);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(0);
    expect(s.checkpoints).toHaveLength(1);
    expect(s.checkpoints[0]?.branchAction).toBe('BAHR @ Z10·S1');
    expect(s.checkpoints[0]?.stepsSince).toBe(2);

    // Second backtrack -> rolls back CP 1 cleanly
    s = backtrackToCheckpoint(s);
    expect(s.checkpoints).toHaveLength(0);
    expect(s.doc.placements).toHaveLength(0);
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();

    // Direct jump from depth 2 to CP 1
    s = pushCheckpoint(s, 'Root');
    const rootId = s.checkpoints[0]!.id;
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = pushCheckpoint(s, 'Inner');
    s = placeWordWithCluster(s, 'H:ARNO', 0, 0);
    s = backtrackToCheckpoint(s, rootId);
    expect(s.checkpoints).toHaveLength(0);
    expect(s.doc.placements).toHaveLength(0);

    // Accept one / accept all keeps document intact
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = pushCheckpoint(s, 'A');
    s = pushCheckpoint(s, 'B');
    s = acceptCheckpoint(s);
    expect(s.checkpoints).toHaveLength(1);
    s = acceptAllCheckpoints(s);
    expect(s.checkpoints).toHaveLength(0);
    expect(s.doc.placements.map((p) => p.wordId)).toEqual(['H:BAHR']);
  });

  it('couples intersecting unlinked H+V words at a cell', () => {
    let s = createInitialStore(createPreset168());
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = placeWordWithCluster(s, 'V:EBEN', 8, 0);
    expect(s.doc.links.length).toBe(0);

    // No intersection at (0, 0) -> no-op
    expect(coupleCellIntersection(s, 0, 0).doc.links.length).toBe(0);

    // Valid B intersection at (9, 0) -> couples BAHR[0] × EBEN[1]
    s = setClaimMode(s, 'fact');
    s = coupleCellIntersection(s, 9, 0);
    expect(s.doc.links.length).toBe(1);
    expect(s.doc.links[0]).toMatchObject({
      hWordId: 'H:BAHR',
      vWordId: 'V:EBEN',
      hIndex: 0,
      vIndex: 1,
      certainty: 'fact',
    });
  });

  it('manages bubble combinatorics scenarios, cross toggles, vertical toggle, and charPos', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [5, 5, 4]);
    const bId = s.activeBubbleId!;

    s = createBubbleScenario(s, 'H', 'Option A');
    const sId = s.activeScenarioIdH!;
    expect(sId).toBeTruthy();

    s = setScenarioBubbleCount(s, sId, bId, 9);
    expect(s.doc.bubbleScenarios?.find((x) => x.id === sId)?.counts[bId]).toBe(9);

    s = duplicateBubbleScenario(s, sId);
    expect(s.doc.bubbleScenarios?.length).toBe(2);

    const parsed = deserializeDocument(serializeDocument(s.doc));
    expect(parsed?.bubbleScenarios?.length).toBe(2);

    s = deleteBubbleScenario(s, sId);
    expect(s.doc.bubbleScenarios?.length).toBe(1);

    s = toggleCrossLetter(s, 'B');
    s = toggleCrossLetter(s, 'r');
    s = toggleCrossLength(s, 4);
    expect(s.crossToggleLetters).toEqual(['B', 'R']);
    expect(s.crossToggleLengths).toEqual([4]);
    s = clearCrossToggles(s);
    expect(s.crossToggleLetters).toEqual([]);
    expect(s.crossToggleLengths).toEqual([]);

    s = setVerticalWordLayout(s, true);
    expect(s.verticalWordLayout).toBe(true);
    s = setCellCharPos(s, 'H', 3);
    expect(s.cellCharPosH).toBe(3);
  });

  it('toggles activeOrientation as a 2-button filter-facet defaulting to unfiltered both', () => {
    let s = createInitialStore(createPreset168());
    expect(s.activeOrientation).toBe('both');
    s = toggleOrientationFacet(s, 'V');
    expect(s.activeOrientation).toBe('V');
    s = toggleOrientationFacet(s, 'H');
    expect(s.activeOrientation).toBe('H');
    s = toggleOrientationFacet(s, 'H');
    expect(s.activeOrientation).toBe('both');
    s = toggleOrientationFacet(s, 'V');
    expect(s.activeOrientation).toBe('V');
    s = toggleOrientationFacet(s, 'V');
    expect(s.activeOrientation).toBe('both');
  });

  it('flips activeOrientation between V and H, handles negative charPos, and removes coupled clusters', () => {
    let s = createInitialStore(createPreset168());
    expect(s.activeOrientation).toBe('both');
    s = flipOrientationFacet(s);
    expect(s.activeOrientation).toBe('V');
    s = flipOrientationFacet(s);
    expect(s.activeOrientation).toBe('H');
    s = flipOrientationFacet(s);
    expect(s.activeOrientation).toBe('V');

    s = setCellCharPos(s, 'H', -3);
    expect(s.cellCharPosH).toBe(-3);
    s = setCellCharPos(s, 'H', 0);
    expect(s.cellCharPosH).toBeNull();

    // Coupled cluster removal (BAHR x EBEN)
    s = addWordLink(s, 'H:BAHR', 'V:EBEN', 1, 1);
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    expect(s.doc.placements.map((p) => p.wordId).sort()).toEqual(['H:BAHR', 'V:EBEN']);
    s = removePlacement(s, 'H:BAHR', true);
    expect(s.doc.placements).toHaveLength(0);
  });

  it('toggles, replaces overlapping, unpins, and persists pinnedSlots', () => {
    let s = createInitialStore(createPreset168());
    s = setClaimMode(s, 'fact');
    s = togglePinnedSlot(s, 'H', 4, 0, 5);
    expect(s.doc.pinnedSlots).toEqual([
      { orientation: 'H', lineIndex: 4, start: 0, length: 5, certainty: 'fact' },
    ]);

    // Overlapping pin replaces old pin
    s = setClaimMode(s, 'assumption');
    s = togglePinnedSlot(s, 'H', 4, 0, 4);
    expect(s.doc.pinnedSlots).toEqual([
      { orientation: 'H', lineIndex: 4, start: 0, length: 4, certainty: 'assumption' },
    ]);

    // Non-overlapping pin coexists
    s = togglePinnedSlot(s, 'H', 4, 5, 5);
    expect(s.doc.pinnedSlots).toHaveLength(2);

    // Roundtrip serialization preserves pinnedSlots
    const parsed = deserializeDocument(serializeDocument(s.doc));
    expect(parsed?.pinnedSlots).toHaveLength(2);

    // Toggling identical pin removes it
    s = togglePinnedSlot(s, 'H', 4, 0, 4);
    expect(s.doc.pinnedSlots).toEqual([
      { orientation: 'H', lineIndex: 4, start: 5, length: 5, certainty: 'assumption' },
    ]);
  });

  it('manages additive line-bubble and word-placement exclusions with undo and branch support', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [5, 5, 4]);
    const b1 = s.activeBubbleId!;
    s = createBubble(s, 'H', [6, 4, 4]);
    const b2 = s.activeBubbleId!;

    s = setClaimMode(s, 'fact');
    s = toggleLineBubbleExclusion(s, 'H', 0, b1);
    s = setClaimMode(s, 'assumption');
    s = toggleLineBubbleExclusion(s, 'H', 0, b2);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(2);

    // Toggling existing exclusion restores it
    s = toggleLineBubbleExclusion(s, 'H', 0, b1);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(1);

    // Assigning an excluded bubble removes its exclusion
    s = assignLineBubble(s, 'H', 0, b2);
    expect(s.doc.lineBubbles.H[0]).toBe(b2);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(0);

    // Excluding an assigned bubble clears its assignment
    s = toggleLineBubbleExclusion(s, 'H', 0, b2);
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(1);

    // Checkpoint + word exclusions
    s = pushCheckpoint(s, 'Vor Ausschluss');
    s = toggleWordPlacementExclusion(s, 'H:ARNO', 0, 0);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(1);
    s = backtrackToCheckpoint(s);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(0);

    // Placing a word clears its exclusion; excluding a placed word removes placement
    s = toggleWordPlacementExclusion(s, 'H:BAHR', 9, 0);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(1);
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    expect(s.doc.placements.some((p) => p.wordId === 'H:BAHR')).toBe(true);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(0);
    s = toggleWordPlacementExclusion(s, 'H:BAHR', 9, 0);
    expect(s.doc.placements.some((p) => p.wordId === 'H:BAHR')).toBe(false);
    expect(s.doc.exclusions?.wordPlacements).toHaveLength(1);

    // Matrix UI controls
    s = setActiveOrientation(s, 'V');
    expect(s.activeOrientation).toBe('V');
    s = setPlacementMatrixMode(s, 'perms');
    expect(s.placementMatrixMode).toBe('perms');
    s = toggleExpandedPermBubble(s, b1);
    expect(s.expandedPermBubbleId).toBe(b1);
    s = setMatrixPermTarget(s, { orientation: 'H', lineIndex: 2, bubbleId: b1 });
    expect(s.matrixPermTarget).toEqual({ orientation: 'H', lineIndex: 2, bubbleId: b1 });
  });

  it('keeps doc.bubbles canonically descending sorted and preserves per-order exclusions', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [5, 5, 4]);
    const b554 = s.activeBubbleId!;
    s = createBubble(s, 'H', [6, 4, 4]);
    s = createBubble(s, 'H', [7, 7]);
    expect(s.doc.bubbles.map((b) => b.slots)).toEqual([
      [7, 7],
      [6, 4, 4],
      [5, 5, 4],
    ]);

    // Exclude [5,5,4] only -> assignLineBubble picks next open [5,4,5]
    s = setClaimMode(s, 'fact');
    s = toggleLineBubbleOrderExclusion(s, 'H', 2, b554, [5, 5, 4]);
    expect(s.doc.exclusions?.lineBubbles).toEqual([
      { orientation: 'H', lineIndex: 2, bubbleId: b554, order: [5, 5, 4], certainty: 'fact' },
    ]);
    s = assignLineBubble(s, 'H', 2, b554);
    expect(s.doc.lineBubbleOrders?.H[2]).toEqual([5, 4, 5]);

    // Excluding the currently assigned permutation clears that line assignment
    s = toggleLineBubbleOrderExclusion(s, 'H', 2, b554, [5, 4, 5]);
    expect(s.doc.lineBubbles.H[2]).toBeUndefined();

    // Excluding the last open order [4,5,5] leaves all 3 excluded; whole toggle restores all
    s = toggleLineBubbleOrderExclusion(s, 'H', 2, b554, [4, 5, 5]);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(3);
    s = toggleLineBubbleExclusion(s, 'H', 2, b554);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(0);

    // Whole exclusion split: excluding whole then toggling [4,5,5] opens [4,5,5] and keeps other 2 excluded
    s = toggleLineBubbleExclusion(s, 'H', 2, b554);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(1);
    s = toggleLineBubbleOrderExclusion(s, 'H', 2, b554, [4, 5, 5]);
    expect(s.doc.exclusions?.lineBubbles).toHaveLength(2);
    expect(s.doc.exclusions?.lineBubbles.some((e) => e.order?.join(',') === '5,5,4')).toBe(true);
    expect(s.doc.exclusions?.lineBubbles.some((e) => e.order?.join(',') === '5,4,5')).toBe(true);
    expect(s.doc.exclusions?.lineBubbles.some((e) => e.order?.join(',') === '4,5,5')).toBe(false);

    // JSON round-trip preserves per-order exclusions & canonical sorting
    const rt = deserializeDocument(serializeDocument(s.doc));
    expect(rt?.exclusions?.lineBubbles).toHaveLength(2);
    expect(rt?.bubbles.map((b) => b.slots)).toEqual([
      [7, 7],
      [6, 4, 4],
      [5, 5, 4],
    ]);
  });

  it('switches activeOrientation globally without resetting selection, step, tab, or charPos', () => {
    let s = createInitialStore(createPreset168());
    s = setStep(s, 'placement');
    s = setSelectedCell(s, [4, 6]);
    s = setPlacementTab(s, 'cell');
    s = setCellCharPos(s, 'H', 2);
    s = setCellCharPos(s, 'V', 3);

    s = toggleOrientationFacet(s, 'V');
    expect(s.activeOrientation).toBe('V');
    expect(s.step).toBe('placement');
    expect(s.selectedCell).toEqual([4, 6]);
    expect(s.placementTab).toBe('cell');
    expect(s.cellCharPosH).toBe(2);
    expect(s.cellCharPosV).toBe(3);

    s = setMatrixPermTarget(s, { orientation: 'V', lineIndex: 2, bubbleId: 'bv' });
    s = toggleOrientationFacet(s, 'V');
    expect(s.activeOrientation).toBe('both');
    expect(s.selectedCell).toEqual([4, 6]);
    expect(s.matrixPermTarget).toEqual({ orientation: 'V', lineIndex: 2, bubbleId: 'bv' });

    s = toggleOrientationFacet(s, 'H');
    expect(s.activeOrientation).toBe('H');
    expect(s.selectedCell).toEqual([4, 6]);
    expect(s.matrixPermTarget).toBeNull();
  });

  it('losslessly migrates legacy v1 documents with rotated duplicate bubbles and swapped barriers to v3', () => {
    const legacy = {
      setup: {
        ...createPreset168(),
        vBarriers: ['0,3', '4,4'],
        hBarriers: ['3,1'],
      },
      bubbles: [
        { id: 'b1', orientation: 'H', slots: [5, 5, 4] },
        { id: 'b2', orientation: 'H', slots: [4, 5, 5] },
        { id: 'b3', orientation: 'H', slots: [5, 4, 5] },
      ],
      links: [{ id: 'l1', hWordId: 'H:BAHR', vWordId: 'V:EBEN', hIndex: 0, vIndex: 1, certainty: 'fact' }],
      lineBubbles: { H: { 0: 'b2', 1: 'b1', 2: 'b3' }, V: {} },
      lineBubbleCertainty: { H: { 0: 'fact', 1: 'assumption', 2: 'backtracking' }, V: {} },
      bubbleScenarios: [
        { id: 's1', name: 'Option A', orientation: 'H', counts: { b1: 5, b2: 2, b3: 2 } },
      ],
      placements: [{ wordId: 'H:BAHR', row: 9, col: 0, certainty: 'fact' }],
    };

    const migrated = deserializeDocument(JSON.stringify(legacy));
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(3);
    expect(migrated!.setup.hBarriers).toEqual(['0,3', '4,4']);
    expect(migrated!.setup.vBarriers).toEqual(['3,1']);
    expect(migrated!.bubbles).toEqual([{ id: 'b1', orientation: 'H', slots: [5, 5, 4] }]);
    expect(migrated!.lineBubbles.H).toEqual({ 0: 'b1', 1: 'b1', 2: 'b1' });
    expect(migrated!.lineBubbleOrders?.H).toEqual({
      0: [4, 5, 5],
      1: [5, 5, 4],
      2: [5, 4, 5],
    });
    expect(migrated!.lineBubbleCertainty?.H).toEqual({
      0: 'fact',
      1: 'assumption',
      2: 'assumption',
    });
    expect(migrated!.bubbleScenarios?.[0]?.counts).toEqual({ b1: 9 });
    expect(migrated!.placements).toEqual([{ wordId: 'H:BAHR', row: 9, col: 0, certainty: 'fact' }]);
    expect(migrated!.links).toHaveLength(1);
    expect(migrated!.exclusions).toEqual({ lineBubbles: [], wordPlacements: [] });

    // Strictly idempotent
    expect(migrateDocument(migrated!)).toEqual(migrated);
  });

  it('migrates legacy v2 documents by swapping vBarriers and hBarriers to flow direction exactly once', () => {
    const v2 = {
      schemaVersion: 2,
      setup: {
        ...createPreset168(),
        vBarriers: ['0,3', '4,4'],
        hBarriers: ['3,1'],
      },
      bubbles: [],
      links: [],
      lineBubbles: { H: {}, V: {} },
      lineBubbleOrders: { H: {}, V: {} },
      exclusions: { lineBubbles: [], wordPlacements: [] },
      placements: [],
    };

    const migrated = deserializeDocument(JSON.stringify(v2));
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(3);
    expect(migrated!.setup.hBarriers).toEqual(['0,3', '4,4']);
    expect(migrated!.setup.vBarriers).toEqual(['3,1']);

    // Idempotent: running again must NOT swap back
    const twice = migrateDocument(migrated!);
    expect(twice.schemaVersion).toBe(3);
    expect(twice.setup.hBarriers).toEqual(['0,3', '4,4']);
    expect(twice.setup.vBarriers).toEqual(['3,1']);
  });
});
