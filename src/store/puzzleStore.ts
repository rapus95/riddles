import {
  buildAnchorClusters,
  getClusterForWord,
  makeWordLinkId,
  projectClusterPlacement,
} from '../model/clusters.ts';
import { parseWordList } from '../model/parser.ts';
import { createDocumentFromSetup, createPreset168 } from '../model/presets.ts';
import {
  cellKey,
  type AppStep,
  type CombinatoricsBubble,
  type Orientation,
  type PendingAlignDialog,
  type PlacedWord,
  type PuzzleDocument,
  type PuzzleSetup,
  type SetupToolMode,
  type WordFilter,
  type WordLink,
} from '../model/types.ts';

export type PlacementDrawerTab = 'cell' | 'bubbles' | 'words';

export type StoreState = {
  readonly doc: PuzzleDocument;
  readonly past: readonly PuzzleDocument[];
  readonly future: readonly PuzzleDocument[];
  readonly step: AppStep;
  readonly selectedCell: readonly [number, number] | null;
  readonly activeBubbleId: string | null;
  readonly pendingAlignDialog: PendingAlignDialog | null;
  readonly filter: WordFilter;
  readonly setupToolMode: SetupToolMode;
  readonly placementTab: PlacementDrawerTab;
  readonly linkSourceWordId: string | null;
  readonly constraintsSubTab: 'bubbles' | 'crosses';
  readonly notice: string | null;
};

const MAX_HISTORY = 80;
let idCounter = 1;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function commitDoc(
  state: StoreState,
  nextDoc: PuzzleDocument,
  overrides?: Partial<Omit<StoreState, 'doc' | 'past' | 'future'>>,
): StoreState {
  const past = [...state.past.slice(-(MAX_HISTORY - 1)), state.doc];
  return {
    ...state,
    ...overrides,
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
    linkSourceWordId: null,
    constraintsSubTab: 'bubbles',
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
  return {
    ...state,
    selectedCell: cell,
    ...(cell && openCellTab ? { placementTab: 'cell' as const } : {}),
  };
}

export function setActiveBubbleId(state: StoreState, bubbleId: string | null): StoreState {
  return { ...state, activeBubbleId: bubbleId };
}

export function setPlacementTab(state: StoreState, tab: PlacementDrawerTab): StoreState {
  return { ...state, placementTab: tab };
}

export function setConstraintsSubTab(
  state: StoreState,
  subTab: 'bubbles' | 'crosses',
): StoreState {
  return { ...state, constraintsSubTab: subTab };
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
    return r !== undefined && c !== undefined && r < safeRows && c < safeCols - 1;
  });
  const hBarriers = state.doc.setup.hBarriers.filter((k) => {
    const [r, c] = k.split(',').map(Number);
    return r !== undefined && c !== undefined && r < safeRows - 1 && c < safeCols;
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
  if (row < 0 || row >= state.doc.setup.rows || col < 0 || col >= state.doc.setup.cols - 1) {
    return state;
  }
  const key = cellKey(row, col);
  const exists = state.doc.setup.vBarriers.includes(key);
  const vBarriers = exists
    ? state.doc.setup.vBarriers.filter((k) => k !== key)
    : [...state.doc.setup.vBarriers, key].sort();
  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, vBarriers },
  });
}

export function toggleHBarrier(state: StoreState, row: number, col: number): StoreState {
  if (row < 0 || row >= state.doc.setup.rows - 1 || col < 0 || col >= state.doc.setup.cols) {
    return state;
  }
  const key = cellKey(row, col);
  const exists = state.doc.setup.hBarriers.includes(key);
  const hBarriers = exists
    ? state.doc.setup.hBarriers.filter((k) => k !== key)
    : [...state.doc.setup.hBarriers, key].sort();
  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, hBarriers },
  });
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

  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, fixedLetters: nextFixed },
  });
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

  return commitDoc(state, {
    ...state.doc,
    setup: { ...state.doc.setup, words },
    links,
    placements,
  });
}

export function loadPresetSetup(state: StoreState, setup: PuzzleSetup): StoreState {
  return commitDoc(state, createDocumentFromSetup(setup), {
    selectedCell: null,
    activeBubbleId: null,
    pendingAlignDialog: null,
    linkSourceWordId: null,
    notice: `Preset geladen: ${setup.name}`,
  });
}

export function createBubble(
  state: StoreState,
  orientation: Orientation,
  initialSlots: readonly number[] = [],
): StoreState {
  const id = nextId(`bubble-${orientation}`);
  const bubble: CombinatoricsBubble = {
    id,
    orientation,
    slots: initialSlots.filter((n) => n > 0),
  };
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles: [...state.doc.bubbles, bubble],
    },
    { activeBubbleId: id },
  );
}

export function appendBubbleSlot(
  state: StoreState,
  bubbleId: string,
  length: number,
): StoreState {
  if (length <= 0) return state;
  const bubbles = state.doc.bubbles.map((b) =>
    b.id === bubbleId ? { ...b, slots: [...b.slots, length] } : b,
  );
  return commitDoc(state, { ...state.doc, bubbles }, { activeBubbleId: bubbleId });
}

export function insertBubbleSlot(
  state: StoreState,
  bubbleId: string,
  length: number,
  index: number,
): StoreState {
  if (length <= 0) return state;
  const bubbles = state.doc.bubbles.map((b) => {
    if (b.id !== bubbleId) return b;
    const clamped = Math.max(0, Math.min(b.slots.length, index));
    const slots = [...b.slots];
    slots.splice(clamped, 0, length);
    return { ...b, slots };
  });
  return commitDoc(state, { ...state.doc, bubbles }, { activeBubbleId: bubbleId });
}

export function reorderBubbleSlot(
  state: StoreState,
  bubbleId: string,
  fromIndex: number,
  toIndex: number,
): StoreState {
  if (fromIndex === toIndex) return state;
  const bubbles = state.doc.bubbles.map((b) => {
    if (b.id !== bubbleId) return b;
    if (fromIndex < 0 || fromIndex >= b.slots.length) return b;
    const clampedTo = Math.max(0, Math.min(b.slots.length - 1, toIndex));
    const slots = [...b.slots];
    const [item] = slots.splice(fromIndex, 1);
    if (item === undefined) return b;
    slots.splice(clampedTo, 0, item);
    return { ...b, slots };
  });
  return commitDoc(state, { ...state.doc, bubbles });
}

export function rotateBubbleSlots(
  state: StoreState,
  bubbleId: string,
  direction: 1 | -1 = 1,
): StoreState {
  const bubbles = state.doc.bubbles.map((b) => {
    if (b.id !== bubbleId || b.slots.length <= 1) return b;
    if (direction === 1) {
      const last = b.slots[b.slots.length - 1]!;
      return { ...b, slots: [last, ...b.slots.slice(0, -1)] };
    }
    const first = b.slots[0]!;
    return { ...b, slots: [...b.slots.slice(1), first] };
  });
  return commitDoc(state, { ...state.doc, bubbles });
}

export function duplicateBubble(state: StoreState, bubbleId: string): StoreState {
  const src = state.doc.bubbles.find((b) => b.id === bubbleId);
  if (!src) return state;
  const id = nextId(`bubble-${src.orientation}`);
  const copy: CombinatoricsBubble = {
    id,
    orientation: src.orientation,
    slots: [...src.slots],
  };
  return commitDoc(
    state,
    { ...state.doc, bubbles: [...state.doc.bubbles, copy] },
    { activeBubbleId: id },
  );
}

export function removeBubbleSlot(
  state: StoreState,
  bubbleId: string,
  slotIndex: number,
): StoreState {
  const bubbles = state.doc.bubbles.map((b) => {
    if (b.id !== bubbleId) return b;
    return { ...b, slots: b.slots.filter((_, i) => i !== slotIndex) };
  });
  return commitDoc(state, { ...state.doc, bubbles });
}

export function deleteBubble(state: StoreState, bubbleId: string): StoreState {
  const bubbles = state.doc.bubbles.filter((b) => b.id !== bubbleId);
  const nextH: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.H)) {
    if (v !== bubbleId) nextH[Number(k)] = v;
  }
  const nextV: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.V)) {
    if (v !== bubbleId) nextV[Number(k)] = v;
  }
  const activeBubbleId = state.activeBubbleId === bubbleId ? null : state.activeBubbleId;
  return commitDoc(
    state,
    {
      ...state.doc,
      bubbles,
      lineBubbles: { H: nextH, V: nextV },
    },
    { activeBubbleId },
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

  const bubbles = state.doc.bubbles
    .filter((b) => b.id !== sourceBubbleId)
    .map((b) =>
      b.id === targetBubbleId ? { ...b, slots: [...b.slots, ...src.slots] } : b,
    );

  const nextH: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.H)) {
    nextH[Number(k)] = v === sourceBubbleId ? targetBubbleId : v;
  }
  const nextV: Record<number, string> = {};
  for (const [k, v] of Object.entries(state.doc.lineBubbles.V)) {
    nextV[Number(k)] = v === sourceBubbleId ? targetBubbleId : v;
  }

  return commitDoc(
    state,
    { ...state.doc, bubbles, lineBubbles: { H: nextH, V: nextV } },
    { activeBubbleId: targetBubbleId },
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
  const link: WordLink = { id, hWordId, vWordId, hIndex, vIndex };
  return commitDoc(
    state,
    { ...state.doc, links: [...state.doc.links, link] },
    { pendingAlignDialog: null, linkSourceWordId: null },
  );
}

export function removeWordLink(state: StoreState, linkId: string): StoreState {
  return commitDoc(state, {
    ...state.doc,
    links: state.doc.links.filter((l) => l.id !== linkId),
  });
}

export function assignLineBubble(
  state: StoreState,
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
): StoreState {
  const nextLineBubbles =
    orientation === 'H'
      ? { H: { ...state.doc.lineBubbles.H, [lineIndex]: bubbleId }, V: state.doc.lineBubbles.V }
      : { H: state.doc.lineBubbles.H, V: { ...state.doc.lineBubbles.V, [lineIndex]: bubbleId } };
  return commitDoc(state, { ...state.doc, lineBubbles: nextLineBubbles });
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
  return commitDoc(state, { ...state.doc, lineBubbles });
}

export function placeWordWithCluster(
  state: StoreState,
  wordId: string,
  row: number,
  col: number,
): StoreState {
  const clusters = buildAnchorClusters(state.doc.setup.words, state.doc.links);
  const cluster = getClusterForWord(wordId, clusters);
  const projected = projectClusterPlacement(wordId, row, col, cluster);
  const projectedMap = new Map<string, PlacedWord>();
  for (const p of projected) projectedMap.set(p.wordId, p);

  const retained = state.doc.placements.filter((p) => !projectedMap.has(p.wordId));
  const placements = [...retained, ...projected];
  return commitDoc(state, { ...state.doc, placements });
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
  if (!includeCluster) {
    return commitDoc(state, {
      ...state.doc,
      placements: state.doc.placements.filter((p) => p.wordId !== wordId),
    });
  }
  const clusters = buildAnchorClusters(state.doc.setup.words, state.doc.links);
  const cluster = getClusterForWord(wordId, clusters);
  const removeSet = new Set(cluster ? cluster.members.map((m) => m.wordId) : [wordId]);
  return commitDoc(state, {
    ...state.doc,
    placements: state.doc.placements.filter((p) => !removeSet.has(p.wordId)),
  });
}

export function clearAllPlacements(state: StoreState): StoreState {
  if (state.doc.placements.length === 0) return state;
  return commitDoc(state, { ...state.doc, placements: [] });
}

export function undo(state: StoreState): StoreState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1]!;
  return {
    ...state,
    doc: previous,
    past: state.past.slice(0, -1),
    future: [state.doc, ...state.future.slice(0, MAX_HISTORY - 1)],
  };
}

export function redo(state: StoreState): StoreState {
  if (state.future.length === 0) return state;
  const next = state.future[0]!;
  return {
    ...state,
    doc: next,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), state.doc],
    future: state.future.slice(1),
  };
}

export function serializeDocument(doc: PuzzleDocument): string {
  return JSON.stringify(doc, null, 2);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    return raw as unknown as PuzzleDocument;
  } catch {
    return null;
  }
}

export const STORAGE_KEY = 'schweizer-raetsel:v1';

export function loadPersistedDocument(): PuzzleDocument | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return deserializeDocument(raw);
  } catch {
    return null;
  }
}

export function persistDocument(doc: PuzzleDocument): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, serializeDocument(doc));
  } catch {
    // Speicherlimit oder privater Modus ignorieren
  }
}
