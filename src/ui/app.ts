import { buildAlignPiece, hasAnyPossibleAlignment } from '../model/clusters.ts';
import { checkVictory } from '../model/conflicts.ts';
import type { AppStep } from '../model/types.ts';
import {
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  clearAllPlacements,
  clearLineBubble,
  closeAlignDialog,
  createBubble,
  createInitialStore,
  deleteBubble,
  deserializeDocument,
  duplicateBubble,
  loadPersistedDocument,
  loadPresetSetup,
  mergeBubbles,
  openAlignDialog,
  persistDocument,
  placeWordWithCluster,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  reorderBubbleSlot,
  resetFilter,
  resizeGrid,
  rotateBubbleSlots,
  serializeDocument,
  setActiveBubbleId,
  setConstraintsSubTab,
  setFilter,
  setFixedLetter,
  setLinkSourceWordId,
  setNotice,
  setPlacementTab,
  setPuzzleName,
  setSelectedCell,
  setSetupToolMode,
  setStep,
  setWordList,
  toggleHBarrier,
  toggleVBarrier,
  undo,
  type StoreState,
} from '../store/puzzleStore.ts';
import { renderAlignDialog } from './alignDialog.ts';
import { renderConstraintsView } from './constraintsView.ts';
import { esc } from './esc.ts';
import { renderPlacementView } from './placementView.ts';
import { renderSetupView } from './setupView.ts';

export function mountApp(root: HTMLElement): void {
  const persisted = loadPersistedDocument();
  let state: StoreState = createInitialStore();
  if (persisted) {
    state = { ...state, doc: persisted };
  }

  let noticeTimer: number | null = null;

  const showNotice = (msg: string): void => {
    state = setNotice(state, msg);
    if (noticeTimer !== null) window.clearTimeout(noticeTimer);
    renderNoticeOnly();
    noticeTimer = window.setTimeout(() => {
      state = setNotice(state, null);
      renderNoticeOnly();
    }, 2400);
  };

  const renderNoticeOnly = (): void => {
    const existing = root.querySelector('.notice-bar');
    if (state.notice) {
      if (existing) {
        existing.textContent = state.notice;
      } else {
        const div = document.createElement('div');
        div.className = 'notice-bar';
        div.textContent = state.notice;
        root.appendChild(div);
      }
    } else if (existing) {
      existing.remove();
    }
  };

  const update = (next: StoreState, persist = true): void => {
    state = next;
    if (persist) persistDocument(state.doc);
    render();
  };

  const attemptWordLink = (wordAId: string, wordBId: string): void => {
    if (wordAId === wordBId) return;
    const pieceA = buildAlignPiece(state.doc.setup.words, state.doc.links, wordAId);
    const pieceB = buildAlignPiece(state.doc.setup.words, state.doc.links, wordBId);
    if (pieceA.id === pieceB.id) {
      showNotice('Diese Wörter sind bereits im selben Cluster verankert.');
      return;
    }
    if (!hasAnyPossibleAlignment(pieceA, pieceB)) {
      showNotice(`Keine gültige orthogonale Kreuzung zwischen ${pieceA.label} und ${pieceB.label}.`);
      return;
    }
    update(openAlignDialog(state, wordAId, wordBId), false);
  };

  const render = (): void => {
    const victory = checkVictory(state.doc);
    const progressBadge = victory.solved
      ? `<span class="badge badge-ok">✓ Gelöst!</span>`
      : `<span class="badge ${victory.conflictCount > 0 ? 'badge-err' : ''}">H ${victory.placedH}/${victory.totalH} · V ${victory.placedV}/${victory.totalV}</span>`;

    const stepBtn = (step: AppStep, label: string): string =>
      `<button type="button" class="phase-pill ${state.step === step ? 'is-active' : ''}" data-step="${step}">${label}</button>`;

    root.innerHTML = `<div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <img src="./icon.svg" alt="" class="brand-icon" width="28" height="28" />
          <div>
            <h1>Schweizer Rätsel</h1>
            <span class="brand-sub">${esc(state.doc.setup.name)}</span>
          </div>
        </div>
        <div class="topbar-actions">
          ${progressBadge}
          <button type="button" class="btn btn-secondary btn-sm" id="btn-undo" ${state.past.length === 0 ? 'disabled' : ''} title="Rückgängig (Strg+Z)">↶ Undo</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-redo" ${state.future.length === 0 ? 'disabled' : ''} title="Wiederholen (Strg+Y)">↷ Redo</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-export" title="Als JSON speichern">Export</button>
          <label class="btn btn-ghost btn-sm file-label" title="JSON laden">
            Import
            <input type="file" id="input-import" accept="application/json" hidden />
          </label>
        </div>
      </header>

      <nav class="phase-stepper" aria-label="Arbeitsschritte">
        ${stepBtn('setup', '1. Grid Setup')}
        ${stepBtn('constraints', `2. Constraints<span class="phase-meta"> (${state.doc.bubbles.length}B · ${state.doc.links.length}K)</span>`)}
        ${stepBtn('placement', '3. Placement')}
      </nav>

      <main class="main-area" id="main-view"></main>
      <div id="align-dialog-host"></div>
      ${state.notice ? `<div class="notice-bar">${esc(state.notice)}</div>` : ''}
    </div>`;

    root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () =>
        update(setStep(state, btn.dataset['step'] as AppStep), false),
      );
    });

    root.querySelector('#btn-undo')?.addEventListener('click', () => update(undo(state)));
    root.querySelector('#btn-redo')?.addEventListener('click', () => update(redo(state)));

    root.querySelector('#btn-export')?.addEventListener('click', () => {
      const json = serializeDocument(state.doc);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${state.doc.setup.id || 'schweizer-raetsel'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showNotice('JSON exportiert');
    });

    root.querySelector<HTMLInputElement>('#input-import')?.addEventListener('change', (ev) => {
      const file = (ev.target as HTMLInputElement).files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        const parsed = deserializeDocument(text);
        if (!parsed) {
          showNotice('Ungültige JSON-Datei');
          return;
        }
        update({ ...state, doc: parsed, past: [...state.past, state.doc], future: [], selectedCell: null });
        showNotice(`Importiert: ${parsed.setup.name}`);
      });
    });

    const main = root.querySelector<HTMLElement>('#main-view');
    if (main) {
      if (state.step === 'setup') {
        renderSetupView(main, state, {
          onSetName: (name) => update(setPuzzleName(state, name)),
          onResize: (r, c) => update(resizeGrid(state, r, c)),
          onSetToolMode: (mode) => update(setSetupToolMode(state, mode), false),
          onSelectCell: (r, c) => update(setSelectedCell(state, [r, c], false), false),
          onToggleVBarrier: (r, c) => update(toggleVBarrier(state, r, c)),
          onToggleHBarrier: (r, c) => update(toggleHBarrier(state, r, c)),
          onSetFixedLetter: (r, c, letter) => update(setFixedLetter(state, r, c, letter)),
          onSetWordList: (orient, raw) => update(setWordList(state, orient, raw)),
          onLoadPreset: (setup) => update(loadPresetSetup(state, setup)),
          onGoConstraints: () => update(setStep(state, 'constraints'), false),
        });
      } else if (state.step === 'constraints') {
        renderConstraintsView(main, state, {
          onSetSubTab: (sub) => update(setConstraintsSubTab(state, sub), false),
          onUpdateFilter: (patch) => update(setFilter(state, patch), false),
          onResetFilter: () => update(resetFilter(state), false),
          onCreateBubble: (orient, slots) => update(createBubble(state, orient, slots)),
          onSelectActiveBubble: (id) => update(setActiveBubbleId(state, id), false),
          onAppendSlot: (bId, len) => update(appendBubbleSlot(state, bId, len)),
          onMergeBubbles: (srcId, targetId) => {
            update(mergeBubbles(state, srcId, targetId));
            showNotice('Bubbles verschmolzen');
          },
          onReorderSlot: (bId, from, to) => update(reorderBubbleSlot(state, bId, from, to)),
          onRotateBubble: (bId, dir) => update(rotateBubbleSlots(state, bId, dir)),
          onDuplicateBubble: (bId) => update(duplicateBubble(state, bId)),
          onRemoveSlot: (bId, idx) => update(removeBubbleSlot(state, bId, idx)),
          onDeleteBubble: (bId) => update(deleteBubble(state, bId)),
          onAttemptLink: attemptWordLink,
          onRemoveLink: (linkId) => update(removeWordLink(state, linkId)),
          onSetLinkSource: (wid) => update(setLinkSourceWordId(state, wid), false),
          onNotify: showNotice,
          onGoPlacement: () => update(setStep(state, 'placement'), false),
        });
      } else {
        renderPlacementView(main, state, {
          onSelectCell: (r, c) => update(setSelectedCell(state, [r, c], true), false),
          onSetPlacementTab: (tab) => update(setPlacementTab(state, tab), false),
          onAssignLineBubble: (orient, idx, bId) => {
            update(assignLineBubble(state, orient, idx, bId));
            showNotice(`Bubble auf ${orient === 'H' ? 'Z' : 'S'}${idx + 1} gesetzt`);
          },
          onClearLineBubble: (orient, idx) => update(clearLineBubble(state, orient, idx)),
          onRotateBubble: (bId) => update(rotateBubbleSlots(state, bId, 1)),
          onPlaceWord: (wordId, r, c) => {
            update(placeWordWithCluster(state, wordId, r, c));
          },
          onRemovePlacement: (wordId, includeCluster) =>
            update(removePlacement(state, wordId, includeCluster)),
          onClearAllPlacements: () => update(clearAllPlacements(state)),
          onUpdateFilter: (patch) => update(setFilter(state, patch), false),
          onGoConstraints: () => update(setStep(state, 'constraints'), false),
        });
      }
    }

    const dialogHost = root.querySelector<HTMLElement>('#align-dialog-host');
    if (dialogHost && state.pendingAlignDialog) {
      renderAlignDialog(dialogHost, state.doc, state.pendingAlignDialog, {
        onConfirmLink: (hId, vId, hi, vi) => {
          update(addWordLink(state, hId, vId, hi, vi));
          showNotice('Wortkreuz eingerastet');
        },
        onCancel: () => update(closeAlignDialog(state), false),
      });
    }
  };

  window.addEventListener('keydown', (ev) => {
    const active = document.activeElement;
    const isInput =
      active &&
      (active.tagName === 'TEXTAREA' ||
        active.tagName === 'INPUT' ||
        active.tagName === 'SELECT');

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
      if (!isInput) {
        ev.preventDefault();
        update(undo(state));
      }
      return;
    }
    if (
      (ev.ctrlKey || ev.metaKey) &&
      (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey))
    ) {
      if (!isInput) {
        ev.preventDefault();
        update(redo(state));
      }
      return;
    }
    if (ev.key === 'Escape') {
      if (state.pendingAlignDialog || state.linkSourceWordId) {
        update(closeAlignDialog(setLinkSourceWordId(state, null)), false);
      }
      return;
    }

    if (state.step === 'setup' && state.selectedCell && !isInput && !ev.ctrlKey && !ev.metaKey) {
      const [r, c] = state.selectedCell;
      if (ev.key === 'Backspace' || ev.key === 'Delete') {
        ev.preventDefault();
        update(setFixedLetter(state, r, c, null));
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        update(setSelectedCell(state, [r, Math.min(state.doc.setup.cols - 1, c + 1)], false), false);
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        update(setSelectedCell(state, [r, Math.max(0, c - 1)], false), false);
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        update(setSelectedCell(state, [Math.min(state.doc.setup.rows - 1, r + 1), c], false), false);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        update(setSelectedCell(state, [Math.max(0, r - 1), c], false), false);
      } else if (/^[a-zA-ZäöüÄÖÜß]$/.test(ev.key)) {
        ev.preventDefault();
        update(setFixedLetter(state, r, c, ev.key));
      }
    }
  });

  render();
}
