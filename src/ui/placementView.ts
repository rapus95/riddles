import { buildAnchorClusters, makeWordLinkId } from '../model/clusters.ts';
import {
  evaluateBubbleOnLine,
  evaluateGridState,
  evaluatePlacementCandidate,
  getCellSlotOptions,
} from '../model/conflicts.ts';
import { filterWords } from '../model/parser.ts';
import type {
  ClaimCertainty,
  CombinatoricsBubble,
  Orientation,
  PlacementCandidate,
  WordEntry,
  WordFilter,
} from '../model/types.ts';
import type { PlacementDrawerTab, StoreState } from '../store/puzzleStore.ts';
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
  readonly onRotateBubble: (bubbleId: string) => void;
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
  bubbles: readonly CombinatoricsBubble[],
  orientation: Orientation,
  lineIndex: number,
  currentId: string | undefined,
  state: StoreState,
): string {
  const matching = bubbles.filter((b) => b.orientation === orientation);
  if (matching.length === 0) {
    return `<span class="muted small">Keine ${orientation}-Bubbles.</span>`;
  }
  return matching
    .map((b) => {
      const conflicts = evaluateBubbleOnLine(state.doc, b, orientation, lineIndex);
      const hasHard = conflicts.some((c) => (c.severity ?? 'hard') === 'hard');
      const isActive = currentId === b.id;
      const cls = conflicts.length === 0 ? 'is-ok' : hasHard ? 'is-hard-conflict' : 'is-soft-conflict';
      const title =
        conflicts.length > 0
          ? conflicts.map((c) => c.message).join(' · ')
          : `Konfliktfrei auf ${orientation === 'H' ? 'Z' : 'S'}${lineIndex + 1}`;
      return `<button type="button" class="inline-bubble-btn ${orientation === 'H' ? 'is-h' : 'is-v'} ${cls} ${isActive ? 'is-active' : ''}" data-assign-line="${orientation}:${lineIndex}:${esc(b.id)}" title="${esc(title)}">
        ${esc(b.slots.join('+'))}${conflicts.length > 0 ? ' !' : ''}
      </button>`;
    })
    .join('');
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
): string {
  if (candidates.length === 0) {
    return `<p class="muted small">Keine passenden Wörter für diese Stelle / Filter.</p>`;
  }

  return `<div class="candidate-list">
    ${candidates
      .map((cand) => {
        const isPlacedElsewhere = placedWordIds.has(cand.word.id) && !cand.isAlreadyPlacedHere;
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
          cand.isAlreadyPlacedHere ? 'is-placed-here' : '',
          isPlacedElsewhere ? 'is-placed-elsewhere' : '',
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
          : isPlacedElsewhere
            ? `<span class="badge badge-warn">woanders</span>`
            : '';
        const conflictText = cand.conflicts.map((c) => c.message).slice(0, 2).join(' · ');
        const conflictReason = cand.hasConflict
          ? `<div class="candidate-conflict-msg">${esc(conflictText)}</div>`
          : '';

        return `<button type="button" class="${cls}" data-cand-word="${esc(cand.word.id)}" data-cand-row="${cand.startRow}" data-cand-col="${cand.startCol}" data-cand-here="${cand.isAlreadyPlacedHere ? '1' : '0'}" title="${cand.isAlreadyPlacedHere ? 'Antippen zum Entfernen' : esc(conflictText || `${cand.word.text} platzieren`)}">
          <div class="candidate-top">
            <strong class="candidate-word">${esc(cand.word.text)}</strong>
            <span class="candidate-meta">${cand.word.length}${orientation}</span>
            ${crossBadge}
            ${statusBadge}
          </div>
          ${conflictReason}
        </button>`;
      })
      .join('')}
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

  const cellTabHtml = !selectedCell
    ? `<div class="empty-hint">
         <p><strong>Tippe auf eine Zelle im Gitter</strong>, um Zeichenstelle, Bubbles und Wort-Kandidaten (inkl. verankerter Kreuze) zu sehen.</p>
         <p class="muted small">Bereits platzierte Wörter lassen sich durch erneutes Antippen direkt wieder entfernen.</p>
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
             ${cellH?.bubble ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-line-btn="H:${selectedCell[0]}">Bubble ×</button>` : ''}
           </div>
           ${renderCharPosButtons('H', maxLenH, cellCharPosH)}
           <div class="inline-bubble-row">${renderBubblePickerForLine(doc.bubbles, 'H', selectedCell[0], doc.lineBubbles.H[selectedCell[0]], state)}</div>
           ${renderCandidateList(cellH?.candidates ?? [], placedIds, 'H', wordMap)}
         </section>

         <section class="slot-section is-v">
           <div class="slot-section-head">
             <strong class="is-v-title">Vertikal · S${selectedCell[1] + 1}${cellCharPosV ? ` · Stelle ${cellCharPosV}` : cellV?.slotLength ? ` · Slot ${cellV.slotLength}er (ab Z${(cellV.slotStart ?? 0) + 1})` : ' · frei'}</strong>
             ${cellV?.bubble ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-line-btn="V:${selectedCell[1]}">Bubble ×</button>` : ''}
           </div>
           ${renderCharPosButtons('V', maxLenV, cellCharPosV)}
           <div class="inline-bubble-row">${renderBubblePickerForLine(doc.bubbles, 'V', selectedCell[1], doc.lineBubbles.V[selectedCell[1]], state)}</div>
           ${renderCandidateList(cellV?.candidates ?? [], placedIds, 'V', wordMap)}
         </section>
       </div>`;

  const bubblesTabHtml =
    doc.bubbles.length === 0
      ? `<div class="empty-hint">
           <p>Noch keine Kombinatorik-Bubbles angelegt.</p>
           <button type="button" class="btn btn-secondary btn-sm" id="jump-to-bubbles">Zu 2. Bubbles →</button>
         </div>`
      : `<div class="tray-bubbles-list">
           <p class="muted small">Ziehe eine Bubble auf eine Zeile (H) bzw. Spalte (V) im Gitter. Grün = konfliktfrei, <strong>rot</strong> = Konflikt.</p>
           ${doc.bubbles
             .map((b) => {
               const target = b.orientation === 'H' ? doc.setup.cols : doc.setup.rows;
               const sum = b.slots.reduce((a, x) => a + x, 0);
               return `<div class="tray-bubble-chip ${b.orientation === 'H' ? 'is-h' : 'is-v'}" data-drag-bubble="${esc(b.id)}" data-drag-bubble-orient="${b.orientation}" data-drag-bubble-label="${esc(b.slots.join('+'))}">
                 <span class="orient-badge ${b.orientation === 'H' ? 'is-h' : 'is-v'}">${b.orientation}</span>
                 <strong class="mono-num">${esc(b.slots.join(' + '))}</strong>
                 <span class="muted small">Σ ${sum}/${target}</span>
                 <button type="button" class="chip-mini-btn push-right" data-rot-tray-bubble="${esc(b.id)}" title="Rotieren">↻</button>
               </div>`;
             })
             .join('')}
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
      onRotateLineBubble: cb.onRotateBubble,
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

  container.querySelectorAll<HTMLButtonElement>('[data-assign-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, idxStr, bId] = (btn.dataset['assignLine'] ?? '').split(':');
      if (orient && bId) cb.onAssignLineBubble(orient as Orientation, Number(idxStr), bId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-clear-line-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, idxStr] = (btn.dataset['clearLineBtn'] ?? 'H:0').split(':');
      cb.onClearLineBubble(orient as Orientation, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-rot-tray-bubble]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onRotateBubble(btn.dataset['rotTrayBubble']!);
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
          return evaluateBubbleOnLine(doc, bubble, payload.orientation, idx).length === 0
            ? 'valid'
            : 'invalid';
        },
        onHover: (payload, target) => {
          if (payload.kind !== 'bubble') return;
          const idx = resolveBubbleDropLine(payload.orientation, target);
          if (idx === null) {
            activeHighlightLine = null;
          } else {
            const conflicts = evaluateBubbleOnLine(doc, bubble, payload.orientation, idx);
            activeHighlightLine = {
              orientation: payload.orientation,
              index: idx,
              conflict: conflicts.length > 0,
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
