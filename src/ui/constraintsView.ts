import { buildAnchorClusters, findSharedCrossings } from '../model/clusters.ts';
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
import { bindPointerDrag, shouldSuppressClick } from './drag.ts';
import { esc } from './esc.ts';

export type ConstraintsViewCallbacks = {
  readonly onSetSubTab: (sub: 'bubbles' | 'crosses') => void;
  readonly onUpdateFilter: (patch: Partial<WordFilter>) => void;
  readonly onResetFilter: () => void;
  readonly onCreateBubble: (orientation: Orientation, initialSlots: readonly number[]) => void;
  readonly onSelectActiveBubble: (bubbleId: string | null) => void;
  readonly onAppendSlot: (bubbleId: string, length: number) => void;
  readonly onReorderSlot: (bubbleId: string, fromIdx: number, toIdx: number) => void;
  readonly onRotateBubble: (bubbleId: string, dir: 1 | -1) => void;
  readonly onDuplicateBubble: (bubbleId: string) => void;
  readonly onRemoveSlot: (bubbleId: string, slotIndex: number) => void;
  readonly onDeleteBubble: (bubbleId: string) => void;
  readonly onAttemptLink: (wordAId: string, wordBId: string) => void;
  readonly onConfirmCross: (hWordId: string, vWordId: string, hIndex: number, vIndex: number) => void;
  readonly onCancelCrossPicker: () => void;
  readonly onRemoveLink: (linkId: string) => void;
  readonly onSetLinkSource: (wordId: string | null) => void;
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

function renderCrossPreview(
  hWord: WordEntry,
  vWord: WordEntry,
  hIndex: number,
  vIndex: number,
): string {
  const rows = vWord.length;
  const cols = hWord.length;
  const cells: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const isH = r === vIndex;
      const isV = c === hIndex;
      if (isH && isV) {
        cells.push(`<div class="mini-cell is-cross">${esc(hWord.text[c] ?? '')}</div>`);
      } else if (isH) {
        cells.push(`<div class="mini-cell is-h">${esc(hWord.text[c] ?? '')}</div>`);
      } else if (isV) {
        cells.push(`<div class="mini-cell is-v">${esc(vWord.text[r] ?? '')}</div>`);
      } else {
        cells.push(`<div class="mini-cell is-empty"></div>`);
      }
    }
  }
  return `<div class="mini-grid" style="grid-template-columns: repeat(${cols}, 20px);">${cells.join('')}</div>`;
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

  // Separierte Wortspalten pro eindeutiger Länge in dieser Bubble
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
                return `<div class="mini-word-chip ${w.orientation === 'H' ? 'is-h' : 'is-v'} ${isPlaced ? 'is-placed' : ''} ${isLinked ? 'is-linked' : ''}" data-word-drag="${esc(w.id)}" data-word-orient="${w.orientation}" data-word-text="${esc(w.text)}" data-word-drop="${esc(w.id)}" title="${esc(w.text)} (${w.length}er) — ziehen für Wortkreuz">
                  <span>${esc(w.text)}</span>
                  ${isLinked ? '<span class="tag-dot" title="Verankert">⛓</span>' : ''}
                  ${isPlaced ? '<span class="tag-dot is-ok" title="Platziert">✓</span>' : ''}
                </div>`;
              })
              .join('');

      return `<div class="bubble-len-col">
        <div class="bubble-len-col-head">
          <strong>${len}er</strong>
          <span class="muted small">${countUsed}× im Muster · ${wordsForLen.length} Wörter</span>
        </div>
        <div class="bubble-len-col-list">${wordsHtml}</div>
      </div>`;
    })
    .join('');

  return `<article class="bubble-card ${bubble.orientation === 'H' ? 'is-h' : 'is-v'} ${isActive ? 'is-active' : ''}" data-bubble-card="${esc(bubble.id)}" data-bubble-drop="${esc(bubble.id)}" data-bubble-orient="${bubble.orientation}">
    <div class="bubble-card-head">
      <div class="bubble-head-left">
        <span class="orient-badge ${bubble.orientation === 'H' ? 'is-h' : 'is-v'}">${bubble.orientation === 'H' ? 'Waagerecht' : 'Senkrecht'}</span>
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
  const { doc, filter, activeBubbleId, pendingCrossPicker, linkSourceWordId, constraintsSubTab } = state;
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  const clusters = buildAnchorClusters(doc.setup.words, doc.links);
  const linkedIds = new Set<string>();
  for (const l of doc.links) {
    linkedIds.add(l.hWordId);
    linkedIds.add(l.vWordId);
  }
  const placedIds = new Set(doc.placements.map((p) => p.wordId));

  // Längen-Kataloge je Orientierung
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
    if (a.orientation !== b.orientation) return a.orientation.localeCompare(b.orientation);
    if (a.length !== b.length) return a.length - b.length;
    return a.text.localeCompare(b.text);
  });

  const activeLenSet = new Set(filter.lengths);
  const linkSourceWord = linkSourceWordId ? wordMap.get(linkSourceWordId) ?? null : null;

  const pickerHtml = (() => {
    if (!pendingCrossPicker) return '';
    const hW = wordMap.get(pendingCrossPicker.hWordId);
    const vW = wordMap.get(pendingCrossPicker.vWordId);
    if (!hW || !vW) return '';
    return `<div class="cross-picker-card">
      <div class="card-head">
        <h3>Kreuzungspunkt wählen: <span class="is-h-title">${esc(hW.text)}</span> × <span class="is-v-title">${esc(vW.text)}</span></h3>
        <button type="button" class="btn btn-ghost btn-sm" id="cross-picker-cancel">Abbrechen</button>
      </div>
      <div class="cross-picker-grid">
        ${pendingCrossPicker.crossings
          .map(
            (cr) => `<button type="button" class="cross-option-btn" data-cross-pick="${cr.hIndex}:${cr.vIndex}">
              ${renderCrossPreview(hW, vW, cr.hIndex, cr.vIndex)}
              <span class="small"><strong>${esc(cr.letter)}</strong> · H[${cr.hIndex + 1}] × V[${cr.vIndex + 1}]</span>
            </button>`,
          )
          .join('')}
      </div>
    </div>`;
  })();

  const clustersHtml =
    clusters.length === 0
      ? `<p class="muted small">Noch keine Wortkreuze verankert. Ziehe ein waagerechtes Wort auf ein senkrechtes Wort (oder nutze den Link-Button ⛓).</p>`
      : `<div class="cluster-grid">
          ${clusters
            .map((cl) => {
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
              return `<article class="cluster-card ${cl.isConsistent ? '' : 'is-conflict'}" data-cluster-id="${esc(cl.id)}">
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
      ? `<p class="muted small">Noch keine Bubbles. Ziehe eine Längengruppe unten auf <strong>+ Neue H-Bubble</strong> oder <strong>+ Neue V-Bubble</strong> (oder klicke einfach darauf).</p>`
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

    ${pickerHtml}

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
                  `<div class="len-drag-chip is-h" data-len-drag="H:${len}" title="Ziehen auf neue/bestehende H-Bubble oder klicken">${len}er · ${cnt}</div>`,
              )
              .join('')}
            <button type="button" class="new-bubble-drop is-h" data-new-bubble-drop="H" id="new-bubble-h">+ Neue H-Bubble (Σ=${doc.setup.cols})</button>
          </div>
          <div class="catalog-row">
            <span class="orient-badge is-v">V</span>
            ${vLengths
              .map(
                ([len, cnt]) =>
                  `<div class="len-drag-chip is-v" data-len-drag="V:${len}" title="Ziehen auf neue/bestehende V-Bubble oder klicken">${len}er · ${cnt}</div>`,
              )
              .join('')}
            <button type="button" class="new-bubble-drop is-v" data-new-bubble-drop="V" id="new-bubble-v">+ Neue V-Bubble (Σ=${doc.setup.rows})</button>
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
                 <span>Anker-Quelle: <strong>${esc(linkSourceWord.text)}</strong> (${linkSourceWord.orientation}) — tippe jetzt ein passendes ${linkSourceWord.orientation === 'H' ? 'V' : 'H'}-Wort an!</span>
                 <button type="button" class="btn btn-ghost btn-xs" id="cancel-link-mode">Abbrechen</button>
               </div>`
            : `<p class="muted small">Ziehe ein Wort auf ein gegengerichtetes Wort, um sie starr zu verankern (oder nutze <code>⛓</code> zum Antippen).</p>`
        }

        <div class="clusters-wrap">${clustersHtml}</div>

        <div class="word-bank-head">
          <h3>Wortbank</h3>
          <span class="muted small">${filteredBankWords.length} / ${doc.setup.words.length}</span>
        </div>
        <div class="word-bank-grid">
          ${filteredBankWords
            .map((w) => {
              const isLinked = linkedIds.has(w.id);
              const isPlaced = placedIds.has(w.id);
              const isSource = linkSourceWordId === w.id;
              let crossHint = '';
              let compatCls = '';
              if (linkSourceWord && linkSourceWord.orientation !== w.orientation) {
                const cr = findSharedCrossings(linkSourceWord, w);
                if (cr.length > 0) {
                  compatCls = 'is-cross-compat';
                  const letters = Array.from(new Set(cr.map((x) => x.letter))).join(',');
                  crossHint = `<span class="cross-hint">×${esc(letters)}</span>`;
                } else {
                  compatCls = 'is-cross-none';
                }
              }
              return `<div class="bank-word-chip ${w.orientation === 'H' ? 'is-h' : 'is-v'} ${isLinked ? 'is-linked' : ''} ${isPlaced ? 'is-placed' : ''} ${isSource ? 'is-link-src' : ''} ${compatCls}" data-word-drag="${esc(w.id)}" data-word-drop="${esc(w.id)}" data-word-orient="${w.orientation}" data-word-text="${esc(w.text)}">
                <span class="bank-word-text">${esc(w.text)}</span>
                <span class="bank-word-meta">${w.length}${w.orientation}</span>
                ${crossHint}
                <button type="button" class="chip-mini-btn link-tap-btn" data-link-tap="${esc(w.id)}" title="Für Wortkreuz auswählen">⛓</button>
              </div>`;
            })
            .join('')}
        </div>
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

  // Bubble-Erstellung & Drag von Längengruppen
  container.querySelector('#new-bubble-h')?.addEventListener('click', () => cb.onCreateBubble('H', []));
  container.querySelector('#new-bubble-v')?.addEventListener('click', () => cb.onCreateBubble('V', []));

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
      '[data-bubble-drop], [data-new-bubble-drop]',
      {
        onDrop: (payload, target) => {
          if (!target || payload.kind !== 'length-group') return;
          const newOrient = target.dataset['newBubbleDrop'] as Orientation | undefined;
          if (newOrient) {
            cb.onCreateBubble(newOrient, [payload.length]);
            return;
          }
          const bId = target.dataset['bubbleDrop'];
          if (!bId) return;
          const targetBubble = doc.bubbles.find((b) => b.id === bId);
          if (targetBubble && targetBubble.orientation === payload.orientation) {
            cb.onAppendSlot(bId, payload.length);
          } else {
            cb.onCreateBubble(payload.orientation, [payload.length]);
          }
        },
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

  // Drag von Wörtern (aus Bubbles ODER Wortbank) auf anderes Wort für Wortkreuz
  const clearWordHints = (): void => {
    container.querySelectorAll('.is-drag-compat, .is-drag-incompat').forEach((el) => {
      el.classList.remove('is-drag-compat', 'is-drag-incompat');
    });
  };

  container.querySelectorAll<HTMLElement>('[data-word-drag]').forEach((wordEl) => {
    const wordId = wordEl.dataset['wordDrag']!;
    const orient = wordEl.dataset['wordOrient'] as Orientation;
    const text = wordEl.dataset['wordText'] ?? wordId;
    const srcWord = wordMap.get(wordId);

    bindPointerDrag(
      wordEl,
      { kind: 'word', wordId, orientation: orient, text, label: `${text} (${orient})` },
      '[data-word-drop]',
      {
        onStart: () => {
          if (!srcWord) return;
          container.querySelectorAll<HTMLElement>('[data-word-drop]').forEach((tEl) => {
            const tid = tEl.dataset['wordDrop']!;
            if (tid === wordId) return;
            const tw = wordMap.get(tid);
            if (!tw || tw.orientation === srcWord.orientation) return;
            const cr = findSharedCrossings(srcWord, tw);
            tEl.classList.add(cr.length > 0 ? 'is-drag-compat' : 'is-drag-incompat');
          });
        },
        onDrop: (payload, target) => {
          clearWordHints();
          if (!target || payload.kind !== 'word') return;
          const targetId = target.dataset['wordDrop'];
          if (targetId && targetId !== payload.wordId) {
            cb.onAttemptLink(payload.wordId, targetId);
          }
        },
        onCancel: clearWordHints,
      },
    );
  });

  // Tap-Fallback für Wortkreuze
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

  container.querySelectorAll<HTMLElement>('[data-word-drop]').forEach((el) => {
    el.addEventListener('click', () => {
      if (shouldSuppressClick() || !linkSourceWordId) return;
      const tid = el.dataset['wordDrop']!;
      if (tid !== linkSourceWordId) {
        cb.onAttemptLink(linkSourceWordId, tid);
      }
    });
  });

  container.querySelector('#cancel-link-mode')?.addEventListener('click', () => cb.onSetLinkSource(null));
  container.querySelector('#cross-picker-cancel')?.addEventListener('click', cb.onCancelCrossPicker);

  container.querySelectorAll<HTMLButtonElement>('[data-cross-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!pendingCrossPicker) return;
      const [hi, vi] = (btn.dataset['crossPick'] ?? '0:0').split(':').map(Number);
      if (hi !== undefined && vi !== undefined) {
        cb.onConfirmCross(pendingCrossPicker.hWordId, pendingCrossPicker.vWordId, hi, vi);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-remove-link]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onRemoveLink(btn.dataset['removeLink']!);
    });
  });
}
