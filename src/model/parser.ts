import type {
  LetterBalanceDiff,
  Orientation,
  PuzzleSetup,
  SetupChecksums,
  WordEntry,
  WordFilter,
} from './types.ts';

function normalizeToken(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-ZÄÖÜß]/g, '');
}

export function parseWordList(raw: string, orientation: Orientation): readonly WordEntry[] {
  const tokens = raw.split(/[\s\-–—,;/|]+/);
  const seen = new Map<string, number>();
  const words: WordEntry[] = [];

  for (const token of tokens) {
    const text = normalizeToken(token);
    if (!text) continue;
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    const id = count === 1 ? `${orientation}:${text}` : `${orientation}:${text}#${count}`;
    words.push({
      id,
      text,
      orientation,
      length: text.length,
    });
  }

  return words;
}

export function formatWordListText(
  words: readonly WordEntry[],
  orientation: Orientation,
): string {
  return words
    .filter((w) => w.orientation === orientation)
    .map((w) => w.text)
    .join(' - ');
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesWordPattern(word: string, pattern: string): boolean {
  const trimmed = pattern.trim().toUpperCase();
  if (!trimmed) return true;

  let body = trimmed;
  let anchorStart = false;
  let anchorEnd = false;

  if (body.startsWith('^')) {
    anchorStart = true;
    body = body.slice(1);
  }
  if (body.endsWith('$')) {
    anchorEnd = true;
    body = body.slice(0, -1);
  }

  let expr = '';
  for (const ch of body) {
    if (ch === '?' || ch === '.') {
      expr += '.';
    } else if (ch === '*') {
      expr += '.*';
    } else {
      expr += escapeRegexChar(ch);
    }
  }

  try {
    const regex = new RegExp(`${anchorStart ? '^' : ''}${expr}${anchorEnd ? '$' : ''}`);
    return regex.test(word.toUpperCase());
  } catch {
    return word.toUpperCase().includes(trimmed);
  }
}

export function computeSetupChecksums(setup: PuzzleSetup): SetupChecksums {
  const gridCells = Math.max(0, setup.rows) * Math.max(0, setup.cols);
  let sumH = 0;
  let sumV = 0;
  let countH = 0;
  let countV = 0;
  const lengthCountsH: Record<number, number> = {};
  const lengthCountsV: Record<number, number> = {};
  const freqH = new Map<string, number>();
  const freqV = new Map<string, number>();

  for (const w of setup.words) {
    if (w.orientation === 'H') {
      sumH += w.length;
      countH += 1;
      lengthCountsH[w.length] = (lengthCountsH[w.length] ?? 0) + 1;
      for (const ch of w.text) {
        freqH.set(ch, (freqH.get(ch) ?? 0) + 1);
      }
    } else {
      sumV += w.length;
      countV += 1;
      lengthCountsV[w.length] = (lengthCountsV[w.length] ?? 0) + 1;
      for (const ch of w.text) {
        freqV.set(ch, (freqV.get(ch) ?? 0) + 1);
      }
    }
  }

  const allLetters = Array.from(new Set([...freqH.keys(), ...freqV.keys()])).sort();
  const letterBalanceDiffs: LetterBalanceDiff[] = [];
  for (const letter of allLetters) {
    const cH = freqH.get(letter) ?? 0;
    const cV = freqV.get(letter) ?? 0;
    if (cH !== cV) {
      letterBalanceDiffs.push({ letter, countH: cH, countV: cV });
    }
  }

  const isBalanced =
    gridCells > 0 &&
    sumH === gridCells &&
    sumV === gridCells &&
    letterBalanceDiffs.length === 0;

  return {
    gridCells,
    sumH,
    sumV,
    countH,
    countV,
    lengthCountsH,
    lengthCountsV,
    letterBalanceDiffs,
    isBalanced,
  };
}

export function filterWords(
  words: readonly WordEntry[],
  filter: WordFilter,
  meta: {
    readonly linkedWordIds: ReadonlySet<string>;
    readonly placedWordIds: ReadonlySet<string>;
  },
): readonly WordEntry[] {
  const lengthSet = filter.lengths.length > 0 ? new Set(filter.lengths) : null;

  return words
    .filter((w) => {
      if (filter.orientation !== 'all' && w.orientation !== filter.orientation) {
        return false;
      }
      if (lengthSet && !lengthSet.has(w.length)) {
        return false;
      }
      const isLinked = meta.linkedWordIds.has(w.id);
      const isPlaced = meta.placedWordIds.has(w.id);
      if (filter.status === 'placed' && !isPlaced) return false;
      if (filter.status === 'linked' && !isLinked) return false;
      if (filter.status === 'free' && (isPlaced || isLinked)) return false;

      if (filter.pattern.trim() && !matchesWordPattern(w.text, filter.pattern)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.length !== b.length) return a.length - b.length;
      return a.text.localeCompare(b.text);
    });
}
