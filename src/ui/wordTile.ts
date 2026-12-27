import type { Orientation } from '../model/types.ts';
import { esc } from './esc.ts';

/**
 * Rendert ein Wort entsprechend seiner echten Orientierung:
 * - Horizontal ('H'): normale horizontale Buchstabenfolge.
 * - Vertikal ('V'): aufrecht von oben nach unten gestapelte Buchstabenzellen.
 */
export function renderWordGlyph(text: string, orientation: Orientation): string {
  if (orientation === 'H') {
    return `<span class="h-word-run">${esc(text)}</span>`;
  }
  const letters = Array.from(text)
    .map((ch) => `<span class="v-letter">${esc(ch)}</span>`)
    .join('');
  return `<span class="v-word-stack" aria-label="${esc(text)}">${letters}</span>`;
}
