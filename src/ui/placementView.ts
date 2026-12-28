import { buildAnchorClusters, makeWordLinkId } from '../model/clusters.ts';
import { uniquePermutations } from '../model/combinatorics.ts';
import {
  evaluateBubbleMultisetOnLine,
  evaluateGridState,
  evaluatePlacementCandidate,
  getCellSlotOptions,
} from '../model/conflicts.ts';
import { summarizeLineWorldlines } from '../model/exclusions.ts';
import { filterWords } from '../model/parser.ts';
import type {
  ClaimCertainty,
  Orientation,
  PlacementCandidate,
  WordEntry,
  WordFilter,
} from '../model/types.ts';
import type {
  PlacementDrawerTab,
  PlacementMatrixMode,
  StoreState,
} from '../store/puzzleStore.ts';
import { bindPointerDrag } from './drag.ts';
import { esc } from './esc.ts';
import { renderGridCanvas } from './gridCanvas.ts';
import { renderWordGlyph } from './wordTile.ts';

export type PlacementViewCallbacks = {
  readonly onSelectCell: (row: number, col: number) => void;
  readonly onSetPlacementTab: (tab: PlacementDrawerTab) => void;
  readonly onSetCharPos: (orientation: Orientation, charPos: number | null) => void;
  readonly onAssignLineBubble: (orientation: Orientation, lineIndex: number, bubbleId: string) => void;
  readonly onClearLineBubble: (orientation: Orientation, lineIndex: number) => void;
  readonly onCycleLineBubbleOrder: (orientation: Orientation, lineIndex: number) => void;
  readonly onToggleLineBubbleExclusion: (orientation: Orientation, lineIndex: number, bubbleId: string) => void;
  readonly onToggleWordExclusion: (wordId: string, row: number, col: number) => void;
  readonly onSetMatrixOrientation: (orientation: Orientation) => void;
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

  const excludedCount = summary.candidates.filter((c) => c.exclusion !== null).length;
  const rank = (c: (typeof summary.candidates)[number]): number => {
    if (c.isAssigned) return 0;
    if (c.isOpen) return c.eval.severity === 'soft' ? 2 : 1;
    if (c.exclusion && c.eval.severity !== 'hard') {
      return c.exclusion.certainty === 'fact' ? 4 : 3;
    }
    return 5;
  };
  const sorted = [...summary.candidates].sort((a, b) => rank(a) - rank(b));

  const html = sorted
    .map((cand) => {
      const b = cand.bubble;
      const isExcluded = cand.exclusion !== null;
      const isNaked = summary.nakedSingleBubbleId === b.id;
      const displaySlots =
        cand.isAssigned && summary.assignedOrder ? summary.assignedOrder : b.slots;
      const canCycle = cand.isAssigned && uniquePermutations(b.slots).length > 1;
      const sevCls =
        cand.eval.severity === 'hard'
          ? 'is-hard-conflict'
          : cand.eval.severity === 'soft'
            ? 'is-soft-conflict'
            : 'is-ok';
      const exclCls = isExcluded ? `is-excluded is-excl-${cand.exclusion!.certainty}` : '';
      const titleParts: string[] = [];
      if (cand.isAssigned) {
        titleParts.push(`Aktiv in ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} (${displaySlots.join('+')})`);
      } else if (isExcluded) {
        titleParts.push(`Ausgeschlossen (${certaintyLabel(cand.exclusion!.certainty)})`);
      } else if (cand.eval.bestConflicts.length > 0) {
        titleParts.push(cand.eval.bestConflicts.map((c) => c.message).join(' · '));
      } else {
        titleParts.push(`Konfliktfrei (${cand.eval.validOrders.length} mögl. Anordnung${cand.eval.validOrders.length === 1 ? '' : 'en'})`);
      }
      if (isNaked) titleParts.push('Naked Single: letzte offene Bubble!');

      return `<div class="split-bubble-chip ${orientation === 'H' ? 'is-h' : 'is-v'} ${sevCls} ${exclCls} ${cand.isAssigned ? 'is-active' : ''} ${isNaked ? 'is-naked-single' : ''}" data-ctx-excl-line-orient="${orientation}" data-ctx-excl-line-idx="${lineIndex}" data-ctx-excl-line-bid="${esc(b.id)}">
        <button type="button" class="split-main-btn" data-assign-line-orient="${orientation}" data-assign-line-idx="${lineIndex}" data-assign-line-bid="${esc(b.id)}" data-assign-line-active="${cand.isAssigned ? '1' : '0'}" title="${esc(titleParts.join(' · '))}">
          <span class="split-label">${esc(displaySlots.join('+'))}</span>
          ${isNaked ? '<span class="naked-badge">1!</span>' : ''}
          ${!isExcluded && cand.eval.severity !== 'none' ? '<span class="conflict-mark">!</span>' : ''}
        </button>
        ${canCycle ? `<button type="button" class="split-rot-btn" data-cycle-line-orient="${orientation}" data-cycle-line-idx="${lineIndex}" title="Reihenfolge nur für ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} rotieren">↻</button>` : ''}
        <button type="button" class="split-excl-btn" data-excl-line-orient="${orientation}" data-excl-line-idx="${lineIndex}" data-excl-line-bid="${esc(b.id)}" title="${isExcluded ? 'Ausschluss aufheben' : `Für ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1} ausschließen (${certaintyLabel(state.claimMode)})`}" aria-label="${isExcluded ? 'Wiederherstellen' : 'Ausschließen'}">${isExcluded ? '↺' : '×'}</button>
      </div>`;
    })
    .join('');

  const meta =
    excludedCount > 0 || summary.openCount === 1
      ? `<span class="worldline-meta ${summary.openCount === 1 ? 'is-naked' : summary.openCount === 0 ? 'is-dead' : ''}">${summary.openCount} offen${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`
      : '';
  return { html, meta };
}

function renderCharPosButtons(
  orientation: Orientation,
  maxLen: number,
  activePos: number | null,
): string {
  const buttons = [
    `<button type="button" class="pos-btn ${activePos === null ? 'is-active' : ''}" data-char-pos="${orientation}:auto">Auto</button>`,
  ];
  for (let i = 1; i <= maxLen; i += 1) {
    buttons.push(
      `<button type="button" class="pos-btn ${activePos === i ? 'is-active' : ''}" data-char-pos="${orientation}:${i}">${i}</button>`,
    );
  }
  return `<div class="char-pos-row">
    <span class="muted small">Stelle:</span>
    <div class="char-pos-btns">${buttons.join('')}</div>
  </div>`;
}

function renderCandidateList(
  candidates: readonly PlacementCandidate[],
  placedWordIds: ReadonlySet<string>,
  orientation: Orientation,
  wordMap: ReadonlyMap<string, WordEntry>,
  claimMode: ClaimCertainty,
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
  const excludedCount = candidates.filter((c) => c.exclusion !== null && c.exclusion !== undefined).length;
  const nakedSingleKey =
    !alreadyPlacedHere && openCandidates.length === 1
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
    excludedCount > 0 || (!alreadyPlacedHere && openCandidates.length === 1)
      ? `<span class="worldline-meta ${openCandidates.length === 1 ? 'is-naked' : openCandidates.length === 0 ? 'is-dead' : ''}">${openCandidates.length} offen${excludedCount > 0 ? ` · ${excludedCount} ✕` : ''}</span>`
      : '';
  return { html, meta };
}

function renderLogicMatrix(state: StoreState): string {
  const { doc, placementMatrixOrientation: orient, placementMatrixMode: mode } = state;
  const lineCount = orient === 'H' ? doc.setup.rows : doc.setup.cols;
  const orientBubbles = doc.bubbles.filter((b) => b.orientation === orient);
  const hCount = doc.bubbles.filter((b) => b.orientation === 'H').length;
  const vCount = doc.bubbles.filter((b) => b.orientation === 'V').length;

  const toolbarHtml = `<div class="logic-matrix-toolbar">
    <div class="tool-pills">
      <button type="button" class="pill-btn pill-sm ${orient === 'H' ? 'is-active' : ''}" data-matrix-orient="H">Horizontal (${hCount})</button>
      <button type="button" class="pill-btn pill-sm ${orient === 'V' ? 'is-active' : ''}" data-matrix-orient="V">Vertikal (${vCount})</button>
    </div>
    <div class="tool-pills">
      <button type="button" class="pill-btn pill-sm ${mode === 'exclude' ? 'is-active is-mode-excl' : ''}" data-matrix-mode="exclude">✕ Ausschließen</button>
      <button type="button" class="pill-btn pill-sm ${mode === 'assign' ? 'is-active is-mode-assign' : ''}" data-matrix-mode="assign">✓ Zuweisen</button>
    </div>
  </div>`;

  if (orientBubbles.length === 0) {
    return `<div class="logic-matrix-wrap">
      ${toolbarHtml}
      <p class="muted small">Keine ${orient === 'H' ? 'horizontalen' : 'vertikalen'} Bubbles angelegt.</p>
    </div>`;
  }

  const rowsHtml = Array.from({ length: lineCount }, (_, idx) => {
    const summary = summarizeLineWorldlines(doc, orient, idx);
    const cert = doc.lineBubbleCertainty?.[orient][idx] ?? 'assumption';
    const cellsHtml = summary.candidates
      .map((cand) => {
        const b = cand.bubble;
        const isAssigned = cand.isAssigned;
        const isExcluded = cand.exclusion !== null;
        const isImpossible = cand.eval.severity === 'hard' && !isAssigned && !isExcluded;
        const isNaked = summary.nakedSingleBubbleId === b.id;

        let symbol = '·';
        let cls = 'lm-cell';
        let title = `${orient === 'H' ? 'Z' : 'S'}${idx + 1} × ${b.slots.join('+')}`;

        if (isAssigned) {
          symbol = '✓';
          cls += ` is-assigned is-cert-${cert}`;
          title += ` · zugewiesen (${(summary.assignedOrder ?? b.slots).join('+')})`;
        } else if (isExcluded) {
          symbol = '✕';
          cls += ` is-excluded is-excl-${cand.exclusion!.certainty}`;
          title += ` · ausgeschlossen (${certaintyLabel(cand.exclusion!.certainty)})`;
        } else if (isImpossible) {
          symbol = '—';
          cls += ' is-impossible';
          title += ` · strukturell unmöglich`;
        } else if (isNaked) {
          symbol = '1!';
          cls += ' is-open is-naked-single';
          title += ` · Naked Single (letzte offene Bubble)`;
        } else {
          symbol = cand.eval.severity === 'soft' ? '!' : '·';
          cls += cand.eval.severity === 'soft' ? ' is-open is-soft' : ' is-open';
          title +=
            cand.eval.severity === 'soft'
              ? ' · weicher Konflikt mit Vermutung'
              : ` · offen (${cand.eval.validOrders.length} Anordnung${cand.eval.validOrders.length === 1 ? '' : 'en'})`;
        }

        return `<td>
          <button type="button" class="${cls}" ${isImpossible ? 'disabled' : ''} data-lm-orient="${orient}" data-lm-idx="${idx}" data-lm-bid="${esc(b.id)}" data-lm-assigned="${isAssigned ? '1' : '0'}" title="${esc(title)}" aria-label="${esc(title)}">${symbol}</button>
        </td>`;
      })
      .join('');

    const openCls =
      summary.assignedBubbleId !== null
        ? 'is-done'
        : summary.openCount === 1
          ? 'is-naked'
          : summary.openCount === 0
            ? 'is-dead'
            : '';
    const openLabel =
      summary.assignedBubbleId !== null
        ? '✓'
        : summary.openCount === 1
          ? '1!'
          : summary.openCount === 0
            ? '0!'
            : `${summary.openCount}`;

    return `<tr>
      <th scope="row" class="lm-sticky-col">
        <button type="button" class="lm-line-btn" data-lm-select-orient="${orient}" data-lm-select-idx="${idx}" title="${orient === 'H' ? 'Zeile' : 'Spalte'} ${idx + 1} im Gitter öffnen">
          ${orient === 'H' ? 'Z' : 'S'}${idx + 1}
        </button>
      </th>
      ${cellsHtml}
      <td class="mono-num lm-open-col ${openCls}">${openLabel}</td>
    </tr>`;
  }).join('');

  return `<div class="logic-matrix-wrap">
    ${toolbarHtml}
    <p class="muted small lm-legend"><code>—</code> unmöglich · <code>✕</code> ausgeschlossen · <code>✓</code> zugewiesen · <code>1!</code> eindeutig · Rechtsklick schließt immer aus</p>
    <div class="matrix-scroll">
      <table class="logic-matrix-table">
        <thead>
          <tr>
            <th class="lm-sticky-col">${orient === 'H' ? 'Z' : 'S'}</th>
            ${orientBubbles.map((b) => `<th class="mono-num">${esc(b.slots.join('+'))}</th>`).join('')}
            <th>Offen</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </div>`;
}

export function renderPlacementView(
  container: HTMLElement,
  state: StoreState,
  cb: PlacementViewCallbacks,
): void {
  const { doc, selectedCell, placementTab, filter, cellCharPosH, cellCharPosV } = state;
  const evalState = evaluateGridState(doc);
  const { victory } = evalState;
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  const placedMap = new Map(doc.placements.map((p) => [p.wordId, p]));
  const placedIds = new Set(placedMap.keys());
  const linkedIds = new Set<string>();
  for (const l of doc.links) {
    linkedIds.add(l.hWordId);
    linkedIds.add(l.vWordId);
  }
  const clusters = buildAnchorClusters(doc.setup.words, doc.links);

  const cellH = selectedCell
    ? getCellSlotOptions(doc, selectedCell[0], selectedCell[1], 'H', filter.pattern, cellCharPosH)
    : null;
  const cellV = selectedCell
    ? getCellSlotOptions(doc, selectedCell[0], selectedCell[1], 'V', filter.pattern, cellCharPosV)
    : null;

  const candidateLookup = new Map<string, PlacementCandidate>();
  for (const c of cellH?.candidates ?? []) {
    candidateLookup.set(`${c.word.id}@${c.startRow},${c.startCol}`, c);
  }
  for (const c of cellV?.candidates ?? []) {
    candidateLookup.set(`${c.word.id}@${c.startRow},${c.startCol}`, c);
  }

  const maxLenH = Math.max(1, ...doc.setup.words.filter((w) => w.orientation === 'H').map((w) => w.length));
  const maxLenV = Math.max(1, ...doc.setup.words.filter((w) => w.orientation === 'V').map((w) => w.length));

  const wordsInSelectedCell = selectedCell
    ? (evalState.letters[`${selectedCell[0]},${selectedCell[1]}`] ?? [])
    : [];

  // Prüfe, ob sich in der selektierten Zelle ein H- und V-Wort mit gleichem Buchstaben noch ungekoppelt schneiden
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

  const bubblePickerH = selectedCell ? renderBubblePickerForLine('H', selectedCell[0], state) : null;
  const bubblePickerV = selectedCell ? renderBubblePickerForLine('V', selectedCell[1], state) : null;
  const candListH = selectedCell
    ? renderCandidateList(cellH?.candidates ?? [], placedIds, 'H', wordMap, state.claimMode)
    : null;
  const candListV = selectedCell
    ? renderCandidateList(cellV?.candidates ?? [], placedIds, 'V', wordMap, state.claimMode)
    : null;

  const cellTabHtml = !selectedCell
    ? `<div class="empty-hint">
         <p><strong>Tippe auf eine Zelle im Gitter</strong>, um Zeichenstelle, Bubbles und Wort-Kandidaten (inkl. verankerter Kreuze) zu sehen.</p>
         <p class="muted small">Mit <strong>×</strong> rechts am Chip (oder Rechtsklick) streichst du Weltlinien im aktuellen Claim-Modus.</p>
       </div>`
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

         <section class="slot-section is-h">
           <div class="slot-section-head">
             <strong class="is-h-title">Horizontal · Z${selectedCell[0] + 1}${cellCharPosH ? ` · Stelle ${cellCharPosH}` : cellH?.slotLength ? ` · Slot ${cellH.slotLength}er (ab S${(cellH.slotStart ?? 0) + 1})` : ' · frei'}</strong>
             <div class="slot-head-right">
               ${bubblePickerH?.meta ?? ''}
               ${candListH?.meta ?? ''}
               ${cellH?.bubble ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-line-btn="H:${selectedCell[0]}">Bubble ×</button>` : ''}
             </div>
           </div>
           ${renderCharPosButtons('H', maxLenH, cellCharPosH)}
           <div class="inline-bubble-row">${bubblePickerH?.html ?? ''}</div>
           ${candListH?.html ?? ''}
         </section>

         <section class="slot-section is-v">
           <div class="slot-section-head">
             <strong class="is-v-title">Vertikal · S${selectedCell[1] + 1}${cellCharPosV ? ` · Stelle ${cellCharPosV}` : cellV?.slotLength ? ` · Slot ${cellV.slotLength}er (ab Z${(cellV.slotStart ?? 0) + 1})` : ' · frei'}</strong>
             <div class="slot-head-right">
               ${bubblePickerV?.meta ?? ''}
               ${candListV?.meta ?? ''}
               ${cellV?.bubble ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-line-btn="V:${selectedCell[1]}">Bubble ×</button>` : ''}
             </div>
           </div>
           ${renderCharPosButtons('V', maxLenV, cellCharPosV)}
           <div class="inline-bubble-row">${bubblePickerV?.html ?? ''}</div>
           ${candListV?.html ?? ''}
         </section>
       </div>`;

  const bubblesTabHtml =
    doc.bubbles.length === 0
      ? `<div class="empty-hint">
           <p>Noch keine Kombinatorik-Bubbles angelegt.</p>
           <button type="button" class="btn btn-secondary btn-sm" id="jump-to-bubbles">Zu 2. Bubbles →</button>
         </div>`
      : `<div class="tray-bubbles-list">
           ${renderLogicMatrix(state)}
           <div class="drag-bubble-strip">
             <span class="muted small">Oder Bubble direkt auf Zeile/Spalte ziehen:</span>
             <div class="tray-bubble-chips-row">
               ${doc.bubbles
                 .map((b) => {
                   const target = b.orientation === 'H' ? doc.setup.cols : doc.setup.rows;
                   const sum = b.slots.reduce((a, x) => a + x, 0);
                   return `<div class="tray-bubble-chip ${b.orientation === 'H' ? 'is-h' : 'is-v'}" data-drag-bubble="${esc(b.id)}" data-drag-bubble-orient="${b.orientation}" data-drag-bubble-label="${esc(b.slots.join('+'))}">
                     <span class="orient-badge ${b.orientation === 'H' ? 'is-h' : 'is-v'}">${b.orientation}</span>
                     <strong class="mono-num">${esc(b.slots.join('+'))}</strong>
                     <span class="muted small">${sum}/${target}</span>
                   </div>`;
                 })
                 .join('')}
             </div>
           </div>
         </div>`;

  const trayWords = filterWords(
    doc.setup.words,
    { ...filter, status: filter.status === 'placed' ? 'placed' : 'all' },
    { linkedWordIds: linkedIds, placedWordIds: placedIds },
  ).slice().sort((a, b) => {
    const ap = placedIds.has(a.id) ? 1 : 0;
    const bp = placedIds.has(b.id) ? 1 : 0;
    if (ap !== bp) return ap - bp;
    return a.length - b.length || a.text.localeCompare(b.text);
  });
  const trayH = trayWords.filter((w) => w.orientation === 'H');
  const trayV = trayWords.filter((w) => w.orientation === 'V');

  const renderTrayWord = (w: WordEntry): string => {
    const isPlaced = placedIds.has(w.id);
    const isLinked = linkedIds.has(w.id);
    return `<div class="mini-word-chip ${w.orientation === 'V' ? 'is-v' : 'is-h'} ${isPlaced ? 'is-placed' : ''} ${isLinked ? 'is-linked' : ''}" data-grid-word-drag="${esc(w.id)}" data-grid-word-orient="${w.orientation}" data-grid-word-text="${esc(w.text)}" title="Am gewünschten Buchstaben greifen und ins Gitter ziehen">
      ${renderWordGlyph(w.text, w.orientation, { stackVertical: false })}
      <span class="muted small">${w.length}${w.orientation}</span>
      ${isLinked ? '<span class="tag-dot">⛓</span>' : ''}
      ${isPlaced ? '<span class="tag-dot is-ok">✓</span>' : ''}
    </div>`;
  };

  const wordsTabHtml = `<div class="tray-words-wrap">
    <div class="filter-row">
      <input type="text" id="tray-pattern-input" class="pattern-input-sm" placeholder="Suchen / ?A?…" value="${esc(filter.pattern)}" />
      <div class="tool-pills">
        ${(['all', 'H', 'V'] as const)
          .map(
            (o) =>
              `<button type="button" class="pill-btn pill-sm ${filter.orientation === o ? 'is-active' : ''}" data-tray-orient="${o}">${o === 'all' ? 'Alle' : o}</button>`,
          )
          .join('')}
      </div>
    </div>

    ${
      clusters.length > 0
        ? `<div class="tray-cluster-section">
             <span class="muted small">Anker-Cluster (zieht alle verankerten Wörter mit):</span>
             <div class="tray-chip-grid">
               ${clusters
                 .map((cl) => {
                   const anchor = cl.members[0];
                   const anchorWord = anchor ? wordMap.get(anchor.wordId) : undefined;
                   if (!anchor || !anchorWord) return '';
                   const label = cl.members.map((m) => wordMap.get(m.wordId)?.text ?? m.wordId).join(' × ');
                   return `<div class="tray-cluster-chip ${cl.isConsistent ? '' : 'is-conflict'}" data-grid-word-drag="${esc(anchor.wordId)}" data-grid-word-orient="${anchor.orientation}" data-grid-word-text="${esc(anchorWord.text)}">
                     <span>⛓ ${esc(label)}</span>
                   </div>`;
                 })
                 .join('')}
             </div>
           </div>`
        : ''
    }

    ${
      trayH.length > 0
        ? `<div class="bank-section bank-section-h">
             <span class="orient-badge is-h">Horizontal (${trayH.length})</span>
             <div class="tray-chip-grid">${trayH.map(renderTrayWord).join('')}</div>
           </div>`
        : ''
    }
    ${
      trayV.length > 0
        ? `<div class="bank-section bank-section-v">
             <span class="orient-badge is-v">Vertikal (${trayV.length})</span>
             <div class="tray-chip-grid">${trayV.map(renderTrayWord).join('')}</div>
           </div>`
        : ''
    }
  </div>`;

  container.innerHTML = `<div class="workspace-grid placement-layout">
    <section class="card grid-card">
      <div class="card-head">
        <h2>4. Placement</h2>
        <div class="status-pills">
          <span class="badge ${victory.placedH === victory.totalH ? 'badge-ok' : ''}">H ${victory.placedH}/${victory.totalH}</span>
          <span class="badge ${victory.placedV === victory.totalV ? 'badge-ok' : ''}">V ${victory.placedV}/${victory.totalV}</span>
          <span class="badge ${victory.conflictCount === 0 ? 'badge-ok' : 'badge-err'}">${victory.conflictCount === 0 ? '0 Konflikte' : `${victory.conflictCount} ${victory.conflictCount === 1 ? 'Konflikt' : 'Konflikte'}`}</span>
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
        <button type="button" class="pill-btn ${placementTab === 'bubbles' ? 'is-active' : ''}" data-ptab="bubbles">Bubbles (${doc.bubbles.length})</button>
        <button type="button" class="pill-btn ${placementTab === 'words' ? 'is-active' : ''}" data-ptab="words">Wörter</button>
      </div>
      <div class="tray-body">
        ${placementTab === 'cell' ? cellTabHtml : placementTab === 'bubbles' ? bubblesTabHtml : wordsTabHtml}
      </div>
    </aside>
  </div>`;

  const gridHost = container.querySelector<HTMLElement>('#placement-grid-host');
  let activeGhost: PlacementCandidate | null = null;
  let activeHighlightLine: { readonly orientation: Orientation; readonly index: number; readonly conflict: boolean } | null = null;

  const paintGrid = (): void => {
    if (!gridHost) return;
    renderGridCanvas(gridHost, doc, {
      mode: 'placement',
      selectedCell,
      ghostCandidate: activeGhost,
      highlightLine: activeHighlightLine,
      onCellClick: cb.onSelectCell,
      onClearLineBubble: cb.onClearLineBubble,
      onCycleLineBubbleOrder: cb.onCycleLineBubbleOrder,
      onStartWordDrag: (cellEl, wordId, orientation, text, grabOffset) => {
        bindPointerDrag(
          cellEl,
          { kind: 'word', wordId, orientation, text, label: `${text} (${orientation})` },
          '[data-cell-drop]',
          {
            onHover: (payload, target) => {
              if (payload.kind !== 'word') return;
              if (!target) {
                activeGhost = null;
                paintGrid();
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
              activeGhost = null;
              if (!target || payload.kind !== 'word') {
                paintGrid();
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
              activeGhost = null;
              paintGrid();
            },
          },
        );
      },
    });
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

  const bindPatternInput = (selector: string): void => {
    const inp = container.querySelector<HTMLInputElement>(selector);
    if (!inp) return;
    inp.addEventListener('input', () => {
      const pos = inp.selectionStart ?? inp.value.length;
      cb.onUpdateFilter({ pattern: inp.value });
      const next = container.querySelector<HTMLInputElement>(selector);
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  };
  bindPatternInput('#placement-pattern-input');
  bindPatternInput('#tray-pattern-input');

  container.querySelectorAll<HTMLButtonElement>('[data-tray-orient]').forEach((btn) => {
    btn.addEventListener('click', () =>
      cb.onUpdateFilter({ orientation: btn.dataset['trayOrient'] as 'all' | Orientation }),
    );
  });

  container.querySelectorAll<HTMLButtonElement>('[data-char-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, raw] = (btn.dataset['charPos'] ?? '').split(':');
      if (orient) cb.onSetCharPos(orient as Orientation, raw === 'auto' ? null : Number(raw));
    });
  });

  // Inline Bubble Split-Chips (Zuweisen / Deselektieren / Rotieren pro Linie / Ausschließen)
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

  container.querySelectorAll<HTMLButtonElement>('[data-cycle-line-bid], [data-cycle-line-idx]').forEach((btn) => {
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

  container.querySelectorAll<HTMLButtonElement>('[data-clear-line-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, idxStr] = (btn.dataset['clearLineBtn'] ?? 'H:0').split(':');
      cb.onClearLineBubble(orient as Orientation, Number(idxStr));
    });
  });

  // Logic Matrix Events
  container.querySelectorAll<HTMLButtonElement>('[data-matrix-orient]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cb.onSetMatrixOrientation(btn.dataset['matrixOrient'] as Orientation);
    });
  });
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

  // Tap auf bereits platziertes Wort in Kandidatenliste -> direkt deselektieren!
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

  // Drag aus Tray: merkt sich den exakt getouchten Buchstaben (`data-letter-idx`)!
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
      '[data-cell-drop]',
      {
        onHover: (payload, target) => {
          if (payload.kind !== 'word') return;
          if (!target) {
            activeGhost = null;
            paintGrid();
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
          activeGhost = null;
          if (!target || payload.kind !== 'word') {
            paintGrid();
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
          activeGhost = null;
          paintGrid();
        },
      },
    );
  });
}
