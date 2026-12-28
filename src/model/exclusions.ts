import { evaluateBubbleMultisetOnLine, getLineBubbleSlots } from './conflicts.ts';
import type {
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
  const orientBubbles = doc.bubbles.filter((b) => b.orientation === orientation);

  const candidates: LineBubbleCandidateStatus[] = orientBubbles.map((bubble) => {
    const evalRes = evaluateBubbleMultisetOnLine(doc, bubble, orientation, lineIndex);
    const isAssigned = assignedBubbleId === bubble.id;
    const exclusion = findLineBubbleExclusion(doc, orientation, lineIndex, bubble.id);
    const isOpen = evalRes.severity !== 'hard' && exclusion === null;
    return {
      bubble,
      eval: evalRes,
      isAssigned,
      exclusion,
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
