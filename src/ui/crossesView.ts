import {
  buildAlignPiece,
  buildAnchorClusters,
  hasAnyPossibleAlignment,
} from '../model/clusters.ts';
import {
  matchesCrossToggles,
  previewToggleLengthCounts,
  previewToggleLetterCounts,
} from '../model/crossFilters.ts';
import type { AnchorCluster, Orientation, WordEntry } from '../model/types.ts';
import type { StoreState } from '../store/puzzleStore.ts';
import { bindPointerDrag, shouldSuppressClick, type DragPayload, type DragTargetState } from './drag.ts';
import { esc } from './esc.ts';
import { renderWordGlyph } from './wordTile.ts';

export type CrossesViewCallbacks = {
  readonly onToggleLetter: (letter: string) => void;
  readonly onToggleLength: (length: number) => void;
  readonly onClearToggles: () => void;
  readonly onSetVerticalLayout: (enabled: boolean) => void;
  readonly onAttemptLink: (wordAId: string, wordBId: string) => void;
  readonly onRemoveLink: (linkId: string) => void;
  readonly onSetLinkSource: (wordId: string | null) => void;
  readonly onNotify: (msg: string) => void;
  readonly onGoPlacement: () => void;
};

function renderMiniClusterGrid(
  cluster: AnchorCluster,
  wordMap: ReadonlyMap<string, WordEntry>,
  hlSet: ReadonlySet<string>,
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
        const isHl = hlSet.has(info.letter.toUpperCase());
        gridCellsHtml.push(
          `<div class="mini-cell ${cls}">${isHl ? `<mark class="hl-char">${esc(info.letter)}</mark>` : esc(info.letter)}</div>`,
        );
      }
    }
  }

  return `<div class="mini-grid" style="grid-template-columns: repeat(${cols}, 24px);">${gridCellsHtml.join('')}</div>`;
}

export function renderCrossesView(
  container: HTMLElement,
  state: StoreState,
  cb: CrossesViewCallbacks,
): void {
  const {
    doc,
    linkSourceWordId,
    crossToggleLetters,
    crossToggleLengths,
    verticalWordLayout,
  } = state;
  const wordMap = new Map(doc.setup.words.map((w) => [w.id, w]));
  const clusters = buildAnchorClusters(doc.setup.words, doc.links);
  const linkedIds = new Set<string>();
  for (const l of doc.links) {
    linkedIds.add(l.hWordId);
    linkedIds.add(l.vWordId);
  }
  const placedIds = new Set(doc.placements.map((p) => p.wordId));

  const allLetters = Array.from(
    new Set(doc.setup.words.flatMap((w) => Array.from(w.text.toUpperCase()))),
  ).sort((a, b) => a.localeCompare(b, 'de'));
  const allLengths = Array.from(
    new Set(doc.setup.words.map((w) => w.length)),
  ).sort((a, b) => a - b);

  const hlSet = new Set(crossToggleLetters);
  const lenSet = new Set(crossToggleLengths);
  const hasActiveToggles = crossToggleLetters.length > 0 || crossToggleLengths.length > 0;

  const sortedWords = doc.setup.words.slice().sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    return a.text.localeCompare(b.text);
  });
  const wordsH = sortedWords.filter((w) => w.orientation === 'H');
  const wordsV = sortedWords.filter((w) => w.orientation === 'V');
  const matchCount = sortedWords.filter((w) =>
    matchesCrossToggles(w, crossToggleLetters, crossToggleLengths),
  ).length;

  const linkSourceWord = linkSourceWordId ? wordMap.get(linkSourceWordId) ?? null : null;
  const linkSourcePiece = linkSourceWord
    ? buildAlignPiece(doc.setup.words, doc.links, linkSourceWord.id)
    : null;

  const renderBankChip = (w: WordEntry): string => {
    const isLinked = linkedIds.has(w.id);
    const isPlaced = placedIds.has(w.id);
    const isSource = linkSourceWordId === w.id;
    const isMatch = matchesCrossToggles(w, crossToggleLetters, crossToggleLengths);
    const dimmedCls = hasActiveToggles && !isMatch ? 'is-dimmed' : '';
    let compatCls = '';
    if (linkSourcePiece && linkSourceWordId !== w.id) {
      const targetPiece = buildAlignPiece(doc.setup.words, doc.links, w.id);
      compatCls = hasAnyPossibleAlignment(linkSourcePiece, targetPiece)
        ? 'is-cross-compat'
        : 'is-cross-none';
    }
    const stackV = w.orientation === 'V' && verticalWordLayout;
    return `<div class="bank-word-chip ${w.orientation === 'V' ? (stackV ? 'is-v is-v-vertical' : 'is-v') : 'is-h'} ${isLinked ? 'is-linked' : ''} ${isPlaced ? 'is-placed' : ''} ${isSource ? 'is-link-src' : ''} ${dimmedCls} ${compatCls}" data-word-drag="${esc(w.id)}" data-word-drop="${esc(w.id)}" data-word-orient="${w.orientation}" data-word-text="${esc(w.text)}">
      ${renderWordGlyph(w.text, w.orientation, { highlightLetters: hlSet, stackVertical: stackV })}
      <div class="bank-word-footer">
        <span class="bank-word-meta">${w.length}${w.orientation}</span>
        <button type="button" class="chip-mini-btn link-tap-btn" data-link-tap="${esc(w.id)}" title="Für Wortkreuz auswählen">⛓</button>
      </div>
    </div>`;
  };

  const clustersHtml =
    clusters.length === 0
      ? `<p class="muted small">Noch keine Wortkreuze verankert. Ziehe ein Wort auf ein anderes Wort oder einen Cluster (oder nutze <code>⛓</code>).</p>`
      : `<div class="cluster-grid">
          ${clusters
            .map((cl) => {
              const anchorId = cl.members[0]?.wordId ?? '';
              const anyMatch =
                !hasActiveToggles ||
                cl.members.some((m) => {
                  const w = wordMap.get(m.wordId);
                  return w ? matchesCrossToggles(w, crossToggleLetters, crossToggleLengths) : false;
                });
              const linkChips = cl.linkIds
                .map((lid) => {
                  const link = doc.links.find((l) => l.id === lid);
                  if (!link) return '';
                  const hW = wordMap.get(link.hWordId);
                  const vW = wordMap.get(link.vWordId);
                  const ch = hW?.text[link.hIndex] ?? '?';
                  const certDot =
                    link.certainty === 'fact'
                      ? '✓'
                      : link.certainty === 'backtracking'
                        ? '⚑'
                        : '?';
                  return `<span class="link-chip is-cert-${link.certainty ?? 'assumption'}">
                    <span>${certDot} ${esc(hW?.text ?? link.hWordId)}×${esc(vW?.text ?? link.vWordId)} (${esc(ch)})</span>
                    <button type="button" class="chip-mini-btn" data-remove-link="${esc(link.id)}" title="Verankerung lösen">×</button>
                  </span>`;
                })
                .join('');
              return `<article class="cluster-card ${cl.isConsistent ? '' : 'is-conflict'} ${anyMatch ? '' : 'is-dimmed'}" data-cluster-id="${esc(cl.id)}" data-cluster-drag="${esc(anchorId)}" data-cluster-drop="${esc(anchorId)}" title="Ziehe ein Wort hierher, um den 2D-Ausrichtungs-Dialog zu öffnen">
                <div class="cluster-head">
                  <span class="badge ${cl.isConsistent ? 'badge-ok' : 'badge-err'}">${cl.members.length} Wörter ${cl.isConsistent ? '✓' : '⚠ Konflikt'}</span>
                  ${cl.inconsistencyReason ? `<span class="small danger-text">${esc(cl.inconsistencyReason)}</span>` : ''}
                </div>
                <div class="cluster-preview-wrap">${renderMiniClusterGrid(cl, wordMap, hlSet)}</div>
                <div class="link-chip-row">${linkChips}</div>
              </article>`;
            })
            .join('')}
        </div>`;

  container.innerHTML = `<div class="crosses-shell">
    <section class="card toggle-board-card">
      <div class="card-head">
        <h2>3. Wortkreuze &amp; Zeichen-Filter</h2>
        <div class="status-pills">
          <button type="button" class="pill-btn ${verticalWordLayout ? 'is-active' : ''}" id="toggle-vertical-layout" title="Vertikale Wörter aufrecht Buchstabe für Buchstabe stapeln">
            ↕ Vertikal stapeln: ${verticalWordLayout ? 'An' : 'Aus'}
          </button>
          <span class="badge">${matchCount} / ${doc.setup.words.length} passend</span>
          <button type="button" class="btn btn-ghost btn-xs" id="clear-cross-toggles" ${hasActiveToggles ? '' : 'disabled'}>Reset</button>
          <button type="button" class="btn btn-accent btn-sm" id="crosses-next-btn">4. Placement →</button>
        </div>
      </div>

      <div class="toggle-group-row">
        <span class="muted small">Längen:</span>
        <div class="toggle-chips">
          ${allLengths
            .map((len) => {
              const isOn = lenSet.has(len);
              const counts = previewToggleLengthCounts(
                doc.setup.words,
                crossToggleLetters,
                crossToggleLengths,
                len,
              );
              const zeroCls = !isOn && counts.h === 0 && counts.v === 0 ? 'is-zero-flip' : '';
              return `<button type="button" class="toggle-chip ${isOn ? 'is-on' : ''} ${zeroCls}" data-toggle-len="${len}" title="Nach Umschalten: ${counts.v} V / ${counts.h} H Wörter">
                <span class="tc-char">${len}er</span>
                <span class="tc-counts"><span class="tc-v">${counts.v}</span>/<span class="tc-h">${counts.h}</span></span>
              </button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="toggle-group-row">
        <span class="muted small">Zeichen:</span>
        <div class="toggle-chips">
          ${allLetters
            .map((ch) => {
              const isOn = hlSet.has(ch);
              const counts = previewToggleLetterCounts(
                doc.setup.words,
                crossToggleLetters,
                crossToggleLengths,
                ch,
              );
              const zeroCls = !isOn && counts.h === 0 && counts.v === 0 ? 'is-zero-flip' : '';
              return `<button type="button" class="toggle-chip toggle-letter ${isOn ? 'is-on' : ''} ${zeroCls}" data-toggle-letter="${esc(ch)}" title="Nach Umschalten: ${counts.v} V / ${counts.h} H Wörter">
                <span class="tc-char">${esc(ch)}</span>
                <span class="tc-counts"><span class="tc-v">${counts.v}</span>/<span class="tc-h">${counts.h}</span></span>
              </button>`;
            })
            .join('')}
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <h3>Anker-Cluster</h3>
        <span class="badge">${doc.links.length} Links · ${clusters.length} Cluster</span>
      </div>
      ${
        linkSourceWord
          ? `<div class="link-mode-banner">
               <span>Anker-Quelle: <strong>${esc(linkSourceWord.text)}</strong> (${linkSourceWord.orientation}) — tippe ein passendes Zielwort oder einen Cluster an!</span>
               <button type="button" class="btn btn-ghost btn-xs" id="cancel-link-mode">Abbrechen</button>
             </div>`
          : ''
      }
      <div class="clusters-wrap">${clustersHtml}</div>
    </section>

    <section class="card">
      <div class="card-head">
        <h3>Wortbank</h3>
        <span class="muted small">Nicht passende Wörter werden abgedunkelt · getoggelte Zeichen hervorgehoben</span>
      </div>
      <div class="bank-section bank-section-v">
        <span class="orient-badge is-v">Vertikal (${wordsV.length})</span>
        <div class="word-bank-grid ${verticalWordLayout ? 'is-v-list' : ''}">${wordsV.map(renderBankChip).join('')}</div>
      </div>
      <div class="bank-section bank-section-h">
        <span class="orient-badge is-h">Horizontal (${wordsH.length})</span>
        <div class="word-bank-grid">${wordsH.map(renderBankChip).join('')}</div>
      </div>
    </section>
  </div>`;

  container.querySelector('#toggle-vertical-layout')?.addEventListener('click', () => {
    cb.onSetVerticalLayout(!verticalWordLayout);
  });
  container.querySelector('#clear-cross-toggles')?.addEventListener('click', cb.onClearToggles);
  container.querySelector('#crosses-next-btn')?.addEventListener('click', cb.onGoPlacement);

  container.querySelectorAll<HTMLButtonElement>('[data-toggle-letter]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onToggleLetter(btn.dataset['toggleLetter']!));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-toggle-len]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onToggleLength(Number(btn.dataset['toggleLen'])));
  });

  // Drag von Wörtern & Clustern -> 2D-Alignment-Dialog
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

  container.querySelectorAll<HTMLButtonElement>('[data-link-tap]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const wid = btn.dataset['linkTap']!;
      if (!linkSourceWordId) cb.onSetLinkSource(wid);
      else if (linkSourceWordId === wid) cb.onSetLinkSource(null);
      else cb.onAttemptLink(linkSourceWordId, wid);
    });
  });

  container.querySelectorAll<HTMLElement>(ALIGN_DROP_SELECTOR).forEach((el) => {
    el.addEventListener('click', () => {
      if (shouldSuppressClick() || !linkSourceWordId) return;
      const tid = resolveDropAnchorId(el);
      if (tid && tid !== linkSourceWordId) cb.onAttemptLink(linkSourceWordId, tid);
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
