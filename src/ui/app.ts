import { buildAlignPiece, hasAnyPossibleAlignment } from '../model/clusters.ts';
import { checkVictory } from '../model/conflicts.ts';
import type { AppStep, ClaimCertainty } from '../model/types.ts';
import {
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  clearAllPlacements,
  clearCrossToggles,
  clearLineBubble,
  closeAlignDialog,
  coupleCellIntersection,
  createBranch,
  createBubble,
  createBubbleScenario,
  createInitialStore,
  cycleLineBubbleOrder,
  deleteBubble,
  deleteBubbleScenario,
  deserializeDocument,
  discardBranch,
  duplicateBubbleScenario,
  loadAndMigratePersistedDocument,
  loadPresetSetup,
  mergeBubbles,
  openAlignDialog,
  persistDocument,
  placeWordWithCluster,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  resizeGrid,
  restoreBranch,
  serializeDocument,
  setActiveBubbleId,
  setActiveScenario,
  setBubblesOrientation,
  setCellCharPos,
  setClaimMode,
  setFilter,
  setFixedLetter,
  setLinkSourceWordId,
  setNotice,
  setPlacementCertainty,
  setPlacementMatrixMode,
  setPlacementMatrixOrientation,
  setPlacementTab,
  setPuzzleName,
  setScenarioBubbleCount,
  setSelectedCell,
  setSetupToolMode,
  setStep,
  setVerticalWordLayout,
  setWordList,
  toggleCrossLength,
  toggleCrossLetter,
  toggleHBarrier,
  toggleLineBubbleExclusion,
  toggleVBarrier,
  toggleWordPlacementExclusion,
  undo,
  type StoreState,
} from '../store/puzzleStore.ts';
import { renderAlignDialog } from './alignDialog.ts';
import { renderBubblesView } from './bubblesView.ts';
import { renderCrossesView } from './crossesView.ts';
import { esc } from './esc.ts';
import { renderPlacementView } from './placementView.ts';
import { renderSetupView } from './setupView.ts';

export function mountApp(root: HTMLElement): void {
  const loaded = loadAndMigratePersistedDocument();
  let state: StoreState = createInitialStore();
  if (loaded) {
    state = { ...state, doc: loaded.doc };
    if (loaded.migrated) {
      persistDocument(loaded.doc);
    }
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

    const modeBtn = (mode: ClaimCertainty, icon: string, label: string): string =>
      `<button type="button" class="mode-pill is-mode-${mode} ${state.claimMode === mode ? 'is-active' : ''}" data-claim-mode="${mode}" title="Claim-Modus: ${label}">
        <span>${icon}</span><span class="mode-label"> ${label}</span>
      </button>`;

    const branchHtml = state.branchSnapshot
      ? `<button type="button" class="btn btn-restore btn-sm" id="btn-restore-branch" title="Zurück zu ${esc(state.branchSnapshot.label)}">↩ Restore</button>
         <button type="button" class="btn btn-ghost btn-sm" id="btn-discard-branch" title="Branch-Tag verwerfen und aktuellen Stand behalten">✓</button>`
      : `<button type="button" class="btn btn-secondary btn-sm" id="btn-create-branch" title="Aktuellen Stand als Rücksprungpunkt merken">⎇ Branch</button>`;

    root.innerHTML = `<div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <img src="./icon.svg" alt="" class="brand-icon" width="26" height="26" />
          <div>
            <h1>Schweizer Rätsel</h1>
            <span class="brand-sub">${esc(state.doc.setup.name)}</span>
          </div>
        </div>
        <div class="topbar-controls">
          <div class="claim-mode-picker" role="group" aria-label="Claim-Modus">
            ${modeBtn('fact', '✓', 'Fact')}
            ${modeBtn('assumption', '?', 'Vermutung')}
            ${modeBtn('backtracking', '⚑', 'Backtrack')}
          </div>
          <div class="topbar-actions">
            ${progressBadge}
            ${branchHtml}
            <button type="button" class="btn btn-secondary btn-sm" id="btn-undo" ${state.past.length === 0 ? 'disabled' : ''} title="Rückgängig (Strg+Z)">↶</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-redo" ${state.future.length === 0 ? 'disabled' : ''} title="Wiederholen (Strg+Y)">↷</button>
            <button type="button" class="btn btn-ghost btn-sm hide-xs" id="btn-export" title="Als JSON speichern">Export</button>
            <label class="btn btn-ghost btn-sm file-label hide-xs" title="JSON laden">
              Import
              <input type="file" id="input-import" accept="application/json" hidden />
            </label>
          </div>
        </div>
      </header>

      <nav class="phase-stepper" aria-label="Arbeitsschritte">
        ${stepBtn('setup', '1. Setup')}
        ${stepBtn('bubbles', `2. Bubbles<span class="phase-meta"> (${state.doc.bubbles.length})</span>`)}
        ${stepBtn('crosses', `3. Kreuze<span class="phase-meta"> (${state.doc.links.length})</span>`)}
        ${stepBtn('placement', '4. Placement')}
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

    root.querySelectorAll<HTMLButtonElement>('[data-claim-mode]').forEach((btn) => {
      btn.addEventListener('click', () =>
        update(setClaimMode(state, btn.dataset['claimMode'] as ClaimCertainty), false),
      );
    });

    root.querySelector('#btn-create-branch')?.addEventListener('click', () => {
      update(createBranch(state), false);
      showNotice('Branch-Punkt gesetzt');
    });
    root.querySelector('#btn-restore-branch')?.addEventListener('click', () => {
      update(restoreBranch(state));
      showNotice('Auf Branch zurückgesetzt');
    });
    root.querySelector('#btn-discard-branch')?.addEventListener('click', () => {
      update(discardBranch(state), false);
      showNotice('Branch übernommen');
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
          onGoConstraints: () => update(setStep(state, 'bubbles'), false),
        });
      } else if (state.step === 'bubbles') {
        renderBubblesView(main, state, {
          onSetOrientation: (orient) => update(setBubblesOrientation(state, orient), false),
          onUpdateFilter: (patch) => update(setFilter(state, patch), false),
          onCreateBubble: (orient, slots) => {
            const beforeCount = state.doc.bubbles.length;
            const next = createBubble(state, orient, slots);
            update(next, next.doc.bubbles.length !== beforeCount);
            if (next.doc.bubbles.length === beforeCount && slots.length > 0) {
              const existing = next.doc.bubbles.find((b) => b.id === next.activeBubbleId);
              if (existing) showNotice(`Bubble ${existing.slots.join('+')} existiert bereits`);
            }
          },
          onSelectActiveBubble: (id) => update(setActiveBubbleId(state, id), false),
          onAppendSlot: (bId, len) => update(appendBubbleSlot(state, bId, len)),
          onMergeBubbles: (srcId, targetId) => {
            update(mergeBubbles(state, srcId, targetId));
            showNotice('Bubbles verschmolzen');
          },
          onRemoveSlot: (bId, idx) => update(removeBubbleSlot(state, bId, idx)),
          onDeleteBubble: (bId) => update(deleteBubble(state, bId)),
          onCreateScenario: (orient) => update(createBubbleScenario(state, orient)),
          onDuplicateScenario: (id) => update(duplicateBubbleScenario(state, id)),
          onDeleteScenario: (id) => update(deleteBubbleScenario(state, id)),
          onSelectScenario: (orient, id) => update(setActiveScenario(state, orient, id), false),
          onSetScenarioCount: (scenId, bId, count) =>
            update(setScenarioBubbleCount(state, scenId, bId, count)),
          onNotify: showNotice,
          onGoCrosses: () => update(setStep(state, 'crosses'), false),
        });
      } else if (state.step === 'crosses') {
        renderCrossesView(main, state, {
          onToggleLetter: (ch) => update(toggleCrossLetter(state, ch), false),
          onToggleLength: (len) => update(toggleCrossLength(state, len), false),
          onClearToggles: () => update(clearCrossToggles(state), false),
          onSetVerticalLayout: (enabled) => update(setVerticalWordLayout(state, enabled), false),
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
          onSetCharPos: (orient, pos) => update(setCellCharPos(state, orient, pos), false),
          onAssignLineBubble: (orient, idx, bId) => {
            update(assignLineBubble(state, orient, idx, bId));
            showNotice(`Bubble auf ${orient === 'H' ? 'Z' : 'S'}${idx + 1} gesetzt`);
          },
          onClearLineBubble: (orient, idx) => update(clearLineBubble(state, orient, idx)),
          onCycleLineBubbleOrder: (orient, idx) => update(cycleLineBubbleOrder(state, orient, idx, 1)),
          onToggleLineBubbleExclusion: (orient, idx, bId) =>
            update(toggleLineBubbleExclusion(state, orient, idx, bId)),
          onToggleWordExclusion: (wordId, r, c) =>
            update(toggleWordPlacementExclusion(state, wordId, r, c)),
          onSetMatrixOrientation: (orient) =>
            update(setPlacementMatrixOrientation(state, orient), false),
          onSetMatrixMode: (mode) => update(setPlacementMatrixMode(state, mode), false),
          onPlaceWord: (wordId, r, c) => update(placeWordWithCluster(state, wordId, r, c)),
          onRemovePlacement: (wordId, includeCluster) =>
            update(removePlacement(state, wordId, includeCluster)),
          onCyclePlacementCertainty: (wordId, next) =>
            update(setPlacementCertainty(state, wordId, next)),
          onCoupleCellIntersection: (r, c) => {
            const before = state.doc.links.length;
            const next = coupleCellIntersection(state, r, c);
            if (next.doc.links.length > before) {
              update(next);
              showNotice('Kreuzung als Cluster gekoppelt');
            } else {
              showNotice('Kein neues H×V-Wortkreuz in dieser Zelle.');
            }
          },
          onClearAllPlacements: () => update(clearAllPlacements(state)),
          onUpdateFilter: (patch) => update(setFilter(state, patch), false),
          onGoBubbles: () => update(setStep(state, 'bubbles'), false),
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
