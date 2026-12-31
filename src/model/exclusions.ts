import { sortBubblesCanonical } from './combinatorics.ts';
import {
  evaluateBubbleMultisetOnLine,
  evaluateBubbleOnLine,
  getLineBubbleSlots,
  getSlotsRanges,
} from './conflicts.ts';
import type {
  BubblePermutationStatus,
  ClaimCertainty,
  ConflictSeverity,
  LineBubbleCandidateStatus,
  LineBubbleExclusion,
  LineWorldlineSummary,
  Orientation,
  PinnableSlotCandidate,
  PuzzleDocument,
  PuzzleExclusions,
  WordPlacementExclusion,
} from './types.ts';

export const EMPTY_EXCLUSIONS: PuzzleExclusions = {
  lineBubbles: [],
  wordPlacements: [],
};

function sameOrderArray(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function findLineBubbleExclusion(
  doc: PuzzleDocument,
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
  order?: readonly number[],
): LineBubbleExclusion | null {
  const list = doc.exclusions?.lineBubbles;
  if (!list || list.length === 0) return null;
  if (order === undefined) {
    return (
      list.find(
        (e) =>
          e.orientation === orientation &&
          e.lineIndex === lineIndex &&
          e.bubbleId === bubbleId &&
          e.order === undefined,
      ) ?? null
    );
  }
  return (
    list.find(
      (e) =>
        e.orientation === orientation &&
        e.lineIndex === lineIndex &&
        e.bubbleId === bubbleId &&
        (e.order === undefined || sameOrderArray(e.order, order)),
    ) ?? null
  );
}

export function findWordPlacementExclusion(
  doc: PuzzleDocument,
  wordId: string,
  row: number,
  col: number,
): WordPlacementExclusion | null {
  const list = doc.exclusions?.wordPlacements;
  if (!list || list.length === 0) return null;
  return (
    list.find((e) => e.wordId === wordId && e.row === row && e.col === col) ?? null
  );
}

export function summarizeLineWorldlines(
  doc: PuzzleDocument,
  orientation: Orientation,
  lineIndex: number,
): LineWorldlineSummary {
  const assignedBubbleId = doc.lineBubbles[orientation][lineIndex] ?? null;
  const assignedOrder = assignedBubbleId
    ? getLineBubbleSlots(doc, orientation, lineIndex)
    : null;
  const orientBubbles = sortBubblesCanonical(
    doc.bubbles.filter((b) => b.orientation === orientation),
  );

  const candidates: LineBubbleCandidateStatus[] = orientBubbles.map((bubble) => {
    const evalRes = evaluateBubbleMultisetOnLine(doc, bubble, orientation, lineIndex);
    const isAssigned = assignedBubbleId === bubble.id;
    const wholeExcl = findLineBubbleExclusion(doc, orientation, lineIndex, bubble.id);

    const permutations: BubblePermutationStatus[] = evalRes.allOrders.map((order) => {
      const conflicts = evaluateBubbleOnLine(doc, bubble, orientation, lineIndex, order);
      const severity: ConflictSeverity =
        conflicts.length === 0
          ? 'none'
          : conflicts.some((c) => (c.severity ?? 'hard') === 'hard')
            ? 'hard'
            : 'soft';
      const orderExcl = findLineBubbleExclusion(doc, orientation, lineIndex, bubble.id, order);
      const isExplicitOrderExcluded = orderExcl !== null && orderExcl.order !== undefined;
      const isPermOpen = severity !== 'hard' && orderExcl === null;
      return {
        order,
        conflicts,
        severity,
        exclusion: orderExcl,
        isExplicitOrderExcluded,
        isOpen: isPermOpen,
      };
    });

    const viablePerms = permutations.filter((p) => p.severity !== 'hard');
    const viableOrderCount = viablePerms.length;
    const openOrderCount = permutations.filter((p) => p.isOpen).length;
    const isEffectivelyExcluded =
      wholeExcl !== null || (viableOrderCount > 0 && openOrderCount === 0);

    let effectiveExclusionCertainty: ClaimCertainty | null = null;
    if (wholeExcl) {
      effectiveExclusionCertainty = wholeExcl.certainty;
    } else if (isEffectivelyExcluded) {
      const certs = viablePerms
        .map((p) => p.exclusion?.certainty)
        .filter((c): c is ClaimCertainty => c !== undefined);
      if (certs.length > 0 && certs.every((c) => c === 'fact')) {
        effectiveExclusionCertainty = 'fact';
      } else if (certs.includes('assumption')) {
        effectiveExclusionCertainty = 'assumption';
      } else if (certs.length > 0) {
        effectiveExclusionCertainty = 'backtracking';
      } else {
        effectiveExclusionCertainty = 'assumption';
      }
    }

    const isOpen = !isEffectivelyExcluded && openOrderCount > 0;
    return {
      bubble,
      eval: evalRes,
      isAssigned,
      exclusion: wholeExcl,
      permutations,
      openOrderCount,
      viableOrderCount,
      isEffectivelyExcluded,
      effectiveExclusionCertainty,
      isOpen,
    };
  });

  const openCandidates = candidates.filter((c) => c.isOpen);
  const openCount = openCandidates.length;
  const openPermutationCount = openCandidates.reduce((acc, c) => acc + c.openOrderCount, 0);
  const totalPermutationCount = candidates.reduce((acc, c) => acc + c.permutations.length, 0);
  const soleOpenBubbleId =
    assignedBubbleId === null && openCount === 1
      ? (openCandidates[0]?.bubble.id ?? null)
      : null;
  const nakedSingleBubbleId =
    assignedBubbleId === null && openCount === 1 && openPermutationCount === 1
      ? (openCandidates[0]?.bubble.id ?? null)
      : null;
  const nakedSingleOrder =
    nakedSingleBubbleId !== null
      ? (openCandidates[0]?.permutations.find((p) => p.isOpen)?.order ?? null)
      : null;

  const commonUnpinnedSlots: {
    readonly start: number;
    readonly length: number;
    readonly end: number;
  }[] = [];
  if (assignedBubbleId === null && openPermutationCount > 0) {
    const slotCounts = new Map<
      string,
      { readonly start: number; readonly length: number; count: number }
    >();
    for (const cand of openCandidates) {
      for (const perm of cand.permutations) {
        if (!perm.isOpen) continue;
        for (const range of getSlotsRanges(perm.order)) {
          const key = `${range.start}:${range.length}`;
          const prev = slotCounts.get(key);
          if (prev) prev.count += 1;
          else slotCounts.set(key, { start: range.start, length: range.length, count: 1 });
        }
      }
    }
    const pinnedKeys = new Set(
      (doc.pinnedSlots ?? [])
        .filter((p) => p.orientation === orientation && p.lineIndex === lineIndex)
        .map((p) => `${p.start}:${p.length}`),
    );
    for (const [key, entry] of slotCounts.entries()) {
      if (entry.count === openPermutationCount && !pinnedKeys.has(key)) {
        commonUnpinnedSlots.push({
          start: entry.start,
          length: entry.length,
          end: entry.start + entry.length - 1,
        });
      }
    }
    commonUnpinnedSlots.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      return b.length - a.length;
    });
  }

  const hasDerivableHint =
    assignedBubbleId === null &&
    (nakedSingleBubbleId !== null || commonUnpinnedSlots.length > 0);

  return {
    orientation,
    lineIndex,
    assignedBubbleId,
    assignedOrder,
    candidates,
    openCount,
    openPermutationCount,
    totalPermutationCount,
    commonUnpinnedSlots,
    hasDerivableHint,
    soleOpenBubbleId,
    nakedSingleBubbleId,
    nakedSingleOrder,
  };
}

export function getLinePinnableSlots(
  doc: PuzzleDocument,
  orientation: Orientation,
  lineIndex: number,
  cellPos: number,
): readonly PinnableSlotCandidate[] {
  const summary = summarizeLineWorldlines(doc, orientation, lineIndex);
  const pins = (doc.pinnedSlots ?? []).filter(
    (p) => p.orientation === orientation && p.lineIndex === lineIndex,
  );
  const pinMap = new Map<string, ClaimCertainty>();
  for (const pin of pins) {
    pinMap.set(`${pin.start}:${pin.length}`, pin.certainty);
  }

  const slotCounts = new Map<string, { readonly start: number; readonly length: number; count: number }>();
  let totalOpenPerms = 0;

  for (const cand of summary.candidates) {
    if (!cand.isOpen) continue;
    for (const perm of cand.permutations) {
      if (!perm.isOpen) continue;
      totalOpenPerms += 1;
      for (const range of getSlotsRanges(perm.order)) {
        const key = `${range.start}:${range.length}`;
        const existing = slotCounts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          slotCounts.set(key, { start: range.start, length: range.length, count: 1 });
        }
      }
    }
  }

  const out: PinnableSlotCandidate[] = [];
  const added = new Set<string>();

  // Alle bereits gepinnten Slots immer einschließen
  for (const pin of pins) {
    const key = `${pin.start}:${pin.length}`;
    const counted = slotCounts.get(key);
    const inAllOpenPerms = totalOpenPerms > 0 && counted?.count === totalOpenPerms;
    out.push({
      orientation,
      lineIndex,
      start: pin.start,
      length: pin.length,
      end: pin.start + pin.length - 1,
      isPinned: true,
      pinnedCertainty: pin.certainty,
      inAllOpenPerms,
    });
    added.add(key);
  }

  // Slots einschließen, die in allen offenen Permutationen gelten oder die aktive Zelle abdecken
  for (const [key, entry] of slotCounts.entries()) {
    if (added.has(key)) continue;
    const end = entry.start + entry.length - 1;
    const inAllOpenPerms = totalOpenPerms > 0 && entry.count === totalOpenPerms;
    const coversCell = cellPos >= entry.start && cellPos <= end;
    if (!inAllOpenPerms && !coversCell) continue;
    out.push({
      orientation,
      lineIndex,
      start: entry.start,
      length: entry.length,
      end,
      isPinned: false,
      pinnedCertainty: pinMap.get(key) ?? null,
      inAllOpenPerms,
    });
    added.add(key);
  }

  out.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return b.length - a.length;
  });

  return out;
}

export function isLinePermutationSoleOpen(
  summary: LineWorldlineSummary,
  bubbleId: string,
  order: readonly number[],
): boolean {
  if (
    summary.assignedBubbleId !== null ||
    summary.openPermutationCount !== 1 ||
    summary.nakedSingleBubbleId !== bubbleId ||
    summary.nakedSingleOrder === null ||
    summary.nakedSingleOrder.length !== order.length
  ) {
    return false;
  }
  for (let i = 0; i < order.length; i += 1) {
    if (summary.nakedSingleOrder[i] !== order[i]) return false;
  }
  return true;
}
