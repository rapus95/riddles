import { buildAlignPiece, hasAnyPossibleAlignment } from '../model/clusters.ts';
import { checkVictory } from '../model/conflicts.ts';
import type { AppStep, ClaimCertainty, Orientation } from '../model/types.ts';
import {
  acceptAllCheckpoints,
  acceptCheckpoint,
  addWordLink,
  appendBubbleSlot,
  assignLineBubble,
  backtrackToCheckpoint,
  clearAllPlacements,
  clearCrossToggles,
  clearLineBubble,
  closeAlignDialog,
  coupleCellIntersection,
  createBubble,
  createBubbleScenario,
  createInitialStore,
  cycleLineBubbleOrder,
  deleteBubble,
  deleteBubbleScenario,
  deserializeDocument,
  duplicateBubbleScenario,
  flipOrientationFacet,
  loadAndMigratePersistedDocument,
  loadPersistedCheckpoints,
  loadPresetSetup,
  mergeBubbles,
  openAlignDialog,
  persistCheckpoints,
  persistDocument,
  placeWordWithCluster,
  pushCheckpoint,
  redo,
  removeBubbleSlot,
  removePlacement,
  removeWordLink,
  resizeGrid,
  serializeDocument,
  setActiveBubbleId,
  setActiveScenario,
  setCellCharPos,
  setClaimMode,
  setFilter,
  setFixedLetter,
  setLinkSourceWordId,
  setMatrixPermTarget,
  setNotice,
  setPlacementCertainty,
  setPlacementMatrixMode,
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
  toggleExpandedPermBubble,
  toggleHBarrier,
  toggleLineBubbleExclusion,
  toggleLineBubbleOrderExclusion,
  toggleOrientationFacet,
  togglePinnedSlot,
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

const THEME_STORAGE_KEY = 'schweizer-raetsel:theme';
type AppTheme = 'oled' | 'slate';

function loadTheme(): AppTheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'slate' ? 'slate' : 'oled';
  } catch {
    return 'oled';
  }
}

function applyTheme(theme: AppTheme): void {
  document.documentElement.dataset['theme'] = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'oled' ? '#000000' : '#080d1a';
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // privater Modus ignorieren
  }
}

export function mountApp(root: HTMLElement): void {
  let theme: AppTheme = loadTheme();
  applyTheme(theme);

  const loaded = loadAndMigratePersistedDocument();
  let state: StoreState = {
    ...createInitialStore(),
    checkpoints: loadPersistedCheckpoints(),
  };
  if (loaded) {
    state = { ...state, doc: loaded.doc };
    if (loaded.migrated) {
      persistDocument(loaded.doc);
    }
  }

  let noticeTimer: number | null = null;
  let lastRenderedStep: AppStep = state.step;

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
    const checkpointsChanged = next.checkpoints !== state.checkpoints;
    state = next;
    if (persist) persistDocument(state.doc);
    if (checkpointsChanged) persistCheckpoints(state.checkpoints);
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
    // Scroll-Position & Fokus sichern, damit Klicks nie nach oben springen
    const savedWinX = window.scrollX;
    const savedWinY = window.scrollY;
    const prevHeight = root.offsetHeight;
    const savedScrolls = new Map<string, { readonly top: number; readonly left: number }>();
    root.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
      const key = el.dataset['scrollKey'];
      if (key) savedScrolls.set(key, { top: el.scrollTop, left: el.scrollLeft });
    });
    const activeEl = document.activeElement;
    const savedFocus =
      activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement
        ? activeEl.id && root.contains(activeEl)
          ? {
              id: activeEl.id,
              start: activeEl.selectionStart,
              end: activeEl.selectionEnd,
            }
          : null
        : null;
    if (prevHeight > 0 && lastRenderedStep === state.step) {
      root.style.minHeight = `${prevHeight}px`;
    }

    const victory = checkVictory(state.doc);
    const countH = state.doc.setup.words.filter((w) => w.orientation === 'H').length;
    const countV = state.doc.setup.words.filter((w) => w.orientation === 'V').length;
    const progressBadge = victory.solved
      ? `<span class="badge badge-ok">✓ Gelöst!</span>`
      : `<span class="badge ${victory.conflictCount > 0 ? 'badge-err' : ''}">V ${victory.placedV}/${victory.totalV} · H ${victory.placedH}/${victory.totalH}</span>`;

    const stepBtn = (step: AppStep, label: string, shortcut: string): string =>
      `<button type="button" class="phase-pill ${state.step === step ? 'is-active' : ''}" data-step="${step}" title="${step === 'setup' ? '1. Setup' : step === 'bubbles' ? '2. Bubbles' : step === 'crosses' ? '3. Kreuze' : '4. Placement'} (Shortcut: ${shortcut})">${label}</button>`;

    const modeBtn = (
      mode: ClaimCertainty,
      icon: string,
      label: string,
      shortcut: string,
    ): string =>
      `<button type="button" role="radio" aria-checked="${state.claimMode === mode}" class="mode-pill is-mode-${mode} ${state.claimMode === mode ? 'is-active' : ''}" data-claim-mode="${mode}" title="Claim-Modus: ${label} (Shortcut: ${shortcut})">
        <span class="mode-icon">${icon}</span><span class="mode-label-full"> ${label}</span><span class="mode-label-short">${shortcut}</span>
      </button>`;

    const cpCount = state.checkpoints.length;
    const checkpointBtnHtml = `<button type="button" class="btn btn-secondary btn-sm" id="btn-push-checkpoint" title="Checkpoint setzen (Shortcut: C)">⚑ <span class="cp-btn-full">Checkpoint</span><span class="cp-btn-short">CP</span></button>${
      cpCount > 0
        ? `<button type="button" class="btn btn-restore btn-sm" id="btn-backtrack" title="Zum letzten Checkpoint zurückrollen (Shortcut: B)">↩ <span class="cp-btn-full">Backtrack (${cpCount})</span><span class="cp-btn-short">${cpCount}</span></button>`
        : ''
    }`;

    const checkpointBarHtml =
      cpCount > 0
        ? `<div class="checkpoint-bar" role="region" aria-label="Backtrack-Checkpoints">
            <div class="checkpoint-trail">
              ${state.checkpoints
                .map(
                  (cp, idx) =>
                    `${idx > 0 ? '<span class="cp-sep" aria-hidden="true">›</span>' : ''}<button type="button" class="cp-chip ${idx === cpCount - 1 ? 'is-top' : ''}" data-backtrack-id="${esc(cp.id)}" title="Zurück zu ${esc(cp.label)} (${cp.branchAction ? `vor: ${esc(cp.branchAction)}` : 'noch kein Schritt'}) · Klick rollt hierhin zurück">
                      <span class="cp-idx">⚑ #${idx + 1}</span>
                      <span class="cp-action">${cp.branchAction ? esc(cp.branchAction) : 'wartet…'}</span>
                      ${cp.stepsSince > 0 ? `<span class="cp-steps">+${cp.stepsSince}</span>` : ''}
                    </button>`,
                )
                .join('')}
            </div>
            <div class="checkpoint-bar-actions">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-cp-push-inline" title="Weiteren geschachtelten Checkpoint setzen (C)">+ CP</button>
              <button type="button" class="btn btn-restore btn-xs" id="btn-cp-backtrack-inline" title="Zum letzten Checkpoint zurückrollen (B)">↩ Backtrack</button>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-cp-accept" title="Letzten Checkpoint übernehmen (Stand behalten)">✓</button>
              ${cpCount > 1 ? '<button type="button" class="btn btn-ghost btn-xs" id="btn-cp-accept-all" title="Alle Checkpoints übernehmen (Stand behalten)">✓ Alle</button>' : ''}
            </div>
          </div>`
        : '';

    root.innerHTML = `<div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <img src="./icon.svg" alt="" class="brand-icon" width="26" height="26" />
          <div>
            <h1>Schweizer Rätsel</h1>
            <span class="brand-sub">${esc(state.doc.setup.name)}</span>
          </div>
        </div>
        <div class="topbar-actions">
          ${progressBadge}
          ${checkpointBtnHtml}
          <button type="button" class="btn btn-secondary btn-sm" id="btn-undo" ${state.past.length === 0 ? 'disabled' : ''} title="Rückgängig (Q / Strg+Z)">↶</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-redo" ${state.future.length === 0 ? 'disabled' : ''} title="Wiederholen (E / Strg+Y)">↷</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-theme" title="Theme umschalten (OLED Schwarz / Slate)">${theme === 'oled' ? '☾ OLED' : '◐ Slate'}</button>
          <button type="button" class="btn btn-ghost btn-sm hide-xs" id="btn-export" title="Als JSON speichern">Export</button>
          <label class="btn btn-ghost btn-sm file-label hide-xs" title="JSON laden">
            Import
            <input type="file" id="input-import" accept="application/json" hidden />
          </label>
        </div>
      </header>

      <div class="global-controls-bar" aria-label="Globale Filter und Claim-Modus">
        <div class="global-orient-bar ${state.activeOrientation === 'V' ? 'is-filtered-v' : state.activeOrientation === 'H' ? 'is-filtered-h' : 'is-unfiltered'}" role="group" aria-label="Ausrichtungs-Filter">
          <button type="button" aria-pressed="${state.activeOrientation === 'V'}" class="global-orient-btn is-v ${state.activeOrientation === 'V' ? 'is-active' : ''}" data-toggle-orient="V" title="Nach Vertikal filtern · erneutes Antippen hebt Filter auf (Shortcut: R)">
            <span class="global-orient-inner">
              <span class="global-orient-title"><span class="orient-label-full">Vertikal (${state.doc.setup.rows})</span><span class="orient-label-short">V (${state.doc.setup.rows})</span></span>
              <span class="orient-tab-meta">${countV} W</span>
            </span>
          </button>
          <button type="button" aria-pressed="${state.activeOrientation === 'H'}" class="global-orient-btn is-h ${state.activeOrientation === 'H' ? 'is-active' : ''}" data-toggle-orient="H" title="Nach Horizontal filtern · erneutes Antippen hebt Filter auf (Shortcut: R)">
            <span class="global-orient-inner">
              <span class="global-orient-title"><span class="orient-label-full">Horizontal (${state.doc.setup.cols})</span><span class="orient-label-short">H (${state.doc.setup.cols})</span></span>
              <span class="orient-tab-meta">${countH} W</span>
            </span>
          </button>
        </div>
        <span class="global-controls-divider" aria-hidden="true"></span>
        <div class="claim-mode-picker" role="radiogroup" aria-label="Claim-Modus">
          ${modeBtn('fact', '✓', 'Fact', 'F')}
          ${modeBtn('assumption', '?', 'Vermutung', 'G')}
        </div>
      </div>

      ${checkpointBarHtml}

      <nav class="phase-stepper" aria-label="Arbeitsschritte">
        ${stepBtn('setup', '1. Setup', '1')}
        ${stepBtn('bubbles', `2. Bubbles<span class="phase-meta"> (${state.doc.bubbles.length})</span>`, '2')}
        ${stepBtn('crosses', `3. Kreuze<span class="phase-meta"> (${state.doc.links.length})</span>`, '3')}
        ${stepBtn('placement', '4. Placement', '4')}
      </nav>

      <main class="main-area" id="main-view"></main>
      <div id="align-dialog-host"></div>
      ${state.notice ? `<div class="notice-bar">${esc(state.notice)}</div>` : ''}
    </div>`;

    root.querySelectorAll<HTMLButtonElement>('[data-toggle-orient]').forEach((btn) => {
      btn.addEventListener('click', () =>
        update(toggleOrientationFacet(state, btn.dataset['toggleOrient'] as Orientation), false),
      );
    });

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

    const doPushCheckpoint = (): void => {
      const next = pushCheckpoint(state);
      update(next, false);
      showNotice(`Checkpoint #${next.checkpoints.length} gesetzt`);
    };
    const doBacktrack = (checkpointId?: string): void => {
      if (state.checkpoints.length === 0) {
        showNotice('Kein Checkpoint gesetzt (C)');
        return;
      }
      const next = backtrackToCheckpoint(state, checkpointId);
      const targetNum = next.checkpoints.length + 1;
      update(next);
      showNotice(`Zurück zu Checkpoint #${targetNum}`);
    };

    root.querySelector('#btn-push-checkpoint')?.addEventListener('click', doPushCheckpoint);
    root.querySelector('#btn-cp-push-inline')?.addEventListener('click', doPushCheckpoint);
    root.querySelector('#btn-backtrack')?.addEventListener('click', () => doBacktrack());
    root.querySelector('#btn-cp-backtrack-inline')?.addEventListener('click', () => doBacktrack());
    root.querySelector('#btn-cp-accept')?.addEventListener('click', () => {
      update(acceptCheckpoint(state), false);
      showNotice('Checkpoint übernommen');
    });
    root.querySelector('#btn-cp-accept-all')?.addEventListener('click', () => {
      update(acceptAllCheckpoints(state), false);
      showNotice('Alle Checkpoints übernommen');
    });
    root.querySelectorAll<HTMLButtonElement>('[data-backtrack-id]').forEach((btn) => {
      btn.addEventListener('click', () => doBacktrack(btn.dataset['backtrackId']));
    });

    root.querySelector('#btn-toggle-theme')?.addEventListener('click', () => {
      theme = theme === 'oled' ? 'slate' : 'oled';
      applyTheme(theme);
      render();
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
        update({
          ...state,
          doc: parsed,
          checkpoints: [],
          past: [...state.past, { doc: state.doc, checkpoints: state.checkpoints }],
          future: [],
          selectedCell: null,
        });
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
          onAssignLineBubble: (orient, idx, bId, explicitOrder) => {
            update(assignLineBubble(state, orient, idx, bId, explicitOrder));
            showNotice(`Bubble auf ${orient === 'H' ? 'Z' : 'S'}${idx + 1} gesetzt`);
          },
          onClearLineBubble: (orient, idx) => update(clearLineBubble(state, orient, idx)),
          onCycleLineBubbleOrder: (orient, idx) => update(cycleLineBubbleOrder(state, orient, idx, 1)),
          onTogglePinnedSlot: (orient, idx, start, length) =>
            update(togglePinnedSlot(state, orient, idx, start, length)),
          onToggleLineBubbleExclusion: (orient, idx, bId) =>
            update(toggleLineBubbleExclusion(state, orient, idx, bId)),
          onToggleLineBubbleOrderExclusion: (orient, idx, bId, order) =>
            update(toggleLineBubbleOrderExclusion(state, orient, idx, bId, order)),
          onToggleExpandedPermBubble: (bId) =>
            update(toggleExpandedPermBubble(state, bId), false),
          onSetMatrixPermTarget: (target) => update(setMatrixPermTarget(state, target), false),
          onToggleWordExclusion: (wordId, r, c) =>
            update(toggleWordPlacementExclusion(state, wordId, r, c)),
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

    // Scroll-Positionen & Fokus wiederherstellen
    root.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
      const key = el.dataset['scrollKey'];
      const saved = key ? savedScrolls.get(key) : undefined;
      if (saved) {
        el.scrollTop = saved.top;
        el.scrollLeft = saved.left;
      }
    });
    if (lastRenderedStep === state.step) {
      window.scrollTo(savedWinX, savedWinY);
    }
    if (savedFocus) {
      const target = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `#${CSS.escape(savedFocus.id)}`,
      );
      if (target) {
        target.focus({ preventScroll: true });
        if (savedFocus.start !== null && savedFocus.end !== null) {
          try {
            target.setSelectionRange(savedFocus.start, savedFocus.end);
          } catch {
            // Eingabetyp unterstützt keine Selektion
          }
        }
      }
    }
    root.style.minHeight = '';
    lastRenderedStep = state.step;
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

    if (!isInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (ev.key === '1') {
        ev.preventDefault();
        update(setStep(state, 'setup'), false);
        return;
      }
      if (ev.key === '2') {
        ev.preventDefault();
        update(setStep(state, 'bubbles'), false);
        return;
      }
      if (ev.key === '3') {
        ev.preventDefault();
        update(setStep(state, 'crosses'), false);
        return;
      }
      if (ev.key === '4') {
        ev.preventDefault();
        update(setStep(state, 'placement'), false);
        return;
      }
    }

    if (
      !isInput &&
      !ev.ctrlKey &&
      !ev.metaKey &&
      !ev.altKey &&
      !(state.step === 'setup' && state.selectedCell !== null)
    ) {
      const k = ev.key.toLowerCase();
      if (k === 'r') {
        ev.preventDefault();
        update(flipOrientationFacet(state), false);
        return;
      }
      if (k === 'q') {
        ev.preventDefault();
        update(undo(state));
        return;
      }
      if (k === 'e') {
        ev.preventDefault();
        update(redo(state));
        return;
      }
      if (k === 'f') {
        ev.preventDefault();
        update(setClaimMode(state, 'fact'), false);
        return;
      }
      if (k === 'g') {
        ev.preventDefault();
        update(setClaimMode(state, 'assumption'), false);
        return;
      }
      if (k === 'c') {
        ev.preventDefault();
        const next = pushCheckpoint(state);
        update(next, false);
        showNotice(`Checkpoint #${next.checkpoints.length} gesetzt`);
        return;
      }
      if (k === 'b') {
        ev.preventDefault();
        if (state.checkpoints.length === 0) {
          showNotice('Kein Checkpoint gesetzt (C)');
        } else {
          const next = backtrackToCheckpoint(state);
          const targetNum = next.checkpoints.length + 1;
          update(next);
          showNotice(`Zurück zu Checkpoint #${targetNum}`);
        }
        return;
      }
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
