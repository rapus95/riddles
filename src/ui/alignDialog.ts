import { buildAlignPiece, validateAlignmentDrop } from '../model/clusters.ts';
import type {
  AlignPiece,
  AlignPieceCell,
  PendingAlignDialog,
  PuzzleDocument,
} from '../model/types.ts';
import { esc } from './esc.ts';

export type AlignDialogCallbacks = {
  readonly onConfirmLink: (hWordId: string, vWordId: string, hIndex: number, vIndex: number) => void;
  readonly onCancel: () => void;
};

const CELL_PX = 38;
const CELL_GAP = 3;
const STEP_PX = CELL_PX + CELL_GAP;

function cellClass(cell: AlignPieceCell): string {
  const hasH = cell.hWordId !== undefined;
  const hasV = cell.vWordId !== undefined;
  if (hasH && hasV) return 'is-cross';
  if (hasH) return 'is-h';
  return 'is-v';
}

function renderPieceGrid(piece: AlignPiece, side: 'A' | 'B'): string {
  const cellMap = new Map<string, { readonly cell: AlignPieceCell; readonly idx: number }>();
  piece.cells.forEach((cell, idx) => {
    cellMap.set(`${cell.relRow},${cell.relCol}`, { cell, idx });
  });

  const cellsHtml: string[] = [];
  for (let r = 0; r < piece.rows; r += 1) {
    for (let c = 0; c < piece.cols; c += 1) {
      const entry = cellMap.get(`${r},${c}`);
      if (!entry) {
        cellsHtml.push(`<div class="align-cell is-empty"></div>`);
      } else {
        const { cell, idx } = entry;
        const dirs = `${cell.hWordId ? 'H' : ''}${cell.vWordId ? 'V' : ''}`;
        cellsHtml.push(
          `<button type="button" class="align-cell ${cellClass(cell)}" data-align-side="${side}" data-align-idx="${idx}" title="${esc(cell.letter)} (${dirs}) — ziehen oder tippen">${esc(cell.letter)}</button>`,
        );
      }
    }
  }

  return `<div class="align-piece-box" data-align-box="${side}">
    <div class="align-piece-label">${esc(piece.label)}</div>
    <div class="align-grid-stage" data-align-stage="${side}">
      <div class="align-grid" style="grid-template-columns: repeat(${piece.cols}, ${CELL_PX}px); grid-template-rows: repeat(${piece.rows}, ${CELL_PX}px); gap: ${CELL_GAP}px;">
        ${cellsHtml.join('')}
      </div>
      <div class="align-snap-overlay" data-snap-overlay="${side}"></div>
    </div>
  </div>`;
}

function buildGhostGrid(piece: AlignPiece, grabCell: AlignPieceCell): HTMLElement {
  const ghost = document.createElement('div');
  ghost.className = 'align-ghost-grid';
  ghost.style.width = `${piece.cols * CELL_PX + (piece.cols - 1) * CELL_GAP}px`;
  ghost.style.height = `${piece.rows * CELL_PX + (piece.rows - 1) * CELL_GAP}px`;
  ghost.style.gridTemplateColumns = `repeat(${piece.cols}, ${CELL_PX}px)`;
  ghost.style.gridTemplateRows = `repeat(${piece.rows}, ${CELL_PX}px)`;
  ghost.style.gap = `${CELL_GAP}px`;

  const cellMap = new Map<string, AlignPieceCell>();
  for (const c of piece.cells) cellMap.set(`${c.relRow},${c.relCol}`, c);

  for (let r = 0; r < piece.rows; r += 1) {
    for (let c = 0; c < piece.cols; c += 1) {
      const cell = cellMap.get(`${r},${c}`);
      const el = document.createElement('div');
      if (!cell) {
        el.className = 'align-cell is-empty';
      } else {
        const isGrab = cell.relRow === grabCell.relRow && cell.relCol === grabCell.relCol;
        el.className = `align-cell ${cellClass(cell)}${isGrab ? ' is-grabbed' : ''}`;
        el.textContent = cell.letter;
      }
      ghost.appendChild(el);
    }
  }
  return ghost;
}

export function renderAlignDialog(
  host: HTMLElement,
  doc: PuzzleDocument,
  pending: PendingAlignDialog,
  cb: AlignDialogCallbacks,
): void {
  const pieceA = buildAlignPiece(doc.setup.words, doc.links, pending.pieceAWordId);
  const pieceB = buildAlignPiece(doc.setup.words, doc.links, pending.pieceBWordId);

  const pieces: Record<'A' | 'B', AlignPiece> = { A: pieceA, B: pieceB };

  host.innerHTML = `<div class="align-modal-backdrop" id="align-backdrop">
    <div class="align-modal" role="dialog" aria-modal="true" aria-labelledby="align-dialog-title">
      <div class="align-modal-head">
        <div>
          <h2 id="align-dialog-title">Wortkreuz ausrichten</h2>
          <p class="muted small">Ziehe einen Buchstaben auf den passenden Buchstaben im anderen Gitter (oder 2× antippen). Loslassen rastet den Anker ein.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="align-cancel-btn" aria-label="Abbrechen">×</button>
      </div>
      <div class="align-stage">
        ${renderPieceGrid(pieceA, 'A')}
        <div class="align-times-badge">×</div>
        ${renderPieceGrid(pieceB, 'B')}
      </div>
      <div class="align-status-bar" id="align-status-bar">
        <span class="muted small">Grün markierte Zellen passen als Kreuzungspunkt (H × V).</span>
      </div>
    </div>
  </div>`;

  const statusBar = host.querySelector<HTMLElement>('#align-status-bar');
  const setStatus = (text: string, tone: 'neutral' | 'ok' | 'err'): void => {
    if (!statusBar) return;
    statusBar.className = `align-status-bar is-${tone}`;
    statusBar.textContent = text;
  };

  host.querySelector('#align-cancel-btn')?.addEventListener('click', cb.onCancel);
  host.querySelector('#align-backdrop')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) cb.onCancel();
  });

  const clearHighlights = (): void => {
    host.querySelectorAll('.is-align-match, .is-align-selected, .is-align-valid, .is-align-invalid').forEach((el) => {
      el.classList.remove('is-align-match', 'is-align-selected', 'is-align-valid', 'is-align-invalid');
    });
    host.querySelectorAll<HTMLElement>('[data-snap-overlay]').forEach((ov) => {
      ov.innerHTML = '';
    });
  };

  const highlightCompatible = (sourceSide: 'A' | 'B', sourceCell: AlignPieceCell): void => {
    const otherSide: 'A' | 'B' = sourceSide === 'A' ? 'B' : 'A';
    const otherPiece = pieces[otherSide];
    let matchCount = 0;
    otherPiece.cells.forEach((cell, idx) => {
      const res = validateAlignmentDrop(doc.setup.words, doc.links, sourceCell, cell);
      if (res.ok) {
        matchCount += 1;
        const btn = host.querySelector<HTMLElement>(`[data-align-side="${otherSide}"][data-align-idx="${idx}"]`);
        btn?.classList.add('is-align-match');
      }
    });
    if (matchCount === 0) {
      setStatus(`Kein kompatibler Kreuzungspunkt für „${sourceCell.letter}“`, 'err');
    } else {
      setStatus(`${matchCount} ${matchCount === 1 ? 'möglicher Anker' : 'mögliche Anker'} für „${sourceCell.letter}“`, 'neutral');
    }
  };

  const renderSnapOverlay = (
    targetSide: 'A' | 'B',
    targetCell: AlignPieceCell,
    dragPiece: AlignPiece,
    dragCell: AlignPieceCell,
    isValid: boolean,
  ): void => {
    const overlay = host.querySelector<HTMLElement>(`[data-snap-overlay="${targetSide}"]`);
    if (!overlay) return;
    const offsetRow = targetCell.relRow - dragCell.relRow;
    const offsetCol = targetCell.relCol - dragCell.relCol;

    const piecesHtml = dragPiece.cells
      .map((cell) => {
        const left = (offsetCol + cell.relCol) * STEP_PX;
        const top = (offsetRow + cell.relRow) * STEP_PX;
        return `<div class="align-snap-cell ${isValid ? 'is-valid' : 'is-invalid'}" style="left:${left}px;top:${top}px;width:${CELL_PX}px;height:${CELL_PX}px;">${esc(cell.letter)}</div>`;
      })
      .join('');
    overlay.innerHTML = piecesHtml;
  };

  // 2-Tap-Selection Fallback
  let selectedTap: { readonly side: 'A' | 'B'; readonly cell: AlignPieceCell } | null = null;
  let suppressClickUntil = 0;

  host.querySelectorAll<HTMLButtonElement>('[data-align-side][data-align-idx]').forEach((btn) => {
    const side = btn.dataset['alignSide'] as 'A' | 'B';
    const idx = Number(btn.dataset['alignIdx']);
    const piece = pieces[side];
    const cell = piece.cells[idx];
    if (!cell) return;

    btn.addEventListener('click', () => {
      if (Date.now() < suppressClickUntil) return;
      if (selectedTap && selectedTap.side !== side) {
        const res = validateAlignmentDrop(doc.setup.words, doc.links, selectedTap.cell, cell);
        if (res.ok) {
          cb.onConfirmLink(res.link.hWordId, res.link.vWordId, res.link.hIndex, res.link.vIndex);
          return;
        }
        setStatus(`Nicht möglich: ${res.reason}`, 'err');
        return;
      }

      clearHighlights();
      if (selectedTap && selectedTap.side === side && selectedTap.cell === cell) {
        selectedTap = null;
        setStatus('Grün markierte Zellen passen als Kreuzungspunkt (H × V).', 'neutral');
        return;
      }
      selectedTap = { side, cell };
      btn.classList.add('is-align-selected');
      highlightCompatible(side, cell);
    });

    btn.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      let dragging = false;
      let ghost: HTMLElement | null = null;
      let lastTargetBtn: HTMLElement | null = null;
      const otherSide: 'A' | 'B' = side === 'A' ? 'B' : 'A';

      const positionGhost = (clientX: number, clientY: number): void => {
        if (!ghost) return;
        const grabOffsetX = cell.relCol * STEP_PX + CELL_PX / 2;
        const grabOffsetY = cell.relRow * STEP_PX + CELL_PX / 2;
        ghost.style.left = `${clientX - grabOffsetX}px`;
        ghost.style.top = `${clientY - grabOffsetY}px`;
      };

      const findTargetCellBtn = (x: number, y: number): HTMLElement | null => {
        const els = document.elementsFromPoint(x, y);
        for (const el of els) {
          if (el instanceof HTMLElement && el.matches(`[data-align-side="${otherSide}"][data-align-idx]`)) {
            return el;
          }
        }
        return null;
      };

      const cleanup = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        ghost?.remove();
        ghost = null;
        if (dragging) clearHighlights();
      };

      const onMove = (moveEv: PointerEvent): void => {
        if (!dragging) {
          if (Math.hypot(moveEv.clientX - startX, moveEv.clientY - startY) < 4) return;
          dragging = true;
          selectedTap = null;
          clearHighlights();
          btn.classList.add('is-align-selected');
          highlightCompatible(side, cell);
          ghost = buildGhostGrid(piece, cell);
          document.body.appendChild(ghost);
        }

        positionGhost(moveEv.clientX, moveEv.clientY);

        const targetBtn = findTargetCellBtn(moveEv.clientX, moveEv.clientY);
        if (targetBtn !== lastTargetBtn) {
          if (lastTargetBtn) lastTargetBtn.classList.remove('is-align-valid', 'is-align-invalid');
          host.querySelectorAll<HTMLElement>('[data-snap-overlay]').forEach((ov) => {
            ov.innerHTML = '';
          });
          lastTargetBtn = targetBtn;

          if (targetBtn) {
            const tIdx = Number(targetBtn.dataset['alignIdx']);
            const targetCell = pieces[otherSide].cells[tIdx];
            if (targetCell) {
              const res = validateAlignmentDrop(doc.setup.words, doc.links, cell, targetCell);
              if (res.ok) {
                targetBtn.classList.add('is-align-valid');
                renderSnapOverlay(otherSide, targetCell, piece, cell, true);
                ghost?.style.setProperty('opacity', '0.28');
                setStatus(`✓ Einrasten bei „${res.link.letter}“ — loslassen zum Verankern`, 'ok');
              } else {
                targetBtn.classList.add('is-align-invalid');
                renderSnapOverlay(otherSide, targetCell, piece, cell, false);
                ghost?.style.setProperty('opacity', '0.28');
                setStatus(`✕ ${res.reason}`, 'err');
              }
            }
          } else {
            ghost?.style.setProperty('opacity', '0.94');
            highlightCompatible(side, cell);
          }
        }
      };

      const onUp = (upEv: PointerEvent): void => {
        if (!dragging) {
          cleanup();
          return;
        }
        suppressClickUntil = Date.now() + 200;
        const targetBtn = findTargetCellBtn(upEv.clientX, upEv.clientY);
        let confirmed: { hWordId: string; vWordId: string; hIndex: number; vIndex: number } | null = null;
        if (targetBtn) {
          const tIdx = Number(targetBtn.dataset['alignIdx']);
          const targetCell = pieces[otherSide].cells[tIdx];
          if (targetCell) {
            const res = validateAlignmentDrop(doc.setup.words, doc.links, cell, targetCell);
            if (res.ok) {
              confirmed = res.link;
            }
          }
        }
        cleanup();
        if (confirmed) {
          cb.onConfirmLink(confirmed.hWordId, confirmed.vWordId, confirmed.hIndex, confirmed.vIndex);
        } else {
          setStatus('Nicht eingerastet — ziehe auf eine grün markierte Zelle.', 'neutral');
        }
      };

      const onCancel = (): void => {
        cleanup();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
  });
}
