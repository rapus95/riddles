import { describe, expect, it } from 'vitest';
import { createPreset168 } from '../src/model/presets.ts';
import {
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  clearLineBubble,
  createBubble,
  createInitialStore,
  deleteBubble,
  deserializeDocument,
  duplicateBubble,
  movePlacedWord,
  placeWordWithCluster,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  reorderBubbleSlot,
  rotateBubbleSlots,
  serializeDocument,
  setFixedLetter,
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
    expect(s.doc.placements).toContainEqual({ wordId: 'H:BAHR', row: 9, col: 0 });
    expect(s.doc.placements).toContainEqual({ wordId: 'V:EBEN', row: 8, col: 0 });

    s = movePlacedWord(s, 'H:BAHR', 8, 2);
    expect(s.doc.placements).toContainEqual({ wordId: 'H:BAHR', row: 8, col: 2 });
    expect(s.doc.placements).toContainEqual({ wordId: 'V:EBEN', row: 7, col: 2 });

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
});
