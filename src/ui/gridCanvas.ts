import { evaluateBubbleOnLine, evaluateGridState, getBubbleSlots } from '../model/conflicts.ts';
import {
  cellKey,
  lineKey,
  type CellKey,
  type ClaimCertainty,
  type Orientation,
  type PlacementCandidate,
  type PuzzleDocument,
  type SetupToolMode,
} from '../model/types.ts';
import { esc } from './esc.ts';

export type GridRenderOptions = {
  readonly mode: 'setup' | 'placement';
  readonly setupToolMode?: SetupToolMode;
  readonly selectedCell: readonly [number, number] | null;
  readonly ghostCandidate?: PlacementCandidate | null;
  readonly highlightLine?: { readonly orientation: Orientation; readonly index: number; readonly conflict: boolean } | null;
  readonly onCellClick?: (row: number, col: number) => void;
  readonly onToggleVBarrier?: (row: number, col: number) => void;
  readonly onToggleHBarrier?: (row: number, col: number) => void;
  readonly onLineHeaderClick?: (orientation: Orientation, index: number) => void;
  readonly onClearLineBubble?: (orientation: Orientation, index: number) => void;
  readonly onRotateLineBubble?: (bubbleId: string) => void;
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
  const hBubbleByRow = new Map<number, { readonly id: string; readonly label: string; readonly conflict: boolean; readonly certainty: ClaimCertainty }>();
  const vBubbleByCol = new Map<number, { readonly id: string; readonly label: string; readonly conflict: boolean; readonly certainty: ClaimCertainty }>();

  if (options.mode === 'placement') {
    for (const [rStr, bId] of Object.entries(doc.lineBubbles.H)) {
      const r = Number(rStr);
      const b = doc.bubbles.find((x) => x.id === bId);
      if (!b) continue;
      const conflict = evaluateBubbleOnLine(doc, b, 'H', r).length > 0;
      const certainty: ClaimCertainty = doc.lineBubbleCertainty?.H[r] ?? 'assumption';
      hBubbleByRow.set(r, { id: b.id, label: b.slots.join('+'), conflict, certainty });
      const slots = getBubbleSlots(b);
      for (let i = 0; i < slots.length - 1; i += 1) {
        const end = slots[i]!.end;
        if (end < cols - 1) bubbleVDividers.add(cellKey(r, end));
      }
    }
    for (const [cStr, bId] of Object.entries(doc.lineBubbles.V)) {
      const c = Number(cStr);
      const b = doc.bubbles.find((x) => x.id === bId);
      if (!b) continue;
      const conflict = evaluateBubbleOnLine(doc, b, 'V', c).length > 0;
      const certainty: ClaimCertainty = doc.lineBubbleCertainty?.V[c] ?? 'assumption';
      vBubbleByCol.set(c, { id: b.id, label: b.slots.join('+'), conflict, certainty });
      const slots = getBubbleSlots(b);
      for (let i = 0; i < slots.length - 1; i += 1) {
        const end = slots[i]!.end;
        if (end < rows - 1) bubbleHDividers.add(cellKey(end, c));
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

  const activeSlotCells = new Set<CellKey>();
  if (options.mode === 'placement' && options.selectedCell) {
    const [sr, sc] = options.selectedCell;
    const hId = doc.lineBubbles.H[sr];
    if (hId) {
      const b = doc.bubbles.find((x) => x.id === hId);
      const slot = b ? getBubbleSlots(b).find((s) => sc >= s.start && sc <= s.end) : null;
      if (slot) {
        for (let c = slot.start; c <= slot.end && c < cols; c += 1) {
          activeSlotCells.add(cellKey(sr, c));
        }
      }
    }
    const vId = doc.lineBubbles.V[sc];
    if (vId) {
      const b = doc.bubbles.find((x) => x.id === vId);
      const slot = b ? getBubbleSlots(b).find((s) => sr >= s.start && sr <= s.end) : null;
      if (slot) {
        for (let r = slot.start; r <= slot.end && r < rows; r += 1) {
          activeSlotCells.add(cellKey(r, sc));
        }
      }
    }
  }

  const headColWidth = options.mode === 'placement' ? '68px' : '30px';
  const colTemplate = `${headColWidth} repeat(${cols}, minmax(26px, 1fr))`;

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
           <button type="button" class="chip-mini-btn" data-rotate-bubble="${esc(bInfo.id)}" title="Slots rotieren">↻</button>
           <button type="button" class="chip-mini-btn" data-clear-line="V:${c}" title="Bubble entfernen">×</button>
         </span>`
      : '';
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
               <button type="button" class="chip-mini-btn" data-rotate-bubble="${esc(bInfo.id)}" title="Slots rotieren">↻</button>
               <button type="button" class="chip-mini-btn" data-clear-line="H:${r}" title="Bubble entfernen">×</button>
             </span>`
          : ''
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

      if (vBarrierSet.has(k)) classes.push('barrier-r');
      else if (wordEndV.has(k)) classes.push('word-end-r');
      else if (bubbleVDividers.has(k)) classes.push('slot-div-r');

      if (hBarrierSet.has(k)) classes.push('barrier-b');
      else if (wordEndH.has(k)) classes.push('word-end-b');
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

      const vEdgeHtml =
        showBarrierHitboxes && c < cols - 1
          ? `<button type="button" class="edge-hitbox edge-v ${vBarrierSet.has(k) ? 'is-on' : ''}" data-vbarrier="${r},${c}" title="Grenze zwischen S${c + 1} und S${c + 2} umschalten" aria-label="Vertikale Grenze Z${r + 1} nach S${c + 1}"></button>`
          : '';
      const hEdgeHtml =
        showBarrierHitboxes && r < rows - 1
          ? `<button type="button" class="edge-hitbox edge-h ${hBarrierSet.has(k) ? 'is-on' : ''}" data-hbarrier="${r},${c}" title="Grenze zwischen Z${r + 1} und Z${r + 2} umschalten" aria-label="Horizontale Grenze nach Z${r + 1} S${c + 1}"></button>`
          : '';

      const conflictDot = hasConflict ? `<span class="cell-conflict-dot" title="Konflikt">!</span>` : '';
      const btDot = !hasConflict && cert === 'backtracking' ? `<span class="cell-bt-dot" title="Backtracking">⚑</span>` : '';

      return `<div class="${classes.join(' ')}" data-cell="${r},${c}" data-cell-drop="${r},${c}" data-line-drop-row="${r}" data-line-drop-col="${c}" ${wordAttr}>
        <span class="cell-letter">${esc(displayLetter)}</span>
        ${conflictDot}${btDot}
        ${vEdgeHtml}
        ${hEdgeHtml}
      </div>`;
    }).join('');

    return rowHead + cellsHtml;
  }).join('');

  container.innerHTML = `<div class="puzzle-grid-scroll">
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

  container.querySelectorAll<HTMLButtonElement>('[data-rotate-bubble]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const bId = btn.dataset['rotateBubble'];
      if (bId) options.onRotateLineBubble?.(bId);
    });
  });
}
