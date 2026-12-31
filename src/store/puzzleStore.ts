import {
  buildAnchorClusters,
  getClusterForWord,
  makeWordLinkId,
  projectClusterPlacement,
} from '../model/clusters.ts';
import {
  bubbleMultisetKey,
  canonicalizeSlots,
  nextUniquePermutation,
  sameMultiset,
  sortBubblesCanonical,
  uniquePermutations,
} from '../model/combinatorics.ts';
import { evaluateBubbleMultisetOnLine, getLineBubbleSlots } from '../model/conflicts.ts';
import { EMPTY_EXCLUSIONS, summarizeLineWorldlines } from '../model/exclusions.ts';
import { parseWordList } from '../model/parser.ts';
import { createDocumentFromSetup, createPreset168 } from '../model/presets.ts';
import {
  cellKey,
  type AppStep,
  type BubbleScenario,
  type Checkpoint,
  type ClaimCertainty,
  type CombinatoricsBubble,
  type LineBubbleCertainties,
  type LineBubbleExclusion,
  type LineBubbleOrders,
  type Orientation,
  type OrientationFacet,
  type PendingAlignDialog,
  type PinnedSlot,
  type PlacedWord,
  type PuzzleDocument,
  type PuzzleExclusions,
  type PuzzleSetup,
  type SetupToolMode,
  type WordFilter,
  type WordLink,
  type WordPlacementExclusion,
} from '../model/types.ts';

export type PlacementDrawerTab = 'cell' | 'bubbles';
export type PlacementMatrixMode = 'exclude' | 'assign' | 'perms';

export type MatrixPermTarget = {
  readonly orientation: Orientation;
  readonly lineIndex: number;
  readonly bubbleId: string;
};

export type HistoryEntry = {
  readonly doc: PuzzleDocument;
  readonly checkpoints: readonly Checkpoint[];
};

export type StoreState = {
  readonly doc: PuzzleDocument;
  readonly past: readonly HistoryEntry[];
  readonly future: readonly HistoryEntry[];
  readonly step: AppStep;
  readonly selectedCell: readonly [number, number] | null;
  readonly activeBubbleId: string | null;
  readonly pendingAlignDialog: PendingAlignDialog | null;
  readonly filter: WordFilter;
  readonly setupToolMode: SetupToolMode;
  readonly placementTab: PlacementDrawerTab;
  readonly placementMatrixMode: PlacementMatrixMode;
  readonly expandedPermBubbleId: string | null;
  readonly matrixPermTarget: MatrixPermTarget | null;
  readonly linkSourceWordId: string | null;
  readonly claimMode: ClaimCertainty;
  readonly checkpoints: readonly Checkpoint[];
  readonly verticalWordLayout: boolean;
  readonly crossToggleLetters: readonly string[];
  readonly crossToggleLengths: readonly number[];
  readonly cellCharPosH: number | null;
  readonly cellCharPosV: number | null;
  readonly activeScenarioIdH: string | null;
  readonly activeScenarioIdV: string | null;
  readonly activeOrientation: OrientationFacet;
  readonly notice: string | null;
};

const MAX_HISTORY = 80;
const MAX_CHECKPOINTS = 16;
let idCounter = 1;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function commitDoc(
  state: StoreState,
  nextDoc: PuzzleDocument,
  overrides?: Partial<Omit<StoreState, 'doc' | 'past' | 'future'>>,
  actionLabel?: string,
): StoreState {
  const past: readonly HistoryEntry[] = [
    ...state.past.slice(-(MAX_HISTORY - 1)),
    { doc: state.doc, checkpoints: state.checkpoints },
  ];
  let nextCheckpoints = overrides?.checkpoints ?? state.checkpoints;
  if (overrides?.checkpoints === undefined && state.checkpoints.length > 0) {
    const topIdx = state.checkpoints.length - 1;
    nextCheckpoints = state.checkpoints.map((cp, idx) => ({
      ...cp,
      branchAction:
        idx === topIdx && cp.branchAction === null && actionLabel
          ? actionLabel
          : cp.branchAction,
      stepsSince: cp.stepsSince + 1,
    }));
  }
  return {
    ...state,
    ...overrides,
    checkpoints: nextCheckpoints,
    doc: nextDoc,
    past,
    future: [],
  };
}

export function createInitialStore(setup?: PuzzleSetup): StoreState {
  const initialSetup = setup ?? createPreset168();
  return {
    doc: createDocumentFromSetup(initialSetup),
    past: [],
    future: [],
    step: 'setup',
    selectedCell: null,
    activeBubbleId: null,
    pendingAlignDialog: null,
    filter: {
      orientation: 'all',
      lengths: [],
      status: 'all',
      pattern: '',
    },
    setupToolMode: 'auto',
    placementTab: 'cell',
    placementMatrixMode: 'exclude',
    expandedPermBubbleId: null,
    matrixPermTarget: null,
    linkSourceWordId: null,
    claimMode: 'assumption',
    checkpoints: [],
    verticalWordLayout: false,
    crossToggleLetters: [],
    crossToggleLengths: [],
    cellCharPosH: null,
    cellCharPosV: null,
    activeScenarioIdH: null,
    activeScenarioIdV: null,
    activeOrientation: 'both',
    notice: null,
  };
}

export function setStep(state: StoreState, step: AppStep): StoreState {
  return { ...state, step, pendingAlignDialog: null, linkSourceWordId: null };
}

export function setSetupToolMode(state: StoreState, mode: SetupToolMode): StoreState {
  return { ...state, setupToolMode: mode };
}

export function setSelectedCell(
  state: StoreState,
  cell: readonly [number, number] | null,
  openCellTab = true,
): StoreState {
  const changed =
    state.selectedCell?.[0] !== cell?.[0] || state.selectedCell?.[1] !== cell?.[1];
  return {
    ...state,
    selectedCell: cell,
    ...(changed ? { cellCharPosH: null, cellCharPosV: null } : {}),
    ...(cell && openCellTab ? { placementTab: 'cell' as const } : {}),
  };
}

export function setActiveBubbleId(state: StoreState, bubbleId: string | null): StoreState {
  return { ...state, activeBubbleId: bubbleId };
}

export function setPlacementTab(state: StoreState, tab: PlacementDrawerTab): StoreState {
  return { ...state, placementTab: tab };
}

export function setPlacementMatrixMode(
  state: StoreState,
  mode: PlacementMatrixMode,
): StoreState {
  if (state.placementMatrixMode === mode) return state;
  return {
    ...state,
    placementMatrixMode: mode,
    ...(mode !== 'perms' ? { matrixPermTarget: null } : {}),
  };
}

export function toggleExpandedPermBubble(
  state: StoreState,
  bubbleId: string,
): StoreState {
  return {
    ...state,
    expandedPermBubbleId: state.expandedPermBubbleId === bubbleId ? null : bubbleId,
  };
}

export function setMatrixPermTarget(
  state: StoreState,
  target: MatrixPermTarget | null,
): StoreState {
  return { ...state, matrixPermTarget: target };
}

export function setClaimMode(state: StoreState, mode: ClaimCertainty): StoreState {
  return { ...state, claimMode: mode };
}

export function setPlacementCertainty(
  state: StoreState,
  wordId: string,
  certainty: ClaimCertainty,
): StoreState {
  const wText = state.doc.setup.words.find((w) => w.id === wordId)?.text ?? wordId;
  const placements = state.doc.placements.map((p) =>
    p.wordId === wordId ? { ...p, certainty } : p,
  );
  return commitDoc(
    state,
    { ...state.doc, placements },
    undefined,
    `${certainty === 'fact' ? '✓' : '?'} ${wText}`,
  );
}

export function setLineBubbleCertainty(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  certainty: ClaimCertainty,
): StoreState {
  const prev: LineBubbleCertainties = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };
  const lineBubbleCertainty: LineBubbleCertainties =
    orientation === 'H'
      ? { H: { ...prev.H, [lineIndex]: certainty }, V: prev.V }
      : { H: prev.H, V: { ...prev.V, [lineIndex]: certainty } };
  return commitDoc(
    state,
    { ...state.doc, lineBubbleCertainty },
    undefined,
    `${certainty === 'fact' ? '✓' : '?'} ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`,
  );
}

export function pushCheckpoint(state: StoreState, label?: string): StoreState {
  const nextIndex = state.checkpoints.length + 1;
  const cp: Checkpoint = {
    id: nextId('cp'),
    doc: state.doc,
    label:
      label ??
      `CP ${nextIndex} (${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })})`,
    createdAt: Date.now(),
    branchAction: null,
    stepsSince: 0,
  };
  const checkpoints = [...state.checkpoints.slice(-(MAX_CHECKPOINTS - 1)), cp];
  return { ...state, checkpoints };
}

export function backtrackToCheckpoint(
  state: StoreState,
  checkpointId?: string,
): StoreState {
  if (state.checkpoints.length === 0) return state;
  const idx = checkpointId
    ? state.checkpoints.findIndex((c) => c.id === checkpointId)
    : state.checkpoints.length - 1;
  if (idx < 0) return state;
  const target = state.checkpoints[idx]!;
  const remaining = state.checkpoints.slice(0, idx).map((cp) => {
    const nextSteps = Math.max(0, cp.stepsSince - target.stepsSince);
    return {
      ...cp,
      stepsSince: nextSteps,
      branchAction: nextSteps === 0 ? null : cp.branchAction,
    };
  });
  return commitDoc(state, target.doc, {
    checkpoints: remaining,
    selectedCell: null,
    pendingAlignDialog: null,
  });
}

export function acceptCheckpoint(
  state: StoreState,
  checkpointId?: string,
): StoreState {
  if (state.checkpoints.length === 0) return state;
  const idx = checkpointId
    ? state.checkpoints.findIndex((c) => c.id === checkpointId)
    : state.checkpoints.length - 1;
  if (idx < 0) return state;
  return {
    ...state,
    checkpoints: state.checkpoints.filter((_, i) => i !== idx),
  };
}

export function acceptAllCheckpoints(state: StoreState): StoreState {
  if (state.checkpoints.length === 0) return state;
  return { ...state, checkpoints: [] };
}

export function coupleCellIntersection(
  state: StoreState,
  row: number,
  col: number,
): StoreState {
  const wordMap = new Map(state.doc.setup.words.map((w) => [w.id, w]));
  let hMatch: { readonly wordId: string; readonly index: number; readonly letter: string } | null = null;
  let vMatch: { readonly wordId: string; readonly index: number; readonly letter: string } | null = null;

  for (const p of state.doc.placements) {
    const w = wordMap.get(p.wordId);
    if (!w) continue;
    if (w.orientation === 'H' && p.row === row && col >= p.col && col < p.col + w.length) {
      const idx = col - p.col;
      hMatch = { wordId: w.id, index: idx, letter: w.text[idx] ?? '' };
    } else if (w.orientation === 'V' && p.col === col && row >= p.row && row < p.row + w.length) {
      const idx = row - p.row;
      vMatch = { wordId: w.id, index: idx, letter: w.text[idx] ?? '' };
    }
  }

  if (!hMatch || !vMatch || hMatch.letter !== vMatch.letter) {
    return state;
  }

  return addWordLink(state, hMatch.wordId, vMatch.wordId, hMatch.index, vMatch.index);
}

export function createBubbleScenario(
  state: StoreState,
  orientation: Orientation,
  name?: string,
): StoreState {
  const existing = state.doc.bubbleScenarios ?? [];
  const sameOrientCount = existing.filter((s) => s.orientation === orientation).length;
  const letter = String.fromCharCode(65 + (sameOrientCount % 26));
  const id = nextId(`scen-${orientation}`);
  const scenario: BubbleScenario = {
    id,
    name: name ?? `Option ${letter}`,
    orientation,
    counts: {},
    certainty: state.claimMode,
  };
  return commitDoc(
    state,
    { ...state.doc, bubbleScenarios: [...existing, scenario] },
    orientation === 'H' ? { activeScenarioIdH: id } : { activeScenarioIdV: id },
  );
}

export function duplicateBubbleScenario(state: StoreState, scenarioId: string): StoreState {
  const existing = state.doc.bubbleScenarios ?? [];
  const src = existing.find((s) => s.id === scenarioId);
  if (!src) return state;
  const sameOrientCount = existing.filter((s) => s.orientation === src.orientation).length;
  const letter = String.fromCharCode(65 + (sameOrientCount % 26));
  const id = nextId(`scen-${src.orientation}`);
  const copy: BubbleScenario = {
    id,
    name: `Option ${letter}`,
    orientation: src.orientation,
    counts: { ...src.counts },
    certainty: state.claimMode,
  };
  return commitDoc(
    state,
    { ...state.doc, bubbleScenarios: [...existing, copy] },
    src.orientation === 'H' ? { activeScenarioIdH: id } : { activeScenarioIdV: id },
  );
}

export function deleteBubbleScenario(state: StoreState, scenarioId: string): StoreState {
  const existing = state.doc.bubbleScenarios ?? [];
  const target = existing.find((s) => s.id === scenarioId);
  if (!target) return state;
  const bubbleScenarios = existing.filter((s) => s.id !== scenarioId);
  const fallback = bubbleScenarios.find((s) => s.orientation === target.orientation)?.id ?? null;
  return commitDoc(
    state,
    { ...state.doc, bubbleScenarios },
    target.orientation === 'H'
      ? { activeScenarioIdH: state.activeScenarioIdH === scenarioId ? fallback : state.activeScenarioIdH }
      : { activeScenarioIdV: state.activeScenarioIdV === scenarioId ? fallback : state.activeScenarioIdV },
  );
}

export function setScenarioBubbleCount(
  state: StoreState,
  scenarioId: string,
  bubbleId: string,
  count: number,
): StoreState {
  const safeCount = Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0));
  const bubbleScenarios = (state.doc.bubbleScenarios ?? []).map((s) =>
    s.id === scenarioId
      ? { ...s, counts: { ...s.counts, [bubbleId]: safeCount } }
      : s,
  );
  return commitDoc(state, { ...state.doc, bubbleScenarios });
}

export function setActiveScenario(
  state: StoreState,
  orientation: Orientation,
  scenarioId: string | null,
): StoreState {
  return orientation === 'H'
    ? { ...state, activeScenarioIdH: scenarioId }
    : { ...state, activeScenarioIdV: scenarioId };
}

export function toggleCrossLetter(state: StoreState, letter: string): StoreState {
  const ch = letter.trim().toUpperCase();
  if (!ch) return state;
  const exists = state.crossToggleLetters.includes(ch);
  const crossToggleLetters = exists
    ? state.crossToggleLetters.filter((x) => x !== ch)
    : [...state.crossToggleLetters, ch].sort();
  return { ...state, crossToggleLetters };
}

export function toggleCrossLength(state: StoreState, length: number): StoreState {
  const exists = state.crossToggleLengths.includes(length);
  const crossToggleLengths = exists
    ? state.crossToggleLengths.filter((x) => x !== length)
    : [...state.crossToggleLengths, length].sort((a, b) => a - b);
  return { ...state, crossToggleLengths };
}

export function clearCrossToggles(state: StoreState): StoreState {
  return { ...state, crossToggleLetters: [], crossToggleLengths: [] };
}

export function setVerticalWordLayout(state: StoreState, enabled: boolean): StoreState {
  return { ...state, verticalWordLayout: enabled };
}

export function setCellCharPos(
  state: StoreState,
  orientation: Orientation,
  charPos: number | null,
): StoreState {
  const normalized = charPos === 0 ? null : charPos;
  return orientation === 'H'
    ? { ...state, cellCharPosH: normalized }
    : { ...state, cellCharPosV: normalized };
}

export function setActiveOrientation(
  state: StoreState,
  orientation: OrientationFacet,
): StoreState {
  if (state.activeOrientation === orientation) return state;
  const keepPermTarget =
    orientation === 'both' ||
    !state.matrixPermTarget ||
    state.matrixPermTarget.orientation === orientation;
  return {
    ...state,
    activeOrientation: orientation,
    ...(keepPermTarget ? {} : { matrixPermTarget: null }),
  };
}

export function toggleOrientationFacet(
  state: StoreState,
  orientation: Orientation,
): StoreState {
  const next: OrientationFacet =
    state.activeOrientation === orientation ? 'both' : orientation;
  return setActiveOrientation(state, next);
}

export function flipOrientationFacet(state: StoreState): StoreState {
  const next: OrientationFacet = state.activeOrientation === 'V' ? 'H' : 'V';
  return setActiveOrientation(state, next);
}

export function openAlignDialog(
  state: StoreState,
  pieceAWordId: string,
  pieceBWordId: string,
): StoreState {
  const pendingAlignDialog: PendingAlignDialog = { pieceAWordId, pieceBWordId };
  return { ...state, pendingAlignDialog, linkSourceWordId: null };
}

export function closeAlignDialog(state: StoreState): StoreState {
  return { ...state, pendingAlignDialog: null };
}

export function setLinkSourceWordId(state: StoreState, wordId: string | null): StoreState {
  return { ...state, linkSourceWordId: wordId };
}

export function setFilter(state: StoreState, patch: Partial<WordFilter>): StoreState {
  return { ...state, filter: { ...state.filter, ...patch } };
}

export function resetFilter(state: StoreState): StoreState {
  return {
    ...state,
    filter: { orientation: 'all', lengths: [], status: 'all', pattern: '' },
  };
}

export function setNotice(state: StoreState, notice: string | null): StoreState {
  return { ...state, notice };
}

export function setPuzzleName(state: StoreState, name: string): StoreState {
  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, name },
  });
}

export function resizeGrid(state: StoreState, rows: number, cols: number): StoreState {
  const safeRows = Math.max(2, Math.min(25, Math.round(rows)));
  const safeCols = Math.max(2, Math.min(25, Math.round(cols)));
  const fixedLetters: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.doc.setup.fixedLetters)) {
    const [r, c] = k.split(',').map(Number);
    if (r !== undefined && c !== undefined && r < safeRows && c < safeCols) {
      fixedLetters[k] = v;
    }
  }
  const vBarriers = state.doc.setup.vBarriers.filter((k) => {
    const [r, c] = k.split(',').map(Number);
    return r !== undefined && c !== undefined && r < safeRows - 1 && c < safeCols;
  });
  const hBarriers = state.doc.setup.hBarriers.filter((k) => {
    const [r, c] = k.split(',').map(Number);
    return r !== undefined && c !== undefined && r < safeRows && c < safeCols - 1;
  });

  return commitDoc(
    state,
    {
      ...state.doc,
      setup: {
        ...state.doc.setup,
        rows: safeRows,
        cols: safeCols,
        fixedLetters,
        vBarriers,
        hBarriers,
      },
    },
    { selectedCell: null },
  );
}

export function toggleVBarrier(state: StoreState, row: number, col: number): StoreState {
  if (row < 0 || row >= state.doc.setup.rows - 1 || col < 0 || col >= state.doc.setup.cols) {
    return state;
  }
  const key = cellKey(row, col);
  const exists = state.doc.setup.vBarriers.includes(key);
  const vBarriers = exists
    ? state.doc.setup.vBarriers.filter((k) => k !== key)
    : [...state.doc.setup.vBarriers, key].sort();
  return commitDoc(
    state,
    {
      ...state.doc,
      setup: { ...state.doc.setup, vBarriers },
    },
    undefined,
    `Grenze Z${row + 1}·S${col + 1}`,
  );
}

export function toggleHBarrier(state: StoreState, row: number, col: number): StoreState {
  if (row < 0 || row >= state.doc.setup.rows || col < 0 || col >= state.doc.setup.cols - 1) {
    return state;
  }
  const key = cellKey(row, col);
  const exists = state.doc.setup.hBarriers.includes(key);
  const hBarriers = exists
    ? state.doc.setup.hBarriers.filter((k) => k !== key)
    : [...state.doc.setup.hBarriers, key].sort();
  return commitDoc(
    state,
    {
      ...state.doc,
      setup: { ...state.doc.setup, hBarriers },
    },
    undefined,
    `Grenze Z${row + 1}·S${col + 1}`,
  );
}

export function setFixedLetter(
  state: StoreState,
  row: number,
  col: number,
  letter: string | null,
): StoreState {
  if (row < 0 || row >= state.doc.setup.rows || col < 0 || col >= state.doc.setup.cols) {
    return state;
  }
  const key = cellKey(row, col);
  const nextFixed: Record<string, string> = { ...state.doc.setup.fixedLetters };
  const normalized = letter?.trim().toUpperCase().replace(/[^A-ZÄÖÜß]/g, '') ?? '';

  if (!normalized) {
    if (!(key in nextFixed)) return state;
    delete nextFixed[key];
  } else {
    const ch = normalized[0]!;
    if (nextFixed[key] === ch) return state;
    nextFixed[key] = ch;
  }

  return commitDoc(
    state,
    {
      ...state.doc,
      setup: { ...state.doc.setup, fixedLetters: nextFixed },
    },
    undefined,
    `Fix ${normalized ? normalized[0] : '×'} @ Z${row + 1}·S${col + 1}`,
  );
}

export function setWordList(
  state: StoreState,
  orientation: Orientation,
  rawText: string,
): StoreState {
  const other = state.doc.setup.words.filter((w) => w.orientation !== orientation);
  const updated = parseWordList(rawText, orientation);
  const words = [...other, ...updated];
  const validIds = new Set(words.map((w) => w.id));

  const links = state.doc.links.filter(
    (l) => validIds.has(l.hWordId) && validIds.has(l.vWordId),
  );
  const placements = state.doc.placements.filter((p) => validIds.has(p.wordId));
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const exclusions: PuzzleExclusions = {
    lineBubbles: prevExcl.lineBubbles,
    wordPlacements: prevExcl.wordPlacements.filter((e) => validIds.has(e.wordId)),
  };

  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, words },
    links,
    placements,
    exclusions,
  });
}

export function loadPresetSetup(state: StoreState, setup: PuzzleSetup): StoreState {
  return commitDoc(state, createDocumentFromSetup(setup), {
    checkpoints: [],
    selectedCell: null,
    activeBubbleId: null,
    pendingAlignDialog: null,
    linkSourceWordId: null,
    notice: `Preset geladen: ${setup.name}`,
  });
}

function stripLineOrdersForBubble(
  doc: PuzzleDocument,
  bubbleId: string,
): LineBubbleOrders {
  const prev = doc.lineBubbleOrders ?? { H: {}, V: {} };
  const nextH: Record<number, readonly number[]> = {};
  for (const [k, v] of Object.entries(prev.H)) {
    const idx = Number(k);
    if (doc.lineBubbles.H[idx] !== bubbleId) nextH[idx] = v;
  }
  const nextV: Record<number, readonly number[]> = {};
  for (const [k, v] of Object.entries(prev.V)) {
    const idx = Number(k);
    if (doc.lineBubbles.V[idx] !== bubbleId) nextV[idx] = v;
  }
  return { H: nextH, V: nextV };
}

function sameOrderList(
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

export function createBubble(
  state: StoreState,
  orientation: Orientation,
  initialSlots: readonly number[] = [],
): StoreState {
  const slots = canonicalizeSlots(initialSlots);
  if (slots.length > 0) {
    const existing = state.doc.bubbles.find(
      (b) => b.orientation === orientation && sameMultiset(b.slots, slots),
    );
    if (existing) {
      return { ...state, activeBubbleId: existing.id };
    }
  }
  const id = nextId(`bubble-${orientation}`);
  const bubble: CombinatoricsBubble = {
    id,
    orientation,
    slots,
  };
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles: sortBubblesCanonical([...state.doc.bubbles, bubble]),
    },
    { activeBubbleId: id },
    slots.length > 0 ? `Bubble ${slots.join('+')}` : 'Neue Bubble',
  );
}

export function appendBubbleSlot(
  state: StoreState,
  bubbleId: string,
  length: number,
): StoreState {
  if (length <= 0) return state;
  const target = state.doc.bubbles.find((b) => b.id === bubbleId);
  if (!target) return state;
  const nextSlots = canonicalizeSlots([...target.slots, length]);
  const bubbles = sortBubblesCanonical(
    state.doc.bubbles.map((b) =>
      b.id === bubbleId ? { ...b, slots: nextSlots } : b,
    ),
  );
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const lineBubblesExcl = prevExcl.lineBubbles.map((e) =>
    e.bubbleId === bubbleId && e.order !== undefined
      ? { orientation: e.orientation, lineIndex: e.lineIndex, bubbleId: e.bubbleId, certainty: e.certainty }
      : e,
  );
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles,
      lineBubbleOrders: stripLineOrdersForBubble(state.doc, bubbleId),
      exclusions: { lineBubbles: lineBubblesExcl, wordPlacements: prevExcl.wordPlacements },
    },
    { activeBubbleId: bubbleId },
    `Bubble ${nextSlots.join('+')}`,
  );
}

export function insertBubbleSlot(
  state: StoreState,
  bubbleId: string,
  length: number,
  _index: number,
): StoreState {
  return appendBubbleSlot(state, bubbleId, length);
}

export function removeBubbleSlot(
  state: StoreState,
  bubbleId: string,
  slotIndex: number,
): StoreState {
  const bubbles = sortBubblesCanonical(
    state.doc.bubbles.map((b) => {
      if (b.id !== bubbleId) return b;
      return { ...b, slots: canonicalizeSlots(b.slots.filter((_, i) => i !== slotIndex)) };
    }),
  );
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const lineBubblesExcl = prevExcl.lineBubbles.filter(
    (e) => !(e.bubbleId === bubbleId && e.order !== undefined),
  );
  const updatedSlots = bubbles.find((b) => b.id === bubbleId)?.slots ?? [];
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles,
      lineBubbleOrders: stripLineOrdersForBubble(state.doc, bubbleId),
      exclusions: { lineBubbles: lineBubblesExcl, wordPlacements: prevExcl.wordPlacements },
    },
    undefined,
    updatedSlots.length > 0 ? `Bubble ${updatedSlots.join('+')}` : 'Bubble ×',
  );
}

export function deleteBubble(state: StoreState, bubbleId: string): StoreState {
  const bubbles = state.doc.bubbles.filter((b) => b.id !== bubbleId);
  const nextH: Record<number, string> = {};
  const nextOrdersH: Record<number, readonly number[]> = {};
  const nextCertH: Record<number, ClaimCertainty> = {};
  const prevOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
  const prevCert = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };

  for (const [k, v] of Object.entries(state.doc.lineBubbles.H)) {
    const idx = Number(k);
    if (v !== bubbleId) {
      nextH[idx] = v;
      if (prevOrders.H[idx]) nextOrdersH[idx] = prevOrders.H[idx]!;
      if (prevCert.H[idx]) nextCertH[idx] = prevCert.H[idx]!;
    }
  }
  const nextV: Record<number, string> = {};
  const nextOrdersV: Record<number, readonly number[]> = {};
  const nextCertV: Record<number, ClaimCertainty> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.V)) {
    const idx = Number(k);
    if (v !== bubbleId) {
      nextV[idx] = v;
      if (prevOrders.V[idx]) nextOrdersV[idx] = prevOrders.V[idx]!;
      if (prevCert.V[idx]) nextCertV[idx] = prevCert.V[idx]!;
    }
  }

  const bubbleScenarios = state.doc.bubbleScenarios?.map((s) => {
    if (!(bubbleId in s.counts)) return s;
    const counts = { ...s.counts };
    delete counts[bubbleId];
    return {
      ...s,
      counts,
      ...(s.certainty !== undefined ? { certainty: normalizeCertainty(s.certainty) } : {}),
    };
  });

  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const exclusions: PuzzleExclusions = {
    lineBubbles: prevExcl.lineBubbles.filter((e) => e.bubbleId !== bubbleId),
    wordPlacements: prevExcl.wordPlacements,
  };

  const activeBubbleId = state.activeBubbleId === bubbleId ? null : state.activeBubbleId;
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles,
      lineBubbles: { H: nextH, V: nextV },
      lineBubbleOrders: { H: nextOrdersH, V: nextOrdersV },
      lineBubbleCertainty: { H: nextCertH, V: nextCertV },
      ...(bubbleScenarios ? { bubbleScenarios } : {}),
      exclusions,
    },
    { activeBubbleId },
    'Bubble ×',
  );
}

export function mergeBubbles(
  state: StoreState,
  sourceBubbleId: string,
  targetBubbleId: string,
): StoreState {
  if (sourceBubbleId === targetBubbleId) return state;
  const src = state.doc.bubbles.find((b) => b.id === sourceBubbleId);
  const target = state.doc.bubbles.find((b) => b.id === targetBubbleId);
  if (!src || !target) return state;
  if (src.orientation !== target.orientation) return state;

  const mergedSlots = canonicalizeSlots([...target.slots, ...src.slots]);
  const bubbles = sortBubblesCanonical(
    state.doc.bubbles
      .filter((b) => b.id !== sourceBubbleId)
      .map((b) => (b.id === targetBubbleId ? { ...b, slots: mergedSlots } : b)),
  );

  const nextH: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.H)) {
    nextH[Number(k)] = v === sourceBubbleId ? targetBubbleId : v;
  }
  const nextV: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.V)) {
    nextV[Number(k)] = v === sourceBubbleId ? targetBubbleId : v;
  }

  // Entferne veraltete Reihenfolgen für alle Linien, die src oder target nutzten
  const prevOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
  const nextOrdersH: Record<number, readonly number[]> = {};
  for (const [k, v] of Object.entries(prevOrders.H)) {
    const idx = Number(k);
    if (nextH[idx] !== targetBubbleId) nextOrdersH[idx] = v;
  }
  const nextOrdersV: Record<number, readonly number[]> = {};
  for (const [k, v] of Object.entries(prevOrders.V)) {
    const idx = Number(k);
    if (nextV[idx] !== targetBubbleId) nextOrdersV[idx] = v;
  }

  // Summiere Szenario-Zähler von src in target
  const bubbleScenarios = state.doc.bubbleScenarios?.map((s) => {
    const srcCount = s.counts[sourceBubbleId] ?? 0;
    const tgtCount = s.counts[targetBubbleId] ?? 0;
    if (!(sourceBubbleId in s.counts)) return s;
    const counts: Record<string, number> = { ...s.counts };
    delete counts[sourceBubbleId];
    counts[targetBubbleId] = tgtCount + srcCount;
    return {
      ...s,
      counts,
      ...(s.certainty !== undefined ? { certainty: normalizeCertainty(s.certainty) } : {}),
    };
  });

  // Remap + dedupliziere Ausschlüsse
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const seenExcl = new Set<string>();
  const lineBubblesExcl: LineBubbleExclusion[] = [];
  for (const e of prevExcl.lineBubbles) {
    const mappedId = e.bubbleId === sourceBubbleId ? targetBubbleId : e.bubbleId;
    const key = `${e.orientation}:${e.lineIndex}:${mappedId}`;
    if (seenExcl.has(key)) continue;
    seenExcl.add(key);
    lineBubblesExcl.push({
      orientation: e.orientation,
      lineIndex: e.lineIndex,
      bubbleId: mappedId,
      certainty: e.certainty,
    });
  }

  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles,
      lineBubbles: { H: nextH, V: nextV },
      lineBubbleOrders: { H: nextOrdersH, V: nextOrdersV },
      ...(bubbleScenarios ? { bubbleScenarios } : {}),
      exclusions: {
        lineBubbles: lineBubblesExcl,
        wordPlacements: prevExcl.wordPlacements,
      },
    },
    { activeBubbleId: targetBubbleId },
    `Bubble ${mergedSlots.join('+')}`,
  );
}

export function addWordLink(
  state: StoreState,
  hWordId: string,
  vWordId: string,
  hIndex: number,
  vIndex: number,
): StoreState {
  const id = makeWordLinkId(hWordId, vWordId, hIndex, vIndex);
  if (state.doc.links.some((l) => l.id === id)) {
    return { ...state, pendingAlignDialog: null, linkSourceWordId: null };
  }
  const hText = state.doc.setup.words.find((w) => w.id === hWordId)?.text ?? hWordId;
  const vText = state.doc.setup.words.find((w) => w.id === vWordId)?.text ?? vWordId;
  const link: WordLink = { id, hWordId, vWordId, hIndex, vIndex, certainty: state.claimMode };
  return commitDoc(
    state,
    { ...state.doc, links: [...state.doc.links, link] },
    { pendingAlignDialog: null, linkSourceWordId: null },
    `Kreuz ${hText}×${vText}`,
  );
}

export function removeWordLink(state: StoreState, linkId: string): StoreState {
  return commitDoc(
    state,
    {
      ...state.doc,
      links: state.doc.links.filter((l) => l.id !== linkId),
    },
    undefined,
    'Kreuz ×',
  );
}

export function assignLineBubble(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
  explicitOrder?: readonly number[],
): StoreState {
  const bubble = state.doc.bubbles.find((b) => b.id === bubbleId);
  if (!bubble) return state;

  let order: number[];
  if (explicitOrder && sameMultiset(explicitOrder, bubble.slots)) {
    order = [...explicitOrder];
  } else {
    const summary = summarizeLineWorldlines(state.doc, orientation, lineIndex);
    const cand = summary.candidates.find((c) => c.bubble.id === bubbleId);
    const firstOpen = cand?.permutations.find((p) => p.isOpen)?.order;
    order = firstOpen
      ? [...firstOpen]
      : [...evaluateBubbleMultisetOnLine(state.doc, bubble, orientation, lineIndex).bestOrder];
  }

  const nextLineBubbles =
    orientation === 'H'
      ? { H: { ...state.doc.lineBubbles.H, [lineIndex]: bubbleId }, V: state.doc.lineBubbles.V }
      : { H: state.doc.lineBubbles.H, V: { ...state.doc.lineBubbles.V, [lineIndex]: bubbleId } };
  const prevOrders: LineBubbleOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
  const lineBubbleOrders: LineBubbleOrders =
    orientation === 'H'
      ? { H: { ...prevOrders.H, [lineIndex]: order }, V: prevOrders.V }
      : { H: prevOrders.H, V: { ...prevOrders.V, [lineIndex]: order } };
  const prevCert: LineBubbleCertainties = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };
  const lineBubbleCertainty: LineBubbleCertainties =
    orientation === 'H'
      ? { H: { ...prevCert.H, [lineIndex]: state.claimMode }, V: prevCert.V }
      : { H: prevCert.H, V: { ...prevCert.V, [lineIndex]: state.claimMode } };

  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const exclusions: PuzzleExclusions = {
    lineBubbles: prevExcl.lineBubbles.filter(
      (e) =>
        !(
          e.orientation === orientation &&
          e.lineIndex === lineIndex &&
          e.bubbleId === bubbleId &&
          (e.order === undefined || sameOrderList(e.order, order))
        ),
    ),
    wordPlacements: prevExcl.wordPlacements,
  };

  const lineTag = `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
  return commitDoc(
    state,
    {
      ...state.doc,
      lineBubbles: nextLineBubbles,
      lineBubbleOrders,
      lineBubbleCertainty,
      exclusions,
    },
    undefined,
    `${lineTag} = ${order.join('+')}`,
  );
}

export function clearLineBubble(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
): StoreState {
  const nextMap: Record<number, string> = { ...state.doc.lineBubbles[orientation] };
  if (!(lineIndex in nextMap)) return state;
  delete nextMap[lineIndex];
  const lineBubbles =
    orientation === 'H'
      ? { H: nextMap, V: state.doc.lineBubbles.V }
      : { H: state.doc.lineBubbles.H, V: nextMap };
  const prevOrders: LineBubbleOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
  const nextOrdersMap: Record<number, readonly number[]> = { ...prevOrders[orientation] };
  delete nextOrdersMap[lineIndex];
  const lineBubbleOrders: LineBubbleOrders =
    orientation === 'H'
      ? { H: nextOrdersMap, V: prevOrders.V }
      : { H: prevOrders.H, V: nextOrdersMap };
  const prevCert: LineBubbleCertainties = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };
  const nextCertMap: Record<number, ClaimCertainty> = { ...prevCert[orientation] };
  delete nextCertMap[lineIndex];
  const lineBubbleCertainty: LineBubbleCertainties =
    orientation === 'H'
      ? { H: nextCertMap, V: prevCert.V }
      : { H: prevCert.H, V: nextCertMap };
  return commitDoc(
    state,
    {
      ...state.doc,
      lineBubbles,
      lineBubbleOrders,
      lineBubbleCertainty,
    },
    undefined,
    `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} Bubble ×`,
  );
}

export function cycleLineBubbleOrder(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  direction: 1 | -1 = 1,
): StoreState {
  const bubbleId = state.doc.lineBubbles[orientation][lineIndex];
  if (!bubbleId) return state;
  const bubble = state.doc.bubbles.find((b) => b.id === bubbleId);
  if (!bubble) return state;
  const current = getLineBubbleSlots(state.doc, orientation, lineIndex) ?? bubble.slots;
  const next = nextUniquePermutation(bubble.slots, current, direction);
  const unchanged =
    next.length === current.length && next.every((v, i) => v === current[i]);
  if (unchanged) return state;

  const prevOrders: LineBubbleOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
  const lineBubbleOrders: LineBubbleOrders =
    orientation === 'H'
      ? { H: { ...prevOrders.H, [lineIndex]: next }, V: prevOrders.V }
      : { H: prevOrders.H, V: { ...prevOrders.V, [lineIndex]: next } };
  return commitDoc(
    state,
    { ...state.doc, lineBubbleOrders },
    undefined,
    `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} ↻ ${next.join('+')}`,
  );
}

export function togglePinnedSlot(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  start: number,
  length: number,
): StoreState {
  const lineTag = `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
  const prev = state.doc.pinnedSlots ?? [];
  const existingExact = prev.find(
    (p) =>
      p.orientation === orientation &&
      p.lineIndex === lineIndex &&
      p.start === start &&
      p.length === length,
  );
  if (existingExact) {
    return commitDoc(
      state,
      {
        ...state.doc,
        pinnedSlots: prev.filter((p) => p !== existingExact),
      },
      undefined,
      `Pin × ${lineTag} ${length}er`,
    );
  }

  const end = start + length - 1;
  const kept = prev.filter((p) => {
    if (p.orientation !== orientation || p.lineIndex !== lineIndex) return true;
    const pEnd = p.start + p.length - 1;
    const overlaps = start <= pEnd && end >= p.start;
    return !overlaps;
  });
  const nextPin: PinnedSlot = {
    orientation,
    lineIndex,
    start,
    length,
    certainty: state.claimMode,
  };
  return commitDoc(
    state,
    {
      ...state.doc,
      pinnedSlots: [...kept, nextPin],
    },
    undefined,
    `Pin ${lineTag} ${length}er`,
  );
}

export function toggleLineBubbleExclusion(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
): StoreState {
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const summary = summarizeLineWorldlines(state.doc, orientation, lineIndex);
  const cand = summary.candidates.find((c) => c.bubble.id === bubbleId);
  const hasWhole = prevExcl.lineBubbles.some(
    (e) =>
      e.orientation === orientation &&
      e.lineIndex === lineIndex &&
      e.bubbleId === bubbleId &&
      e.order === undefined,
  );

  // Wenn ganze Bubble oder alle gültigen Permutationen ausgeschlossen sind -> komplett wiederherstellen
  const lineTag = `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
  const slotsLabel = cand?.bubble.slots.join('+') ?? bubbleId;
  if (hasWhole || cand?.isEffectivelyExcluded) {
    return commitDoc(
      state,
      {
        ...state.doc,
        exclusions: {
          lineBubbles: prevExcl.lineBubbles.filter(
            (e) =>
              !(
                e.orientation === orientation &&
                e.lineIndex === lineIndex &&
                e.bubbleId === bubbleId
              ),
          ),
          wordPlacements: prevExcl.wordPlacements,
        },
      },
      undefined,
      `${lineTag} ↺ ${slotsLabel}`,
    );
  }

  const nextEntry: LineBubbleExclusion = {
    orientation,
    lineIndex,
    bubbleId,
    certainty: state.claimMode,
  };
  let nextDoc: PuzzleDocument = {
    ...state.doc,
    exclusions: {
      lineBubbles: [
        ...prevExcl.lineBubbles.filter(
          (e) =>
            !(
              e.orientation === orientation &&
              e.lineIndex === lineIndex &&
              e.bubbleId === bubbleId
            ),
        ),
        nextEntry,
      ],
      wordPlacements: prevExcl.wordPlacements,
    },
  };

  // Falls genau diese Bubble auf dieser Linie aktiv zugewiesen ist, Zuweisung aufheben
  if (state.doc.lineBubbles[orientation][lineIndex] === bubbleId) {
    const nextMap: Record<number, string> = { ...state.doc.lineBubbles[orientation] };
    delete nextMap[lineIndex];
    const prevOrders: LineBubbleOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
    const nextOrdersMap: Record<number, readonly number[]> = { ...prevOrders[orientation] };
    delete nextOrdersMap[lineIndex];
    const prevCert: LineBubbleCertainties = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };
    const nextCertMap: Record<number, ClaimCertainty> = { ...prevCert[orientation] };
    delete nextCertMap[lineIndex];
    nextDoc = {
      ...nextDoc,
      lineBubbles:
        orientation === 'H'
          ? { H: nextMap, V: state.doc.lineBubbles.V }
          : { H: state.doc.lineBubbles.H, V: nextMap },
      lineBubbleOrders:
        orientation === 'H'
          ? { H: nextOrdersMap, V: prevOrders.V }
          : { H: prevOrders.H, V: nextOrdersMap },
      lineBubbleCertainty:
        orientation === 'H'
          ? { H: nextCertMap, V: prevCert.V }
          : { H: prevCert.H, V: nextCertMap },
    };
  }

  return commitDoc(state, nextDoc, undefined, `${lineTag} ≠ ${slotsLabel}`);
}

export function toggleLineBubbleOrderExclusion(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
  order: readonly number[],
): StoreState {
  const bubble = state.doc.bubbles.find((b) => b.id === bubbleId);
  if (!bubble || !sameMultiset(order, bubble.slots)) return state;
  const lineTag = `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
  const orderLabel = order.join('+');

  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const explicitIdx = prevExcl.lineBubbles.findIndex(
    (e) =>
      e.orientation === orientation &&
      e.lineIndex === lineIndex &&
      e.bubbleId === bubbleId &&
      e.order !== undefined &&
      sameOrderList(e.order, order),
  );
  if (explicitIdx >= 0) {
    return commitDoc(
      state,
      {
        ...state.doc,
        exclusions: {
          lineBubbles: prevExcl.lineBubbles.filter((_, i) => i !== explicitIdx),
          wordPlacements: prevExcl.wordPlacements,
        },
      },
      undefined,
      `${lineTag} ↺ ${orderLabel}`,
    );
  }

  // Wenn ganze Bubble ausgeschlossen war: in explizite Ausschlüsse für alle ANDEREN Permutationen aufspalten
  const wholeExcl = prevExcl.lineBubbles.find(
    (e) =>
      e.orientation === orientation &&
      e.lineIndex === lineIndex &&
      e.bubbleId === bubbleId &&
      e.order === undefined,
  );
  if (wholeExcl) {
    const others = uniquePermutations(bubble.slots).filter((p) => !sameOrderList(p, order));
    const replacement: LineBubbleExclusion[] = others.map((p) => ({
      orientation,
      lineIndex,
      bubbleId,
      order: [...p],
      certainty: wholeExcl.certainty,
    }));
    return commitDoc(
      state,
      {
        ...state.doc,
        exclusions: {
          lineBubbles: [
            ...prevExcl.lineBubbles.filter(
              (e) =>
                !(
                  e.orientation === orientation &&
                  e.lineIndex === lineIndex &&
                  e.bubbleId === bubbleId
                ),
            ),
            ...replacement,
          ],
          wordPlacements: prevExcl.wordPlacements,
        },
      },
      undefined,
      `${lineTag} ↺ ${orderLabel}`,
    );
  }

  const nextEntry: LineBubbleExclusion = {
    orientation,
    lineIndex,
    bubbleId,
    order: [...order],
    certainty: state.claimMode,
  };
  let nextDoc: PuzzleDocument = {
    ...state.doc,
    exclusions: {
      lineBubbles: [...prevExcl.lineBubbles, nextEntry],
      wordPlacements: prevExcl.wordPlacements,
    },
  };

  // Wenn exakt diese Permutation aktuell auf dieser Linie zugewiesen ist -> Zuweisung aufheben
  if (state.doc.lineBubbles[orientation][lineIndex] === bubbleId) {
    const currentOrder = getLineBubbleSlots(state.doc, orientation, lineIndex);
    if (sameOrderList(currentOrder ?? bubble.slots, order)) {
      const nextMap: Record<number, string> = { ...state.doc.lineBubbles[orientation] };
      delete nextMap[lineIndex];
      const prevOrders: LineBubbleOrders = state.doc.lineBubbleOrders ?? { H: {}, V: {} };
      const nextOrdersMap: Record<number, readonly number[]> = { ...prevOrders[orientation] };
      delete nextOrdersMap[lineIndex];
      const prevCert: LineBubbleCertainties = state.doc.lineBubbleCertainty ?? { H: {}, V: {} };
      const nextCertMap: Record<number, ClaimCertainty> = { ...prevCert[orientation] };
      delete nextCertMap[lineIndex];
      nextDoc = {
        ...nextDoc,
        lineBubbles:
          orientation === 'H'
            ? { H: nextMap, V: state.doc.lineBubbles.V }
            : { H: state.doc.lineBubbles.H, V: nextMap },
        lineBubbleOrders:
          orientation === 'H'
            ? { H: nextOrdersMap, V: prevOrders.V }
            : { H: prevOrders.H, V: nextOrdersMap },
        lineBubbleCertainty:
          orientation === 'H'
            ? { H: nextCertMap, V: prevCert.V }
            : { H: prevCert.H, V: nextCertMap },
      };
    }
  }

  return commitDoc(state, nextDoc, undefined, `${lineTag} ≠ ${orderLabel}`);
}

export function toggleWordPlacementExclusion(
  state: StoreState,
  wordId: string,
  row: number,
  col: number,
): StoreState {
  const wordText = state.doc.setup.words.find((w) => w.id === wordId)?.text ?? wordId;
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const existingIdx = prevExcl.wordPlacements.findIndex(
    (e) => e.wordId === wordId && e.row === row && e.col === col,
  );
  if (existingIdx >= 0) {
    return commitDoc(
      state,
      {
        ...state.doc,
        exclusions: {
          lineBubbles: prevExcl.lineBubbles,
          wordPlacements: prevExcl.wordPlacements.filter((_, i) => i !== existingIdx),
        },
      },
      undefined,
      `↺ ${wordText} @ Z${row + 1}·S${col + 1}`,
    );
  }

  const nextEntry: WordPlacementExclusion = {
    wordId,
    row,
    col,
    certainty: state.claimMode,
  };
  const placements = state.doc.placements.filter(
    (p) => !(p.wordId === wordId && p.row === row && p.col === col),
  );
  return commitDoc(
    state,
    {
      ...state.doc,
      placements,
      exclusions: {
        lineBubbles: prevExcl.lineBubbles,
        wordPlacements: [...prevExcl.wordPlacements, nextEntry],
      },
    },
    undefined,
    `≠ ${wordText} @ Z${row + 1}·S${col + 1}`,
  );
}

export function placeWordWithCluster(
  state: StoreState,
  wordId: string,
  row: number,
  col: number,
): StoreState {
  const clusters = buildAnchorClusters(state.doc.setup.words, state.doc.links);
  const cluster = getClusterForWord(wordId, clusters);
  const projected = projectClusterPlacement(wordId, row, col, cluster).map((p) => ({
    ...p,
    certainty: state.claimMode,
  }));
  const projectedMap = new Map<string, PlacedWord>();
  for (const p of projected) projectedMap.set(p.wordId, p);

  const retained = state.doc.placements.filter((p) => !projectedMap.has(p.wordId));
  const placements = [...retained, ...projected];
  const prevExcl = state.doc.exclusions ?? EMPTY_EXCLUSIONS;
  const wordPlacements = prevExcl.wordPlacements.filter((e) => {
    const p = projectedMap.get(e.wordId);
    return !(p && p.row === e.row && p.col === e.col);
  });
  const wordText = state.doc.setup.words.find((w) => w.id === wordId)?.text ?? wordId;
  const extraCount = projected.length - 1;
  return commitDoc(
    state,
    {
      ...state.doc,
      placements,
      exclusions: {
        lineBubbles: prevExcl.lineBubbles,
        wordPlacements,
      },
    },
    undefined,
    `${wordText} @ Z${row + 1}·S${col + 1}${extraCount > 0 ? ` +${extraCount}` : ''}`,
  );
}

export function movePlacedWord(
  state: StoreState,
  wordId: string,
  newRow: number,
  newCol: number,
): StoreState {
  return placeWordWithCluster(state, wordId, newRow, newCol);
}

export function removePlacement(
  state: StoreState,
  wordId: string,
  includeCluster = false,
): StoreState {
  const wordText = state.doc.setup.words.find((w) => w.id === wordId)?.text ?? wordId;
  if (!includeCluster) {
    return commitDoc(
      state,
      {
        ...state.doc,
        placements: state.doc.placements.filter((p) => p.wordId !== wordId),
      },
      undefined,
      `− ${wordText}`,
    );
  }
  const clusters = buildAnchorClusters(state.doc.setup.words, state.doc.links);
  const cluster = getClusterForWord(wordId, clusters);
  const removeSet = new Set(cluster ? cluster.members.map((m) => m.wordId) : [wordId]);
  return commitDoc(
    state,
    {
      ...state.doc,
      placements: state.doc.placements.filter((p) => !removeSet.has(p.wordId)),
    },
    undefined,
    `− ${wordText}${removeSet.size > 1 ? ` +${removeSet.size - 1}` : ''}`,
  );
}

export function clearAllPlacements(state: StoreState): StoreState {
  if (state.doc.placements.length === 0) return state;
  return commitDoc(state, { ...state.doc, placements: [] }, undefined, 'Gitter geleert');
}

export function undo(state: StoreState): StoreState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1]!;
  return {
    ...state,
    doc: previous.doc,
    checkpoints: previous.checkpoints,
    past: state.past.slice(0, -1),
    future: [
      { doc: state.doc, checkpoints: state.checkpoints },
      ...state.future.slice(0, MAX_HISTORY - 1),
    ],
  };
}

export function redo(state: StoreState): StoreState {
  if (state.future.length === 0) return state;
  const next = state.future[0]!;
  return {
    ...state,
    doc: next.doc,
    checkpoints: next.checkpoints,
    past: [
      ...state.past.slice(-(MAX_HISTORY - 1)),
      { doc: state.doc, checkpoints: state.checkpoints },
    ],
    future: state.future.slice(1),
  };
}

export function serializeDocument(doc: PuzzleDocument): string {
  return JSON.stringify(doc, null, 2);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeCertainty(c: unknown): ClaimCertainty {
  return c === 'fact' ? 'fact' : 'assumption';
}

export function migrateDocument(raw: PuzzleDocument): PuzzleDocument {
  const rawBubbleById = new Map<string, CombinatoricsBubble>();
  for (const b of raw.bubbles) rawBubbleById.set(b.id, b);

  // 1. Zuerst pro Linie die bisherige geordnete Reihenfolge sichern, BEVOR Bubbles kanonisiert/dedupliziert werden
  const ordersH: Record<number, readonly number[]> = {};
  const ordersV: Record<number, readonly number[]> = {};
  for (const orient of ['H', 'V'] as const) {
    const targetOrders = orient === 'H' ? ordersH : ordersV;
    const rawOrders = raw.lineBubbleOrders?.[orient] ?? {};
    for (const [idxStr, bubbleId] of Object.entries(raw.lineBubbles[orient])) {
      const idx = Number(idxStr);
      const rawBubble = rawBubbleById.get(bubbleId);
      if (!rawBubble) continue;
      const storedOrder = rawOrders[idx];
      if (storedOrder && sameMultiset(storedOrder, rawBubble.slots)) {
        targetOrders[idx] = [...storedOrder];
      } else {
        targetOrders[idx] = [...rawBubble.slots];
      }
    }
  }

  // 2. Bubbles kanonisieren und identische (Orientierung, Multimenge) deduplizieren
  const canonicalByKey = new Map<string, string>();
  const idRemap = new Map<string, string>();
  const bubbles: CombinatoricsBubble[] = [];

  for (const b of raw.bubbles) {
    const canon = canonicalizeSlots(b.slots);
    if (canon.length === 0) {
      bubbles.push({ ...b, slots: [] });
      idRemap.set(b.id, b.id);
      continue;
    }
    const key = bubbleMultisetKey(b.orientation, canon);
    const existingId = canonicalByKey.get(key);
    if (existingId) {
      idRemap.set(b.id, existingId);
    } else {
      canonicalByKey.set(key, b.id);
      idRemap.set(b.id, b.id);
      bubbles.push({ ...b, slots: canon });
    }
  }
  const sortedBubbles = sortBubblesCanonical(bubbles);
  const bubbleById = new Map(sortedBubbles.map((b) => [b.id, b]));
  const validBubbleIds = new Set(sortedBubbles.map((b) => b.id));
  const validWordIds = new Set(raw.setup.words.map((w) => w.id));

  // 3. lineBubbles, lineBubbleOrders, lineBubbleCertainty remappen
  const nextLineBubblesH: Record<number, string> = {};
  const nextLineBubblesV: Record<number, string> = {};
  const nextCertH: Record<number, ClaimCertainty> = {};
  const nextCertV: Record<number, ClaimCertainty> = {};
  const finalOrdersH: Record<number, readonly number[]> = {};
  const finalOrdersV: Record<number, readonly number[]> = {};

  for (const orient of ['H', 'V'] as const) {
    const srcLines = raw.lineBubbles[orient];
    const srcOrders = orient === 'H' ? ordersH : ordersV;
    const srcCert = raw.lineBubbleCertainty?.[orient] ?? {};
    const dstLines = orient === 'H' ? nextLineBubblesH : nextLineBubblesV;
    const dstOrders = orient === 'H' ? finalOrdersH : finalOrdersV;
    const dstCert = orient === 'H' ? nextCertH : nextCertV;

    for (const [idxStr, bubbleId] of Object.entries(srcLines)) {
      const idx = Number(idxStr);
      const mapped = idRemap.get(bubbleId);
      if (!mapped || !validBubbleIds.has(mapped)) continue;
      dstLines[idx] = mapped;
      if (srcOrders[idx]) dstOrders[idx] = srcOrders[idx]!;
      if (srcCert[idx]) dstCert[idx] = normalizeCertainty(srcCert[idx]);
    }
  }

  // 4. Szenario-Zähler für zusammengeführte Duplikat-Bubbles aufsummieren
  const bubbleScenarios = raw.bubbleScenarios?.map((s) => {
    const counts: Record<string, number> = {};
    for (const [oldId, count] of Object.entries(s.counts)) {
      const mapped = idRemap.get(oldId);
      if (!mapped || !validBubbleIds.has(mapped)) continue;
      const safe = Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0));
      counts[mapped] = (counts[mapped] ?? 0) + safe;
    }
    return {
      ...s,
      counts,
      ...(s.certainty !== undefined ? { certainty: normalizeCertainty(s.certainty) } : {}),
    };
  });

  // 5. Ausschlüsse normalisieren, remappen, bereinigen und deduplizieren
  const rawExcl = raw.exclusions ?? EMPTY_EXCLUSIONS;
  const seenLb = new Set<string>();
  const lineBubblesExcl: LineBubbleExclusion[] = [];
  for (const e of Array.isArray(rawExcl.lineBubbles) ? rawExcl.lineBubbles : []) {
    const mapped = idRemap.get(e.bubbleId);
    if (!mapped || !validBubbleIds.has(mapped)) continue;
    const mappedBubble = bubbleById.get(mapped);
    const keepOrder =
      Array.isArray(e.order) && mappedBubble && sameMultiset(e.order, mappedBubble.slots)
        ? [...e.order]
        : undefined;
    const orderKey = keepOrder ? keepOrder.join('+') : '*';
    const key = `${e.orientation}:${e.lineIndex}:${mapped}:${orderKey}`;
    if (seenLb.has(key)) continue;
    seenLb.add(key);
    lineBubblesExcl.push({
      orientation: e.orientation,
      lineIndex: e.lineIndex,
      bubbleId: mapped,
      ...(keepOrder ? { order: keepOrder } : {}),
      certainty: normalizeCertainty(e.certainty),
    });
  }

  const seenWp = new Set<string>();
  const wordPlacementsExcl: WordPlacementExclusion[] = [];
  for (const e of Array.isArray(rawExcl.wordPlacements) ? rawExcl.wordPlacements : []) {
    if (!validWordIds.has(e.wordId)) continue;
    const key = `${e.wordId}@${e.row},${e.col}`;
    if (seenWp.has(key)) continue;
    seenWp.add(key);
    wordPlacementsExcl.push({
      wordId: e.wordId,
      row: e.row,
      col: e.col,
      certainty: normalizeCertainty(e.certainty),
    });
  }

  const prevVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;
  // v1/v2 -> v3: Grenzen nach Wortfluss-Richtung tauschen (hBarriers begrenzen H, vBarriers begrenzen V)
  const migratedSetup: PuzzleSetup =
    prevVersion < 3
      ? {
          ...raw.setup,
          vBarriers: [...raw.setup.hBarriers],
          hBarriers: [...raw.setup.vBarriers],
        }
      : raw.setup;

  const placements: PlacedWord[] = raw.placements.map((p) =>
    p.certainty !== undefined ? { ...p, certainty: normalizeCertainty(p.certainty) } : p,
  );
  const links: WordLink[] = raw.links.map((l) =>
    l.certainty !== undefined ? { ...l, certainty: normalizeCertainty(l.certainty) } : l,
  );
  const pinnedSlots = Array.isArray(raw.pinnedSlots)
    ? raw.pinnedSlots.map((p) => ({ ...p, certainty: normalizeCertainty(p.certainty) }))
    : undefined;

  return {
    ...raw,
    schemaVersion: 3,
    setup: migratedSetup,
    bubbles: sortedBubbles,
    links,
    placements,
    lineBubbles: { H: nextLineBubblesH, V: nextLineBubblesV },
    lineBubbleOrders: { H: finalOrdersH, V: finalOrdersV },
    ...(raw.lineBubbleCertainty ? { lineBubbleCertainty: { H: nextCertH, V: nextCertV } } : {}),
    ...(pinnedSlots ? { pinnedSlots } : {}),
    ...(bubbleScenarios ? { bubbleScenarios } : {}),
    exclusions: {
      lineBubbles: lineBubblesExcl,
      wordPlacements: wordPlacementsExcl,
    },
  };
}

export function deserializeDocument(json: string): PuzzleDocument | null {
  try {
    const raw: unknown = JSON.parse(json);
    if (!isObject(raw)) return null;
    const setup = raw['setup'];
    if (!isObject(setup)) return null;
    if (
      typeof setup['id'] !== 'string' ||
      typeof setup['name'] !== 'string' ||
      typeof setup['rows'] !== 'number' ||
      typeof setup['cols'] !== 'number' ||
      !isObject(setup['fixedLetters']) ||
      !Array.isArray(setup['vBarriers']) ||
      !Array.isArray(setup['hBarriers']) ||
      !Array.isArray(setup['words'])
    ) {
      return null;
    }
    if (
      !Array.isArray(raw['bubbles']) ||
      !Array.isArray(raw['links']) ||
      !isObject(raw['lineBubbles']) ||
      !Array.isArray(raw['placements'])
    ) {
      return null;
    }
    return migrateDocument(raw as unknown as PuzzleDocument);
  } catch {
    return null;
  }
}

export const STORAGE_KEY = 'schweizer-raetsel:v1';

export function loadAndMigratePersistedDocument(): {
  readonly doc: PuzzleDocument;
  readonly migrated: boolean;
} | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsedRaw: unknown = JSON.parse(raw);
    const wasLatest = isObject(parsedRaw) && parsedRaw['schemaVersion'] === 3;
    const doc = deserializeDocument(raw);
    if (!doc) return null;
    return { doc, migrated: !wasLatest };
  } catch {
    return null;
  }
}

export function loadPersistedDocument(): PuzzleDocument | null {
  return loadAndMigratePersistedDocument()?.doc ?? null;
}

export function persistDocument(doc: PuzzleDocument): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, serializeDocument(doc));
  } catch {
    // Speicherlimit oder privater Modus ignorieren
  }
}

export const CHECKPOINTS_STORAGE_KEY = 'schweizer-raetsel:checkpoints:v1';

export function loadPersistedCheckpoints(): readonly Checkpoint[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CHECKPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: Checkpoint[] = [];
    for (const item of parsed) {
      if (!isObject(item) || typeof item['id'] !== 'string' || typeof item['label'] !== 'string') {
        continue;
      }
      const doc = deserializeDocument(JSON.stringify(item['doc']));
      if (!doc) continue;
      out.push({
        id: item['id'],
        doc,
        label: item['label'],
        createdAt: typeof item['createdAt'] === 'number' ? item['createdAt'] : Date.now(),
        branchAction: typeof item['branchAction'] === 'string' ? item['branchAction'] : null,
        stepsSince:
          typeof item['stepsSince'] === 'number' && Number.isFinite(item['stepsSince'])
            ? Math.max(0, Math.trunc(item['stepsSince']))
            : 0,
      });
    }
    return out.slice(-MAX_CHECKPOINTS);
  } catch {
    return [];
  }
}

export function persistCheckpoints(checkpoints: readonly Checkpoint[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (checkpoints.length === 0) {
      localStorage.removeItem(CHECKPOINTS_STORAGE_KEY);
    } else {
      localStorage.setItem(CHECKPOINTS_STORAGE_KEY, JSON.stringify(checkpoints));
    }
  } catch {
    // Speicherlimit oder privater Modus ignorieren
  }
}
