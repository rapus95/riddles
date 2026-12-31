import { buildAnchorClusters, makeWordLinkId } from '../model/clusters.ts';
import { sortBubblesCanonical } from '../model/combinatorics.ts';
import {
  evaluateBubbleMultisetOnLine,
  evaluateGridState,
  evaluatePlacementCandidate,
  getCellSlotOptions,
} from '../model/conflicts.ts';
import {
  getLinePinnableSlots,
  isLinePermutationSoleOpen,
  summarizeLineWorldlines,
} from '../model/exclusions.ts';
import {
  cellKey,
  type BubblePermutationStatus,
  type ClaimCertainty,
  type GridEvaluation,
  type LineWorldlineSummary,
  type Orientation,
  type PlacementCandidate,
  type PuzzleDocument,
  type WordEntry,
  type WordFilter,
} from '../model/types.ts';
import type {
  MatrixPermTarget,
  PlacementDrawerTab,
  PlacementMatrixMode,
  StoreState,
} from '../store/puzzleStore.ts';
import { bindPointerDrag } from './drag.ts';
import { esc } from './esc.ts';
import { renderGridCanvas } from './gridCanvas.ts';

export type PlacementViewCallbacks = {
  readonly onSelectCell: (row: number, col: number) => void;
  readonly onSetPlacementTab: (tab: PlacementDrawerTab) => void;
  readonly onSetCharPos: (orientation: Orientation, charPos: number | null) => void;
  readonly onAssignLineBubble: (
    orientation: Orientation,
    lineIndex: number,
    bubbleId: string,
    explicitOrder?: readonly number[],
  ) => void;
  readonly onClearLineBubble: (orientation: Orientation, lineIndex: number) => void;
  readonly onCycleLineBubbleOrder: (orientation: Orientation, lineIndex: number) => void;
  readonly onTogglePinnedSlot: (
    orientation: Orientation,
    lineIndex: number,
    start: number,
    length: number,
  ) => void;
  readonly onToggleLineBubbleExclusion: (
    orientation: Orientation,
    lineIndex: number,
    bubbleId: string,
  ) => void;
  readonly onToggleLineBubbleOrderExclusion: (
    orientation: Orientation,
    lineIndex: number,
    bubbleId: string,
    order: readonly number[],
  ) => void;
  readonly onToggleExpandedPermBubble: (bubbleId: string) => void;
  readonly onSetMatrixPermTarget: (target: MatrixPermTarget | null) => void;
  readonly onToggleWordExclusion: (wordId: string, row: number, col: number) => void;
  readonly onSetMatrixMode: (mode: PlacementMatrixMode) => void;
  readonly onPlaceWord: (wordId: string, row: number, col: number) => void;
  readonly onRemovePlacement: (wordId: string, includeCluster: boolean) => void;
  readonly onCyclePlacementCertainty: (wordId: string, next: ClaimCertainty) => void;
  readonly onCoupleCellIntersection: (row: number, col: number) => void;
  readonly onClearAllPlacements: () => void;
  readonly onUpdateFilter: (patch: Partial<WordFilter>) => void;
  readonly onGoBubbles: () => void;
};

function nextCertainty(cur: ClaimCertainty): ClaimCertainty {
  if (cur === 'assumption') return 'fact';
  if (cur === 'fact') return 'backtracking';
  return 'assumption';
}

function certaintyIcon(c: ClaimCertainty): string {
  if (c === 'fact') return '✓';
  if (c === 'backtracking') return '⚑';
  return '?';
}

function certaintyLabel(c: ClaimCertainty): string {
  if (c === 'fact') return 'Fact';
  if (c === 'backtracking') return 'Backtrack';
  return 'Vermutung';
}

function sameOrderArray(
  a: readonly number[] | null | undefined,
  b: readonly number[],
): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function renderPermutationStrip(
  orientation: Orientation,
  lineIndex: number,
  bubbleId: string,
  permutations: readonly BubblePermutationStatus[],
  assignedOrder: readonly number[] | null,
  summary: LineWorldlineSummary,
  claimMode: ClaimCertainty,
): string {
  return `<div class="perm-strip">
    ${permutations
      .map((perm) => {
        const orderStr = perm.order.join(',');
        const orderLabel = perm.order.join('+');
        const isOrderActive = sameOrderArray(assignedOrder, perm.order);
        const isImpossible = perm.severity === 'hard';
        const isExcluded = perm.exclusion !== null;
        const isSoleOpen =
          !isOrderActive &&
          perm.isOpen &&
          isLinePermutationSoleOpen(summary, bubbleId, perm.order);
        const exclCert = perm.exclusion?.certainty;
        const cls = [
          'perm-chip',
          isOrderActive ? 'is-active' : '',
          isImpossible ? 'is-impossible' : '',
          isExcluded ? `is-excluded is-excl-${exclCert}` : '',
          !isExcluded && perm.severity === 'soft' ? 'is-soft' : '',
          isSoleOpen ? 'is-naked-single' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const title = isImpossible
          ? `${orderLabel}: strukturell unmöglich`
          : isExcluded
            ? `${orderLabel}: ausgeschlossen (${certaintyLabel(exclCert ?? 'assumption')})`
            : isOrderActive
              ? `${orderLabel}: aktiv in ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`
              : `${orderLabel}: für ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} setzen`;

        return `<div class="${cls}" data-ctx-perm-orient="${orientation}" data-ctx-perm-idx="${lineIndex}" data-ctx-perm-bid="${esc(bubbleId)}" data-ctx-perm-order="${orderStr}">
          <button type="button" class="perm-main-btn" ${isImpossible ? 'disabled' : ''} data-assign-perm-orient="${orientation}" data-assign-perm-idx="${lineIndex}" data-assign-perm-bid="${esc(bubbleId)}" data-assign-perm-order="${orderStr}" data-assign-perm-active="${isOrderActive ? '1' : '0'}" title="${esc(title)}">
            <span class="perm-label">${esc(orderLabel)}</span>
            ${isImpossible ? '<span class="muted"> —</span>' : isSoleOpen ? '<span class="naked-badge">1!</span>' : ''}
          </button>
          ${
            !isImpossible
              ? `<button type="button" class="perm-excl-btn" data-excl-perm-orient="${orientation}" data-excl-perm-idx="${lineIndex}" data-excl-perm-bid="${esc(bubbleId)}" data-excl-perm-order="${orderStr}" title="${isExcluded ? 'Permutation wiederherstellen' : `Permutation ausschließen (${certaintyLabel(claimMode)})`}" aria-label="${isExcluded ? 'Wiederherstellen' : 'Ausschließen'}">${isExcluded ? '↺' : '×'}</button>`
              : ''
          }
        </div>`;
      })
      .join('')}
  </div>`;
}

function renderBubblePickerForLine(
  orientation: Orientation,
  lineIndex: number,
  state: StoreState,
): { readonly html: string; readonly meta: string } {
  const summary = summarizeLineWorldlines(state.doc, orientation, lineIndex);
  if (summary.candidates.length === 0) {
    return {
      html: `<span class="muted small">Keine ${orientation}-Bubbles.</span>`,
      meta: '',
    };
  }

  const excludedCount = summary.candidates.filter((c) => c.isEffectivelyExcluded).length;
  const rank = (c: (typeof summary.candidates)[number]): number => {
    if (c.isAssigned) return 0;
    if (c.isOpen) return c.eval.severity === 'soft' ? 2 : 1;
    if (c.isEffectivelyExcluded && c.viableOrderCount > 0) {
      return c.effectiveExclusionCertainty === 'fact' ? 4 : 3;
    }
    return 5;
  };
  // Innerhalb jedes Rangs bleibt die kanonisch absteigende Sortierung aus summarizeLineWorldlines erhalten
  const sorted = [...summary.candidates].sort((a, b) => rank(a) - rank(b));

  const lineTag = `${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
  const mainRow = sorted
    .map((cand) => {
      const b = cand.bubble;
      const isExcluded = cand.isEffectivelyExcluded;
      const isNaked = summary.nakedSingleBubbleId === b.id;
      const displaySlots =
        cand.isAssigned && summary.assignedOrder ? summary.assignedOrder : b.slots;
      const hasMultiplePerms = cand.permutations.length > 1;
      const isExpanded = state.expandedPermBubbleId === b.id;
      const useLineRef =
        summary.assignedBubbleId === null && summary.openPermutationCount > 0;
      const refTotal = useLineRef ? summary.openPermutationCount : cand.viableOrderCount;
      const permRatioLabel = `${cand.openOrderCount}/${refTotal}`;
      const sevCls =
        cand.eval.severity === 'hard'
          ? 'is-hard-conflict'
          : cand.eval.severity === 'soft'
            ? 'is-soft-conflict'
            : 'is-ok';
      const exclCls = isExcluded
        ? `is-excluded is-excl-${cand.effectiveExclusionCertainty ?? 'assumption'}`
        : '';
      const isPartial =
        !isExcluded && cand.viableOrderCount > 1 && cand.openOrderCount < cand.viableOrderCount;

      const titleParts: string[] = [];
      if (cand.isAssigned) {
        titleParts.push(
          `Aktiv in ${lineTag} (${displaySlots.join('+')})`,
        );
      } else if (isExcluded) {
        titleParts.push(
          `Ausgeschlossen (${certaintyLabel(cand.effectiveExclusionCertainty ?? 'assumption')})`,
        );
      } else if (cand.eval.bestConflicts.length > 0) {
        titleParts.push(cand.eval.bestConflicts.map((c) => c.message).join(' · '));
      } else {
        titleParts.push(
          useLineRef
            ? `${cand.openOrderCount} von ${refTotal} offenen Anordnungen in ${lineTag}`
            : `${cand.openOrderCount}/${cand.viableOrderCount} Anordnungen kompatibel`,
        );
      }
      if (isNaked) titleParts.push('Naked Single: letzte offene Bubble!');

      return `<div class="split-bubble-chip ${orientation === 'H' ? 'is-h' : 'is-v'} ${sevCls} ${exclCls} ${cand.isAssigned ? 'is-active' : ''} ${isNaked ? 'is-naked-single' : ''} ${isPartial ? 'is-partial' : ''}" data-ctx-excl-line-orient="${orientation}" data-ctx-excl-line-idx="${lineIndex}" data-ctx-excl-line-bid="${esc(b.id)}">
        <button type="button" class="split-main-btn" data-assign-line-orient="${orientation}" data-assign-line-idx="${lineIndex}" data-assign-line-bid="${esc(b.id)}" data-assign-line-active="${cand.isAssigned ? '1' : '0'}" title="${esc(titleParts.join(' · '))}">
          <span class="split-label">${esc(displaySlots.join('+'))}</span>
          ${isNaked ? '<span class="naked-badge">1!</span>' : ''}
          ${!isExcluded && cand.eval.severity !== 'none' ? '<span class="conflict-mark">!</span>' : ''}
        </button>
        ${
          hasMultiplePerms
            ? `<button type="button" class="split-perm-toggle ${isExpanded ? 'is-open' : ''}" data-toggle-perm-bubble="${esc(b.id)}" title="${useLineRef ? `${cand.openOrderCount} von ${refTotal} offenen Permutationen in ${lineTag} · ein-/ausklappen` : `${cand.openOrderCount}/${cand.viableOrderCount} Permutationen kompatibel · ein-/ausklappen`}">${permRatioLabel} ▾</button>`
            : ''
        }
        ${
          cand.isAssigned && hasMultiplePerms
            ? `<button type="button" class="split-rot-btn" data-cycle-line-orient="${orientation}" data-cycle-line-idx="${lineIndex}" title="Reihenfolge nur für ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} rotieren">↻</button>`
            : ''
        }
        <button type="button" class="split-excl-btn" data-excl-line-orient="${orientation}" data-excl-line-idx="${lineIndex}" data-excl-line-bid="${esc(b.id)}" title="${isExcluded ? 'Alle Ausschlüsse aufheben' : `Ganze Bubble für ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} ausschließen (${certaintyLabel(state.claimMode)})`}" aria-label="${isExcluded ? 'Wiederherstellen' : 'Ausschließen'}">${isExcluded ? '↺' : '×'}</button>
      </div>`;
    })
    .join('');

  const permStrips = sorted
    .filter(
      (cand) =>
        cand.permutations.length > 1 &&
        (state.expandedPermBubbleId === cand.bubble.id ||
          (cand.permutations.length <= 6 &&
            (cand.isAssigned ||
              summary.soleOpenBubbleId === cand.bubble.id ||
              (cand.openOrderCount > 0 && cand.openOrderCount < cand.viableOrderCount)))),
    )
    .map((cand) => {
      const assignedForThis = cand.isAssigned ? summary.assignedOrder : null;
      const permHeadRatio =
        summary.assignedBubbleId === null
          ? `${cand.openOrderCount}/${summary.openPermutationCount} in ${lineTag} offen`
          : `${cand.openOrderCount}/${cand.viableOrderCount} kompatibel`;
      return `<div class="perm-block">
        <span class="perm-block-head mono-num">${esc(cand.bubble.slots.join('+'))} Permutationen (${permHeadRatio}):</span>
        ${renderPermutationStrip(
          orientation,
          lineIndex,
          cand.bubble.id,
          cand.permutations,
          assignedForThis,
          summary,
          state.claimMode,
        )}
      </div>`;
    })
    .join('');

  const html = `<div class="inline-bubble-row">${mainRow}</div>${permStrips}`;
  let meta = '';
  if (summary.assignedBubbleId === null && summary.openPermutationCount === 1) {
    meta = `<span class="worldline-meta is-derivable">1!${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`;
  } else if (summary.openPermutationCount === 0) {
    meta = `<span class="worldline-meta is-dead">0!${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`;
  } else if (summary.assignedBubbleId === null && summary.commonUnpinnedSlots.length > 0) {
    meta = `<span class="worldline-meta is-derivable">${summary.openPermutationCount} Perm. · 📌${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`;
  } else if (summary.openPermutationCount < summary.totalPermutationCount || excludedCount > 0) {
    meta = `<span class="worldline-meta">${summary.openPermutationCount} Perm.${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`;
  }
  return { html, meta };
}

function renderAlignmentRuler(
  doc: PuzzleDocument,
  evalState: GridEvaluation,
  selectedCell: readonly [number, number],
  orientation: Orientation,
  maxLen: number,
  activePos: number | null,
): string {
  const [selRow, selCol] = selectedCell;
  const { rows, cols } = doc.setup;
  const barrierSet = new Set(
    orientation === 'H' ? doc.setup.hBarriers : doc.setup.vBarriers,
  );
  const colTemplate = `repeat(${maxLen}, minmax(24px, 1fr))`;

  const renderSlotCell = (
    posVal: number,
    slotIndex: number,
    showBoard: boolean,
    delta: number,
  ): string => {
    const isActiveSlot = activePos === posVal;
    const classes = ['pos-ruler-slot'];
    let text = '';
    let title =
      posVal > 0
        ? `An Stelle ${posVal} vom Wortanfang ausrichten`
        : `An Stelle ${posVal} (${Math.abs(posVal)}. von hinten) ausrichten`;

    if (isActiveSlot) {
      classes.push('is-active-pos');
      title += ' (erneut tippen → Auto)';
    }

    if (showBoard) {
      const br = orientation === 'H' ? selRow : selRow + delta;
      const bc = orientation === 'H' ? selCol + delta : selCol;
      if (br < 0 || br >= rows || bc < 0 || bc >= cols) {
        classes.push('is-oob');
        text = '·';
        title += ' · außerhalb des Gitters';
      } else {
        const k = cellKey(br, bc);
        const entries = evalState.letters[k] ?? [];
        const sameOrient = entries.find((e) => e.orientation === orientation);
        const placedLetter = sameOrient?.letter ?? entries[0]?.letter;
        const fixedLetter = doc.setup.fixedLetters[k];
        text = placedLetter ?? fixedLetter ?? '';
        if (fixedLetter && (!placedLetter || placedLetter === fixedLetter)) {
          classes.push('is-fixed');
        }
        if (delta === 0) {
          classes.push('is-selected');
        }
        if (slotIndex < maxLen - 1 && barrierSet.has(k)) {
          classes.push('has-board-barrier');
        }
      }
    }

    return `<button type="button" class="${classes.join(' ')}" data-char-pos="${orientation}:${posVal}" data-char-active="${isActiveSlot ? '1' : '0'}" title="${esc(title)}" aria-pressed="${isActiveSlot}">${esc(text)}</button>`;
  };

  const forwardActive = activePos !== null && activePos > 0;
  const backwardActive = activePos !== null && activePos < 0;

  const forwardSlotsHtml = Array.from({ length: maxLen }, (_, idx) => {
    const posVal = idx + 1;
    const delta = forwardActive ? posVal - activePos : 0;
    return renderSlotCell(posVal, idx, forwardActive, delta);
  }).join('');

  const numsHtml = Array.from({ length: maxLen }, (_, idx) => {
    const fwd = idx + 1;
    const bwd = -(maxLen - idx);
    return `<div class="pos-ruler-num">
      <span class="pos-num-top ${activePos === fwd ? 'is-active' : ''}">${fwd}</span>
      <span class="pos-num-bot ${activePos === bwd ? 'is-active' : ''}">−${maxLen - idx}</span>
    </div>`;
  }).join('');

  const backwardSlotsHtml = Array.from({ length: maxLen }, (_, idx) => {
    const fromEnd = maxLen - idx;
    const posVal = -fromEnd;
    const delta = backwardActive ? -activePos - fromEnd : 0;
    return renderSlotCell(posVal, idx, backwardActive, delta);
  }).join('');

  return `<div class="pos-ruler-wrap" aria-label="Zeichenstellen-Ausrichtung ${orientation === 'H' ? 'Horizontal' : 'Vertikal'}">
    <button type="button" class="pos-btn pos-ruler-auto ${activePos === null ? 'is-active' : ''}" data-char-pos="${orientation}:auto" title="Automatisch (Slot / frei)">Auto</button>
    <div class="pos-ruler-grid">
      <div class="pos-ruler-row is-forward" style="grid-template-columns: ${colTemplate};" title="Vorwärts ab Wortanfang ausrichten">
        ${forwardSlotsHtml}
      </div>
      <div class="pos-ruler-nums" style="grid-template-columns: ${colTemplate};">
        ${numsHtml}
      </div>
      <div class="pos-ruler-row is-backward" style="grid-template-columns: ${colTemplate};" title="Rückwärts ab Wortende ausrichten">
        ${backwardSlotsHtml}
      </div>
    </div>
  </div>`;
}

function renderCandidateList(
  candidates: readonly PlacementCandidate[],
  placedWordIds: ReadonlySet<string>,
  orientation: Orientation,
  wordMap: ReadonlyMap<string, WordEntry>,
  claimMode: ClaimCertainty,
  isViewFiltered: boolean,
): { readonly html: string; readonly meta: string } {
  if (candidates.length === 0) {
    return {
      html: `<p class="muted small">Keine passenden Wörter für diese Stelle / Filter.</p>`,
      meta: '',
    };
  }

  const alreadyPlacedHere = candidates.some((c) => c.isAlreadyPlacedHere);
  const openCandidates = candidates.filter(
    (c) =>
      !c.exclusion &&
      c.severity !== 'hard' &&
      !(placedWordIds.has(c.word.id) && !c.isAlreadyPlacedHere),
  );
  const excludedCount = candidates.filter(
    (c) => c.exclusion !== null && c.exclusion !== undefined,
  ).length;
  const nakedSingleKey =
    !isViewFiltered && !alreadyPlacedHere && openCandidates.length === 1
      ? `${openCandidates[0]!.word.id}@${openCandidates[0]!.startRow},${openCandidates[0]!.startCol}`
      : null;

  const html = `<div class="candidate-list">
    ${candidates
      .map((cand) => {
        const isPlacedElsewhere = placedWordIds.has(cand.word.id) && !cand.isAlreadyPlacedHere;
        const excl = cand.exclusion ?? null;
        const isExcluded = excl !== null;
        const isNaked = nakedSingleKey === `${cand.word.id}@${cand.startRow},${cand.startCol}`;
        const sevCls =
          cand.severity === 'hard'
            ? 'is-hard-conflict'
            : cand.severity === 'soft'
              ? 'is-soft-conflict'
              : 'is-ok';
        const cls = [
          'candidate-item',
          orientation === 'H' ? 'is-h' : 'is-v',
          sevCls,
          isExcluded ? `is-excluded is-excl-${excl!.certainty}` : '',
          cand.isAlreadyPlacedHere ? 'is-placed-here' : '',
          isPlacedElsewhere ? 'is-placed-elsewhere' : '',
          isNaked ? 'is-naked-single' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const crossNames = cand.clusterPlacements
          .filter((cp) => cp.wordId !== cand.word.id)
          .map((cp) => wordMap.get(cp.wordId)?.text ?? cp.wordId);
        const crossBadge =
          cand.crossCount > 0
            ? `<span class="cross-badge" title="Wird mitplatziert: ${esc(crossNames.join(', '))}">⛓ +${cand.crossCount}</span>`
            : '';
        const statusBadge = cand.isAlreadyPlacedHere
          ? `<span class="badge badge-ok">× entfernen</span>`
          : isExcluded
            ? `<span class="badge badge-excl is-excl-${excl!.certainty}">✕ ${certaintyLabel(excl!.certainty)}</span>`
            : isNaked
              ? `<span class="naked-badge">1!</span>`
              : isPlacedElsewhere
                ? `<span class="badge badge-warn">woanders</span>`
                : '';
        const conflictText = cand.conflicts.map((c) => c.message).slice(0, 2).join(' · ');
        const conflictReason = cand.hasConflict
          ? `<div class="candidate-conflict-msg">${esc(conflictText)}</div>`
          : '';

        const exclBtn = !cand.isAlreadyPlacedHere
          ? `<button type="button" class="cand-excl-btn ${isExcluded ? 'is-restore' : ''}" data-exclude-word="${esc(cand.word.id)}" data-exclude-row="${cand.startRow}" data-exclude-col="${cand.startCol}" title="${isExcluded ? 'Ausschluss aufheben' : `Ausschließen (${certaintyLabel(claimMode)})`}" aria-label="${isExcluded ? 'Wiederherstellen' : 'Ausschließen'}">${isExcluded ? '↺' : '×'}</button>`
          : '';

        return `<div class="candidate-split ${isExcluded ? `is-excl-${excl!.certainty}` : ''} ${isNaked ? 'is-naked-single' : ''}" data-ctx-word="${cand.isAlreadyPlacedHere ? '' : esc(cand.word.id)}" data-ctx-row="${cand.startRow}" data-ctx-col="${cand.startCol}">
          <button type="button" class="${cls}" data-cand-word="${esc(cand.word.id)}" data-cand-row="${cand.startRow}" data-cand-col="${cand.startCol}" data-cand-here="${cand.isAlreadyPlacedHere ? '1' : '0'}" title="${cand.isAlreadyPlacedHere ? 'Antippen zum Entfernen' : esc(conflictText || `${cand.word.text} platzieren`)}">
            <div class="candidate-top">
              <strong class="candidate-word">${esc(cand.word.text)}</strong>
              <span class="candidate-meta">${cand.word.length}${orientation}</span>
              ${crossBadge}
              ${statusBadge}
            </div>
            ${conflictReason}
          </button>
          ${exclBtn}
        </div>`;
      })
      .join('')}
  </div>`;

  const meta =
    excludedCount > 0 || (!isViewFiltered && !alreadyPlacedHere && openCandidates.length <= 1)
      ? `<span class="worldline-meta ${!isViewFiltered && openCandidates.length === 1 ? 'is-derivable' : openCandidates.length === 0 ? 'is-dead' : ''}">${openCandidates.length} offen${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`
      : '';
  return { html, meta };
}

function renderLogicMatrixTable(
  state: StoreState,
  orient: Orientation,
  showHeader: boolean,
): string {
  const { doc, matrixPermTarget } = state;
  const lineCount = orient === 'H' ? doc.setup.rows : doc.setup.cols;
  const orientBubbles = sortBubblesCanonical(
    doc.bubbles.filter((b) => b.orientation === orient),
  );
  const subHead = showHeader
    ? `<div class="lm-section-head">
         <span class="orient-badge ${orient === 'H' ? 'is-h' : 'is-v'}">${orient === 'H' ? 'Horizontal' : 'Vertikal'}</span>
       </div>`
    : '';

  if (orientBubbles.length === 0) {
    return `<div class="lm-section-block">
      ${subHead}
      <p class="muted small">Keine ${orient === 'H' ? 'horizontalen' : 'vertikalen'} Bubbles angelegt.</p>
    </div>`;
  }

  let permDrawerHtml = '';
  if (matrixPermTarget && matrixPermTarget.orientation === orient) {
    const summary = summarizeLineWorldlines(
      doc,
      matrixPermTarget.orientation,
      matrixPermTarget.lineIndex,
    );
    const cand = summary.candidates.find((c) => c.bubble.id === matrixPermTarget.bubbleId);
    if (cand) {
      const assignedForThis = cand.isAssigned ? summary.assignedOrder : null;
      const drawerLineTag = `${orient === 'H' ? 'Z' : 'S'}${matrixPermTarget.lineIndex + 1}`;
      const drawerRatio =
        summary.assignedBubbleId === null
          ? `${cand.openOrderCount}/${summary.openPermutationCount} in ${drawerLineTag} offen`
          : `${cand.openOrderCount}/${cand.viableOrderCount} kompatibel`;
      permDrawerHtml = `<div class="lm-perm-drawer">
        <div class="lm-perm-drawer-head">
          <strong class="mono-num">${drawerLineTag} × ${esc(cand.bubble.slots.join('+'))} (${drawerRatio})</strong>
          <button type="button" class="btn btn-ghost btn-xs" data-close-perm-drawer="1">×</button>
        </div>
        ${renderPermutationStrip(
          orient,
          matrixPermTarget.lineIndex,
          cand.bubble.id,
          cand.permutations,
          assignedForThis,
          summary,
          state.claimMode,
        )}
      </div>`;
    }
  }

  const rowsHtml = Array.from({ length: lineCount }, (_, idx) => {
    const summary = summarizeLineWorldlines(doc, orient, idx);
    const cert = doc.lineBubbleCertainty?.[orient][idx] ?? 'assumption';
    const cellsHtml = summary.candidates
      .map((cand) => {
        const b = cand.bubble;
        const isAssigned = cand.isAssigned;
        const isExcluded = cand.isEffectivelyExcluded;
        const isImpossible = cand.viableOrderCount === 0 && !isAssigned && !isExcluded;
        const isNaked = summary.nakedSingleBubbleId === b.id;
        const isPartial =
          !isAssigned &&
          !isExcluded &&
          !isImpossible &&
          cand.viableOrderCount > 1 &&
          cand.openOrderCount < cand.viableOrderCount;
        const isPermTarget =
          matrixPermTarget?.orientation === orient &&
          matrixPermTarget.lineIndex === idx &&
          matrixPermTarget.bubbleId === b.id;

        let symbol = '·';
        let cls = 'lm-cell';
        const lineTag = `${orient === 'H' ? 'Z' : 'S'}${idx + 1}`;
        let title = `${lineTag} × ${b.slots.join('+')}`;

        if (isAssigned) {
          symbol = '✓';
          cls += ` is-assigned is-cert-${cert}`;
          title += ` · zugewiesen (${(summary.assignedOrder ?? b.slots).join('+')})`;
        } else if (isExcluded) {
          symbol = '✕';
          cls += ` is-excluded is-excl-${cand.effectiveExclusionCertainty ?? 'assumption'}`;
          title += ` · ausgeschlossen (${certaintyLabel(cand.effectiveExclusionCertainty ?? 'assumption')})`;
        } else if (isImpossible) {
          symbol = '—';
          cls += ' is-impossible';
          title += ' · strukturell unmöglich';
        } else if (isNaked) {
          symbol = '1!';
          cls += ' is-open is-naked-single';
          title += ' · Naked Single (letzte offene Permutation)';
        } else if (summary.soleOpenBubbleId === b.id && cand.openOrderCount > 1) {
          const refTotal =
            summary.assignedBubbleId === null && summary.openPermutationCount > 0
              ? summary.openPermutationCount
              : cand.viableOrderCount;
          symbol = isPartial ? `${cand.openOrderCount}/${refTotal}` : `${cand.openOrderCount}p`;
          cls += isPartial ? ' is-open is-partial' : ' is-open';
          title += ` · einziges offenes Set, noch ${cand.openOrderCount} Permutationen offen`;
        } else if (isPartial) {
          const useLineRef =
            summary.assignedBubbleId === null && summary.openPermutationCount > 0;
          const refTotal = useLineRef ? summary.openPermutationCount : cand.viableOrderCount;
          symbol = `${cand.openOrderCount}/${refTotal}`;
          cls += ' is-open is-partial';
          title += useLineRef
            ? ` · ${cand.openOrderCount} von ${refTotal} offenen Permutationen in ${lineTag}`
            : ` · ${cand.openOrderCount} von ${cand.viableOrderCount} Permutationen kompatibel`;
        } else {
          symbol = cand.eval.severity === 'soft' ? '!' : '·';
          cls += cand.eval.severity === 'soft' ? ' is-open is-soft' : ' is-open';
          title +=
            cand.eval.severity === 'soft'
              ? ' · weicher Konflikt mit Vermutung'
              : ` · offen (${cand.openOrderCount} Anordnung${cand.openOrderCount === 1 ? '' : 'en'})`;
        }
        if (isPermTarget) cls += ' is-perm-selected';

        return `<td>
          <button type="button" class="${cls}" ${isImpossible ? 'disabled' : ''} data-lm-orient="${orient}" data-lm-idx="${idx}" data-lm-bid="${esc(b.id)}" data-lm-assigned="${isAssigned ? '1' : '0'}" title="${esc(title)}" aria-label="${esc(title)}">${symbol}</button>
        </td>`;
      })
      .join('');

    const axis = orient === 'H' ? 'S' : 'Z';
    const commonTip = summary.commonUnpinnedSlots
      .map((s) => `${s.length}er (${axis}${s.start + 1}–${axis}${s.end + 1})`)
      .join(', ');
    const openCls =
      summary.assignedBubbleId !== null
        ? 'is-done'
        : summary.openPermutationCount === 0
          ? 'is-dead'
          : summary.openPermutationCount === 1 || summary.commonUnpinnedSlots.length > 0
            ? 'is-derivable'
            : '';
    const openLabel =
      summary.assignedBubbleId !== null
        ? '✓'
        : summary.openPermutationCount === 0
          ? '0!'
          : summary.openPermutationCount === 1
            ? '1!'
            : `${summary.openPermutationCount}p`;
    const openTitle =
      summary.assignedBubbleId !== null
        ? 'Zugewiesen'
        : summary.openPermutationCount === 0
          ? 'Widerspruch: 0 offene Permutationen'
          : summary.openPermutationCount === 1
            ? 'Ableitbar: genau 1 Permutation übrig'
            : summary.commonUnpinnedSlots.length > 0
              ? `${summary.openPermutationCount} Permutationen offen · ableitbar: ${commonTip}`
              : `${summary.openPermutationCount} von ${summary.totalPermutationCount} Permutationen offen`;

    return `<tr>
      <th scope="row" class="lm-sticky-col">
        <button type="button" class="lm-line-btn" data-lm-select-orient="${orient}" data-lm-select-idx="${idx}" title="${orient === 'H' ? 'Zeile' : 'Spalte'} ${idx + 1} im Gitter öffnen">
          ${orient === 'H' ? 'Z' : 'S'}${idx + 1}
        </button>
      </th>
      ${cellsHtml}
      <td class="mono-num lm-open-col ${openCls}" title="${esc(openTitle)}">${openLabel}</td>
    </tr>`;
  }).join('');

  return `<div class="lm-section-block">
    ${subHead}
    ${permDrawerHtml}
    <div class="matrix-scroll" data-scroll-key="placement-matrix-${orient}">
      <table class="logic-matrix-table">
        <thead>
          <tr>
            <th class="lm-sticky-col">${orient === 'H' ? 'Z' : 'S'}</th>
            ${orientBubbles
              .map(
                (b) => `<th>
                  <div class="lm-drag-header ${orient === 'H' ? 'is-h' : 'is-v'}" data-drag-bubble="${esc(b.id)}" data-drag-bubble-orient="${b.orientation}" data-drag-bubble-label="${esc(b.slots.join('+'))}" title="Auf ${orient === 'H' ? 'Zeile' : 'Spalte'} ziehen">
                    <span class="bubble-drag-grip" aria-hidden="true">⠿</span>
                    <span class="mono-num">${esc(b.slots.join('+'))}</span>
                  </div>
                </th>`,
              )
              .join('')}
            <th>Offen</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </div>`;
}

function renderLogicMatrix(
  state: StoreState,
  visibleOrientations: readonly Orientation[],
): string {
  const { placementMatrixMode: mode } = state;
  const toolbarHtml = `<div class="logic-matrix-toolbar">
    <div class="tool-pills">
      <button type="button" class="pill-btn pill-sm ${mode === 'exclude' ? 'is-active is-mode-excl' : ''}" data-matrix-mode="exclude">✕ Ausschließen</button>
      <button type="button" class="pill-btn pill-sm ${mode === 'assign' ? 'is-active is-mode-assign' : ''}" data-matrix-mode="assign">✓ Zuweisen</button>
      <button type="button" class="pill-btn pill-sm ${mode === 'perms' ? 'is-active is-mode-perms' : ''}" data-matrix-mode="perms">⊞ Perm.</button>
    </div>
  </div>`;

  const showHeaders = visibleOrientations.length > 1;
  return `<div class="logic-matrix-wrap">
    ${toolbarHtml}
    <p class="muted small lm-legend">Kopfzeile ins Gitter ziehen · <code>—</code> unmöglich · <code>✕</code> aus · <code>2/3</code> Perm. offen · <code>1!</code> eindeutig · Rechtsklick schließt aus</p>
    ${visibleOrientations.map((o) => renderLogicMatrixTable(state, o, showHeaders)).join('')}
  </div>`;
}

export function renderPlacementView(
  container: HTMLElement,
  state: StoreState,
  cb: PlacementViewCallbacks,
): void {
  const {
    doc,
    selectedCell,
    placementTab,
    filter,
    cellCharPosH,
    cellCharPosV,
    activeOrientation,
  } = state;
  const evalState = evaluateGridState(doc);
  const { victory } = evalState;
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  const placedMap = new Map(doc.placements.map((p) => [p.wordId, p]));
  const placedIds = new Set(placedMap.keys());
  const clusters = buildAnchorClusters(doc.setup.words, doc.links);

  const visibleOrientations: readonly Orientation[] =
    activeOrientation === 'both' ? ['V', 'H'] : [activeOrientation];
  const orientBubblesCount = doc.bubbles.filter((b) =>
    visibleOrientations.includes(b.orientation),
  ).length;

  const candidateLookup = new Map<string, PlacementCandidate>();
  const slotSectionsHtml = selectedCell
    ? visibleOrientations
        .map((orient) => {
          const charPos = orient === 'H' ? cellCharPosH : cellCharPosV;
          const opts = getCellSlotOptions(
            doc,
            selectedCell[0],
            selectedCell[1],
            orient,
            filter.pattern,
            charPos,
          );
          for (const c of opts.candidates) {
            candidateLookup.set(`${c.word.id}@${c.startRow},${c.startCol}`, c);
          }
          const orientWords = doc.setup.words.filter((w) => w.orientation === orient);
          const maxLen = Math.max(1, ...orientWords.map((w) => w.length));
          const lineIdx = orient === 'H' ? selectedCell[0] : selectedCell[1];
          const cellPos = orient === 'H' ? selectedCell[1] : selectedCell[0];
          const bPicker = renderBubblePickerForLine(orient, lineIdx, state);
          const pinnableSlots =
            opts.bubble === null ||
            (doc.pinnedSlots ?? []).some(
              (p) => p.orientation === orient && p.lineIndex === lineIdx,
            )
              ? getLinePinnableSlots(doc, orient, lineIdx, cellPos)
              : [];
          const axis = orient === 'H' ? 'S' : 'Z';
          const pinRowHtml =
            pinnableSlots.length > 0
              ? `<div class="pin-slot-row">
                   <span class="muted small">Slots pinnen:</span>
                   <div class="pin-slot-chips">
                     ${pinnableSlots
                       .map((slot) => {
                         const rangeLabel = `${axis}${slot.start + 1}–${axis}${slot.end + 1}`;
                         const cls = [
                           'pin-slot-btn',
                           orient === 'H' ? 'is-h' : 'is-v',
                           slot.isPinned ? 'is-pinned' : '',
                           slot.inAllOpenPerms ? 'is-common' : '',
                         ]
                           .filter(Boolean)
                           .join(' ');
                         const tip = slot.isPinned
                           ? `Pin ${slot.length}er (${rangeLabel}) lösen`
                           : slot.inAllOpenPerms
                             ? `Gilt in allen offenen Permutationen — pinnen (${rangeLabel})`
                             : `Slot ${slot.length}er (${rangeLabel}) pinnen`;
                         return `<button type="button" class="${cls}" data-pin-slot="${orient}:${lineIdx}:${slot.start}:${slot.length}" title="${esc(tip)}">
                           📌 ${slot.length}er · ${rangeLabel}${slot.isPinned ? ' ×' : ''}
                         </button>`;
                       })
                       .join('')}
                   </div>
                 </div>`
              : '';
          const cList = renderCandidateList(
            opts.candidates,
            placedIds,
            orient,
            wordMap,
            state.claimMode,
            filter.pattern.trim().length > 0 || charPos !== null,
          );
          const slotTag =
            opts.slotLength !== null
              ? opts.bubble !== null
                ? ` · Slot ${opts.slotLength}er (ab ${axis}${(opts.slotStart ?? 0) + 1})`
                : ` · Pin ${opts.slotLength}er (ab ${axis}${(opts.slotStart ?? 0) + 1})`
              : ' · frei';
          const posLabel =
            charPos !== null
              ? ` · Stelle ${charPos > 0 ? `+${charPos}` : charPos}`
              : slotTag;
          const title =
            orient === 'H'
              ? `Horizontal · Z${selectedCell[0] + 1}${posLabel}`
              : `Vertikal · S${selectedCell[1] + 1}${posLabel}`;
          return `<section class="slot-section ${orient === 'H' ? 'is-h' : 'is-v'}">
            <div class="slot-section-head">
              <strong class="${orient === 'H' ? 'is-h-title' : 'is-v-title'}">${title}</strong>
              <div class="slot-head-right">
                ${bPicker.meta}
                ${cList.meta}
                ${opts.bubble ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-line-btn="${orient}:${lineIdx}">Bubble ×</button>` : ''}
              </div>
            </div>
            ${renderAlignmentRuler(doc, evalState, selectedCell, orient, maxLen, charPos)}
            ${bPicker.html}
            ${pinRowHtml}
            ${cList.html}
          </section>`;
        })
        .join('')
    : '';

  const wordsInSelectedCell = selectedCell
    ? [...(evalState.letters[`${selectedCell[0]},${selectedCell[1]}`] ?? [])].sort((a, b) =>
        a.orientation === b.orientation ? 0 : a.orientation === 'V' ? -1 : 1,
      )
    : [];

  let coupleCandidate: { readonly label: string } | null = null;
  if (selectedCell) {
    const hEntry = wordsInSelectedCell.find((e) => e.orientation === 'H');
    const vEntry = wordsInSelectedCell.find((e) => e.orientation === 'V');
    if (hEntry && vEntry && hEntry.letter === vEntry.letter) {
      const ph = placedMap.get(hEntry.wordId);
      const pv = placedMap.get(vEntry.wordId);
      if (ph && pv) {
        const hi = selectedCell[1] - ph.col;
        const vi = selectedCell[0] - pv.row;
        const lid = makeWordLinkId(hEntry.wordId, vEntry.wordId, hi, vi);
        if (!doc.links.some((l) => l.id === lid)) {
          const hw = wordMap.get(hEntry.wordId)?.text ?? hEntry.wordId;
          const vw = wordMap.get(vEntry.wordId)?.text ?? vEntry.wordId;
          coupleCandidate = { label: `${hw} × ${vw} (${hEntry.letter})` };
        }
      }
    }
  }

  const victoryBannerHtml = victory.solved
    ? `<div class="victory-banner">
         <strong>🎉 Rätsel gelöst!</strong>
         <span>Alle ${victory.totalH} horizontalen und ${victory.totalV} vertikalen Wörter sind konfliktfrei platziert.</span>
       </div>`
    : '';

  const conflictSummaryHtml =
    evalState.conflicts.length > 0
      ? `<div class="conflict-summary">
           <strong>⚠ ${evalState.conflicts.length} ${evalState.conflicts.length === 1 ? 'Konflikt' : 'Konflikte'}:</strong>
           <ul>
             ${evalState.conflicts
               .slice(0, 5)
               .map((c) => `<li>${esc(c.message)}</li>`)
               .join('')}
           </ul>
           ${evalState.conflicts.length > 5 ? `<span class="small muted">… und ${evalState.conflicts.length - 5} weitere</span>` : ''}
         </div>`
      : '';

  const clusterChipsHtml =
    clusters.length > 0
      ? `<div class="tray-cluster-section">
           <span class="muted small">Anker-Cluster ins Gitter ziehen:</span>
           <div class="tray-chip-grid">
             ${clusters
               .map((cl) => {
                 const anchor = cl.members[0];
                 const anchorWord = anchor ? wordMap.get(anchor.wordId) : undefined;
                 if (!anchor || !anchorWord) return '';
                 const label = cl.members
                   .map((m) => wordMap.get(m.wordId)?.text ?? m.wordId)
                   .join(' × ');
                 return `<div class="tray-cluster-chip ${cl.isConsistent ? '' : 'is-conflict'}" data-grid-word-drag="${esc(anchor.wordId)}" data-grid-word-orient="${anchor.orientation}" data-grid-word-text="${esc(anchorWord.text)}">
                   <span>⛓ ${esc(label)}</span>
                 </div>`;
               })
               .join('')}
           </div>
         </div>`
      : '';

  const cellTabHtml = !selectedCell
    ? `<div class="empty-hint">
         <p><strong>Tippe auf eine Zelle im Gitter</strong>, um Zeichenstelle, Bubbles, Permutationen und Wort-Kandidaten zu sehen.</p>
         <p class="muted small">Oben filterst du auf <strong>Vertikal</strong> oder <strong>Horizontal</strong> — erneutes Antippen hebt den Filter auf und zeigt beide. Mit <strong>×</strong> rechts am Chip (oder Rechtsklick) streichst du Weltlinien.</p>
       </div>
       ${clusterChipsHtml}`
    : `<div class="cell-inspector">
         <div class="cell-inspector-head">
           <span class="mono-tag">Z${selectedCell[0] + 1} · S${selectedCell[1] + 1}</span>
           <input type="text" id="placement-pattern-input" class="pattern-input-sm" placeholder="Filter (z. B. ?A?)" value="${esc(filter.pattern)}" />
         </div>

         ${
           wordsInSelectedCell.length > 0
             ? `<div class="placed-here-box">
                  ${wordsInSelectedCell
                    .map((entry) => {
                      const w = wordMap.get(entry.wordId);
                      const p = placedMap.get(entry.wordId);
                      const cert: ClaimCertainty = p?.certainty ?? 'assumption';
                      return `<div class="placed-here-row">
                        <button type="button" class="placed-deselect-btn ${entry.orientation === 'H' ? 'is-h' : 'is-v'}" data-deselect-word="${esc(entry.wordId)}" title="Tippen zum Entfernen">
                          <span class="orient-badge ${entry.orientation === 'H' ? 'is-h' : 'is-v'}">${entry.orientation}</span>
                          <strong>${esc(w?.text ?? entry.wordId)}</strong>
                          <span class="muted">×</span>
                        </button>
                        <button type="button" class="cert-cycle-btn is-cert-${cert}" data-cycle-cert="${esc(entry.wordId)}" title="Status wechseln (Fact / Vermutung / Backtrack)">
                          ${certaintyIcon(cert)} ${certaintyLabel(cert)}
                        </button>
                      </div>`;
                    })
                    .join('')}
                  ${
                    coupleCandidate
                      ? `<button type="button" class="btn btn-accent btn-sm couple-btn" id="btn-couple-cell">
                           ⛓ Cluster koppeln: ${esc(coupleCandidate.label)}
                         </button>`
                      : ''
                  }
                </div>`
             : ''
         }

         ${slotSectionsHtml}
       </div>`;

  const bubblesTabHtml =
    doc.bubbles.length === 0
      ? `<div class="empty-hint">
           <p>Noch keine Kombinatorik-Bubbles angelegt.</p>
           <button type="button" class="btn btn-secondary btn-sm" id="jump-to-bubbles">Zu 2. Bubbles →</button>
         </div>`
      : `<div class="tray-bubbles-list">
           ${renderLogicMatrix(state, visibleOrientations)}
         </div>`;

  container.innerHTML = `<div class="workspace-grid placement-layout">
    <section class="card grid-card">
      <div class="card-head">
        <h2>4. Placement</h2>
        <div class="status-pills">
          <span class="badge ${victory.placedV === victory.totalV ? 'badge-ok' : ''}">V ${victory.placedV}/${victory.totalV}</span>
          <span class="badge ${victory.placedH === victory.totalH ? 'badge-ok' : ''}">H ${victory.placedH}/${victory.totalH}</span>
          <span class="badge ${victory.conflictCount === 0 ? 'badge-ok' : 'badge-err'}">${victory.conflictCount === 0 ? '0 Konflikte' : `${victory.conflictCount} ${victory.conflictCount === 1 ? 'Konflikt' : 'Konflikte'}`}</span>
          <div class="placement-bin-drop" id="placement-trash-bin" data-trash-drop="1" title="Platziertes Wort oder Kreuz hierher ziehen zum Entfernen" aria-label="Papierkorb zum Entfernen">🗑 Papierkorb</div>
          <button type="button" class="btn btn-ghost btn-xs" id="placement-clear-btn" ${doc.placements.length === 0 ? 'disabled' : ''}>Gitter leeren</button>
        </div>
      </div>

      ${victoryBannerHtml}
      <div id="placement-grid-host"></div>
      ${conflictSummaryHtml}
    </section>

    <aside class="card placement-tray">
      <div class="tray-tabs" role="tablist">
        <button type="button" class="pill-btn ${placementTab === 'cell' ? 'is-active' : ''}" data-ptab="cell">
          ${selectedCell ? `Z${selectedCell[0] + 1}·S${selectedCell[1] + 1}` : 'Zelle'}
        </button>
        <button type="button" class="pill-btn ${placementTab === 'bubbles' ? 'is-active' : ''}" data-ptab="bubbles">Bubbles (${orientBubblesCount})</button>
      </div>
      <div class="tray-body" data-scroll-key="placement-tray">
        ${placementTab === 'cell' ? cellTabHtml : bubblesTabHtml}
      </div>
    </aside>
  </div>`;

  const gridHost = container.querySelector<HTMLElement>('#placement-grid-host');
  let activeGhost: PlacementCandidate | null = null;
  let activeHighlightLine: {
    readonly orientation: Orientation;
    readonly index: number;
    readonly conflict: boolean;
  } | null = null;

  const setWordDragging = (dragging: boolean): void => {
    container.querySelector('.placement-layout')?.classList.toggle('is-word-dragging', dragging);
  };

  const paintGrid = (): void => {
    if (!gridHost) return;
    const prevScroller = gridHost.querySelector<HTMLElement>('.puzzle-grid-scroll');
    const prevLeft = prevScroller?.scrollLeft ?? 0;
    const prevTop = prevScroller?.scrollTop ?? 0;
    renderGridCanvas(gridHost, doc, {
      mode: 'placement',
      orientationFacet: activeOrientation,
      selectedCell,
      ghostCandidate: activeGhost,
      highlightLine: activeHighlightLine,
      onCellClick: cb.onSelectCell,
      onClearLineBubble: cb.onClearLineBubble,
      onCycleLineBubbleOrder: cb.onCycleLineBubbleOrder,
      onTogglePinnedSlot: cb.onTogglePinnedSlot,
      onStartWordDrag: (cellEl, wordId, orientation, text, grabOffset) => {
        bindPointerDrag(
          cellEl,
          { kind: 'word', wordId, orientation, text, label: `${text} (${orientation})` },
          '[data-cell-drop], [data-trash-drop]',
          {
            onStart: () => {
              setWordDragging(true);
            },
            classifyTarget: (_payload, target) =>
              target.matches('[data-trash-drop]') ? 'invalid' : 'neutral',
            onHover: (payload, target) => {
              if (payload.kind !== 'word') return;
              if (!target || target.matches('[data-trash-drop]')) {
                if (activeGhost !== null) {
                  activeGhost = null;
                  paintGrid();
                }
                return;
              }
              const [r, c] = (target.dataset['cellDrop'] ?? '0,0').split(',').map(Number);
              if (r !== undefined && c !== undefined) {
                const startR = orientation === 'V' ? r - grabOffset : r;
                const startC = orientation === 'H' ? c - grabOffset : c;
                activeGhost = evaluatePlacementCandidate(doc, payload.wordId, startR, startC);
                paintGrid();
              }
            },
            onDrop: (payload, target) => {
              setWordDragging(false);
              activeGhost = null;
              if (!target || payload.kind !== 'word') {
                paintGrid();
                return;
              }
              if (target.matches('[data-trash-drop]')) {
                cb.onRemovePlacement(payload.wordId, true);
                return;
              }
              const [r, c] = (target.dataset['cellDrop'] ?? '0,0').split(',').map(Number);
              if (r !== undefined && c !== undefined) {
                const startR = orientation === 'V' ? r - grabOffset : r;
                const startC = orientation === 'H' ? c - grabOffset : c;
                cb.onPlaceWord(payload.wordId, startR, startC);
              }
            },
            onCancel: () => {
              setWordDragging(false);
              activeGhost = null;
              paintGrid();
            },
          },
        );
      },
    });
    const nextScroller = gridHost.querySelector<HTMLElement>('.puzzle-grid-scroll');
    if (nextScroller) {
      nextScroller.scrollLeft = prevLeft;
      nextScroller.scrollTop = prevTop;
    }
  };

  paintGrid();

  container.querySelectorAll<HTMLButtonElement>('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () =>
      cb.onSetPlacementTab(btn.dataset['ptab'] as PlacementDrawerTab),
    );
  });

  container.querySelector('#placement-clear-btn')?.addEventListener('click', cb.onClearAllPlacements);
  container.querySelector('#jump-to-bubbles')?.addEventListener('click', cb.onGoBubbles);
  container.querySelector('#btn-couple-cell')?.addEventListener('click', () => {
    if (selectedCell) cb.onCoupleCellIntersection(selectedCell[0], selectedCell[1]);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-close-perm-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onSetMatrixPermTarget(null));
  });

  const inp = container.querySelector<HTMLInputElement>('#placement-pattern-input');
  inp?.addEventListener('input', () => {
    cb.onUpdateFilter({ pattern: inp.value });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-char-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, raw] = (btn.dataset['charPos'] ?? '').split(':');
      if (!orient) return;
      if (raw === 'auto' || btn.dataset['charActive'] === '1') {
        cb.onSetCharPos(orient as Orientation, null);
      } else {
        cb.onSetCharPos(orient as Orientation, Number(raw));
      }
    });
  });

  // Inline Bubble Split-Chips
  container.querySelectorAll<HTMLButtonElement>('[data-assign-line-bid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orient = btn.dataset['assignLineOrient'] as Orientation;
      const idx = Number(btn.dataset['assignLineIdx'] ?? '0');
      const bId = btn.dataset['assignLineBid']!;
      const isActive = btn.dataset['assignLineActive'] === '1';
      if (isActive) cb.onClearLineBubble(orient, idx);
      else cb.onAssignLineBubble(orient, idx, bId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-toggle-perm-bubble]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const bId = btn.dataset['togglePermBubble'];
      if (bId) cb.onToggleExpandedPermBubble(bId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cycle-line-idx]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const orient = btn.dataset['cycleLineOrient'] as Orientation | undefined;
      const idxRaw = btn.dataset['cycleLineIdx'];
      if (orient && idxRaw !== undefined) {
        cb.onCycleLineBubbleOrder(orient, Number(idxRaw));
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-excl-line-bid]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const orient = btn.dataset['exclLineOrient'] as Orientation;
      const idx = Number(btn.dataset['exclLineIdx'] ?? '0');
      const bId = btn.dataset['exclLineBid']!;
      cb.onToggleLineBubbleExclusion(orient, idx, bId);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-ctx-excl-line-bid]').forEach((chip) => {
    chip.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const orient = chip.dataset['ctxExclLineOrient'] as Orientation;
      const idx = Number(chip.dataset['ctxExclLineIdx'] ?? '0');
      const bId = chip.dataset['ctxExclLineBid']!;
      cb.onToggleLineBubbleExclusion(orient, idx, bId);
    });
  });

  // Per-Permutation Chips (in Cell Inspector & Logic Matrix Perm Drawer)
  const parseOrder = (raw: string | undefined): readonly number[] =>
    (raw ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);

  container.querySelectorAll<HTMLButtonElement>('[data-assign-perm-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orient = btn.dataset['assignPermOrient'] as Orientation;
      const idx = Number(btn.dataset['assignPermIdx'] ?? '0');
      const bId = btn.dataset['assignPermBid']!;
      const isActive = btn.dataset['assignPermActive'] === '1';
      const order = parseOrder(btn.dataset['assignPermOrder']);
      if (isActive) cb.onClearLineBubble(orient, idx);
      else cb.onAssignLineBubble(orient, idx, bId, order);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-excl-perm-order]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const orient = btn.dataset['exclPermOrient'] as Orientation;
      const idx = Number(btn.dataset['exclPermIdx'] ?? '0');
      const bId = btn.dataset['exclPermBid']!;
      const order = parseOrder(btn.dataset['exclPermOrder']);
      cb.onToggleLineBubbleOrderExclusion(orient, idx, bId, order);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-ctx-perm-order]').forEach((chip) => {
    chip.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const orient = chip.dataset['ctxPermOrient'] as Orientation;
      const idx = Number(chip.dataset['ctxPermIdx'] ?? '0');
      const bId = chip.dataset['ctxPermBid']!;
      const order = parseOrder(chip.dataset['ctxPermOrder']);
      cb.onToggleLineBubbleOrderExclusion(orient, idx, bId, order);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-clear-line-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, idxStr] = (btn.dataset['clearLineBtn'] ?? 'H:0').split(':');
      cb.onClearLineBubble(orient as Orientation, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pin-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, idxStr, startStr, lenStr] = (btn.dataset['pinSlot'] ?? 'H:0:0:0').split(':');
      cb.onTogglePinnedSlot(
        orient as Orientation,
        Number(idxStr),
        Number(startStr),
        Number(lenStr),
      );
    });
  });

  // Logic Matrix Events
  container.querySelectorAll<HTMLButtonElement>('[data-matrix-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cb.onSetMatrixMode(btn.dataset['matrixMode'] as PlacementMatrixMode);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-lm-select-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orient = btn.dataset['lmSelectOrient'] as Orientation;
      const idx = Number(btn.dataset['lmSelectIdx'] ?? '0');
      if (orient === 'H') cb.onSelectCell(idx, 0);
      else cb.onSelectCell(0, idx);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-lm-bid]').forEach((btn) => {
    const orient = btn.dataset['lmOrient'] as Orientation;
    const idx = Number(btn.dataset['lmIdx'] ?? '0');
    const bId = btn.dataset['lmBid']!;
    const isAssigned = btn.dataset['lmAssigned'] === '1';

    btn.addEventListener('click', () => {
      if (state.placementMatrixMode === 'assign') {
        if (isAssigned) cb.onClearLineBubble(orient, idx);
        else cb.onAssignLineBubble(orient, idx, bId);
      } else if (state.placementMatrixMode === 'perms') {
        cb.onSetMatrixPermTarget({ orientation: orient, lineIndex: idx, bubbleId: bId });
      } else {
        cb.onToggleLineBubbleExclusion(orient, idx, bId);
      }
    });
    btn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (!btn.disabled) {
        cb.onToggleLineBubbleExclusion(orient, idx, bId);
      }
    });
  });

  // Wort-Kandidaten: Tap platziert/entfernt, × / Rechtsklick schließt aus
  container.querySelectorAll<HTMLButtonElement>('[data-exclude-word]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const wordId = btn.dataset['excludeWord']!;
      const row = Number(btn.dataset['excludeRow'] ?? '0');
      const col = Number(btn.dataset['excludeCol'] ?? '0');
      cb.onToggleWordExclusion(wordId, row, col);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-ctx-word]').forEach((rowEl) => {
    const wordId = rowEl.dataset['ctxWord'];
    if (!wordId) return;
    rowEl.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const row = Number(rowEl.dataset['ctxRow'] ?? '0');
      const col = Number(rowEl.dataset['ctxCol'] ?? '0');
      cb.onToggleWordExclusion(wordId, row, col);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cand-word]').forEach((btn) => {
    const wordId = btn.dataset['candWord']!;
    const row = Number(btn.dataset['candRow'] ?? '0');
    const col = Number(btn.dataset['candCol'] ?? '0');
    const isHere = btn.dataset['candHere'] === '1';
    const cand = candidateLookup.get(`${wordId}@${row},${col}`) ?? null;

    btn.addEventListener('pointerenter', () => {
      activeGhost = cand;
      paintGrid();
    });
    btn.addEventListener('pointerleave', () => {
      activeGhost = null;
      paintGrid();
    });
    btn.addEventListener('click', () => {
      if (isHere) cb.onRemovePlacement(wordId, false);
      else cb.onPlaceWord(wordId, row, col);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-deselect-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wordId = btn.dataset['deselectWord'];
      if (wordId) cb.onRemovePlacement(wordId, false);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cycle-cert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wordId = btn.dataset['cycleCert'];
      if (!wordId) return;
      const cur: ClaimCertainty = placedMap.get(wordId)?.certainty ?? 'assumption';
      cb.onCyclePlacementCertainty(wordId, nextCertainty(cur));
    });
  });

  const resolveBubbleDropLine = (
    orientation: Orientation,
    target: HTMLElement | null,
  ): number | null => {
    if (!target) return null;
    const headRaw = target.dataset['lineDrop'];
    if (headRaw) {
      const [hOrient, hIdx] = headRaw.split(':');
      if (hOrient === orientation) return Number(hIdx);
    }
    const rowRaw = target.dataset['lineDropRow'];
    const colRaw = target.dataset['lineDropCol'];
    if (orientation === 'H' && rowRaw !== undefined) return Number(rowRaw);
    if (orientation === 'V' && colRaw !== undefined) return Number(colRaw);
    return null;
  };

  // Draggable Bubble-Header direkt in der Logik-Matrix
  container.querySelectorAll<HTMLElement>('[data-drag-bubble]').forEach((el) => {
    const bId = el.dataset['dragBubble']!;
    const bubble = doc.bubbles.find((b) => b.id === bId);
    if (!bubble) return;

    bindPointerDrag(
      el,
      {
        kind: 'bubble',
        bubbleId: bubble.id,
        orientation: bubble.orientation,
        slots: bubble.slots,
        label: `${bubble.orientation}: ${bubble.slots.join('+')}`,
      },
      '[data-line-drop], [data-cell-drop]',
      {
        classifyTarget: (payload, target) => {
          if (payload.kind !== 'bubble') return 'neutral';
          const idx = resolveBubbleDropLine(payload.orientation, target);
          if (idx === null) return 'invalid';
          return evaluateBubbleMultisetOnLine(doc, bubble, payload.orientation, idx).severity !== 'hard'
            ? 'valid'
            : 'invalid';
        },
        onHover: (payload, target) => {
          if (payload.kind !== 'bubble') return;
          const idx = resolveBubbleDropLine(payload.orientation, target);
          if (idx === null) {
            activeHighlightLine = null;
          } else {
            const evalRes = evaluateBubbleMultisetOnLine(doc, bubble, payload.orientation, idx);
            activeHighlightLine = {
              orientation: payload.orientation,
              index: idx,
              conflict: evalRes.severity !== 'none',
            };
          }
          paintGrid();
        },
        onDrop: (payload, target) => {
          activeHighlightLine = null;
          if (payload.kind !== 'bubble') {
            paintGrid();
            return;
          }
          const idx = resolveBubbleDropLine(payload.orientation, target);
          if (idx !== null) {
            cb.onAssignLineBubble(payload.orientation, idx, payload.bubbleId);
          } else {
            paintGrid();
          }
        },
        onCancel: () => {
          activeHighlightLine = null;
          paintGrid();
        },
      },
    );
  });

  // Cluster-Drag (wenn keine Zelle selektiert)
  container.querySelectorAll<HTMLElement>('[data-grid-word-drag]').forEach((el) => {
    const wordId = el.dataset['gridWordDrag']!;
    const orientation = el.dataset['gridWordOrient'] as Orientation;
    const text = el.dataset['gridWordText'] ?? wordId;
    let grabOffset = 0;

    el.addEventListener('pointerdown', (ev) => {
      const letterEl = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-letter-idx]');
      grabOffset = letterEl ? Number(letterEl.dataset['letterIdx'] ?? '0') : 0;
    });

    bindPointerDrag(
      el,
      { kind: 'word', wordId, orientation, text, label: `${text} (${orientation})` },
      '[data-cell-drop], [data-trash-drop]',
      {
        onStart: () => {
          setWordDragging(true);
        },
        classifyTarget: (_payload, target) =>
          target.matches('[data-trash-drop]') ? 'invalid' : 'neutral',
        onHover: (payload, target) => {
          if (payload.kind !== 'word') return;
          if (!target || target.matches('[data-trash-drop]')) {
            if (activeGhost !== null) {
              activeGhost = null;
              paintGrid();
            }
            return;
          }
          const [r, c] = (target.dataset['cellDrop'] ?? '0,0').split(',').map(Number);
          if (r !== undefined && c !== undefined) {
            const startR = orientation === 'V' ? r - grabOffset : r;
            const startC = orientation === 'H' ? c - grabOffset : c;
            activeGhost = evaluatePlacementCandidate(doc, payload.wordId, startR, startC);
            paintGrid();
          }
        },
        onDrop: (payload, target) => {
          setWordDragging(false);
          activeGhost = null;
          if (!target || payload.kind !== 'word') {
            paintGrid();
            return;
          }
          if (target.matches('[data-trash-drop]')) {
            cb.onRemovePlacement(payload.wordId, true);
            return;
          }
          const [r, c] = (target.dataset['cellDrop'] ?? '0,0').split(',').map(Number);
          if (r !== undefined && c !== undefined) {
            const startR = orientation === 'V' ? r - grabOffset : r;
            const startC = orientation === 'H' ? c - grabOffset : c;
            cb.onPlaceWord(payload.wordId, startR, startC);
          }
        },
        onCancel: () => {
          setWordDragging(false);
          activeGhost = null;
          paintGrid();
        },
      },
    );
  });
}
