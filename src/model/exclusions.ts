import { sortBubblesCanonical } from './combinatorics.ts';
import {
  evaluateBubbleMultisetOnLine,
  evaluateBubbleOnLine,
  getLineBubbleSlots,
} from './conflicts.ts';
import type {
  BubblePermutationStatus,
  ClaimCertainty,
  ConflictSeverity,
  LineBubbleCandidateStatus,
  LineBubbleExclusion,
  LineWorldlineSummary,
  Orientation,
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
  const nakedSingleBubbleId =
    assignedBubbleId === null && openCount === 1
      ? (openCandidates[0]?.bubble.id ?? null)
      : null;

  return {
    orientation,
    lineIndex,
    assignedBubbleId,
    assignedOrder,
    candidates,
    openCount,
    nakedSingleBubbleId,
  };
}
