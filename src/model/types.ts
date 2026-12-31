export type Orientation = 'H' | 'V';

export type OrientationFacet = Orientation | 'both';

/** 0-indizierter Zell- oder Grenzenschlüssel im Format "r,c". */
export type CellKey = string;

export type WordEntry = {
  readonly id: string;
  readonly text: string;
  readonly orientation: Orientation;
  readonly length: number;
};

export type PuzzleSetup = {
  readonly id: string;
  readonly name: string;
  readonly rows: number;
  readonly cols: number;
  readonly fixedLetters: Readonly<Record<CellKey, string>>;
  /** Vertikale Grenze im vertikalen Wortfluss zwischen (r, c) und (r + 1, c), mit 0 <= r < rows - 1. */
  readonly vBarriers: readonly CellKey[];
  /** Horizontale Grenze im horizontalen Wortfluss zwischen (r, c) und (r, c + 1), mit 0 <= c < cols - 1. */
  readonly hBarriers: readonly CellKey[];
  readonly words: readonly WordEntry[];
};

/** Ungeordnete Längen-Multimenge für eine Zeile (H) oder Spalte (V), kanonisch absteigend sortiert, z. B. [5, 5, 4]. */
export type CombinatoricsBubble = {
  readonly id: string;
  readonly orientation: Orientation;
  readonly slots: readonly number[];
};

export type ClaimCertainty = 'fact' | 'assumption';

export type ConflictSeverity = 'none' | 'soft' | 'hard';

/** Explizite Kreuzungsverankerung zwischen einem H- und einem V-Wort. */
export type WordLink = {
  readonly id: string;
  readonly hWordId: string;
  readonly vWordId: string;
  readonly hIndex: number;
  readonly vIndex: number;
  readonly certainty?: ClaimCertainty;
};

export type PlacedWord = {
  readonly wordId: string;
  readonly row: number;
  readonly col: number;
  readonly certainty?: ClaimCertainty;
};

export type LineBubbleAssignments = {
  readonly H: Readonly<Record<number, string>>;
  readonly V: Readonly<Record<number, string>>;
};

export type LineBubbleCertainties = {
  readonly H: Readonly<Record<number, ClaimCertainty>>;
  readonly V: Readonly<Record<number, ClaimCertainty>>;
};

/** Zeilen-/spaltenspezifische geordnete Permutation der zugewiesenen Bubble-Multimenge. */
export type LineBubbleOrders = {
  readonly H: Readonly<Record<number, readonly number[]>>;
  readonly V: Readonly<Record<number, readonly number[]>>;
};

/** UI-agnostischer Ausschluss einer Bubble-Multimenge (oder optional einer konkreten Permutation) von einer Linie. */
export type LineBubbleExclusion = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly bubbleId: string;
  readonly order?: readonly number[];
  readonly certainty: ClaimCertainty;
};

/** UI-agnostischer Ausschluss einer Wort-Platzierung an einer konkreten Startzelle. */
export type WordPlacementExclusion = {
  readonly wordId: string;
  readonly row: number;
  readonly col: number;
  readonly certainty: ClaimCertainty;
};

export type PuzzleExclusions = {
  readonly lineBubbles: readonly LineBubbleExclusion[];
  readonly wordPlacements: readonly WordPlacementExclusion[];
};

export type BubbleMultisetLineEval = {
  readonly bubble: CombinatoricsBubble;
  readonly validOrders: readonly (readonly number[])[];
  readonly softOnlyOrders: readonly (readonly number[])[];
  readonly allOrders: readonly (readonly number[])[];
  readonly bestOrder: readonly number[];
  readonly bestConflicts: readonly ConflictItem[];
  readonly severity: ConflictSeverity;
};

export type BubblePermutationStatus = {
  readonly order: readonly number[];
  readonly conflicts: readonly ConflictItem[];
  readonly severity: ConflictSeverity;
  readonly exclusion: LineBubbleExclusion | null;
  readonly isExplicitOrderExcluded: boolean;
  readonly isOpen: boolean;
};

export type LineBubbleCandidateStatus = {
  readonly bubble: CombinatoricsBubble;
  readonly eval: BubbleMultisetLineEval;
  readonly isAssigned: boolean;
  readonly exclusion: LineBubbleExclusion | null;
  readonly permutations: readonly BubblePermutationStatus[];
  readonly openOrderCount: number;
  readonly viableOrderCount: number;
  readonly isEffectivelyExcluded: boolean;
  readonly effectiveExclusionCertainty: ClaimCertainty | null;
  readonly isOpen: boolean;
};

export type OrientationCounts = {
  readonly h: number;
  readonly v: number;
};

export type LineWorldlineSummary = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly assignedBubbleId: string | null;
  readonly assignedOrder: readonly number[] | null;
  readonly candidates: readonly LineBubbleCandidateStatus[];
  readonly openCount: number;
  readonly openPermutationCount: number;
  readonly totalPermutationCount: number;
  readonly commonUnpinnedSlots: readonly {
    readonly start: number;
    readonly length: number;
    readonly end: number;
  }[];
  readonly hasDerivableHint: boolean;
  readonly soleOpenBubbleId: string | null;
  readonly nakedSingleBubbleId: string | null;
  readonly nakedSingleOrder: readonly number[] | null;
};

/** Einzelner gepinnter Slot-Abschnitt auf einer Linie, auch wenn die Gesamt-Permutation noch offen ist. */
export type PinnedSlot = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly start: number;
  readonly length: number;
  readonly certainty: ClaimCertainty;
};

export type PinnableSlotCandidate = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly start: number;
  readonly length: number;
  readonly end: number;
  readonly isPinned: boolean;
  readonly pinnedCertainty: ClaimCertainty | null;
  readonly inAllOpenPerms: boolean;
};

/** Sudoku-artige 4-Ecken-Vorschau für Abschnitte mit höchstens 4 möglichen Wörtern. */
export type CellPencilMark = {
  readonly orientation: Orientation;
  readonly letters: readonly (string | null)[];
  readonly wordCount: number;
  readonly words: readonly string[];
  readonly tooltip: string;
};

export type BubbleScenario = {
  readonly id: string;
  readonly name: string;
  readonly orientation: Orientation;
  readonly counts: Readonly<Record<string, number>>;
  readonly certainty?: ClaimCertainty;
};

export type BubbleMaxInfo = {
  readonly maxCount: number;
  readonly wordCap: number;
  readonly lineCap: number;
  readonly bottleneckLengths: readonly number[];
};

export type ScenarioColumnEval = {
  readonly length: number;
  readonly used: number;
  readonly target: number;
  readonly delta: number;
};

export type ScenarioMatrixEvaluation = {
  readonly totalLinesUsed: number;
  readonly totalLinesTarget: number;
  readonly columns: readonly ScenarioColumnEval[];
  readonly isExact: boolean;
  readonly hasOverflow: boolean;
};

export type ScenarioInvariant = {
  readonly bubbleId: string;
  readonly count: number;
};

export type ClusterMember = {
  readonly wordId: string;
  readonly orientation: Orientation;
  readonly relRow: number;
  readonly relCol: number;
};

export type AnchorCluster = {
  readonly id: string;
  readonly members: readonly ClusterMember[];
  readonly linkIds: readonly string[];
  readonly isConsistent: boolean;
  readonly inconsistencyReason?: string;
};

export type ConflictKind =
  | 'out_of_bounds'
  | 'fixed_letter_mismatch'
  | 'letter_mismatch'
  | 'same_orientation_overlap'
  | 'barrier_crossed'
  | 'bubble_overflow'
  | 'bubble_barrier_conflict'
  | 'bubble_word_conflict'
  | 'bubble_slot_mismatch'
  | 'word_already_placed'
  | 'cluster_inconsistent';

export type ConflictItem = {
  readonly kind: ConflictKind;
  readonly message: string;
  readonly cells: readonly CellKey[];
  readonly severity?: 'hard' | 'soft';
  readonly wordId?: string;
  readonly viaCrossWordId?: string;
  readonly bubbleId?: string;
  readonly lineIndex?: number;
  readonly orientation?: Orientation;
};

export type PlacementCandidate = {
  readonly word: WordEntry;
  readonly startRow: number;
  readonly startCol: number;
  readonly clusterPlacements: readonly PlacedWord[];
  readonly crossCount: number;
  readonly conflicts: readonly ConflictItem[];
  readonly hasConflict: boolean;
  readonly severity: ConflictSeverity;
  readonly isAlreadyPlacedHere: boolean;
  readonly placedCertainty?: ClaimCertainty;
  readonly exclusion?: WordPlacementExclusion | null;
};

export type VictoryStatus = {
  readonly solved: boolean;
  readonly placedH: number;
  readonly totalH: number;
  readonly placedV: number;
  readonly totalV: number;
  readonly conflictCount: number;
  readonly uncoveredCells: number;
  readonly totalCells: number;
};

export type AppStep = 'setup' | 'bubbles' | 'crosses' | 'placement';

export type WordStatusFilter = 'all' | 'free' | 'linked' | 'placed';

export type WordFilter = {
  readonly orientation: 'all' | Orientation;
  readonly lengths: readonly number[];
  readonly status: WordStatusFilter;
  readonly pattern: string;
};

export type SetupToolMode = 'auto' | 'barrier' | 'letter';

export type PuzzleDocument = {
  readonly schemaVersion?: number;
  readonly setup: PuzzleSetup;
  readonly bubbles: readonly CombinatoricsBubble[];
  readonly links: readonly WordLink[];
  readonly lineBubbles: LineBubbleAssignments;
  readonly lineBubbleOrders?: LineBubbleOrders;
  readonly lineBubbleCertainty?: LineBubbleCertainties;
  readonly pinnedSlots?: readonly PinnedSlot[];
  readonly bubbleScenarios?: readonly BubbleScenario[];
  readonly exclusions?: PuzzleExclusions;
  readonly placements: readonly PlacedWord[];
};

export type Checkpoint = {
  readonly id: string;
  readonly doc: PuzzleDocument;
  readonly label: string;
  readonly createdAt: number;
  /** Erster mutierender Schritt direkt nach diesem Checkpoint (Branch-Off-Gedanke). */
  readonly branchAction: string | null;
  /** Anzahl mutierender Schritte seit diesem Checkpoint. */
  readonly stepsSince: number;
};

export type BubbleSlotRange = {
  readonly slotIndex: number;
  readonly start: number;
  readonly length: number;
  readonly end: number;
};

export type CellSlotOptionResult = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly slotLength: number | null;
  readonly slotStart: number | null;
  readonly slotIndex: number | null;
  readonly charPos1Based: number | null;
  readonly bubble: CombinatoricsBubble | null;
  readonly candidates: readonly PlacementCandidate[];
};

export type SharedCrossing = {
  readonly hIndex: number;
  readonly vIndex: number;
  readonly letter: string;
};

export type LetterBalanceDiff = {
  readonly letter: string;
  readonly countH: number;
  readonly countV: number;
};

export type SetupChecksums = {
  readonly gridCells: number;
  readonly sumH: number;
  readonly sumV: number;
  readonly countH: number;
  readonly countV: number;
  readonly lengthCountsH: Readonly<Record<number, number>>;
  readonly lengthCountsV: Readonly<Record<number, number>>;
  readonly letterBalanceDiffs: readonly LetterBalanceDiff[];
  readonly isBalanced: boolean;
};

export type GridEvaluation = {
  readonly conflicts: readonly ConflictItem[];
  readonly conflictCells: ReadonlySet<CellKey>;
  readonly conflictWordIds: ReadonlySet<string>;
  readonly conflictLineKeys: ReadonlySet<string>;
  readonly letters: Readonly<Record<CellKey, readonly { readonly letter: string; readonly orientation: Orientation; readonly wordId: string }[]>>;
  readonly victory: VictoryStatus;
};

export type PendingAlignDialog = {
  readonly pieceAWordId: string;
  readonly pieceBWordId: string;
};

export type AlignPieceCell = {
  readonly relRow: number;
  readonly relCol: number;
  readonly letter: string;
  readonly hWordId?: string;
  readonly hIndex?: number;
  readonly vWordId?: string;
  readonly vIndex?: number;
};

export type AlignPiece = {
  readonly id: string;
  readonly label: string;
  readonly rows: number;
  readonly cols: number;
  readonly wordIds: readonly string[];
  readonly cells: readonly AlignPieceCell[];
};

export type AlignmentValidation =
  | {
      readonly ok: true;
      readonly link: {
        readonly hWordId: string;
        readonly vWordId: string;
        readonly hIndex: number;
        readonly vIndex: number;
        readonly letter: string;
      };
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

export function cellKey(r: number, c: number): CellKey {
  return `${r},${c}`;
}

export function parseCellKey(key: CellKey): readonly [number, number] {
  const parts = key.split(',');
  return [Number(parts[0] ?? 0), Number(parts[1] ?? 0)];
}

export function lineKey(orientation: Orientation, index: number): string {
  return `${orientation}:${index}`;
}
