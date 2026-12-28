import {
  computeBubbleMaxOccurrences,
  computeScenarioInvariants,
  evaluateBubbleScenario,
} from '../model/combinatorics.ts';
import { filterWords } from '../model/parser.ts';
import type {
  BubbleScenario,
  CombinatoricsBubble,
  Orientation,
  WordEntry,
  WordFilter,
} from '../model/types.ts';
import type { StoreState } from '../store/puzzleStore.ts';
import { bindPointerDrag, shouldSuppressClick, type DragPayload, type DragTargetState } from './drag.ts';
import { esc } from './esc.ts';
import { renderWordGlyph } from './wordTile.ts';

export type BubblesViewCallbacks = {
  readonly onSetOrientation: (orientation: Orientation) => void;
  readonly onUpdateFilter: (patch: Partial<WordFilter>) => void;
  readonly onCreateBubble: (orientation: Orientation, initialSlots: readonly number[]) => void;
  readonly onSelectActiveBubble: (bubbleId: string | null) => void;
  readonly onAppendSlot: (bubbleId: string, length: number) => void;
  readonly onMergeBubbles: (sourceBubbleId: string, targetBubbleId: string) => void;
  readonly onReorderSlot: (bubbleId: string, fromIdx: number, toIdx: number) => void;
  readonly onRotateBubble: (bubbleId: string, dir: 1 | -1) => void;
  readonly onDuplicateBubble: (bubbleId: string) => void;
  readonly onRemoveSlot: (bubbleId: string, slotIndex: number) => void;
  readonly onDeleteBubble: (bubbleId: string) => void;
  readonly onCreateScenario: (orientation: Orientation) => void;
  readonly onDuplicateScenario: (scenarioId: string) => void;
  readonly onDeleteScenario: (scenarioId: string) => void;
  readonly onSelectScenario: (orientation: Orientation, scenarioId: string) => void;
  readonly onSetScenarioCount: (scenarioId: string, bubbleId: string, count: number) => void;
  readonly onNotify: (msg: string) => void;
  readonly onGoCrosses: () => void;
};

function renderBubbleCard(
  bubble: CombinatoricsBubble,
  isActive: boolean,
  targetLineLen: number,
  state: StoreState,
  linkedIds: ReadonlySet<string>,
  placedIds: ReadonlySet<string>,
): string {
  const { doc, filter } = state;
  const maxInfo = computeBubbleMaxOccurrences(doc.setup, bubble);
  const sum = bubble.slots.reduce((a, b) => a + b, 0);
  const sumCls =
    sum === targetLineLen ? 'badge-ok' : sum > targetLineLen ? 'badge-err' : 'badge-warn';
  const sumLabel =
    sum === targetLineLen
      ? `Σ ${sum}/${targetLineLen} ✓`
      : sum > targetLineLen
        ? `Σ ${sum}/${targetLineLen} !`
        : `Σ ${sum}/${targetLineLen}`;

  const bottleneckHint =
    maxInfo.bottleneckLengths.length > 0
      ? `Engpass: ${maxInfo.bottleneckLengths.map((l) => `${l}er`).join(', ')} (Wörter-Cap ${maxInfo.wordCap}, Linien-Cap ${maxInfo.lineCap})`
      : 'Noch keine Slots';

  const slotsHtml =
    bubble.slots.length === 0
      ? `<span class="muted small">Längengruppe hierhin ziehen oder antippen…</span>`
      : bubble.slots
          .map(
            (len, idx) =>
              `<div class="bubble-slot-chip ${bubble.orientation === 'H' ? 'is-h' : 'is-v'}" data-slot-drag="${esc(bubble.id)}:${idx}" data-slot-drop="${esc(bubble.id)}:${idx}" data-slot-len="${len}">
                 <button type="button" class="slot-move-btn" data-slot-move="${esc(bubble.id)}:${idx}:-1" ${idx === 0 ? 'disabled' : ''} title="Nach links">‹</button>
                 <span class="slot-len-num">${len}</span>
                 <button type="button" class="slot-move-btn" data-slot-move="${esc(bubble.id)}:${idx}:1" ${idx === bubble.slots.length - 1 ? 'disabled' : ''} title="Nach rechts">›</button>
                 <button type="button" class="slot-del-btn" data-slot-del="${esc(bubble.id)}:${idx}" title="Slot entfernen">×</button>
               </div>${idx < bubble.slots.length - 1 ? '<span class="slot-plus">+</span>' : ''}`,
          )
          .join('');

  const uniqueLengths = Array.from(new Set(bubble.slots));
  const bubbleWordsColsHtml = uniqueLengths
    .map((len) => {
      const wordsForLen = filterWords(
        doc.setup.words,
        { ...filter, orientation: bubble.orientation, lengths: [len] },
        { linkedWordIds: linkedIds, placedWordIds: placedIds },
      );
      const countUsed = bubble.slots.filter((s) => s === len).length;
      const wordsHtml =
        wordsForLen.length === 0
          ? `<span class="muted small">—</span>`
          : wordsForLen
              .map((w: WordEntry) => {
                const isLinked = linkedIds.has(w.id);
                const isPlaced = placedIds.has(w.id);
                return `<div class="mini-word-chip ${w.orientation === 'H' ? 'is-h' : 'is-v'} ${isPlaced ? 'is-placed' : ''} ${isLinked ? 'is-linked' : ''}">
                  ${renderWordGlyph(w.text, w.orientation, { stackVertical: false })}
                  ${isLinked ? '<span class="tag-dot" title="Verankert">⛓</span>' : ''}
                  ${isPlaced ? '<span class="tag-dot is-ok" title="Platziert">✓</span>' : ''}
                </div>`;
              })
              .join('');

      return `<div class="bubble-len-col">
        <div class="bubble-len-col-head">
          <strong>${len}er</strong>
          <span class="muted small">${countUsed}× · ${wordsForLen.length}</span>
        </div>
        <div class="bubble-len-col-list">${wordsHtml}</div>
      </div>`;
    })
    .join('');

  return `<article class="bubble-card ${bubble.orientation === 'H' ? 'is-h' : 'is-v'} ${isActive ? 'is-active' : ''}" data-bubble-card="${esc(bubble.id)}" data-bubble-drop="${esc(bubble.id)}" data-bubble-orient="${bubble.orientation}">
    <div class="bubble-card-head" data-composed-drag="${esc(bubble.id)}" data-composed-orient="${bubble.orientation}" title="Kopfzeile ziehen, um Bubbles zu verschmelzen">
      <div class="bubble-head-left">
        <span class="bubble-drag-grip" aria-hidden="true">⠿</span>
        <span class="orient-badge ${bubble.orientation === 'H' ? 'is-h' : 'is-v'}">${bubble.orientation === 'H' ? 'Horizontal' : 'Vertikal'}</span>
        <span class="badge ${sumCls}">${sumLabel}</span>
        <span class="badge badge-max" title="${esc(bottleneckHint)}">max ${maxInfo.maxCount}×${maxInfo.bottleneckLengths.length > 0 ? ` (${maxInfo.bottleneckLengths.join(',')}er)` : ''}</span>
      </div>
      <div class="bubble-actions">
        <button type="button" class="btn btn-ghost btn-xs" data-bubble-rotate="${esc(bubble.id)}" title="Reihenfolge rotieren">↻</button>
        <button type="button" class="btn btn-ghost btn-xs" data-bubble-dup="${esc(bubble.id)}" title="Duplizieren">⧉</button>
        <button type="button" class="btn btn-ghost btn-xs danger-text" data-bubble-del="${esc(bubble.id)}" title="Löschen">🗑</button>
      </div>
    </div>
    <div class="bubble-slots-row">${slotsHtml}</div>
    ${
      uniqueLengths.length > 0
        ? `<div class="bubble-cols-wrap" style="grid-template-columns: repeat(${Math.min(uniqueLengths.length, 4)}, minmax(110px, 1fr));">${bubbleWordsColsHtml}</div>`
        : ''
    }
  </article>`;
}

function renderMatrixSection(state: StoreState, orient: Orientation): string {
  const { doc } = state;
  const orientBubbles = doc.bubbles.filter((b) => b.orientation === orient);
  const scenarios = (doc.bubbleScenarios ?? []).filter((s) => s.orientation === orient);
  const activeId = orient === 'H' ? state.activeScenarioIdH : state.activeScenarioIdV;
  const activeScenario: BubbleScenario | null =
    scenarios.find((s) => s.id === activeId) ?? scenarios[0] ?? null;

  const invariants = computeScenarioInvariants(doc.bubbles, scenarios, doc.setup);
  const invariantMap = new Map(invariants.map((inv) => [inv.bubbleId, inv.count]));

  const tabsHtml = scenarios
    .map((s) => {
      const ev = evaluateBubbleScenario(doc.setup, doc.bubbles, s);
      const dot = ev.isExact ? '✓' : ev.hasOverflow ? '!' : '·';
      const tone = ev.isExact ? 'is-ok' : ev.hasOverflow ? 'is-err' : '';
      return `<button type="button" class="scenario-tab ${activeScenario?.id === s.id ? 'is-active' : ''} ${tone}" data-select-scenario="${orient}:${esc(s.id)}">
        <span>${esc(s.name)}</span>
        <span class="scen-dot">${dot}</span>
      </button>`;
    })
    .join('');

  if (orientBubbles.length === 0) {
    return `<section class="card matrix-card">
      <div class="card-head">
        <h2>Kombinatorik-Matrix</h2>
        <span class="orient-badge ${orient === 'H' ? 'is-h' : 'is-v'}">${orient === 'H' ? `Horizontal · ${doc.setup.rows} Z` : `Vertikal · ${doc.setup.cols} S`}</span>
      </div>
      <p class="muted small">Erstelle oben zuerst mindestens eine ${orient === 'H' ? 'horizontale' : 'vertikale'} Bubble (z. B. <code>5+5+4</code>), um die Kombinatorik-Tabelle zu füllen.</p>
    </section>`;
  }

  const evalRes = activeScenario
    ? evaluateBubbleScenario(doc.setup, doc.bubbles, activeScenario)
    : null;

  const lengths = evalRes
    ? evalRes.columns.map((c) => c.length)
    : Array.from(
        new Set(doc.setup.words.filter((w) => w.orientation === orient).map((w) => w.length)),
      ).sort((a, b) => a - b);

  const tableHtml = !activeScenario || !evalRes
    ? `<div class="empty-hint">
         <p class="muted small">Lege eine Option an, um Bubble-Anzahlen gegeneinander und gegen alle Wortlängen abzugleichen.</p>
         <button type="button" class="btn btn-accent btn-sm" data-create-scenario="${orient}">+ Option A anlegen</button>
       </div>`
    : `<div class="matrix-scroll">
         <table class="matrix-table">
           <thead>
             <tr>
               <th>Anzahl</th>
               <th>Bubble</th>
               <th>Max</th>
               ${lengths.map((len) => `<th>${len}er</th>`).join('')}
             </tr>
           </thead>
           <tbody>
             ${orientBubbles
               .map((b) => {
                 const maxInfo = computeBubbleMaxOccurrences(doc.setup, b);
                 const count = Math.max(0, Math.trunc(activeScenario.counts[b.id] ?? 0));
                 const isInv = invariantMap.has(b.id) && scenarios.length >= 2;
                 return `<tr class="${isInv ? 'is-invariant' : ''}">
                   <td>
                     <div class="count-stepper">
                       <button type="button" class="step-mini-btn" data-scen-step="${esc(activeScenario.id)}:${esc(b.id)}:-1" ${count <= 0 ? 'disabled' : ''}>−</button>
                       <input type="number" class="count-input" min="0" max="${maxInfo.lineCap}" value="${count}" data-scen-input="${esc(activeScenario.id)}:${esc(b.id)}" aria-label="Anzahl für ${esc(b.slots.join('+'))}" />
                       <button type="button" class="step-mini-btn" data-scen-step="${esc(activeScenario.id)}:${esc(b.id)}:1" ${count >= maxInfo.maxCount ? 'disabled' : ''}>+</button>
                     </div>
                   </td>
                   <td class="mono-num">
                     <span class="matrix-pattern ${orient === 'H' ? 'is-h' : 'is-v'}">${esc(b.slots.join('+'))}</span>
                   </td>
                   <td class="mono-num muted small">${maxInfo.maxCount}×</td>
                   ${lengths
                     .map((len) => {
                       const per = b.slots.filter((x) => x === len).length;
                       const val = per * count;
                       return `<td class="mono-num ${val > 0 ? 'is-nonzero' : 'muted'}">
                         ${per > 0 ? `<strong>${val}</strong><span class="cell-mult">×${per}</span>` : '—'}
                       </td>`;
                     })
                     .join('')}
                 </tr>`;
               })
               .join('')}
           </tbody>
           <tfoot>
             <tr class="sum-row">
               <td class="mono-num ${evalRes.totalLinesUsed === evalRes.totalLinesTarget ? 'is-ok' : evalRes.totalLinesUsed > evalRes.totalLinesTarget ? 'is-err' : 'is-warn'}">
                 <strong>${evalRes.totalLinesUsed}/${evalRes.totalLinesTarget}</strong>
               </td>
               <td colspan="2" class="small muted">Summe (Σ)</td>
               ${evalRes.columns
                 .map(
                   (c) =>
                     `<td class="mono-num ${c.delta === 0 ? 'is-ok' : c.delta > 0 ? 'is-err' : 'is-warn'}"><strong>${c.used}</strong></td>`,
                 )
                 .join('')}
             </tr>
             <tr class="target-row">
               <td class="mono-num muted">${evalRes.totalLinesTarget}</td>
               <td colspan="2" class="small muted">Soll</td>
               ${evalRes.columns
                 .map((c) => `<td class="mono-num muted">${c.target}</td>`)
                 .join('')}
             </tr>
             <tr class="delta-row">
               <td class="mono-num ${evalRes.totalLinesUsed === evalRes.totalLinesTarget ? 'is-ok' : evalRes.totalLinesUsed > evalRes.totalLinesTarget ? 'is-err' : 'is-warn'}">
                 ${evalRes.totalLinesUsed - evalRes.totalLinesTarget === 0 ? '0 ✓' : evalRes.totalLinesUsed - evalRes.totalLinesTarget > 0 ? `+${evalRes.totalLinesUsed - evalRes.totalLinesTarget}` : `${evalRes.totalLinesUsed - evalRes.totalLinesTarget}`}
               </td>
               <td colspan="2" class="small muted">Rest (Δ)</td>
               ${evalRes.columns
                 .map(
                   (c) =>
                     `<td class="mono-num ${c.delta === 0 ? 'is-ok' : c.delta > 0 ? 'is-err' : 'is-warn'}">${c.delta === 0 ? '0 ✓' : c.delta > 0 ? `+${c.delta}` : `${c.delta}`}</td>`,
                 )
                 .join('')}
             </tr>
           </tfoot>
         </table>
       </div>`;

  const compareStripHtml =
    scenarios.length >= 2
      ? `<div class="scenario-compare-strip">
           <div class="compare-head">
             <strong class="small">Parallel-Vergleich (${scenarios.length} Optionen)</strong>
             ${
               invariants.length > 0
                 ? `<span class="badge badge-ok">Invarianten: ${invariants
                     .map((inv) => {
                       const b = orientBubbles.find((x) => x.id === inv.bubbleId);
                       return b ? `${b.slots.join('+')} (${inv.count}×)` : '';
                     })
                     .filter(Boolean)
                     .join(' · ')}</span>`
                 : `<span class="muted small">Keine gemeinsamen Fix-Anzahlen</span>`
             }
           </div>
           <div class="compare-cards">
             ${scenarios
               .map((s) => {
                 const ev = evaluateBubbleScenario(doc.setup, doc.bubbles, s);
                 const parts = orientBubbles
                   .filter((b) => (s.counts[b.id] ?? 0) > 0)
                   .map((b) => `${b.slots.join('+')} (${s.counts[b.id]}×)`)
                   .join(' · ');
                 return `<button type="button" class="compare-card ${s.id === activeScenario?.id ? 'is-active' : ''} ${ev.isExact ? 'is-ok' : ev.hasOverflow ? 'is-err' : ''}" data-select-scenario="${orient}:${esc(s.id)}">
                   <strong>${esc(s.name)} ${ev.isExact ? '✓' : ev.hasOverflow ? '!' : ''}</strong>
                   <span class="small mono-num">${esc(parts || 'leer')} · ${ev.totalLinesUsed}/${ev.totalLinesTarget}</span>
                 </button>`;
               })
               .join('')}
           </div>
         </div>`
      : '';

  return `<section class="card matrix-card">
    <div class="card-head">
      <h2>Kombinatorik-Matrix</h2>
      <span class="orient-badge ${orient === 'H' ? 'is-h' : 'is-v'}">${orient === 'H' ? `Horizontal · ${doc.setup.rows} Z` : `Vertikal · ${doc.setup.cols} S`}</span>
    </div>

    <div class="scenario-tabs-bar">
      ${tabsHtml}
      <button type="button" class="btn btn-secondary btn-xs" data-create-scenario="${orient}">+ Option</button>
      ${
        activeScenario
          ? `<button type="button" class="btn btn-ghost btn-xs" data-dup-scenario="${esc(activeScenario.id)}" title="Option duplizieren">⧉ Dupl.</button>
             <button type="button" class="btn btn-ghost btn-xs danger-text" data-del-scenario="${esc(activeScenario.id)}" title="Option löschen">🗑</button>`
          : ''
      }
    </div>

    ${tableHtml}
    ${compareStripHtml}
  </section>`;
}

export function renderBubblesView(
  container: HTMLElement,
  state: StoreState,
  cb: BubblesViewCallbacks,
): void {
  const { doc, filter, activeBubbleId, bubblesOrientation } = state;
  const orient = bubblesOrientation;
  const linkedIds = new Set<string>();
  for (const l of doc.links) {
    linkedIds.add(l.hWordId);
    linkedIds.add(l.vWordId);
  }
  const placedIds = new Set(doc.placements.map((p) => p.wordId));

  const buildLengthCounts = (o: Orientation): readonly (readonly [number, number])[] => {
    const counts = new Map<number, number>();
    for (const w of doc.setup.words) {
      if (w.orientation !== o) continue;
      counts.set(w.length, (counts.get(w.length) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  };
  const activeLengths = buildLengthCounts(orient);
  const targetLineLen = orient === 'H' ? doc.setup.cols : doc.setup.rows;
  const orientBubbles = doc.bubbles.filter((b) => b.orientation === orient);
  const hBubbleCount = doc.bubbles.filter((b) => b.orientation === 'H').length;
  const vBubbleCount = doc.bubbles.filter((b) => b.orientation === 'V').length;
  const hasExactFor = (o: Orientation): boolean =>
    (doc.bubbleScenarios ?? []).some(
      (s) => s.orientation === o && evaluateBubbleScenario(doc.setup, doc.bubbles, s).isExact,
    );

  const bubblesHtml =
    orientBubbles.length === 0
      ? `<p class="muted small">Noch keine ${orient === 'H' ? 'horizontalen' : 'vertikalen'} Bubbles. Ziehe zwei Längengruppen aufeinander oder auf <strong>+ Neue ${orient}-Bubble</strong>.</p>`
      : orientBubbles
          .map((b) =>
            renderBubbleCard(
              b,
              b.id === activeBubbleId,
              targetLineLen,
              state,
              linkedIds,
              placedIds,
            ),
          )
          .join('');

  container.innerHTML = `<div class="bubbles-shell">
    <div class="orient-switcher" role="tablist" aria-label="Bubble-Richtung">
      <button type="button" role="tab" aria-selected="${orient === 'H'}" class="orient-tab is-h ${orient === 'H' ? 'is-active' : ''}" data-bubbles-orient="H">
        <span>Horizontal</span>
        <span class="orient-tab-meta">${doc.setup.rows} Z · Σ=${doc.setup.cols} (${hBubbleCount}B)</span>
        ${hasExactFor('H') ? '<span class="orient-tab-ok" title="Exakte Option vorhanden">✓</span>' : ''}
      </button>
      <button type="button" role="tab" aria-selected="${orient === 'V'}" class="orient-tab is-v ${orient === 'V' ? 'is-active' : ''}" data-bubbles-orient="V">
        <span>Vertikal</span>
        <span class="orient-tab-meta">${doc.setup.cols} S · Σ=${doc.setup.rows} (${vBubbleCount}B)</span>
        ${hasExactFor('V') ? '<span class="orient-tab-ok" title="Exakte Option vorhanden">✓</span>' : ''}
      </button>
    </div>

    <section class="card">
      <div class="card-head">
        <h2>2. ${orient === 'H' ? 'Horizontale' : 'Vertikale'} Bubbles</h2>
        <div class="status-pills">
          <input type="text" id="bubbles-pattern-input" class="pattern-input-sm" placeholder="Wörter filtern (z. B. ?A?)" value="${esc(filter.pattern)}" />
          <button type="button" class="btn btn-accent btn-sm" id="bubbles-next-btn">3. Wortkreuze →</button>
        </div>
      </div>

      <div class="length-catalog">
        <div class="catalog-row">
          <span class="orient-badge ${orient === 'H' ? 'is-h' : 'is-v'}">${orient}</span>
          ${activeLengths
            .map(
              ([len, cnt]) =>
                `<div class="len-drag-chip ${orient === 'H' ? 'is-h' : 'is-v'}" data-len-drag="${orient}:${len}" data-primary-drop="${orient}:${len}" data-bubble-orient="${orient}" title="Auf andere ${orient}-Primary, ${orient}-Bubble oder + Neue ${orient}-Bubble ziehen">${len}er · ${cnt}</div>`,
            )
            .join('')}
          <button type="button" class="new-bubble-drop ${orient === 'H' ? 'is-h' : 'is-v'}" data-new-bubble-drop="${orient}" data-bubble-orient="${orient}" id="new-bubble-${orient.toLowerCase()}">+ Neue ${orient}-Bubble (Σ=${targetLineLen})</button>
        </div>
      </div>

      <div class="bubbles-list">${bubblesHtml}</div>
    </section>

    ${renderMatrixSection(state, orient)}
  </div>`;

  container.querySelectorAll<HTMLButtonElement>('[data-bubbles-orient]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cb.onSetOrientation(btn.dataset['bubblesOrient'] as Orientation);
    });
  });

  const patternInput = container.querySelector<HTMLInputElement>('#bubbles-pattern-input');
  patternInput?.addEventListener('input', () => {
    const pos = patternInput.selectionStart ?? patternInput.value.length;
    cb.onUpdateFilter({ pattern: patternInput.value });
    const next = container.querySelector<HTMLInputElement>('#bubbles-pattern-input');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  container.querySelector('#bubbles-next-btn')?.addEventListener('click', cb.onGoCrosses);
  container.querySelector(`#new-bubble-${orient.toLowerCase()}`)?.addEventListener('click', () => cb.onCreateBubble(orient, []));

  // Bubble-Matrix Events
  container.querySelectorAll<HTMLButtonElement>('[data-create-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onCreateScenario(btn.dataset['createScenario'] as Orientation));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-dup-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onDuplicateScenario(btn.dataset['dupScenario']!));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-del-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onDeleteScenario(btn.dataset['delScenario']!));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-select-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [orient, id] = (btn.dataset['selectScenario'] ?? '').split(':');
      if (orient && id) cb.onSelectScenario(orient as Orientation, id);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-scen-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [scenId, bId, deltaStr] = (btn.dataset['scenStep'] ?? '').split(':');
      if (!scenId || !bId) return;
      const scen = (doc.bubbleScenarios ?? []).find((s) => s.id === scenId);
      const cur = Math.max(0, Math.trunc(scen?.counts[bId] ?? 0));
      cb.onSetScenarioCount(scenId, bId, Math.max(0, cur + Number(deltaStr)));
    });
  });
  container.querySelectorAll<HTMLInputElement>('[data-scen-input]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const [scenId, bId] = (inp.dataset['scenInput'] ?? '').split(':');
      if (!scenId || !bId) return;
      cb.onSetScenarioCount(scenId, bId, Math.max(0, Math.trunc(Number(inp.value) || 0)));
    });
  });

  // Primary & Composed Bubble Drag-Merge + Rot-Hover bei Richtungs-Mismatch
  const BUBBLE_DROP_SELECTOR = '[data-primary-drop], [data-bubble-drop], [data-new-bubble-drop]';

  const clearBubbleMergeHints = (): void => {
    container.querySelectorAll('.is-merge-target, .is-merge-mismatch').forEach((el) => {
      el.classList.remove('is-merge-target', 'is-merge-mismatch');
    });
  };

  const classifyBubbleTarget = (
    payload: DragPayload,
    srcEl: HTMLElement,
    target: HTMLElement,
  ): DragTargetState => {
    if (target === srcEl) return 'neutral';
    const dragOrient =
      payload.kind === 'length-group' || payload.kind === 'composed-bubble'
        ? payload.orientation
        : null;
    if (!dragOrient) return 'neutral';
    const targetOrient = target.dataset['bubbleOrient'] as Orientation | undefined;
    if (targetOrient && targetOrient !== dragOrient) return 'invalid';
    if (payload.kind === 'composed-bubble') {
      if (target.dataset['bubbleDrop'] === payload.bubbleId) return 'neutral';
      if (target.dataset['newBubbleDrop']) return 'invalid';
    }
    return 'valid';
  };

  const highlightBubbleTargets = (dragOrient: Orientation, srcEl: HTMLElement): void => {
    container.querySelectorAll<HTMLElement>(BUBBLE_DROP_SELECTOR).forEach((el) => {
      if (el === srcEl) return;
      const tOrient = el.dataset['bubbleOrient'] as Orientation | undefined;
      el.classList.add(tOrient === dragOrient ? 'is-merge-target' : 'is-merge-mismatch');
    });
  };

  container.querySelectorAll<HTMLElement>('[data-len-drag]').forEach((chip) => {
    const [orient, lenStr] = (chip.dataset['lenDrag'] ?? 'H:4').split(':');
    const orientation = orient as Orientation;
    const length = Number(lenStr);

    chip.addEventListener('click', () => {
      if (shouldSuppressClick()) return;
      const active = doc.bubbles.find((b) => b.id === activeBubbleId);
      if (active && active.orientation === orientation) {
        cb.onAppendSlot(active.id, length);
      } else {
        cb.onCreateBubble(orientation, [length]);
      }
    });

    bindPointerDrag(
      chip,
      { kind: 'length-group', orientation, length, label: `${orientation} · ${length}er` },
      BUBBLE_DROP_SELECTOR,
      {
        onStart: () => highlightBubbleTargets(orientation, chip),
        classifyTarget: (payload, target) => classifyBubbleTarget(payload, chip, target),
        onDrop: (payload, target, dropState) => {
          clearBubbleMergeHints();
          if (!target || payload.kind !== 'length-group' || target === chip) return;
          if (dropState === 'invalid') {
            cb.onNotify('Nur gleiche Richtung kombinierbar (H+H oder V+V).');
            return;
          }
          const newOrient = target.dataset['newBubbleDrop'] as Orientation | undefined;
          if (newOrient && newOrient === payload.orientation) {
            cb.onCreateBubble(newOrient, [payload.length]);
            return;
          }
          const primaryRaw = target.dataset['primaryDrop'];
          if (primaryRaw) {
            const [pOrient, pLenStr] = primaryRaw.split(':');
            if (pOrient === payload.orientation) {
              cb.onCreateBubble(payload.orientation, [Number(pLenStr), payload.length]);
            }
            return;
          }
          const bId = target.dataset['bubbleDrop'];
          if (bId) {
            const targetBubble = doc.bubbles.find((b) => b.id === bId);
            if (targetBubble && targetBubble.orientation === payload.orientation) {
              cb.onAppendSlot(bId, payload.length);
            }
          }
        },
        onCancel: clearBubbleMergeHints,
      },
    );
  });

  container.querySelectorAll<HTMLElement>('[data-composed-drag]').forEach((head) => {
    const bId = head.dataset['composedDrag']!;
    const bubble = doc.bubbles.find((b) => b.id === bId);
    if (!bubble) return;
    const cardEl = head.closest<HTMLElement>('[data-bubble-card]') ?? head;

    bindPointerDrag(
      head,
      {
        kind: 'composed-bubble',
        bubbleId: bubble.id,
        orientation: bubble.orientation,
        slots: bubble.slots,
        label: `${bubble.orientation}: ${bubble.slots.join('+') || 'leer'}`,
      },
      '[data-primary-drop], [data-bubble-drop]',
      {
        onStart: () => {
          container.querySelectorAll<HTMLElement>('[data-primary-drop], [data-bubble-drop]').forEach((el) => {
            if (el === cardEl || el.dataset['bubbleDrop'] === bubble.id) return;
            const tOrient = el.dataset['bubbleOrient'] as Orientation | undefined;
            el.classList.add(tOrient === bubble.orientation ? 'is-merge-target' : 'is-merge-mismatch');
          });
        },
        classifyTarget: (payload, target) => classifyBubbleTarget(payload, cardEl, target),
        onDrop: (payload, target, dropState) => {
          clearBubbleMergeHints();
          if (!target || payload.kind !== 'composed-bubble') return;
          if (dropState === 'invalid') {
            cb.onNotify('Nur gleiche Richtung verschmelzbar (H+H oder V+V).');
            return;
          }
          const primaryRaw = target.dataset['primaryDrop'];
          if (primaryRaw) {
            const [pOrient, pLenStr] = primaryRaw.split(':');
            if (pOrient === payload.orientation) {
              cb.onAppendSlot(payload.bubbleId, Number(pLenStr));
            }
            return;
          }
          const targetBid = target.dataset['bubbleDrop'];
          if (targetBid && targetBid !== payload.bubbleId) {
            cb.onMergeBubbles(payload.bubbleId, targetBid);
          }
        },
        onCancel: clearBubbleMergeHints,
      },
    );
  });

  container.querySelectorAll<HTMLElement>('[data-bubble-card]').forEach((card) => {
    const bId = card.dataset['bubbleCard']!;
    card.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button, input')) return;
      cb.onSelectActiveBubble(bId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bubble-rotate]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onRotateBubble(btn.dataset['bubbleRotate']!, 1);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-bubble-dup]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onDuplicateBubble(btn.dataset['bubbleDup']!);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-bubble-del]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onDeleteBubble(btn.dataset['bubbleDel']!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-slot-move]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [bId, idxStr, dirStr] = (btn.dataset['slotMove'] ?? '').split(':');
      if (bId) cb.onReorderSlot(bId, Number(idxStr), Number(idxStr) + Number(dirStr));
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-slot-del]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [bId, idxStr] = (btn.dataset['slotDel'] ?? '').split(':');
      if (bId) cb.onRemoveSlot(bId, Number(idxStr));
    });
  });

  container.querySelectorAll<HTMLElement>('[data-slot-drag]').forEach((slotEl) => {
    const [bId, idxStr] = (slotEl.dataset['slotDrag'] ?? '').split(':');
    const slotIndex = Number(idxStr);
    const len = Number(slotEl.dataset['slotLen'] ?? '0');
    if (!bId) return;
    bindPointerDrag(
      slotEl,
      { kind: 'bubble-slot', bubbleId: bId, slotIndex, length: len, label: `${len}er Slot` },
      '[data-slot-drop]',
      {
        onDrop: (payload, target) => {
          if (!target || payload.kind !== 'bubble-slot') return;
          const [tBid, tIdxStr] = (target.dataset['slotDrop'] ?? '').split(':');
          if (tBid === payload.bubbleId) {
            cb.onReorderSlot(payload.bubbleId, payload.slotIndex, Number(tIdxStr));
          }
        },
      },
    );
  });
}
