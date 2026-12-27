import {
  buildAlignPiece,
  buildAnchorClusters,
  hasAnyPossibleAlignment,
} from '../model/clusters.ts';
import { filterWords } from '../model/parser.ts';
import type {
  AnchorCluster,
  CombinatoricsBubble,
  Orientation,
  WordEntry,
  WordFilter,
  WordStatusFilter,
} from '../model/types.ts';
import type { StoreState } from '../store/puzzleStore.ts';
import { bindPointerDrag, shouldSuppressClick, type DragPayload, type DragTargetState } from './drag.ts';
import { esc } from './esc.ts';
import { renderWordGlyph } from './wordTile.ts';

export type ConstraintsViewCallbacks = {
  readonly onSetSubTab: (sub: 'bubbles' | 'crosses') => void;
  readonly onUpdateFilter: (patch: Partial<WordFilter>) => void;
  readonly onResetFilter: () => void;
  readonly onCreateBubble: (orientation: Orientation, initialSlots: readonly number[]) => void;
  readonly onSelectActiveBubble: (bubbleId: string | null) => void;
  readonly onAppendSlot: (bubbleId: string, length: number) => void;
  readonly onMergeBubbles: (sourceBubbleId: string, targetBubbleId: string) => void;
  readonly onReorderSlot: (bubbleId: string, fromIdx: number, toIdx: number) => void;
  readonly onRotateBubble: (bubbleId: string, dir: 1 | -1) => void;
  readonly onDuplicateBubble: (bubbleId: string) => void;
  readonly onRemoveSlot: (bubbleId: string, slotIndex: number) => void;
  readonly onDeleteBubble: (bubbleId: string) => void;
  readonly onAttemptLink: (wordAId: string, wordBId: string) => void;
  readonly onRemoveLink: (linkId: string) => void;
  readonly onSetLinkSource: (wordId: string | null) => void;
  readonly onNotify: (msg: string) => void;
  readonly onGoPlacement: () => void;
};

function renderMiniClusterGrid(
  cluster: AnchorCluster,
  wordMap: ReadonlyMap<string, WordEntry>,
): string {
  let maxR = 0;
  let maxC = 0;
  const cells = new Map<string, { readonly letter: string; readonly hasH: boolean; readonly hasV: boolean }>();

  for (const m of cluster.members) {
    const w = wordMap.get(m.wordId);
    if (!w) continue;
    for (let i = 0; i < w.text.length; i += 1) {
      const r = m.orientation === 'H' ? m.relRow : m.relRow + i;
      const c = m.orientation === 'H' ? m.relCol + i : m.relCol;
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
      const k = `${r},${c}`;
      const prev = cells.get(k);
      cells.set(k, {
        letter: w.text[i] ?? '',
        hasH: (prev?.hasH ?? false) || m.orientation === 'H',
        hasV: (prev?.hasV ?? false) || m.orientation === 'V',
      });
    }
  }

  const rows = maxR + 1;
  const cols = maxC + 1;
  const gridCellsHtml: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const info = cells.get(`${r},${c}`);
      if (!info) {
        gridCellsHtml.push(`<div class="mini-cell is-empty"></div>`);
      } else {
        const cls =
          info.hasH && info.hasV
            ? 'is-cross'
            : info.hasH
              ? 'is-h'
              : 'is-v';
        gridCellsHtml.push(`<div class="mini-cell ${cls}">${esc(info.letter)}</div>`);
      }
    }
  }

  return `<div class="mini-grid" style="grid-template-columns: repeat(${cols}, 24px);">${gridCellsHtml.join('')}</div>`;
}

function renderBubbleCard(
  bubble: CombinatoricsBubble,
  isActive: boolean,
  targetLineLen: number,
  allWords: readonly WordEntry[],
  filter: WordFilter,
  linkedIds: ReadonlySet<string>,
  placedIds: ReadonlySet<string>,
): string {
  const sum = bubble.slots.reduce((a, b) => a + b, 0);
  const sumCls =
    sum === targetLineLen ? 'badge-ok' : sum > targetLineLen ? 'badge-err' : 'badge-warn';
  const sumLabel =
    sum === targetLineLen
      ? `Σ ${sum}/${targetLineLen} ✓`
      : sum > targetLineLen
        ? `Σ ${sum}/${targetLineLen} !`
        : `Σ ${sum}/${targetLineLen}`;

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
        allWords,
        { ...filter, orientation: bubble.orientation, lengths: [len] },
        { linkedWordIds: linkedIds, placedWordIds: placedIds },
      );
      const countUsed = bubble.slots.filter((s) => s === len).length;
      const wordsHtml =
        wordsForLen.length === 0
          ? `<span class="muted small">— keine Treffer —</span>`
          : wordsForLen
              .map((w) => {
                const isLinked = linkedIds.has(w.id);
                const isPlaced = placedIds.has(w.id);
                return `<div class="mini-word-chip ${w.orientation === 'H' ? 'is-h' : 'is-v'} ${w.orientation === 'V' ? 'is-v-vertical' : ''} ${isPlaced ? 'is-placed' : ''} ${isLinked ? 'is-linked' : ''}" data-word-drag="${esc(w.id)}" data-word-orient="${w.orientation}" data-word-text="${esc(w.text)}" data-word-drop="${esc(w.id)}" title="${esc(w.text)} (${w.length}${w.orientation}) — ziehen für Wortkreuz">
                  ${renderWordGlyph(w.text, w.orientation)}
                  ${
                    w.orientation === 'V' && (isLinked || isPlaced)
                      ? `<span class="v-tags-row">${isLinked ? '<span class="tag-dot" title="Verankert">⛓</span>' : ''}${isPlaced ? '<span class="tag-dot is-ok" title="Platziert">✓</span>' : ''}</span>`
                      : `${isLinked ? '<span class="tag-dot" title="Verankert">⛓</span>' : ''}${isPlaced ? '<span class="tag-dot is-ok" title="Platziert">✓</span>' : ''}`
                  }
                </div>`;
              })
              .join('');

      return `<div class="bubble-len-col">
        <div class="bubble-len-col-head">
          <strong>${len}er</strong>
          <span class="muted small">${countUsed}× im Muster · ${wordsForLen.length} Wörter</span>
        </div>
        <div class="bubble-len-col-list ${bubble.orientation === 'V' ? 'is-v-list' : ''}">${wordsHtml}</div>
      </div>`;
    })
    .join('');

  return `<article class="bubble-card ${bubble.orientation === 'H' ? 'is-h' : 'is-v'} ${isActive ? 'is-active' : ''}" data-bubble-card="${esc(bubble.id)}" data-bubble-drop="${esc(bubble.id)}" data-bubble-orient="${bubble.orientation}">
    <div class="bubble-card-head" data-composed-drag="${esc(bubble.id)}" data-composed-orient="${bubble.orientation}" title="Kopfzeile ziehen, um diese Bubble mit einer anderen zu verschmelzen">
      <div class="bubble-head-left">
        <span class="bubble-drag-grip" aria-hidden="true">⠿</span>
        <span class="orient-badge ${bubble.orientation === 'H' ? 'is-h' : 'is-v'}">${bubble.orientation === 'H' ? 'Horizontal' : 'Vertikal'}</span>
        <span class="badge ${sumCls}">${sumLabel}</span>
      </div>
      <div class="bubble-actions">
        <button type="button" class="btn btn-ghost btn-xs" data-bubble-rotate="${esc(bubble.id)}" title="Reihenfolge rotieren (z. B. 5+5+4 → 4+5+5)">↻ Rotieren</button>
        <button type="button" class="btn btn-ghost btn-xs" data-bubble-dup="${esc(bubble.id)}" title="Bubble duplizieren">⧉ Dupl.</button>
        <button type="button" class="btn btn-ghost btn-xs danger-text" data-bubble-del="${esc(bubble.id)}" title="Bubble löschen">🗑</button>
      </div>
    </div>
    <div class="bubble-slots-row">${slotsHtml}</div>
    ${
      uniqueLengths.length > 0
        ? `<div class="bubble-cols-wrap" style="grid-template-columns: repeat(${Math.min(uniqueLengths.length, 4)}, minmax(115px, 1fr));">${bubbleWordsColsHtml}</div>`
        : ''
    }
  </article>`;
}

export function renderConstraintsView(
  container: HTMLElement,
  state: StoreState,
  cb: ConstraintsViewCallbacks,
): void {
  const { doc, filter, activeBubbleId, linkSourceWordId, constraintsSubTab } = state;
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  const clusters = buildAnchorClusters(doc.setup.words, doc.links);
  const linkedIds = new Set<string>();
  for (const l of doc.links) {
    linkedIds.add(l.hWordId);
    linkedIds.add(l.vWordId);
  }
  const placedIds = new Set(doc.placements.map((p) => p.wordId));

  const buildLengthCounts = (orient: Orientation): readonly (readonly [number, number])[] => {
    const counts = new Map<number, number>();
    for (const w of doc.setup.words) {
      if (w.orientation !== orient) continue;
      counts.set(w.length, (counts.get(w.length) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  };
  const hLengths = buildLengthCounts('H');
  const vLengths = buildLengthCounts('V');
  const allUniqueLengths = Array.from(
    new Set(doc.setup.words.map((w) => w.length)),
  ).sort((a, b) => a - b);

  const filteredBankWords = filterWords(doc.setup.words, filter, {
    linkedWordIds: linkedIds,
    placedWordIds: placedIds,
  }).slice().sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    return a.text.localeCompare(b.text);
  });
  const bankH = filteredBankWords.filter((w) => w.orientation === 'H');
  const bankV = filteredBankWords.filter((w) => w.orientation === 'V');

  const activeLenSet = new Set(filter.lengths);
  const linkSourceWord = linkSourceWordId ? wordMap.get(linkSourceWordId) ?? null : null;
  const linkSourcePiece = linkSourceWord
    ? buildAlignPiece(doc.setup.words, doc.links, linkSourceWord.id)
    : null;

  const clustersHtml =
    clusters.length === 0
      ? `<p class="muted small">Noch keine Wortkreuze verankert. Ziehe ein Wort auf ein anderes Wort oder auf einen bestehenden Cluster (oder nutze <code>⛓</code>).</p>`
      : `<div class="cluster-grid">
          ${clusters
            .map((cl) => {
              const anchorId = cl.members[0]?.wordId ?? '';
              const linkChips = cl.linkIds
                .map((lid) => {
                  const link = doc.links.find((l) => l.id === lid);
                  if (!link) return '';
                  const hW = wordMap.get(link.hWordId);
                  const vW = wordMap.get(link.vWordId);
                  const ch = hW?.text[link.hIndex] ?? '?';
                  return `<span class="link-chip">
                    <span>${esc(hW?.text ?? link.hWordId)}×${esc(vW?.text ?? link.vWordId)} (${esc(ch)})</span>
                    <button type="button" class="chip-mini-btn" data-remove-link="${esc(link.id)}" title="Verankerung lösen">×</button>
                  </span>`;
                })
                .join('');
              return `<article class="cluster-card ${cl.isConsistent ? '' : 'is-conflict'}" data-cluster-id="${esc(cl.id)}" data-cluster-drag="${esc(anchorId)}" data-cluster-drop="${esc(anchorId)}" title="Ziehe ein Wort hierher (oder ziehe diesen Cluster auf ein anderes Wort), um den Ausrichtungs-Dialog zu öffnen">
                <div class="cluster-head">
                  <span class="badge ${cl.isConsistent ? 'badge-ok' : 'badge-err'}">${cl.members.length} Wörter ${cl.isConsistent ? '✓' : '⚠ Konflikt'}</span>
                  ${cl.inconsistencyReason ? `<span class="small danger-text">${esc(cl.inconsistencyReason)}</span>` : ''}
                </div>
                <div class="cluster-preview-wrap">${renderMiniClusterGrid(cl, wordMap)}</div>
                <div class="link-chip-row">${linkChips}</div>
              </article>`;
            })
            .join('')}
        </div>`;

  const bubblesHtml =
    doc.bubbles.length === 0
      ? `<p class="muted small">Noch keine Bubbles. Ziehe zwei gleichgerichtete Längengruppen aufeinander oder auf <strong>+ Neue H/V-Bubble</strong>.</p>`
      : doc.bubbles
          .map((b) =>
            renderBubbleCard(
              b,
              b.id === activeBubbleId,
              b.orientation === 'H' ? doc.setup.cols : doc.setup.rows,
              doc.setup.words,
              filter,
              linkedIds,
              placedIds,
            ),
          )
          .join('');

  const renderBankWordChip = (w: WordEntry): string => {
    const isLinked = linkedIds.has(w.id);
    const isPlaced = placedIds.has(w.id);
    const isSource = linkSourceWordId === w.id;
    let compatCls = '';
    if (linkSourcePiece && linkSourceWordId !== w.id) {
      const targetPiece = buildAlignPiece(doc.setup.words, doc.links, w.id);
      compatCls = hasAnyPossibleAlignment(linkSourcePiece, targetPiece)
        ? 'is-cross-compat'
        : 'is-cross-none';
    }
    const isV = w.orientation === 'V';
    return `<div class="bank-word-chip ${isV ? 'is-v is-v-vertical' : 'is-h'} ${isLinked ? 'is-linked' : ''} ${isPlaced ? 'is-placed' : ''} ${isSource ? 'is-link-src' : ''} ${compatCls}" data-word-drag="${esc(w.id)}" data-word-drop="${esc(w.id)}" data-word-orient="${w.orientation}" data-word-text="${esc(w.text)}">
      ${renderWordGlyph(w.text, w.orientation)}
      <div class="bank-word-footer">
        <span class="bank-word-meta">${w.length}${w.orientation}</span>
        <button type="button" class="chip-mini-btn link-tap-btn" data-link-tap="${esc(w.id)}" title="Für Wortkreuz auswählen">⛓</button>
      </div>
    </div>`;
  };

  container.innerHTML = `<div class="constraints-shell">
    <section class="card filter-bar-card">
      <div class="filter-row">
        <input type="text" id="constraints-pattern-input" class="pattern-input" placeholder="Pattern-Filter (z. B. ?A?R, ^E, E$, AR)…" value="${esc(filter.pattern)}" />
        <div class="tool-pills">
          ${(['all', 'H', 'V'] as const)
            .map(
              (o) =>
                `<button type="button" class="pill-btn ${filter.orientation === o ? 'is-active' : ''}" data-filter-orient="${o}">${o === 'all' ? 'Alle' : o === 'H' ? 'H' : 'V'}</button>`,
            )
            .join('')}
        </div>
        <div class="tool-pills">
          ${(
            [
              ['all', 'Alle'],
              ['free', 'Frei'],
              ['linked', 'Anker'],
              ['placed', 'Platziert'],
            ] as readonly (readonly [WordStatusFilter, string])[]
          )
            .map(
              ([st, lbl]) =>
                `<button type="button" class="pill-btn ${filter.status === st ? 'is-active' : ''}" data-filter-status="${st}">${lbl}</button>`,
            )
            .join('')}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="constraints-reset-filter">Reset</button>
      </div>
      <div class="len-filter-row">
        <span class="muted small">Längen:</span>
        ${allUniqueLengths
          .map(
            (len) =>
              `<button type="button" class="pill-btn pill-sm ${activeLenSet.has(len) ? 'is-active' : ''}" data-filter-len="${len}">${len}er</button>`,
          )
          .join('')}
        <button type="button" class="btn btn-accent btn-sm push-right" id="constraints-next-btn">
          Weiter zu 3. Placement →
        </button>
      </div>
    </section>

    <div class="mobile-subtabs" role="tablist">
      <button type="button" class="pill-btn ${constraintsSubTab === 'bubbles' ? 'is-active' : ''}" data-subtab="bubbles">Kombinatorik-Bubbles (${doc.bubbles.length})</button>
      <button type="button" class="pill-btn ${constraintsSubTab === 'crosses' ? 'is-active' : ''}" data-subtab="crosses">Wortkreuze &amp; Cluster (${clusters.length})</button>
    </div>

    <div class="constraints-grid sub-${constraintsSubTab}">
      <section class="card bubbles-pane">
        <div class="card-head">
          <h2>Kombinatorik-Bubbles</h2>
          <span class="badge">${doc.bubbles.length} Bubbles</span>
        </div>

        <div class="length-catalog">
          <div class="catalog-row">
            <span class="orient-badge is-h">H</span>
            ${hLengths
              .map(
                ([len, cnt]) =>
                  `<div class="len-drag-chip is-h" data-len-drag="H:${len}" data-primary-drop="H:${len}" data-bubble-orient="H" title="Auf andere H-Primary, H-Bubble oder + Neue H-Bubble ziehen">${len}er · ${cnt}</div>`,
              )
              .join('')}
            <button type="button" class="new-bubble-drop is-h" data-new-bubble-drop="H" data-bubble-orient="H" id="new-bubble-h">+ Neue H-Bubble (Σ=${doc.setup.cols})</button>
          </div>
          <div class="catalog-row">
            <span class="orient-badge is-v">V</span>
            ${vLengths
              .map(
                ([len, cnt]) =>
                  `<div class="len-drag-chip is-v" data-len-drag="V:${len}" data-primary-drop="V:${len}" data-bubble-orient="V" title="Auf andere V-Primary, V-Bubble oder + Neue V-Bubble ziehen">${len}er · ${cnt}</div>`,
              )
              .join('')}
            <button type="button" class="new-bubble-drop is-v" data-new-bubble-drop="V" data-bubble-orient="V" id="new-bubble-v">+ Neue V-Bubble (Σ=${doc.setup.rows})</button>
          </div>
        </div>

        <div class="bubbles-list">${bubblesHtml}</div>
      </section>

      <section class="card crosses-pane">
        <div class="card-head">
          <h2>Wortkreuze &amp; Anker-Cluster</h2>
          <span class="badge">${doc.links.length} Links · ${clusters.length} Cluster</span>
        </div>

        ${
          linkSourceWord
            ? `<div class="link-mode-banner">
                 <span>Anker-Quelle: <strong>${esc(linkSourceWord.text)}</strong> (${linkSourceWord.orientation}) — tippe ein passendes Zielwort oder einen Cluster an!</span>
                 <button type="button" class="btn btn-ghost btn-xs" id="cancel-link-mode">Abbrechen</button>
               </div>`
            : `<p class="muted small">Ziehe ein Wort auf ein anderes Wort oder auf einen Cluster, um beide im <strong>2D-Ausrichtungs-Dialog</strong> exakt aneinander einzurasten.</p>`
        }

        <div class="clusters-wrap">${clustersHtml}</div>

        <div class="word-bank-head">
          <h3>Wortbank</h3>
          <span class="muted small">${filteredBankWords.length} / ${doc.setup.words.length}</span>
        </div>
        ${
          bankH.length > 0
            ? `<div class="bank-section bank-section-h">
                 <span class="orient-badge is-h">Horizontal (${bankH.length})</span>
                 <div class="word-bank-grid">${bankH.map(renderBankWordChip).join('')}</div>
               </div>`
            : ''
        }
        ${
          bankV.length > 0
            ? `<div class="bank-section bank-section-v">
                 <span class="orient-badge is-v">Vertikal (${bankV.length})</span>
                 <div class="word-bank-grid is-v-list">${bankV.map(renderBankWordChip).join('')}</div>
               </div>`
            : ''
        }
      </section>
    </div>
  </div>`;

  // Filter-Events
  const patternInput = container.querySelector<HTMLInputElement>('#constraints-pattern-input');
  patternInput?.addEventListener('input', () => {
    const pos = patternInput.selectionStart ?? patternInput.value.length;
    cb.onUpdateFilter({ pattern: patternInput.value });
    const nextInput = container.querySelector<HTMLInputElement>('#constraints-pattern-input');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-filter-orient]').forEach((btn) => {
    btn.addEventListener('click', () =>
      cb.onUpdateFilter({ orientation: btn.dataset['filterOrient'] as 'all' | Orientation }),
    );
  });
  container.querySelectorAll<HTMLButtonElement>('[data-filter-status]').forEach((btn) => {
    btn.addEventListener('click', () =>
      cb.onUpdateFilter({ status: btn.dataset['filterStatus'] as WordStatusFilter }),
    );
  });
  container.querySelectorAll<HTMLButtonElement>('[data-filter-len]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const len = Number(btn.dataset['filterLen']);
      const next = activeLenSet.has(len)
        ? filter.lengths.filter((x) => x !== len)
        : [...filter.lengths, len].sort((a, b) => a - b);
      cb.onUpdateFilter({ lengths: next });
    });
  });
  container.querySelector('#constraints-reset-filter')?.addEventListener('click', cb.onResetFilter);
  container.querySelector('#constraints-next-btn')?.addEventListener('click', cb.onGoPlacement);
  container.querySelectorAll<HTMLButtonElement>('[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () =>
      cb.onSetSubTab(btn.dataset['subtab'] as 'bubbles' | 'crosses'),
    );
  });

  // Bubble-Erstellung
  container.querySelector('#new-bubble-h')?.addEventListener('click', () => cb.onCreateBubble('H', []));
  container.querySelector('#new-bubble-v')?.addEventListener('click', () => cb.onCreateBubble('V', []));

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
    if (targetOrient && targetOrient !== dragOrient) {
      return 'invalid';
    }
    if (payload.kind === 'composed-bubble') {
      const targetBubbleId = target.dataset['bubbleDrop'];
      if (targetBubbleId === payload.bubbleId) return 'neutral';
      if (target.dataset['newBubbleDrop']) return 'invalid';
    }
    return 'valid';
  };

  const highlightBubbleTargets = (dragOrient: Orientation, srcEl: HTMLElement): void => {
    container.querySelectorAll<HTMLElement>(BUBBLE_DROP_SELECTOR).forEach((el) => {
      if (el === srcEl) return;
      const tOrient = el.dataset['bubbleOrient'] as Orientation | undefined;
      if (tOrient === dragOrient) {
        el.classList.add('is-merge-target');
      } else {
        el.classList.add('is-merge-mismatch');
      }
    });
  };

  // Drag von Primary Bubbles (Längengruppen)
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
      {
        kind: 'length-group',
        orientation,
        length,
        label: `${orientation} · ${length}er`,
      },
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

  // Drag von Composed Bubbles (Header) auf Primary oder andere Composed Bubble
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

  // Bubble-Karten-Aktionen
  container.querySelectorAll<HTMLElement>('[data-bubble-card]').forEach((card) => {
    const bId = card.dataset['bubbleCard']!;
    card.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button, [data-word-drag]')) return;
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
      const idx = Number(idxStr);
      const dir = Number(dirStr);
      if (bId) cb.onReorderSlot(bId, idx, idx + dir);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-slot-del]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [bId, idxStr] = (btn.dataset['slotDel'] ?? '').split(':');
      if (bId) cb.onRemoveSlot(bId, Number(idxStr));
    });
  });

  // Drag von Slots innerhalb einer Bubble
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

  // Drag von Wörtern & Clustern auf Wörter oder Cluster -> öffnet 2D-Alignment-Dialog!
  const ALIGN_DROP_SELECTOR = '[data-word-drop], [data-cluster-drop]';

  const clearWordHints = (): void => {
    container.querySelectorAll('.is-drag-compat, .is-drag-incompat').forEach((el) => {
      el.classList.remove('is-drag-compat', 'is-drag-incompat');
    });
  };

  const resolveDropAnchorId = (target: HTMLElement): string | null =>
    target.dataset['wordDrop'] ?? target.dataset['clusterDrop'] ?? null;

  const highlightAlignTargets = (srcWordId: string): void => {
    const srcPiece = buildAlignPiece(doc.setup.words, doc.links, srcWordId);
    container.querySelectorAll<HTMLElement>(ALIGN_DROP_SELECTOR).forEach((tEl) => {
      const tid = resolveDropAnchorId(tEl);
      if (!tid || tid === srcWordId) return;
      const tPiece = buildAlignPiece(doc.setup.words, doc.links, tid);
      if (tPiece.id === srcPiece.id) return;
      tEl.classList.add(hasAnyPossibleAlignment(srcPiece, tPiece) ? 'is-drag-compat' : 'is-drag-incompat');
    });
  };

  const makeAlignHandlers = (srcWordId: string) => {
    const srcPiece = buildAlignPiece(doc.setup.words, doc.links, srcWordId);
    return {
      onStart: () => highlightAlignTargets(srcWordId),
      classifyTarget: (_payload: DragPayload, target: HTMLElement): DragTargetState => {
        const tid = resolveDropAnchorId(target);
        if (!tid || tid === srcWordId) return 'neutral';
        const tPiece = buildAlignPiece(doc.setup.words, doc.links, tid);
        if (tPiece.id === srcPiece.id) return 'neutral';
        return hasAnyPossibleAlignment(srcPiece, tPiece) ? 'valid' : 'invalid';
      },
      onDrop: (_payload: DragPayload, target: HTMLElement | null, dropState: DragTargetState) => {
        clearWordHints();
        if (!target) return;
        const tid = resolveDropAnchorId(target);
        if (!tid || tid === srcWordId) return;
        if (dropState === 'invalid') {
          cb.onNotify('Keine gültige orthogonale Kreuzung (H × V) möglich.');
          return;
        }
        if (dropState === 'valid') {
          cb.onAttemptLink(srcWordId, tid);
        }
      },
      onCancel: clearWordHints,
    };
  };

  container.querySelectorAll<HTMLElement>('[data-word-drag]').forEach((wordEl) => {
    const wordId = wordEl.dataset['wordDrag']!;
    const orient = wordEl.dataset['wordOrient'] as Orientation;
    const text = wordEl.dataset['wordText'] ?? wordId;
    bindPointerDrag(
      wordEl,
      { kind: 'word', wordId, orientation: orient, text, label: `${text} (${orient})` },
      ALIGN_DROP_SELECTOR,
      makeAlignHandlers(wordId),
    );
  });

  container.querySelectorAll<HTMLElement>('[data-cluster-drag]').forEach((cardEl) => {
    const anchorWordId = cardEl.dataset['clusterDrag'];
    if (!anchorWordId) return;
    const piece = buildAlignPiece(doc.setup.words, doc.links, anchorWordId);
    bindPointerDrag(
      cardEl,
      { kind: 'cluster', anchorWordId, label: `⛓ ${piece.label}` },
      ALIGN_DROP_SELECTOR,
      makeAlignHandlers(anchorWordId),
    );
  });

  // Tap-Fallback für Wortkreuze (öffnet ebenfalls den Alignment-Dialog!)
  container.querySelectorAll<HTMLButtonElement>('[data-link-tap]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const wid = btn.dataset['linkTap']!;
      if (!linkSourceWordId) {
        cb.onSetLinkSource(wid);
      } else if (linkSourceWordId === wid) {
        cb.onSetLinkSource(null);
      } else {
        cb.onAttemptLink(linkSourceWordId, wid);
      }
    });
  });

  container.querySelectorAll<HTMLElement>(ALIGN_DROP_SELECTOR).forEach((el) => {
    el.addEventListener('click', () => {
      if (shouldSuppressClick() || !linkSourceWordId) return;
      const tid = resolveDropAnchorId(el);
      if (tid && tid !== linkSourceWordId) {
        cb.onAttemptLink(linkSourceWordId, tid);
      }
    });
  });

  container.querySelector('#cancel-link-mode')?.addEventListener('click', () => cb.onSetLinkSource(null));

  container.querySelectorAll<HTMLButtonElement>('[data-remove-link]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onRemoveLink(btn.dataset['removeLink']!);
    });
  });
}
