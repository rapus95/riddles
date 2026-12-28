import type { OrientationCounts, WordEntry } from './types.ts';

export function matchesCrossToggles(
  word: WordEntry,
  letters: readonly string[],
  lengths: readonly number[],
): boolean {
  if (lengths.length > 0 && !lengths.includes(word.length)) return false;
  if (letters.length > 0) {
    const upper = word.text.toUpperCase();
    for (const ch of letters) {
      if (!upper.includes(ch)) return false;
    }
  }
  return true;
}

export function countMatchingByOrientation(
  words: readonly WordEntry[],
  letters: readonly string[],
  lengths: readonly number[],
): OrientationCounts {
  let h = 0;
  let v = 0;
  for (const w of words) {
    if (!matchesCrossToggles(w, letters, lengths)) continue;
    if (w.orientation === 'H') h += 1;
    else v += 1;
  }
  return { h, v };
}

export function previewToggleLetterCounts(
  words: readonly WordEntry[],
  activeLetters: readonly string[],
  activeLengths: readonly number[],
  letter: string,
): OrientationCounts {
  const ch = letter.trim().toUpperCase();
  const nextLetters = activeLetters.includes(ch)
    ? activeLetters.filter((x) => x !== ch)
    : [...activeLetters, ch];
  return countMatchingByOrientation(words, nextLetters, activeLengths);
}

export function previewToggleLengthCounts(
  words: readonly WordEntry[],
  activeLetters: readonly string[],
  activeLengths: readonly number[],
  length: number,
): OrientationCounts {
  const nextLengths = activeLengths.includes(length)
    ? activeLengths.filter((x) => x !== length)
    : [...activeLengths, length];
  return countMatchingByOrientation(words, activeLetters, nextLengths);
}
