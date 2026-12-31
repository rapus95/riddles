import { buildAnchorClusters, getClusterForWord, projectClusterPlacement } from './clusters.ts';
import { sameMultiset, uniquePermutations } from './combinatorics.ts';
import { matchesWordPattern } from './parser.ts';
import {
  cellKey,
  lineKey,
  type BubbleMultisetLineEval,
  type BubbleSlotRange,
  type CellKey,
  type CellPencilMark,
  type CellSlotOptionResult,
  type ClaimCertainty,
  type CombinatoricsBubble,
  type ConflictItem,
  type ConflictSeverity,
  type GridEvaluation,
  type Orientation,
  type OrientationFacet,
  type PlacedWord,
  type PlacementCandidate,
  type PuzzleDocument,
  type VictoryStatus,
  type WordEntry,
  type WordPlacementExclusion,
} from './types.ts';

function wordMapFromDoc(doc: PuzzleDocument): Map<string, WordEntry> {
  const map = new Map<string, WordEntry>();
  for (const w of doc.setup.words) map.set(w.id, w);
  return map;
}

export function getSlotsRanges(slots: readonly number[]): readonly BubbleSlotRange[] {
  const ranges: BubbleSlotRange[] = [];
  let cursor = 0;
  for (let i = 0; i < slots.length; i += 1) {
    const length = slots[i] ?? 0;
    const end = cursor + length - 1;
    ranges.push({ slotIndex: i, start: cursor, length, end });
    cursor += length;
  }
  return ranges;
}

export function getBubbleSlots(bubble: CombinatoricsBubble): readonly BubbleSlotRange[] {
  return getSlotsRanges(bubble.slots);
}

export function getLineBubbleSlots(
  doc: PuzzleDocument,
  orientation: Orientation,
  lineIndex: number,
): readonly number[] | null {
  const bubbleId = doc.lineBubbles[orientation][lineIndex];
  if (!bubbleId) return null;
  const bubble = doc.bubbles.find((b) => b.id === bubbleId);
  if (!bubble) return null;
  const storedOrder = doc.lineBubbleOrders?.[orientation][lineIndex];
  if (storedOrder && sameMultiset(storedOrder, bubble.slots)) {
    return storedOrder;
  }
  return bubble.slots;
}

function addBoundedLineSegment(
  doc: PuzzleDocument,
  orientation: Orientation,
  lineIndex: number,
  cellPos: number,
  out: Set<CellKey>,
): void {
  const lineLen = orientation === 'H' ? doc.setup.cols : doc.setup.rows;
  if (cellPos < 0 || cellPos >= lineLen) return;

  const breaksAfter = new Set<number>();

  // 1. Setup barriers along this line
  const barriers = orientation === 'H' ? doc.setup.hBarriers : doc.setup.vBarriers;
  for (const k of barriers) {
    const [rStr, cStr] = k.split(',');
    const r = Number(rStr);
    const c = Number(cStr);
    if (orientation === 'H') {
      if (r === lineIndex && c >= 0 && c < lineLen - 1) breaksAfter.add(c);
    } else {
      if (c === lineIndex && r >= 0 && r < lineLen - 1) breaksAfter.add(r);
    }
  }

  // 2. Assigned bubble slot dividers on this line
  const bubbleSlots = getLineBubbleSlots(doc, orientation, lineIndex);
  if (bubbleSlots) {
    for (const s of getSlotsRanges(bubbleSlots)) {
      if (s.end >= 0 && s.end < lineLen - 1) breaksAfter.add(s.end);
    }
  }

  // 3. Pinned slot edges on this line
  for (const pin of doc.pinnedSlots ?? []) {
    if (pin.orientation !== orientation || pin.lineIndex !== lineIndex) continue;
    if (pin.start > 0 && pin.start <= lineLen - 1) breaksAfter.add(pin.start - 1);
    const end = pin.start + pin.length - 1;
    if (end >= 0 && end < lineLen - 1) breaksAfter.add(end);
  }

  // 4. Placed word edges in the same orientation on this line
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  for (const p of doc.placements) {
    const w = wordMap.get(p.wordId);
    if (!w || w.orientation !== orientation) continue;
    const pLine = orientation === 'H' ? p.row : p.col;
    if (pLine !== lineIndex) continue;
    const start = orientation === 'H' ? p.col : p.row;
    const end = start + w.length - 1;
    if (start > 0 && start <= lineLen - 1) breaksAfter.add(start - 1);
    if (end >= 0 && end < lineLen - 1) breaksAfter.add(end);
  }

  let segStart = cellPos;
  while (segStart > 0 && !breaksAfter.has(segStart - 1)) {
    segStart -= 1;
  }
  let segEnd = cellPos;
  while (segEnd < lineLen - 1 && !breaksAfter.has(segEnd)) {
    segEnd += 1;
  }

  for (let pos = segStart; pos <= segEnd; pos += 1) {
    out.add(orientation === 'H' ? cellKey(lineIndex, pos) : cellKey(pos, lineIndex));
  }
}

export function getActiveSlotCells(
  doc: PuzzleDocument,
  selectedCell: readonly [number, number] | null,
  facet: OrientationFacet = 'both',
): ReadonlySet<CellKey> {
  const result = new Set<CellKey>();
  if (!selectedCell) return result;
  const [sr, sc] = selectedCell;
  if (facet !== 'V') addBoundedLineSegment(doc, 'H', sr, sc, result);
  if (facet !== 'H') addBoundedLineSegment(doc, 'V', sc, sr, result);
  return result;
}

function findWordExclusionInternal(
  doc: PuzzleDocument,
  wordId: string,
  row: number,
  col: number,
): WordPlacementExclusion | null {
  const list = doc.exclusions?.wordPlacements;
  if (!list || list.length === 0) return null;
  return list.find((e) => e.wordId === wordId && e.row === row && e.col === col) ?? null;
}

function getWordCells(word: WordEntry, row: number, col: number): readonly {
  readonly r: number;
  readonly c: number;
  readonly letter: string;
  readonly key: CellKey;
}[] {
  const out: {
    readonly r: number;
    readonly c: number;
    readonly letter: string;
    readonly key: CellKey;
  }[] = [];
  for (let i = 0; i < word.text.length; i += 1) {
    const r = word.orientation === 'H' ? row : row + i;
    const c = word.orientation === 'H' ? col + i : col;
    out.push({ r, c, letter: word.text[i] ?? '', key: cellKey(r, c) });
  }
  return out;
}

function lineLength(doc: PuzzleDocument, orientation: Orientation): number {
  return orientation === 'H' ? doc.setup.cols : doc.setup.rows;
}

export function evaluateBubbleOnLine(
  doc: PuzzleDocument,
  bubble: CombinatoricsBubble,
  orientation: Orientation,
  lineIndex: number,
  orderSlots?: readonly number[],
): readonly ConflictItem[] {
  const conflicts: ConflictItem[] = [];
  const activeSlots = orderSlots ?? bubble.slots;
  const maxLen = lineLength(doc, orientation);
  const slots = getSlotsRanges(activeSlots);
  const totalLen = slots.reduce((acc, s) => acc + s.length, 0);
  const patternLabel = activeSlots.join('+');

  if (totalLen > maxLen) {
    const cells: CellKey[] = [];
    for (let i = 0; i < maxLen; i += 1) {
      cells.push(orientation === 'H' ? cellKey(lineIndex, i) : cellKey(i, lineIndex));
    }
    conflicts.push({
      kind: 'bubble_overflow',
      message: `Bubble ${patternLabel} (Σ ${totalLen}) passt nicht in ${orientation === 'H' ? 'Zeile' : 'Spalte'} ${lineIndex + 1} (Länge ${maxLen})`,
      cells,
      bubbleId: bubble.id,
      lineIndex,
      orientation,
    });
  }

  // Prüfe Setup-Grenzen (im Wortfluss): hBarriers begrenzen H-Wörter, vBarriers begrenzen V-Wörter
  const slotEnds = new Set(slots.map((s) => s.end));
  if (orientation === 'H') {
    for (const bKey of doc.setup.hBarriers) {
      const [br, bc] = bKey.split(',').map(Number);
      if (br === lineIndex && bc !== undefined && !slotEnds.has(bc) && bc < totalLen - 1) {
        conflicts.push({
          kind: 'bubble_barrier_conflict',
          message: `Bubble ${patternLabel} schneidet Grenze in Z${lineIndex + 1} nach S${bc + 1}`,
          cells: [cellKey(lineIndex, bc), cellKey(lineIndex, bc + 1)],
          bubbleId: bubble.id,
          lineIndex,
          orientation,
        });
      }
    }
  } else {
    for (const bKey of doc.setup.vBarriers) {
      const [br, bc] = bKey.split(',').map(Number);
      if (bc === lineIndex && br !== undefined && !slotEnds.has(br) && br < totalLen - 1) {
        conflicts.push({
          kind: 'bubble_barrier_conflict',
          message: `Bubble ${patternLabel} schneidet Grenze in S${lineIndex + 1} nach Z${br + 1}`,
          cells: [cellKey(br, lineIndex), cellKey(br + 1, lineIndex)],
          bubbleId: bubble.id,
          lineIndex,
          orientation,
        });
      }
    }
  }

  // Gepinnte Slots auf dieser Linie prüfen
  for (const pin of doc.pinnedSlots ?? []) {
    if (pin.orientation !== orientation || pin.lineIndex !== lineIndex) continue;
    const matchesPin = slots.some((s) => s.start === pin.start && s.length === pin.length);
    if (!matchesPin) {
      const cells: CellKey[] = [];
      for (let i = 0; i < pin.length; i += 1) {
        const pos = pin.start + i;
        if (pos >= 0 && pos < maxLen) {
          cells.push(orientation === 'H' ? cellKey(lineIndex, pos) : cellKey(pos, lineIndex));
        }
      }
      const axis = orientation === 'H' ? 'S' : 'Z';
      conflicts.push({
        kind: 'bubble_slot_mismatch',
        severity: pin.certainty === 'fact' ? 'hard' : 'soft',
        message: `Bubble ${patternLabel} passt nicht zu gepinntem ${pin.length}er-Slot (${axis}${pin.start + 1}–${axis}${pin.start + pin.length})`,
        cells,
        bubbleId: bubble.id,
        lineIndex,
        orientation,
      });
    }
  }

  // Prüfe bereits platzierte Wörter derselben Orientierung auf dieser Linie
  const words = wordMapFromDoc(doc);
  for (const p of doc.placements) {
    const w = words.get(p.wordId);
    if (!w || w.orientation !== orientation) continue;
    const onThisLine = orientation === 'H' ? p.row === lineIndex : p.col === lineIndex;
    if (!onThisLine) continue;

    const start = orientation === 'H' ? p.col : p.row;
    const matchesSlot = slots.some((s) => s.start === start && s.length === w.length);
    if (!matchesSlot) {
      const cells = getWordCells(w, p.row, p.col).map((x) => x.key);
      conflicts.push({
        kind: 'bubble_word_conflict',
        severity: p.certainty === 'fact' ? 'hard' : 'soft',
        message: `${w.text} (${w.length}er) passt nicht zur Bubble ${patternLabel}`,
        cells,
        wordId: w.id,
        bubbleId: bubble.id,
        lineIndex,
        orientation,
      });
    }
  }

  return conflicts;
}

export function evaluateBubbleMultisetOnLine(
  doc: PuzzleDocument,
  bubble: CombinatoricsBubble,
  orientation: Orientation,
  lineIndex: number,
): BubbleMultisetLineEval {
  const allOrders = uniquePermutations(bubble.slots);
  const validOrders: (readonly number[])[] = [];
  const softOnlyOrders: (readonly number[])[] = [];
  const conflictsByOrder: (readonly ConflictItem[])[] = [];

  for (const order of allOrders) {
    const conflicts = evaluateBubbleOnLine(doc, bubble, orientation, lineIndex, order);
    conflictsByOrder.push(conflicts);
    if (conflicts.length === 0) {
      validOrders.push(order);
    } else if (conflicts.every((c) => (c.severity ?? 'hard') !== 'hard')) {
      softOnlyOrders.push(order);
    }
  }

  const bestOrder = validOrders[0] ?? softOnlyOrders[0] ?? allOrders[0] ?? bubble.slots;
  const bestIdx = allOrders.indexOf(bestOrder);
  const bestConflicts = bestIdx >= 0 ? (conflictsByOrder[bestIdx] ?? []) : [];
  const severity: ConflictSeverity =
    validOrders.length > 0 ? 'none' : softOnlyOrders.length > 0 ? 'soft' : 'hard';

  return {
    bubble,
    validOrders,
    softOnlyOrders,
    allOrders,
    bestOrder,
    bestConflicts,
    severity,
  };
}

function checkSinglePlacementAgainstContext(
  doc: PuzzleDocument,
  word: WordEntry,
  row: number,
  col: number,
  existingLetters: ReadonlyMap<CellKey, readonly { readonly letter: string; readonly orientation: Orientation; readonly wordId: string; readonly certainty: ClaimCertainty }[]>,
  vBarrierSet: ReadonlySet<CellKey>,
  hBarrierSet: ReadonlySet<CellKey>,
  viaCrossWordId?: string,
): readonly ConflictItem[] {
  const conflicts: ConflictItem[] = [];
  const labelPrefix = viaCrossWordId ? `Kreuz ${word.text}: ` : '';
  const extraCross = viaCrossWordId ? { viaCrossWordId } : {};

  const wordCells = getWordCells(word, row, col);
  const inBoundKeys: CellKey[] = [];

  for (const wc of wordCells) {
    const oob = wc.r < 0 || wc.r >= doc.setup.rows || wc.c < 0 || wc.c >= doc.setup.cols;
    if (oob) {
      conflicts.push({
        kind: 'out_of_bounds',
        severity: 'hard',
        message: `${labelPrefix}${word.text} ragt aus dem Gitter (Z${wc.r + 1}·S${wc.c + 1})`,
        cells: inBoundKeys,
        wordId: word.id,
        ...extraCross,
      });
      continue;
    }

    inBoundKeys.push(wc.key);

    const fixed = doc.setup.fixedLetters[wc.key];
    if (fixed && fixed !== wc.letter) {
      conflicts.push({
        kind: 'fixed_letter_mismatch',
        severity: 'hard',
        message: `${labelPrefix}Fixbuchstabe ${fixed} ≠ ${wc.letter} bei Z${wc.r + 1}·S${wc.c + 1}`,
        cells: [wc.key],
        wordId: word.id,
        ...extraCross,
      });
    }

    const existing = existingLetters.get(wc.key) ?? [];
    for (const ex of existing) {
      if (ex.wordId === word.id) continue;
      const sev: 'hard' | 'soft' = ex.certainty === 'fact' ? 'hard' : 'soft';
      if (ex.orientation === word.orientation) {
        conflicts.push({
          kind: 'same_orientation_overlap',
          severity: sev,
          message: `${labelPrefix}Überlappung gleicher Richtung bei Z${wc.r + 1}·S${wc.c + 1}`,
          cells: [wc.key],
          wordId: word.id,
          ...extraCross,
        });
      } else if (ex.letter !== wc.letter) {
        conflicts.push({
          kind: 'letter_mismatch',
          severity: sev,
          message: `${labelPrefix}${ex.letter} ≠ ${wc.letter} bei Z${wc.r + 1}·S${wc.c + 1}`,
          cells: [wc.key],
          wordId: word.id,
          ...extraCross,
        });
      }
    }
  }

  // Innere Grenzen prüfen
  for (let i = 0; i < wordCells.length - 1; i += 1) {
    const cur = wordCells[i]!;
    const next = wordCells[i + 1]!;
    if (
      cur.r < 0 ||
      cur.r >= doc.setup.rows ||
      cur.c < 0 ||
      cur.c >= doc.setup.cols ||
      next.r < 0 ||
      next.r >= doc.setup.rows ||
      next.c < 0 ||
      next.c >= doc.setup.cols
    ) {
      continue;
    }

    if (word.orientation === 'H' && hBarrierSet.has(cur.key)) {
      conflicts.push({
        kind: 'barrier_crossed',
        severity: 'hard',
        message: `${labelPrefix}${word.text} kreuzt Grenze nach Z${cur.r + 1}·S${cur.c + 1}`,
        cells: [cur.key, next.key],
        wordId: word.id,
        ...extraCross,
      });
    } else if (word.orientation === 'V' && vBarrierSet.has(cur.key)) {
      conflicts.push({
        kind: 'barrier_crossed',
        severity: 'hard',
        message: `${labelPrefix}${word.text} kreuzt Grenze nach Z${cur.r + 1}·S${cur.c + 1}`,
        cells: [cur.key, next.key],
        wordId: word.id,
        ...extraCross,
      });
    }
  }

  // Zugewiesene Zeilen-/Spalten-Bubble (mit linienspezifischer Permutation) prüfen
  const lineIdx = word.orientation === 'H' ? row : col;
  const assignedBubbleId =
    word.orientation === 'H' ? doc.lineBubbles.H[lineIdx] : doc.lineBubbles.V[lineIdx];
  if (assignedBubbleId) {
    const bubble = doc.bubbles.find((b) => b.id === assignedBubbleId);
    const activeSlots = getLineBubbleSlots(doc, word.orientation, lineIdx);
    if (bubble && activeSlots) {
      const slots = getSlotsRanges(activeSlots);
      const startPos = word.orientation === 'H' ? col : row;
      const matches = slots.some((s) => s.start === startPos && s.length === word.length);
      if (!matches) {
        const bubbleCertainty: ClaimCertainty =
          doc.lineBubbleCertainty?.[word.orientation][lineIdx] ?? 'assumption';
        conflicts.push({
          kind: 'bubble_slot_mismatch',
          severity: bubbleCertainty === 'fact' ? 'hard' : 'soft',
          message: `${labelPrefix}${word.text} (${word.length}er) passt nicht in ${word.orientation === 'H' ? 'Z' : 'S'}${lineIdx + 1}-Bubble (${activeSlots.join('+')})`,
          cells: inBoundKeys,
          wordId: word.id,
          bubbleId: bubble.id,
          lineIndex: lineIdx,
          orientation: word.orientation,
          ...extraCross,
        });
      }
    }
  }

  // Gepinnte Slots prüfen
  const wordStart = word.orientation === 'H' ? col : row;
  const wordEnd = wordStart + word.length - 1;
  for (const pin of doc.pinnedSlots ?? []) {
    if (pin.orientation !== word.orientation || pin.lineIndex !== lineIdx) continue;
    const pinEnd = pin.start + pin.length - 1;
    const overlaps = wordStart <= pinEnd && wordEnd >= pin.start;
    if (overlaps && !(wordStart === pin.start && word.length === pin.length)) {
      const axis = word.orientation === 'H' ? 'S' : 'Z';
      conflicts.push({
        kind: 'bubble_slot_mismatch',
        severity: pin.certainty === 'fact' ? 'hard' : 'soft',
        message: `${labelPrefix}${word.text} (${word.length}er) verletzt gepinnten ${pin.length}er-Slot (${axis}${pin.start + 1}–${axis}${pinEnd + 1})`,
        cells: inBoundKeys,
        wordId: word.id,
        lineIndex: lineIdx,
        orientation: word.orientation,
        ...extraCross,
      });
    }
  }

  return conflicts;
}

export function evaluatePlacementCandidate(
  doc: PuzzleDocument,
  wordId: string,
  startRow: number,
  startCol: number,
): PlacementCandidate {
  const words = wordMapFromDoc(doc);
  const word = words.get(wordId);
  if (!word) {
    return {
      word: { id: wordId, text: wordId, orientation: 'H', length: 0 },
      startRow,
      startCol,
      clusterPlacements: [],
      crossCount: 0,
      conflicts: [
        {
          kind: 'word_already_placed',
          message: `Unbekanntes Wort: ${wordId}`,
          cells: [],
          wordId,
        },
      ],
      hasConflict: true,
      severity: 'hard',
      isAlreadyPlacedHere: false,
    };
  }

  const clusters = buildAnchorClusters(doc.setup.words, doc.links);
  const cluster = getClusterForWord(wordId, clusters);
  const clusterPlacements = projectClusterPlacement(wordId, startRow, startCol, cluster);
  const clusterWordIds = new Set(clusterPlacements.map((p) => p.wordId));

  const existingPlacementMap = new Map<string, PlacedWord>();
  for (const p of doc.placements) {
    existingPlacementMap.set(p.wordId, p);
  }

  const existingHere = existingPlacementMap.get(wordId);
  const isAlreadyPlacedHere =
    existingHere !== undefined && existingHere.row === startRow && existingHere.col === startCol;

  // Buchstaben aller NICHT zum zu bewegenden Cluster gehörenden platzierten Wörter sammeln
  const baseLetters = new Map<
    CellKey,
    { readonly letter: string; readonly orientation: Orientation; readonly wordId: string; readonly certainty: ClaimCertainty }[]
  >();
  for (const p of doc.placements) {
    if (clusterWordIds.has(p.wordId)) continue;
    const w = words.get(p.wordId);
    if (!w) continue;
    const cert: ClaimCertainty = p.certainty ?? 'assumption';
    for (const wc of getWordCells(w, p.row, p.col)) {
      if (wc.r < 0 || wc.r >= doc.setup.rows || wc.c < 0 || wc.c >= doc.setup.cols) continue;
      let list = baseLetters.get(wc.key);
      if (!list) {
        list = [];
        baseLetters.set(wc.key, list);
      }
      list.push({ letter: wc.letter, orientation: w.orientation, wordId: w.id, certainty: cert });
    }
  }

  const vBarrierSet = new Set(doc.setup.vBarriers);
  const hBarrierSet = new Set(doc.setup.hBarriers);
  const conflicts: ConflictItem[] = [];

  if (cluster && !cluster.isConsistent) {
    conflicts.push({
      kind: 'cluster_inconsistent',
      severity: 'hard',
      message: cluster.inconsistencyReason ?? 'Widersprüchlicher Anker-Cluster',
      cells: [],
      wordId,
    });
  }

  // Prüfe auch, ob ein verankertes Mitglied bereits an anderer Stelle platziert ist
  for (const cp of clusterPlacements) {
    const w = words.get(cp.wordId);
    if (!w) continue;
    const viaCrossWordId = cp.wordId === wordId ? undefined : cp.wordId;
    const prev = existingPlacementMap.get(cp.wordId);
    if (prev && (prev.row !== cp.row || prev.col !== cp.col) && !isAlreadyPlacedHere) {
      if (cp.wordId !== wordId) {
        conflicts.push({
          kind: 'word_already_placed',
          severity: prev.certainty === 'fact' ? 'hard' : 'soft',
          message: `Verankertes Wort ${w.text} liegt bereits bei Z${prev.row + 1}·S${prev.col + 1}`,
          cells: getWordCells(w, prev.row, prev.col).map((x) => x.key),
          wordId: w.id,
          viaCrossWordId: w.id,
        });
      }
    }

    conflicts.push(
      ...checkSinglePlacementAgainstContext(
        doc,
        w,
        cp.row,
        cp.col,
        baseLetters,
        vBarrierSet,
        hBarrierSet,
        viaCrossWordId,
      ),
    );
  }

  const severity: ConflictSeverity =
    conflicts.length === 0
      ? 'none'
      : conflicts.some((c) => (c.severity ?? 'hard') === 'hard')
        ? 'hard'
        : 'soft';

  return {
    word,
    startRow,
    startCol,
    clusterPlacements,
    crossCount: Math.max(0, clusterPlacements.length - 1),
    conflicts,
    hasConflict: conflicts.length > 0,
    severity,
    isAlreadyPlacedHere,
    ...(existingHere ? { placedCertainty: existingHere.certainty ?? 'assumption' } : {}),
  };
}

export function evaluateGridState(doc: PuzzleDocument): GridEvaluation {
  const words = wordMapFromDoc(doc);
  const vBarrierSet = new Set(doc.setup.vBarriers);
  const hBarrierSet = new Set(doc.setup.hBarriers);

  const lettersMutable = new Map<
    CellKey,
    { readonly letter: string; readonly orientation: Orientation; readonly wordId: string }[]
  >();
  const conflicts: ConflictItem[] = [];
  const conflictCells = new Set<CellKey>();
  const conflictWordIds = new Set<string>();
  const conflictLineKeys = new Set<string>();

  const recordConflict = (c: ConflictItem): void => {
    conflicts.push(c);
    for (const k of c.cells) conflictCells.add(k);
    if (c.wordId) conflictWordIds.add(c.wordId);
    if (c.viaCrossWordId) conflictWordIds.add(c.viaCrossWordId);
    if (c.orientation !== undefined && c.lineIndex !== undefined) {
      conflictLineKeys.add(lineKey(c.orientation, c.lineIndex));
    }
  };

  // Bubble-Konflikte je Linie (mit linienspezifischer Permutation)
  for (const orientation of ['H', 'V'] as const) {
    const map = doc.lineBubbles[orientation];
    for (const [idxStr, bubbleId] of Object.entries(map)) {
      const idx = Number(idxStr);
      const bubble = doc.bubbles.find((b) => b.id === bubbleId);
      if (!bubble) continue;
      const orderSlots = getLineBubbleSlots(doc, orientation, idx) ?? bubble.slots;
      for (const c of evaluateBubbleOnLine(doc, bubble, orientation, idx, orderSlots)) {
        recordConflict(c);
      }
    }
  }

  // Alle platzierten Wörter eintragen und prüfen
  const placedIds = new Set<string>();
  let placedH = 0;
  let placedV = 0;

  for (const p of doc.placements) {
    const w = words.get(p.wordId);
    if (!w) continue;
    if (placedIds.has(w.id)) {
      recordConflict({
        kind: 'word_already_placed',
        message: `${w.text} ist mehrfach platziert`,
        cells: [],
        wordId: w.id,
      });
      continue;
    }
    placedIds.add(w.id);
    if (w.orientation === 'H') placedH += 1;
    else placedV += 1;

    const wordCells = getWordCells(w, p.row, p.col);
    const inBoundKeys: CellKey[] = [];

    for (const wc of wordCells) {
      if (wc.r < 0 || wc.r >= doc.setup.rows || wc.c < 0 || wc.c >= doc.setup.cols) {
        recordConflict({
          kind: 'out_of_bounds',
          message: `${w.text} ragt aus dem Gitter (Z${wc.r + 1}·S${wc.c + 1})`,
          cells: inBoundKeys,
          wordId: w.id,
        });
        continue;
      }
      inBoundKeys.push(wc.key);

      const fixed = doc.setup.fixedLetters[wc.key];
      if (fixed && fixed !== wc.letter) {
        recordConflict({
          kind: 'fixed_letter_mismatch',
          message: `Fixbuchstabe ${fixed} ≠ ${wc.letter} (${w.text}, Z${wc.r + 1}·S${wc.c + 1})`,
          cells: [wc.key],
          wordId: w.id,
        });
      }

      let list = lettersMutable.get(wc.key);
      if (!list) {
        list = [];
        lettersMutable.set(wc.key, list);
      }
      for (const prev of list) {
        if (prev.orientation === w.orientation) {
          recordConflict({
            kind: 'same_orientation_overlap',
            message: `Überlappung ${prev.wordId} / ${w.id} bei Z${wc.r + 1}·S${wc.c + 1}`,
            cells: [wc.key],
            wordId: w.id,
          });
        } else if (prev.letter !== wc.letter) {
          recordConflict({
            kind: 'letter_mismatch',
            message: `Konflikt ${prev.letter} ≠ ${wc.letter} bei Z${wc.r + 1}·S${wc.c + 1}`,
            cells: [wc.key],
            wordId: w.id,
          });
        }
      }
      list.push({ letter: wc.letter, orientation: w.orientation, wordId: w.id });
    }

    // Innere Grenzen prüfen
    for (let i = 0; i < wordCells.length - 1; i += 1) {
      const cur = wordCells[i]!;
      const next = wordCells[i + 1]!;
      if (
        cur.r < 0 ||
        cur.r >= doc.setup.rows ||
        cur.c < 0 ||
        cur.c >= doc.setup.cols ||
        next.r < 0 ||
        next.r >= doc.setup.rows ||
        next.c < 0 ||
        next.c >= doc.setup.cols
      ) {
        continue;
      }
      if (w.orientation === 'H' && hBarrierSet.has(cur.key)) {
        recordConflict({
          kind: 'barrier_crossed',
          message: `${w.text} kreuzt Grenze nach Z${cur.r + 1}·S${cur.c + 1}`,
          cells: [cur.key, next.key],
          wordId: w.id,
        });
      } else if (w.orientation === 'V' && vBarrierSet.has(cur.key)) {
        recordConflict({
          kind: 'barrier_crossed',
          message: `${w.text} kreuzt Grenze nach Z${cur.r + 1}·S${cur.c + 1}`,
          cells: [cur.key, next.key],
          wordId: w.id,
        });
      }
    }

    // Gepinnte Slots prüfen
    const lineIdx = w.orientation === 'H' ? p.row : p.col;
    const wordStart = w.orientation === 'H' ? p.col : p.row;
    const wordEnd = wordStart + w.length - 1;
    for (const pin of doc.pinnedSlots ?? []) {
      if (pin.orientation !== w.orientation || pin.lineIndex !== lineIdx) continue;
      const pinEnd = pin.start + pin.length - 1;
      const overlaps = wordStart <= pinEnd && wordEnd >= pin.start;
      if (overlaps && !(wordStart === pin.start && w.length === pin.length)) {
        const axis = w.orientation === 'H' ? 'S' : 'Z';
        recordConflict({
          kind: 'bubble_slot_mismatch',
          severity: pin.certainty === 'fact' ? 'hard' : 'soft',
          message: `${w.text} (${w.length}er) verletzt gepinnten ${pin.length}er-Slot (${axis}${pin.start + 1}–${axis}${pinEnd + 1})`,
          cells: inBoundKeys,
          wordId: w.id,
          lineIndex: lineIdx,
          orientation: w.orientation,
        });
      }
    }
  }

  // Verankerte Link-Konsistenz (falls User später Links verändert)
  const placementMap = new Map<string, PlacedWord>();
  for (const p of doc.placements) placementMap.set(p.wordId, p);
  for (const cluster of buildAnchorClusters(doc.setup.words, doc.links)) {
    if (!cluster.isConsistent) {
      recordConflict({
        kind: 'cluster_inconsistent',
        message: cluster.inconsistencyReason ?? 'Widersprüchlicher Anker-Cluster',
        cells: [],
      });
    }
  }

  // Abdeckung zählen
  const totalCells = Math.max(0, doc.setup.rows) * Math.max(0, doc.setup.cols);
  const letters: Record<CellKey, readonly { readonly letter: string; readonly orientation: Orientation; readonly wordId: string }[]> = {};
  let coveredBoth = 0;
  for (const [k, entries] of lettersMutable.entries()) {
    letters[k] = entries;
    const hasH = entries.some((e) => e.orientation === 'H');
    const hasV = entries.some((e) => e.orientation === 'V');
    if (hasH && hasV) coveredBoth += 1;
  }

  const totalH = doc.setup.words.filter((w) => w.orientation === 'H').length;
  const totalV = doc.setup.words.filter((w) => w.orientation === 'V').length;
  const uncoveredCells = Math.max(0, totalCells - coveredBoth);

  const solved =
    totalCells > 0 &&
    totalH > 0 &&
    totalV > 0 &&
    placedH === totalH &&
    placedV === totalV &&
    conflicts.length === 0 &&
    uncoveredCells === 0;

  const victory: VictoryStatus = {
    solved,
    placedH,
    totalH,
    placedV,
    totalV,
    conflictCount: conflicts.length,
    uncoveredCells,
    totalCells,
  };

  return {
    conflicts,
    conflictCells,
    conflictWordIds,
    conflictLineKeys,
    letters,
    victory,
  };
}

export function getCellSlotOptions(
  doc: PuzzleDocument,
  row: number,
  col: number,
  orientation: Orientation,
  pattern = '',
  charPos1Based: number | null = null,
): CellSlotOptionResult {
  const effectiveCharPos = charPos1Based === 0 ? null : charPos1Based;
  const lineIndex = orientation === 'H' ? row : col;
  const pos = orientation === 'H' ? col : row;
  const bubbleId =
    orientation === 'H' ? doc.lineBubbles.H[lineIndex] : doc.lineBubbles.V[lineIndex];
  const bubble = bubbleId ? (doc.bubbles.find((b) => b.id === bubbleId) ?? null) : null;
  const activeSlots = bubble ? getLineBubbleSlots(doc, orientation, lineIndex) : null;

  let slotLength: number | null = null;
  let slotStart: number | null = null;
  let slotIndex: number | null = null;

  if (activeSlots && effectiveCharPos === null) {
    const slot = getSlotsRanges(activeSlots).find((s) => pos >= s.start && pos <= s.end) ?? null;
    if (slot) {
      slotLength = slot.length;
      slotStart = slot.start;
      slotIndex = slot.slotIndex;
    }
  } else if (!activeSlots && effectiveCharPos === null) {
    const pin = (doc.pinnedSlots ?? []).find(
      (p) =>
        p.orientation === orientation &&
        p.lineIndex === lineIndex &&
        pos >= p.start &&
        pos <= p.start + p.length - 1,
    );
    if (pin) {
      slotLength = pin.length;
      slotStart = pin.start;
      slotIndex = null;
    }
  }

  const placedIds = new Set(doc.placements.map((p) => p.wordId));
  const pool = doc.setup.words.filter((w) => {
    if (w.orientation !== orientation) return false;
    if (effectiveCharPos !== null) {
      if (w.length < Math.abs(effectiveCharPos)) return false;
    } else if (slotLength !== null && w.length !== slotLength) {
      return false;
    }
    if (pattern.trim() && !matchesWordPattern(w.text, pattern)) return false;
    return true;
  });

  const candidates: PlacementCandidate[] = pool.map((w) => {
    const offsetFromStart =
      effectiveCharPos === null
        ? null
        : effectiveCharPos > 0
          ? effectiveCharPos - 1
          : w.length + effectiveCharPos; // z. B. -1 => w.length - 1 (letztes Zeichen), -3 => w.length - 3
    const startRow =
      orientation === 'H'
        ? row
        : offsetFromStart !== null
          ? row - offsetFromStart
          : (slotStart ?? row);
    const startCol =
      orientation === 'H'
        ? offsetFromStart !== null
          ? col - offsetFromStart
          : (slotStart ?? col)
        : col;
    const baseCand = evaluatePlacementCandidate(doc, w.id, startRow, startCol);
    const exclusion = findWordExclusionInternal(doc, w.id, startRow, startCol);
    return { ...baseCand, exclusion };
  });

  const candidateRank = (c: PlacementCandidate): number => {
    if (c.isAlreadyPlacedHere) return -1;
    if (c.severity === 'hard') return 4;
    if (c.exclusion) {
      return c.exclusion.certainty === 'fact' ? 3 : 2;
    }
    return c.severity === 'soft' ? 1 : 0;
  };

  // Sortierung: Status -> Wortlänge aufsteigend -> lexikografisch
  candidates.sort((a, b) => {
    const sr = candidateRank(a) - candidateRank(b);
    if (sr !== 0) return sr;
    const aPlacedElsewhere = placedIds.has(a.word.id) && !a.isAlreadyPlacedHere;
    const bPlacedElsewhere = placedIds.has(b.word.id) && !b.isAlreadyPlacedHere;
    if (aPlacedElsewhere !== bPlacedElsewhere) return aPlacedElsewhere ? 1 : -1;
    if (a.isAlreadyPlacedHere !== b.isAlreadyPlacedHere) return a.isAlreadyPlacedHere ? -1 : 1;
    if (a.word.length !== b.word.length) return a.word.length - b.word.length;
    return a.word.text.localeCompare(b.word.text);
  });

  return {
    orientation,
    lineIndex,
    slotLength,
    slotStart,
    slotIndex,
    charPos1Based: effectiveCharPos,
    bubble,
    candidates,
  };
}

export function checkVictory(doc: PuzzleDocument): VictoryStatus {
  return evaluateGridState(doc).victory;
}

export function computeGridPencilMarks(
  doc: PuzzleDocument,
  facet: OrientationFacet = 'both',
  selectedCell: readonly [number, number] | null = null,
): ReadonlyMap<CellKey, CellPencilMark> {
  const { rows, cols } = doc.setup;
  const wordMap = wordMapFromDoc(doc);
  const placedWordIds = new Set(doc.placements.map((p) => p.wordId));

  // Alle konkreten Abschnitte (Bubble-Slots + gepinnte Slots) dedupliziert sammeln
  const sections = new Map<
    string,
    {
      readonly orientation: Orientation;
      readonly lineIndex: number;
      readonly start: number;
      readonly length: number;
    }
  >();

  const orientations: readonly Orientation[] = facet === 'both' ? ['V', 'H'] : [facet];
  for (const orientation of orientations) {
    for (const [idxStr] of Object.entries(doc.lineBubbles[orientation])) {
      const lineIndex = Number(idxStr);
      const slots = getLineBubbleSlots(doc, orientation, lineIndex);
      if (!slots) continue;
      for (const s of getSlotsRanges(slots)) {
        const key = `${orientation}:${lineIndex}:${s.start}:${s.length}`;
        if (!sections.has(key)) {
          sections.set(key, { orientation, lineIndex, start: s.start, length: s.length });
        }
      }
    }
    for (const pin of doc.pinnedSlots ?? []) {
      if (pin.orientation !== orientation) continue;
      const key = `${orientation}:${pin.lineIndex}:${pin.start}:${pin.length}`;
      if (!sections.has(key)) {
        sections.set(key, {
          orientation: pin.orientation,
          lineIndex: pin.lineIndex,
          start: pin.start,
          length: pin.length,
        });
      }
    }
  }

  const byCellH = new Map<CellKey, CellPencilMark>();
  const byCellV = new Map<CellKey, CellPencilMark>();

  for (const sec of sections.values()) {
    const secEnd = sec.start + sec.length - 1;
    // Abschnitt überspringen, wenn bereits von einem platzierten Wort derselben Ausrichtung überdeckt
    const alreadyCovered = doc.placements.some((p) => {
      const w = wordMap.get(p.wordId);
      if (!w || w.orientation !== sec.orientation) return false;
      const pLine = sec.orientation === 'H' ? p.row : p.col;
      if (pLine !== sec.lineIndex) return false;
      const pStart = sec.orientation === 'H' ? p.col : p.row;
      const pEnd = pStart + w.length - 1;
      return pStart <= secEnd && pEnd >= sec.start;
    });
    if (alreadyCovered) continue;

    const startRow = sec.orientation === 'H' ? sec.lineIndex : sec.start;
    const startCol = sec.orientation === 'H' ? sec.start : sec.lineIndex;

    const matches = doc.setup.words
      .filter((w) => {
        if (w.orientation !== sec.orientation || w.length !== sec.length) return false;
        if (placedWordIds.has(w.id)) return false;
        if (findWordExclusionInternal(doc, w.id, startRow, startCol) !== null) return false;
        return evaluatePlacementCandidate(doc, w.id, startRow, startCol).severity === 'none';
      })
      .sort((a, b) => a.text.localeCompare(b.text));

    if (matches.length === 0 || matches.length > 4) continue;

    const wordsList = matches.map((w) => w.text);
    const tooltip = `${sec.orientation}: ${wordsList.join(', ')}`;
    const targetMap = sec.orientation === 'H' ? byCellH : byCellV;

    for (let i = 0; i < sec.length; i += 1) {
      const r = sec.orientation === 'H' ? sec.lineIndex : sec.start + i;
      const c = sec.orientation === 'H' ? sec.start + i : sec.lineIndex;
      if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
      const letters: readonly (string | null)[] = [
        matches[0]?.text[i] ?? null,
        matches[1]?.text[i] ?? null,
        matches[2]?.text[i] ?? null,
        matches[3]?.text[i] ?? null,
      ];
      targetMap.set(cellKey(r, c), {
        orientation: sec.orientation,
        letters,
        wordCount: matches.length,
        words: wordsList,
        tooltip,
      });
    }
  }

  const out = new Map<CellKey, CellPencilMark>();
  const allKeys = new Set<CellKey>([...byCellV.keys(), ...byCellH.keys()]);
  for (const k of allKeys) {
    const vMark = byCellV.get(k);
    const hMark = byCellH.get(k);
    if (vMark && !hMark) {
      out.set(k, vMark);
    } else if (hMark && !vMark) {
      out.set(k, hMark);
    } else if (vMark && hMark) {
      const [kr, kc] = k.split(',').map(Number);
      const preferH =
        selectedCell !== null && selectedCell[0] === kr && selectedCell[1] !== kc;
      const chosen = preferH ? hMark : vMark;
      out.set(k, {
        ...chosen,
        tooltip: `${vMark.tooltip} | ${hMark.tooltip}`,
      });
    }
  }

  return out;
}
