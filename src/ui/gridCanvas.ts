import { uniquePermutations } from '../model/combinatorics.ts';
import {
  computeGridPencilMarks,
  evaluateBubbleOnLine,
  evaluateGridState,
  getActiveSlotCells,
  getLineBubbleSlots,
  getSlotsRanges,
} from '../model/conflicts.ts';
import { summarizeLineWorldlines } from '../model/exclusions.ts';
import {
  cellKey,
  lineKey,
  type CellKey,
  type CellPencilMark,
  type ClaimCertainty,
  type Orientation,
  type OrientationFacet,
  type PlacementCandidate,
  type PuzzleDocument,
  type SetupToolMode,
} from '../model/types.ts';
import { esc } from './esc.ts';

export type GridRenderOptions = {
  readonly mode: 'setup' | 'placement';
  readonly setupToolMode?: SetupToolMode;
  readonly orientationFacet?: OrientationFacet;
  readonly selectedCell: readonly [number, number] | null;
  readonly ghostCandidate?: PlacementCandidate | null;
  readonly highlightLine?: { readonly orientation: Orientation; readonly index: number; readonly conflict: boolean } | null;
  readonly onCellClick?: (row: number, col: number) => void;
  readonly onToggleVBarrier?: (row: number, col: number) => void;
  readonly onToggleHBarrier?: (row: number, col: number) => void;
  readonly onLineHeaderClick?: (orientation: Orientation, index: number) => void;
  readonly onClearLineBubble?: (orientation: Orientation, index: number) => void;
  readonly onCycleLineBubbleOrder?: (orientation: Orientation, index: number) => void;
  readonly onTogglePinnedSlot?: (
    orientation: Orientation,
    lineIndex: number,
    start: number,
    length: number,
  ) => void;
  readonly onStartWordDrag?: (
    cellEl: HTMLElement,
    wordId: string,
    orientation: Orientation,
    text: string,
    grabOffset: number,
  ) => void;
};

export function renderGridCanvas(
  container: HTMLElement,
  doc: PuzzleDocument,
  options: GridRenderOptions,
): void {
  const { rows, cols } = doc.setup;
  const vBarrierSet = new Set(doc.setup.vBarriers);
  const hBarrierSet = new Set(doc.setup.hBarriers);
  const evalState = evaluateGridState(doc);
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));

  const bubbleVDividers = new Set<CellKey>();
  const bubbleHDividers = new Set<CellKey>();
  const pinVDividers = new Set<CellKey>();
  const pinHDividers = new Set<CellKey>();
  const hBubbleByRow = new Map<
    number,
    {
      readonly id: string;
      readonly label: string;
      readonly conflict: boolean;
      readonly certainty: ClaimCertainty;
      readonly canCycle: boolean;
    }
  >();
  const vBubbleByCol = new Map<
    number,
    {
      readonly id: string;
      readonly label: string;
      readonly conflict: boolean;
      readonly certainty: ClaimCertainty;
      readonly canCycle: boolean;
    }
  >();
  const hBubbleCount = doc.bubbles.filter((b) => b.orientation === 'H').length;
  const vBubbleCount = doc.bubbles.filter((b) => b.orientation === 'V').length;

  if (options.mode === 'placement') {
    for (const [rStr, bId] of Object.entries(doc.lineBubbles.H)) {
      const r = Number(rStr);
      const b = doc.bubbles.find((x) => x.id === bId);
      if (!b) continue;
      const lineSlots = getLineBubbleSlots(doc, 'H', r) ?? b.slots;
      const conflict = evaluateBubbleOnLine(doc, b, 'H', r, lineSlots).length > 0;
      const certainty: ClaimCertainty = doc.lineBubbleCertainty?.H[r] ?? 'assumption';
      const canCycle = uniquePermutations(b.slots).length > 1;
      hBubbleByRow.set(r, { id: b.id, label: lineSlots.join('+'), conflict, certainty, canCycle });
      const slots = getSlotsRanges(lineSlots);
      for (let i = 0; i < slots.length - 1; i += 1) {
        const end = slots[i]!.end;
        if (end < cols - 1) bubbleVDividers.add(cellKey(r, end));
      }
    }
    for (const [cStr, bId] of Object.entries(doc.lineBubbles.V)) {
      const c = Number(cStr);
      const b = doc.bubbles.find((x) => x.id === bId);
      if (!b) continue;
      const lineSlots = getLineBubbleSlots(doc, 'V', c) ?? b.slots;
      const conflict = evaluateBubbleOnLine(doc, b, 'V', c, lineSlots).length > 0;
      const certainty: ClaimCertainty = doc.lineBubbleCertainty?.V[c] ?? 'assumption';
      const canCycle = uniquePermutations(b.slots).length > 1;
      vBubbleByCol.set(c, { id: b.id, label: lineSlots.join('+'), conflict, certainty, canCycle });
      const slots = getSlotsRanges(lineSlots);
      for (let i = 0; i < slots.length - 1; i += 1) {
        const end = slots[i]!.end;
        if (end < rows - 1) bubbleHDividers.add(cellKey(end, c));
      }
    }
    for (const pin of doc.pinnedSlots ?? []) {
      const end = pin.start + pin.length - 1;
      if (pin.orientation === 'H') {
        if (pin.start > 0 && pin.start - 1 < cols - 1) {
          pinVDividers.add(cellKey(pin.lineIndex, pin.start - 1));
        }
        if (end < cols - 1) {
          pinVDividers.add(cellKey(pin.lineIndex, end));
        }
      } else {
        if (pin.start > 0 && pin.start - 1 < rows - 1) {
          pinHDividers.add(cellKey(pin.start - 1, pin.lineIndex));
        }
        if (end < rows - 1) {
          pinHDividers.add(cellKey(end, pin.lineIndex));
        }
      }
    }
  }

  const wordEndV = new Set<CellKey>();
  const wordEndH = new Set<CellKey>();
  const primaryWordAtCell = new Map<
    CellKey,
    {
      readonly wordId: string;
      readonly orientation: Orientation;
      readonly text: string;
      readonly grabOffset: number;
    }
  >();
  const cellCertainty = new Map<CellKey, ClaimCertainty>();

  if (options.mode === 'placement') {
    const rankCert = (c: ClaimCertainty): number =>
      c === 'fact' ? 2 : c === 'backtracking' ? 1 : 0;

    for (const p of doc.placements) {
      const w = wordMap.get(p.wordId);
      if (!w) continue;
      const cert: ClaimCertainty = p.certainty ?? 'assumption';

      if (w.orientation === 'H') {
        const endCol = p.col + w.length - 1;
        if (endCol >= 0 && endCol < cols - 1 && p.row >= 0 && p.row < rows) {
          wordEndV.add(cellKey(p.row, endCol));
        }
        if (p.col > 0 && p.col <= cols && p.row >= 0 && p.row < rows) {
          wordEndV.add(cellKey(p.row, p.col - 1));
        }
        for (let i = 0; i < w.length; i += 1) {
          const k = cellKey(p.row, p.col + i);
          if (!primaryWordAtCell.has(k)) {
            primaryWordAtCell.set(k, {
              wordId: w.id,
              orientation: 'H',
              text: w.text,
              grabOffset: i,
            });
          }
          const prevCert = cellCertainty.get(k);
          if (!prevCert || rankCert(cert) > rankCert(prevCert)) cellCertainty.set(k, cert);
        }
      } else {
        const endRow = p.row + w.length - 1;
        if (endRow >= 0 && endRow < rows - 1 && p.col >= 0 && p.col < cols) {
          wordEndH.add(cellKey(endRow, p.col));
        }
        if (p.row > 0 && p.row <= rows && p.col >= 0 && p.col < cols) {
          wordEndH.add(cellKey(p.row - 1, p.col));
        }
        for (let i = 0; i < w.length; i += 1) {
          const k = cellKey(p.row + i, p.col);
          if (!primaryWordAtCell.has(k)) {
            primaryWordAtCell.set(k, {
              wordId: w.id,
              orientation: 'V',
              text: w.text,
              grabOffset: i,
            });
          }
          const prevCert = cellCertainty.get(k);
          if (!prevCert || rankCert(cert) > rankCert(prevCert)) cellCertainty.set(k, cert);
        }
      }
    }
  }

  const ghostMap = new Map<CellKey, { readonly letter: string; readonly severity: 'none' | 'soft' | 'hard' }>();
  if (options.ghostCandidate) {
    const conflictCells = new Map<CellKey, 'soft' | 'hard'>();
    for (const c of options.ghostCandidate.conflicts) {
      const sev = c.severity ?? 'hard';
      for (const k of c.cells) {
        if (conflictCells.get(k) !== 'hard') conflictCells.set(k, sev);
      }
    }
    const wholeSev = options.ghostCandidate.severity;
    for (const cp of options.ghostCandidate.clusterPlacements) {
      const w = wordMap.get(cp.wordId);
      if (!w) continue;
      for (let i = 0; i < w.text.length; i += 1) {
        const r = w.orientation === 'H' ? cp.row : cp.row + i;
        const c = w.orientation === 'H' ? cp.col + i : cp.col;
        if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
        const k = cellKey(r, c);
        const cellSev = conflictCells.get(k) ?? wholeSev;
        ghostMap.set(k, { letter: w.text[i] ?? '', severity: cellSev });
      }
    }
  }

  const activeSlotCells: ReadonlySet<CellKey> =
    options.mode === 'placement'
      ? getActiveSlotCells(doc, options.selectedCell, options.orientationFacet ?? 'both')
      : new Set<CellKey>();

  const pencilMarks: ReadonlyMap<CellKey, CellPencilMark> =
    options.mode === 'placement'
      ? computeGridPencilMarks(doc, options.orientationFacet ?? 'both', options.selectedCell)
      : new Map<CellKey, CellPencilMark>();

  const renderWorldlineBadge = (orient: Orientation, idx: number, totalCount: number): string => {
    if (options.mode !== 'placement' || totalCount === 0) return '';
    const summary = summarizeLineWorldlines(doc, orient, idx);
    const axis = orient === 'H' ? 'S' : 'Z';
    const commonTip = summary.commonUnpinnedSlots
      .map((s) => `${s.length}er (${axis}${s.start + 1}–${axis}${s.end + 1})`)
      .join(', ');
    if (summary.openPermutationCount === 0) {
      return `<span class="line-worldline-badge is-dead" title="Widerspruch: 0 offene Permutationen">0!</span>`;
    }
    if (summary.openPermutationCount === 1) {
      return `<span class="line-worldline-badge is-derivable" title="Ableitbar: genau 1 Permutation übrig">1!</span>`;
    }
    if (summary.commonUnpinnedSlots.length > 0) {
      return `<span class="line-worldline-badge is-derivable" title="${summary.openPermutationCount} Permutationen offen · ableitbar: ${esc(commonTip)}">${summary.openPermutationCount}p</span>`;
    }
    if (summary.openPermutationCount < summary.totalPermutationCount) {
      return `<span class="line-worldline-badge is-narrowed" title="${summary.openPermutationCount} von ${summary.totalPermutationCount} Permutationen offen">${summary.openPermutationCount}p</span>`;
    }
    return '';
  };

  const renderPinChips = (orient: Orientation, idx: number): string => {
    if (options.mode !== 'placement') return '';
    const pins = (doc.pinnedSlots ?? [])
      .filter((p) => p.orientation === orient && p.lineIndex === idx)
      .sort((a, b) => a.start - b.start);
    if (pins.length === 0) return '';
    const axis = orient === 'H' ? 'S' : 'Z';
    return pins
      .map(
        (pin) =>
          `<button type="button" class="header-pin-chip ${orient === 'H' ? 'is-h' : 'is-v'}" data-unpin-slot="${orient}:${idx}:${pin.start}:${pin.length}" title="Gepinnter ${pin.length}er-Slot (${axis}${pin.start + 1}–${axis}${pin.start + pin.length}) lösen">📌${pin.length}×</button>`,
      )
      .join('');
  };

  const headColWidth = options.mode === 'placement' ? '68px' : '30px';
  const minCellWidth = options.mode === 'placement' ? '32px' : '26px';
  const colTemplate = `${headColWidth} repeat(${cols}, minmax(${minCellWidth}, 1fr))`;

  const colHeadersHtml = Array.from({ length: cols }, (_, c) => {
    const bInfo = vBubbleByCol.get(c);
    const hl =
      options.highlightLine?.orientation === 'V' && options.highlightLine.index === c
        ? options.highlightLine.conflict
          ? 'is-drop-conflict'
          : 'is-drop-ok'
        : '';
    const conflictCls = bInfo?.conflict || evalState.conflictLineKeys.has(lineKey('V', c)) ? 'is-conflict' : '';
    const certCls = bInfo ? `is-cert-${bInfo.certainty}` : '';
    const bubbleHtml = bInfo
      ? `<span class="header-bubble-chip is-v ${conflictCls} ${certCls}" title="Spalte ${c + 1}: ${esc(bInfo.label)} (${bInfo.certainty})">
           <span>${esc(bInfo.label)}</span>
           ${bInfo.canCycle ? `<button type="button" class="chip-mini-btn" data-cycle-line="V:${c}" title="Anordnung nur für Spalte ${c + 1} wechseln">↻</button>` : ''}
           <button type="button" class="chip-mini-btn" data-clear-line="V:${c}" title="Bubble entfernen">×</button>
         </span>`
      : `${renderWorldlineBadge('V', c, vBubbleCount)}${renderPinChips('V', c)}`;
    return `<div class="grid-col-head ${hl} ${conflictCls}" data-line-drop="V:${c}" data-line-head="V:${c}">
      <span class="head-idx">S${c + 1}</span>
      ${bubbleHtml}
    </div>`;
  }).join('');

  const showBarrierHitboxes =
    options.mode === 'setup' && (options.setupToolMode ?? 'auto') !== 'letter';

  const rowsHtml = Array.from({ length: rows }, (_, r) => {
    const bInfo = hBubbleByRow.get(r);
    const hl =
      options.highlightLine?.orientation === 'H' && options.highlightLine.index === r
        ? options.highlightLine.conflict
          ? 'is-drop-conflict'
          : 'is-drop-ok'
        : '';
    const conflictCls = bInfo?.conflict || evalState.conflictLineKeys.has(lineKey('H', r)) ? 'is-conflict' : '';
    const certCls = bInfo ? `is-cert-${bInfo.certainty}` : '';
    const rowHead = `<div class="grid-row-head ${hl} ${conflictCls}" data-line-drop="H:${r}" data-line-head="H:${r}">
      <span class="head-idx">Z${r + 1}</span>
      ${
        bInfo
          ? `<span class="header-bubble-chip is-h ${conflictCls} ${certCls}" title="Zeile ${r + 1}: ${esc(bInfo.label)} (${bInfo.certainty})">
               <span>${esc(bInfo.label)}</span>
               ${bInfo.canCycle ? `<button type="button" class="chip-mini-btn" data-cycle-line="H:${r}" title="Anordnung nur für Zeile ${r + 1} wechseln">↻</button>` : ''}
               <button type="button" class="chip-mini-btn" data-clear-line="H:${r}" title="Bubble entfernen">×</button>
             </span>`
          : `${renderWorldlineBadge('H', r, hBubbleCount)}${renderPinChips('H', r)}`
      }
    </div>`;

    const cellsHtml = Array.from({ length: cols }, (_, c) => {
      const k = cellKey(r, c);
      const isSelected = options.selectedCell?.[0] === r && options.selectedCell?.[1] === c;
      const fixed = doc.setup.fixedLetters[k];
      const placedEntries = options.mode === 'placement' ? (evalState.letters[k] ?? []) : [];
      const hasConflict = options.mode === 'placement' && evalState.conflictCells.has(k);
      const ghost = ghostMap.get(k);
      const isInSlot = activeSlotCells.has(k);
      const hasH = placedEntries.some((e) => e.orientation === 'H');
      const hasV = placedEntries.some((e) => e.orientation === 'V');
      const cert = cellCertainty.get(k);

      const classes = ['grid-cell'];
      if (isSelected) classes.push('is-selected');
      if (fixed) classes.push('is-fixed');
      if (hasConflict) classes.push('is-conflict');
      if (isInSlot) classes.push('is-slot-active');
      if (hasH && hasV) classes.push('is-covered-both');
      else if (hasH) classes.push('is-covered-h');
      else if (hasV) classes.push('is-covered-v');
      if (cert === 'fact') classes.push('is-cell-fact');
      else if (cert === 'backtracking') classes.push('is-cell-backtrack');

      if (ghost) {
        if (ghost.severity === 'hard') classes.push('is-ghost-hard');
        else if (ghost.severity === 'soft') classes.push('is-ghost-conflict');
        else classes.push('is-ghost-ok');
      }

      if (hBarrierSet.has(k)) classes.push('barrier-r');
      else if (wordEndV.has(k)) classes.push('word-end-r');
      else if (pinVDividers.has(k)) classes.push('pin-div-r');
      else if (bubbleVDividers.has(k)) classes.push('slot-div-r');

      if (vBarrierSet.has(k)) classes.push('barrier-b');
      else if (wordEndH.has(k)) classes.push('word-end-b');
      else if (pinHDividers.has(k)) classes.push('pin-div-b');
      else if (bubbleHDividers.has(k)) classes.push('slot-div-b');

      if (options.highlightLine) {
        const matchLine =
          (options.highlightLine.orientation === 'H' && options.highlightLine.index === r) ||
          (options.highlightLine.orientation === 'V' && options.highlightLine.index === c);
        if (matchLine) {
          classes.push(options.highlightLine.conflict ? 'is-line-hl-conflict' : 'is-line-hl-ok');
        }
      }

      const displayLetter = ghost ? ghost.letter : placedEntries[0]?.letter ?? fixed ?? '';
      const primary = primaryWordAtCell.get(k);
      const wordAttr = primary
        ? `data-placed-word="${esc(primary.wordId)}" data-placed-orient="${primary.orientation}" data-placed-text="${esc(primary.text)}" data-placed-offset="${primary.grabOffset}"`
        : '';

      const hEdgeHtml =
        showBarrierHitboxes && c < cols - 1
          ? `<button type="button" class="edge-hitbox edge-v ${hBarrierSet.has(k) ? 'is-on' : ''}" data-hbarrier="${r},${c}" title="Grenze im horizontalen Wortfluss nach Z${r + 1}·S${c + 1} umschalten" aria-label="Horizontale Grenze Z${r + 1} nach S${c + 1}"></button>`
          : '';
      const vEdgeHtml =
        showBarrierHitboxes && r < rows - 1
          ? `<button type="button" class="edge-hitbox edge-h ${vBarrierSet.has(k) ? 'is-on' : ''}" data-vbarrier="${r},${c}" title="Grenze im vertikalen Wortfluss nach Z${r + 1}·S${c + 1} umschalten" aria-label="Vertikale Grenze nach Z${r + 1} S${c + 1}"></button>`
          : '';

      const conflictDot = hasConflict ? `<span class="cell-conflict-dot" title="Konflikt">!</span>` : '';
      const btDot = !hasConflict && cert === 'backtracking' ? `<span class="cell-bt-dot" title="Backtracking">⚑</span>` : '';
      const pMark = !displayLetter ? pencilMarks.get(k) : undefined;
      const pencilHtml = pMark
        ? `<div class="cell-pencil-lanes ${pMark.orientation === 'H' ? 'is-h' : 'is-v'} ${pMark.wordCount === 1 ? 'is-pencil-single' : ''}" data-count="${pMark.wordCount}" title="${esc(pMark.tooltip)}">
             ${pMark.letters
               .slice(0, pMark.wordCount)
               .map(
                 (ch, idx) =>
                   `<span class="pencil-lane is-lane-${idx}">${esc(ch ?? '')}</span>`,
               )
               .join('')}
           </div>`
        : '';

      return `<div class="${classes.join(' ')}" data-cell="${r},${c}" data-cell-drop="${r},${c}" data-line-drop-row="${r}" data-line-drop-col="${c}" ${wordAttr}>
        ${displayLetter ? `<span class="cell-letter">${esc(displayLetter)}</span>` : pencilHtml}
        ${conflictDot}${btDot}
        ${vEdgeHtml}
        ${hEdgeHtml}
      </div>`;
    }).join('');

    return rowHead + cellsHtml;
  }).join('');

  container.innerHTML = `<div class="puzzle-grid-scroll" data-scroll-key="grid-scroll">
    <div class="puzzle-grid ${options.mode === 'setup' ? 'is-setup-mode' : 'is-placement-mode'}" style="grid-template-columns: ${colTemplate};">
      <div class="grid-corner">${rows}×${cols}</div>
      ${colHeadersHtml}
      ${rowsHtml}
    </div>
  </div>`;

  container.querySelectorAll<HTMLElement>('[data-cell]').forEach((cellEl) => {
    const raw = cellEl.dataset['cell'] ?? '0,0';
    const [r, c] = raw.split(',').map(Number);
    cellEl.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('.edge-hitbox')) return;
      if (r !== undefined && c !== undefined) options.onCellClick?.(r, c);
    });

    if (options.mode === 'placement' && options.onStartWordDrag) {
      const wId = cellEl.dataset['placedWord'];
      const wOrient = cellEl.dataset['placedOrient'] as Orientation | undefined;
      const wText = cellEl.dataset['placedText'];
      const grabOffset = Number(cellEl.dataset['placedOffset'] ?? '0');
      if (wId && wOrient && wText) {
        options.onStartWordDrag(cellEl, wId, wOrient, wText, grabOffset);
      }
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-vbarrier]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [r, c] = (btn.dataset['vbarrier'] ?? '0,0').split(',').map(Number);
      if (r !== undefined && c !== undefined) options.onToggleVBarrier?.(r, c);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-hbarrier]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [r, c] = (btn.dataset['hbarrier'] ?? '0,0').split(',').map(Number);
      if (r !== undefined && c !== undefined) options.onToggleHBarrier?.(r, c);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-line-head]').forEach((headEl) => {
    headEl.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      const [orient, idxStr] = (headEl.dataset['lineHead'] ?? 'H:0').split(':');
      options.onLineHeaderClick?.(orient as Orientation, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-clear-line]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [orient, idxStr] = (btn.dataset['clearLine'] ?? 'H:0').split(':');
      options.onClearLineBubble?.(orient as Orientation, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cycle-line]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [orient, idxStr] = (btn.dataset['cycleLine'] ?? 'H:0').split(':');
      options.onCycleLineBubbleOrder?.(orient as Orientation, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-unpin-slot]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [orient, idxStr, startStr, lenStr] = (btn.dataset['unpinSlot'] ?? 'H:0:0:0').split(':');
      options.onTogglePinnedSlot?.(
        orient as Orientation,
        Number(idxStr),
        Number(startStr),
        Number(lenStr),
      );
    });
  });
}
