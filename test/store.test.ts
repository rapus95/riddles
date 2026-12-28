import { describe, expect, it } from 'vitest';
import { createPreset168 } from '../src/model/presets.ts';
import {
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  clearCrossToggles,
  clearLineBubble,
  closeAlignDialog,
  coupleCellIntersection,
  createBranch,
  createBubble,
  createBubbleScenario,
  createInitialStore,
  deleteBubble,
  deleteBubbleScenario,
  deserializeDocument,
  discardBranch,
  duplicateBubble,
  duplicateBubbleScenario,
  mergeBubbles,
  movePlacedWord,
  openAlignDialog,
  placeWordWithCluster,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  reorderBubbleSlot,
  restoreBranch,
  rotateBubbleSlots,
  serializeDocument,
  setBubblesOrientation,
  setCellCharPos,
  setClaimMode,
  setFixedLetter,
  setPlacementCertainty,
  setScenarioBubbleCount,
  setVerticalWordLayout,
  toggleCrossLength,
  toggleCrossLetter,
  toggleHBarrier,
  toggleVBarrier,
  undo,
} from '../src/store/puzzleStore.ts';

describe('puzzleStore lifecycle', () => {
  it('supports setup edits (barriers, fixed letters) with undo/redo', () => {
    let s = createInitialStore(createPreset168());
    s = toggleVBarrier(s, 1, 1);
    expect(s.doc.setup.vBarriers).toContain('1,1');
    s = toggleHBarrier(s, 2, 2);
    expect(s.doc.setup.hBarriers).toContain('2,2');
    s = setFixedLetter(s, 0, 0, 'z');
    expect(s.doc.setup.fixedLetters['0,0']).toBe('Z');

    s = undo(s);
    expect(s.doc.setup.fixedLetters['0,0']).toBeUndefined();
    s = redo(s);
    expect(s.doc.setup.fixedLetters['0,0']).toBe('Z');
  });

  it('supports incremental bubble building, reorder, rotate, duplicate, slot removal and delete', () => {
    let s = createInitialStore(createPreset168());
    s = createBubble(s, 'H', [5]);
    const id = s.activeBubbleId!;
    expect(id).toBeTruthy();

    s = appendBubbleSlot(s, id, 4);
    s = appendBubbleSlot(s, id, 3);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 4, 3]);

    s = reorderBubbleSlot(s, id, 0, 2);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([4, 3, 5]);

    s = rotateBubbleSlots(s, id, 1);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 4, 3]);

    s = duplicateBubble(s, id);
    expect(s.doc.bubbles.length).toBe(2);

    s = removeBubbleSlot(s, id, 1);
    expect(s.doc.bubbles.find((b) => b.id === id)?.slots).toEqual([5, 3]);

    s = assignLineBubble(s, 'H', 0, id);
    expect(s.doc.lineBubbles.H[0]).toBe(id);

    s = clearLineBubble(s, 'H', 0);
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();

    s = assignLineBubble(s, 'H', 0, id);
    s = deleteBubble(s, id);
    expect(s.doc.bubbles.find((b) => b.id === id)).toBeUndefined();
    expect(s.doc.lineBubbles.H[0]).toBeUndefined();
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

    // Valid dual-composed merge: [4] + [5, 5] -> [4, 5, 5]
    s = mergeBubbles(s, srcId, targetId);
    expect(s.doc.bubbles.find((b) => b.id === srcId)).toBeUndefined();
    expect(s.doc.bubbles.find((b) => b.id === targetId)?.slots).toEqual([4, 5, 5]);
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

    s = setPlacementCertainty(s, 'H:BAHR', 'backtracking');
    expect(s.doc.placements.find((p) => p.wordId === 'H:BAHR')?.certainty).toBe('backtracking');
  });

  it('supports branch creation, restore (with undo), and discard', () => {
    let s = createInitialStore(createPreset168());
    s = placeWordWithCluster(s, 'H:BAHR', 9, 0);
    s = createBranch(s, 'Testpfad');
    expect(s.branchSnapshot).not.toBeNull();

    s = placeWordWithCluster(s, 'H:ARNO', 0, 0);
    expect(s.doc.placements.length).toBe(2);

    s = restoreBranch(s);
    expect(s.branchSnapshot).toBeNull();
    expect(s.doc.placements.map((p) => p.wordId)).toEqual(['H:BAHR']);

    // Restore itself is undoable
    s = undo(s);
    expect(s.doc.placements.length).toBe(2);

    s = createBranch(s);
    s = discardBranch(s);
    expect(s.branchSnapshot).toBeNull();
    expect(s.doc.placements.length).toBe(2);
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

  it('switches bubblesOrientation independently between H and V', () => {
    let s = createInitialStore(createPreset168());
    expect(s.bubblesOrientation).toBe('H');
    s = setBubblesOrientation(s, 'V');
    expect(s.bubblesOrientation).toBe('V');
    s = setBubblesOrientation(s, 'H');
    expect(s.bubblesOrientation).toBe('H');
  });
});
