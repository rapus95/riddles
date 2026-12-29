import { describe, expect, it } from 'vitest';
import {
  computeSetupChecksums,
  filterWords,
  matchesWordPattern,
  parseWordList,
} from '../src/model/parser.ts';
import type { PuzzleSetup } from '../src/model/types.ts';

describe('parseWordList', () => {
  it('splits on hyphens, en/em-dashes, commas, semicolons and whitespace and normalizes uppercase', () => {
    const raw = 'arno - bahr – dame — DARRE, demut; dult\n eine   einlass';
    const words = parseWordList(raw, 'H');
    expect(words.map((w) => w.text)).toEqual([
      'ARNO',
      'BAHR',
      'DAME',
      'DARRE',
      'DEMUT',
      'DULT',
      'EINE',
      'EINLASS',
    ]);
    expect(words.map((w) => w.id)).toEqual([
      'H:ARNO',
      'H:BAHR',
      'H:DAME',
      'H:DARRE',
      'H:DEMUT',
      'H:DULT',
      'H:EINE',
      'H:EINLASS',
    ]);
    expect(words.every((w) => w.orientation === 'H')).toBe(true);
    expect(words[0]?.length).toBe(4);
    expect(words[7]?.length).toBe(7);
  });

  it('assigns stable suffixed IDs for duplicate words', () => {
    const words = parseWordList('TEST - TEST - TEST', 'H');
    expect(words.map((w) => w.id)).toEqual(['H:TEST', 'H:TEST#2', 'H:TEST#3']);
  });

  it('ignores empty tokens and stray punctuation', () => {
    const words = parseWordList('  --- , ;  Eben –  ', 'V');
    expect(words).toEqual([{ id: 'V:EBEN', text: 'EBEN', orientation: 'V', length: 4 }]);
  });
});

describe('matchesWordPattern', () => {
  it('supports substring, ?/. wildcards and ^/$ anchors case-insensitively', () => {
    expect(matchesWordPattern('BAHR', '')).toBe(true);
    expect(matchesWordPattern('BAHR', 'ah')).toBe(true);
    expect(matchesWordPattern('BAHR', 'b?hr')).toBe(true);
    expect(matchesWordPattern('BAHR', '.a.r')).toBe(true);
    expect(matchesWordPattern('BAHR', 'a.r')).toBe(true);
    expect(matchesWordPattern('BAHR', '^b')).toBe(true);
    expect(matchesWordPattern('BAHR', '^a')).toBe(false);
    expect(matchesWordPattern('BAHR', 'r$')).toBe(true);
    expect(matchesWordPattern('BAHR', 'h$')).toBe(false);
    expect(matchesWordPattern('BAHR', '^b??r$')).toBe(true);
    expect(matchesWordPattern('BAHR', '^b?r$')).toBe(false);
  });
});

describe('computeSetupChecksums', () => {
  it('reports zero diffs and isBalanced=true when H and V multisets match gridCells', () => {
    const setup: PuzzleSetup = {
      id: 't1',
      name: 'Balanced',
      rows: 2,
      cols: 3,
      fixedLetters: {},
      vBarriers: [],
      hBarriers: [],
      words: [...parseWordList('ROT - EIN', 'H'), ...parseWordList('RE - OI - TN', 'V')],
    };
    const cs = computeSetupChecksums(setup);
    expect(cs.gridCells).toBe(6);
    expect(cs.sumH).toBe(6);
    expect(cs.sumV).toBe(6);
    expect(cs.countH).toBe(2);
    expect(cs.countV).toBe(3);
    expect(cs.lengthCountsH).toEqual({ 3: 2 });
    expect(cs.lengthCountsV).toEqual({ 2: 3 });
    expect(cs.letterBalanceDiffs).toEqual([]);
    expect(cs.isBalanced).toBe(true);
  });

  it('reports exact letter diff when one typo breaks balance', () => {
    const setup: PuzzleSetup = {
      id: 't2',
      name: 'Typo',
      rows: 2,
      cols: 3,
      fixedLetters: {},
      vBarriers: [],
      hBarriers: [],
      words: [...parseWordList('ROT - EIN', 'H'), ...parseWordList('RE - OA - TN', 'V')],
    };
    const cs = computeSetupChecksums(setup);
    expect(cs.isBalanced).toBe(false);
    expect(cs.letterBalanceDiffs).toEqual([
      { letter: 'A', countH: 0, countV: 1 },
      { letter: 'I', countH: 1, countV: 0 },
    ]);
  });
});

describe('filterWords', () => {
  it('filters by orientation, lengths, status and pattern', () => {
    const words = [
      ...parseWordList('ARNO - BAHR - DARRE - INSEKT', 'H'),
      ...parseWordList('EBEN - EILE - ALS', 'V'),
    ];
    const meta = {
      linkedWordIds: new Set(['H:BAHR', 'V:EBEN']),
      placedWordIds: new Set(['H:ARNO']),
    };

    expect(
      filterWords(
        words,
        { orientation: 'H', lengths: [4], status: 'all', pattern: '' },
        meta,
      ).map((w) => w.id),
    ).toEqual(['H:ARNO', 'H:BAHR']);

    expect(
      filterWords(
        words,
        { orientation: 'all', lengths: [], status: 'linked', pattern: '' },
        meta,
      ).map((w) => w.id),
    ).toEqual(['H:BAHR', 'V:EBEN']);

    expect(
      filterWords(
        words,
        { orientation: 'all', lengths: [], status: 'placed', pattern: '' },
        meta,
      ).map((w) => w.id),
    ).toEqual(['H:ARNO']);

    expect(
      filterWords(
        words,
        { orientation: 'all', lengths: [], status: 'free', pattern: '^e' },
        meta,
      ).map((w) => w.id),
    ).toEqual(['V:EILE']);
  });

  it('sorts filtered words deterministically by length ascending then lexicographically', () => {
    const words = [
      ...parseWordList('DARRE - TEST - REUS - DEMUT - ARNO', 'H'),
    ];
    const meta = {
      linkedWordIds: new Set<string>(),
      placedWordIds: new Set<string>(),
    };
    expect(
      filterWords(
        words,
        { orientation: 'H', lengths: [], status: 'all', pattern: '' },
        meta,
      ).map((w) => w.text),
    ).toEqual(['ARNO', 'REUS', 'TEST', 'DARRE', 'DEMUT']);
  });
});
