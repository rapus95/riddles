import type { Orientation } from '../model/types.ts';
import { esc } from './esc.ts';

/**
 * Rendert ein Wort entsprechend Orientierung und optionalem Buchstaben-Highlight.
 * Jeder Buchstabe trägt `data-letter-idx`, damit Touch-/Drag-Anker exakt am berührten Zeichen greifen.
 */
export function renderWordGlyph(
  text: string,
  orientation: Orientation,
  options?: {
    readonly highlightLetters?: ReadonlySet<string>;
    readonly stackVertical?: boolean;
  },
): string {
  const hl = options?.highlightLetters;
  const shouldStack = orientation === 'V' && (options?.stackVertical ?? true);
  const chars = Array.from(text);

  if (shouldStack) {
    const letters = chars
      .map((ch, idx) => {
        const isHl = hl?.has(ch.toUpperCase()) ?? false;
        const inner = isHl ? `<mark class="hl-char">${esc(ch)}</mark>` : esc(ch);
        return `<span class="v-letter" data-letter-idx="${idx}">${inner}</span>`;
      })
      .join('');
    return `<span class="v-word-stack" aria-label="${esc(text)}">${letters}</span>`;
  }

  const letters = chars
    .map((ch, idx) => {
      const isHl = hl?.has(ch.toUpperCase()) ?? false;
      const inner = isHl ? `<mark class="hl-char">${esc(ch)}</mark>` : esc(ch);
      return `<span class="h-letter" data-letter-idx="${idx}">${inner}</span>`;
    })
    .join('');
  return `<span class="h-word-run">${letters}</span>`;
}
