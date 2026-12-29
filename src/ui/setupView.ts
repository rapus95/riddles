import { computeSetupChecksums, formatWordListText } from '../model/parser.ts';
import { getAllPresets } from '../model/presets.ts';
import type { Orientation, PuzzleSetup, SetupToolMode } from '../model/types.ts';
import type { StoreState } from '../store/puzzleStore.ts';
import { esc } from './esc.ts';
import { renderGridCanvas } from './gridCanvas.ts';

export type SetupViewCallbacks = {
  readonly onSetName: (name: string) => void;
  readonly onResize: (rows: number, cols: number) => void;
  readonly onSetToolMode: (mode: SetupToolMode) => void;
  readonly onSelectCell: (row: number, col: number) => void;
  readonly onToggleVBarrier: (row: number, col: number) => void;
  readonly onToggleHBarrier: (row: number, col: number) => void;
  readonly onSetFixedLetter: (row: number, col: number, letter: string | null) => void;
  readonly onSetWordList: (orientation: Orientation, rawText: string) => void;
  readonly onLoadPreset: (setup: PuzzleSetup) => void;
  readonly onGoConstraints: () => void;
};

function renderLengthPills(counts: Readonly<Record<number, number>>, cls: string): string {
  const entries = Object.entries(counts)
    .map(([len, cnt]) => [Number(len), cnt] as const)
    .sort((a, b) => a[0] - b[0]);
  if (entries.length === 0) return '<span class="muted small">keine Wörter</span>';
  return entries
    .map(([len, cnt]) => `<span class="len-pill ${cls}">${len}er · ${cnt}</span>`)
    .join('');
}

export function renderSetupView(
  container: HTMLElement,
  state: StoreState,
  cb: SetupViewCallbacks,
): void {
  const { doc, selectedCell, setupToolMode, activeOrientation } = state;
  const checksums = computeSetupChecksums(doc.setup);
  const presets = getAllPresets();
  const hText = formatWordListText(doc.setup.words, 'H');
  const vText = formatWordListText(doc.setup.words, 'V');
  const selectedLetter = selectedCell
    ? doc.setup.fixedLetters[`${selectedCell[0]},${selectedCell[1]}`] ?? ''
    : '';

  const diffBadge = checksums.isBalanced
    ? `<span class="badge badge-ok">✓ Bilanz exakt (${checksums.sumH} / ${checksums.gridCells})</span>`
    : `<span class="badge badge-err">⚠ Prüfen: Gitter ${checksums.gridCells} · H ${checksums.sumH} · V ${checksums.sumV}</span>`;

  const diffsHtml =
    checksums.letterBalanceDiffs.length > 0
      ? `<div class="diag-box">
          <strong>Buchstaben-Abweichungen (Tippfehler-Check):</strong>
          <div class="diff-chips">
            ${checksums.letterBalanceDiffs
              .map((d) => `<span class="diff-chip">${esc(d.letter)}: H=${d.countH} / V=${d.countV}</span>`)
              .join('')}
          </div>
        </div>`
      : '';

  container.innerHTML = `<div class="workspace-grid setup-layout">
    <section class="card grid-card">
      <div class="card-head">
        <h2>1. Gitter einrichten</h2>
        <div class="tool-pills" role="group" aria-label="Werkzeugmodus">
          <button type="button" class="pill-btn ${setupToolMode === 'auto' ? 'is-active' : ''}" data-tool="auto" title="Mitte = Buchstabe, Rand = Grenze">Auto</button>
          <button type="button" class="pill-btn ${setupToolMode === 'letter' ? 'is-active' : ''}" data-tool="letter">Buchstaben</button>
          <button type="button" class="pill-btn ${setupToolMode === 'barrier' ? 'is-active' : ''}" data-tool="barrier">Grenzen</button>
        </div>
      </div>

      <div class="setup-controls-row">
        <label class="compact-field">
          <span>Name</span>
          <input type="text" id="setup-name-input" value="${esc(doc.setup.name)}" />
        </label>
        <label class="compact-field num-field">
          <span>Zeilen</span>
          <input type="number" id="setup-rows-input" min="2" max="25" value="${doc.setup.rows}" />
        </label>
        <label class="compact-field num-field">
          <span>Spalten</span>
          <input type="number" id="setup-cols-input" min="2" max="25" value="${doc.setup.cols}" />
        </label>
        <button type="button" class="btn btn-secondary btn-sm" id="setup-resize-btn">Größe anwenden</button>
      </div>

      <p class="muted small">
        <strong>1-Klick-Workflow:</strong> Klick auf <em>Kante</em> zwischen zwei Zellen setzt/löscht eine Grenze. Klick auf <em>Zellmitte</em> + Taste (<code>A–Z</code> / <code>Backspace</code>) fixiert einen Buchstaben.
      </p>

      <div id="setup-grid-host"></div>

      ${
        selectedCell
          ? `<div class="selected-cell-editor">
               <span class="mono-tag">Z${selectedCell[0] + 1} · S${selectedCell[1] + 1}</span>
               <input type="text" id="setup-cell-letter" maxlength="1" placeholder="Fix-Buchstabe" value="${esc(selectedLetter)}" aria-label="Fixbuchstabe" />
               <button type="button" class="btn btn-secondary btn-sm" id="setup-clear-letter">Löschen</button>
             </div>`
          : ''
      }

      <div class="preset-row">
        <span class="muted small">Vorlagen:</span>
        ${presets
          .map(
            (p) =>
              `<button type="button" class="btn btn-ghost btn-sm ${p.id === doc.setup.id ? 'is-current-preset' : ''}" data-preset="${esc(p.id)}">${esc(p.name)}</button>`,
          )
          .join('')}
      </div>
    </section>

    <aside class="panel-stack">
      <section class="card">
        <div class="card-head">
          <h3>Checksummen &amp; Längen</h3>
          ${diffBadge}
        </div>
        <div class="checksum-grid">
          <div class="checksum-box is-v">
            <span class="checksum-label">Vertikal (V)</span>
            <strong>${checksums.countV} Wörter · Σ ${checksums.sumV}</strong>
            <div class="len-pill-row">${renderLengthPills(checksums.lengthCountsV, 'is-v')}</div>
          </div>
          <div class="checksum-box is-h">
            <span class="checksum-label">Horizontal (H)</span>
            <strong>${checksums.countH} Wörter · Σ ${checksums.sumH}</strong>
            <div class="len-pill-row">${renderLengthPills(checksums.lengthCountsH, 'is-h')}</div>
          </div>
        </div>
        <div class="small muted">
          Grenzen: <strong>${doc.setup.hBarriers.length}</strong> vertikal · <strong>${doc.setup.vBarriers.length}</strong> horizontal · Fixbuchstaben: <strong>${Object.keys(doc.setup.fixedLetters).length}</strong>
        </div>
        ${diffsHtml}
      </section>

      ${
        activeOrientation !== 'H'
          ? `<section class="card">
               <div class="card-head">
                 <h3 class="is-v-title">Vertikal (V)</h3>
                 <span class="badge">${checksums.countV} Wörter</span>
               </div>
               <textarea id="setup-words-v" class="code-editor word-editor" placeholder="ALS - ATEM - DAHEIM …">${esc(vText)}</textarea>
               <div class="btn-row-end">
                 <button type="button" class="btn btn-secondary btn-sm" id="setup-apply-v">V übernehmen</button>
               </div>
             </section>`
          : ''
      }
      ${
        activeOrientation !== 'V'
          ? `<section class="card">
               <div class="card-head">
                 <h3 class="is-h-title">Horizontal (H)</h3>
                 <span class="badge">${checksums.countH} Wörter</span>
               </div>
               <textarea id="setup-words-h" class="code-editor word-editor" placeholder="ARNO - BAHR - DAME …">${esc(hText)}</textarea>
               <div class="btn-row-end">
                 <button type="button" class="btn btn-secondary btn-sm" id="setup-apply-h">H übernehmen</button>
               </div>
             </section>`
          : ''
      }

      <button type="button" class="btn btn-accent btn-lg" id="setup-next-btn">
        Weiter zu 2. Bubbles →
      </button>
    </aside>
  </div>`;

  const gridHost = container.querySelector<HTMLElement>('#setup-grid-host');
  if (gridHost) {
    renderGridCanvas(gridHost, doc, {
      mode: 'setup',
      setupToolMode,
      selectedCell,
      onCellClick: cb.onSelectCell,
      onToggleVBarrier: cb.onToggleVBarrier,
      onToggleHBarrier: cb.onToggleHBarrier,
    });
  }

  container.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => cb.onSetToolMode(btn.dataset['tool'] as SetupToolMode));
  });

  container.querySelector('#setup-name-input')?.addEventListener('change', (ev) => {
    cb.onSetName((ev.target as HTMLInputElement).value);
  });

  container.querySelector('#setup-resize-btn')?.addEventListener('click', () => {
    const r = Number(container.querySelector<HTMLInputElement>('#setup-rows-input')?.value ?? doc.setup.rows);
    const c = Number(container.querySelector<HTMLInputElement>('#setup-cols-input')?.value ?? doc.setup.cols);
    cb.onResize(r, c);
  });

  const cellInput = container.querySelector<HTMLInputElement>('#setup-cell-letter');
  if (cellInput && selectedCell) {
    cellInput.addEventListener('input', () => {
      const val = cellInput.value.trim();
      cb.onSetFixedLetter(selectedCell[0], selectedCell[1], val || null);
    });
  }

  container.querySelector('#setup-clear-letter')?.addEventListener('click', () => {
    if (selectedCell) cb.onSetFixedLetter(selectedCell[0], selectedCell[1], null);
  });

  const applyH = (): void => {
    const ta = container.querySelector<HTMLTextAreaElement>('#setup-words-h');
    if (ta) cb.onSetWordList('H', ta.value);
  };
  const applyV = (): void => {
    const ta = container.querySelector<HTMLTextAreaElement>('#setup-words-v');
    if (ta) cb.onSetWordList('V', ta.value);
  };

  container.querySelector('#setup-apply-h')?.addEventListener('click', applyH);
  container.querySelector('#setup-apply-v')?.addEventListener('click', applyV);
  container.querySelector('#setup-words-h')?.addEventListener('blur', applyH);
  container.querySelector('#setup-words-v')?.addEventListener('blur', applyV);

  container.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset['preset'];
      const found = presets.find((p) => p.id === id);
      if (found) cb.onLoadPreset(found);
    });
  });

  container.querySelector('#setup-next-btn')?.addEventListener('click', cb.onGoConstraints);
}
