import { parseWordList } from './parser.ts';
import type { PlacedWord, PuzzleDocument, PuzzleSetup } from './types.ts';

const PRESET_168_H =
  'ARNO - BAHR - DAME - DARRE - DEMUT - DULT - EINE - EINLASS - ELLE - GERNE - GLEIS - HERDE - IMAGE - INSEKT - LANZE - LEIHE - LOGO - LOTTA - MENSA - NAGEL - NIET - OETZI - POLIO - POMP - RESET - REUS - SEMINAR - SPUR - TENNIS - TEST - TIARA - TOPF - TOTEM - TWAIN - WENDE';

const PRESET_168_V =
  'ALS - ATEM - DAHEIM - DUNG - EBEN - EILE - ELAST - ESEL - FEIN - GAIL - GEWOGE - ILSE - MARIA - MEDINA - MILD - MILZ - MINNA - NEUN - NORD - NUSS - OERE - OKTANT - OPAL - OSTE - PHON - PLATTE - PRO - RITTER - SET - STEREO - STRAPS - TOGA - TREE - TRETER - UHDE - WIEN - ZIELEN';

export function createPreset168(): PuzzleSetup {
  return {
    id: 'preset-168',
    name: 'Zeitungs-Rätsel #168 (12×14)',
    rows: 12,
    cols: 14,
    fixedLetters: {
      '1,5': 'L',
      '9,3': 'R',
      '10,10': 'E',
    },
    vBarriers: ['3,1'],
    hBarriers: ['0,3', '4,4'],
    words: [
      ...parseWordList(PRESET_168_H, 'H'),
      ...parseWordList(PRESET_168_V, 'V'),
    ],
  };
}

/**
 * 4×4-Demo-Rätsel mit echter Trennlinie (2+2 in Zeile 3):
 * B A L L
 * A R I A
 * L I|E D
 * L A D E
 */
export function createMiniDemo(): PuzzleSetup {
  return {
    id: 'mini-demo',
    name: 'Mini-Demo (4×4)',
    rows: 4,
    cols: 4,
    fixedLetters: {
      '0,0': 'B',
      '2,2': 'E',
    },
    vBarriers: [],
    hBarriers: ['2,1'],
    words: [
      ...parseWordList('BALL - ARIA - LI - ED - LADE', 'H'),
      ...parseWordList('BALL - ARIA - LIED - LADE', 'V'),
    ],
  };
}

export function getMiniDemoSolution(): readonly PlacedWord[] {
  return [
    { wordId: 'H:BALL', row: 0, col: 0 },
    { wordId: 'H:ARIA', row: 1, col: 0 },
    { wordId: 'H:LI', row: 2, col: 0 },
    { wordId: 'H:ED', row: 2, col: 2 },
    { wordId: 'H:LADE', row: 3, col: 0 },
    { wordId: 'V:BALL', row: 0, col: 0 },
    { wordId: 'V:ARIA', row: 0, col: 1 },
    { wordId: 'V:LIED', row: 0, col: 2 },
    { wordId: 'V:LADE', row: 0, col: 3 },
  ];
}

export function createEmptySetup(rows = 12, cols = 14): PuzzleSetup {
  return {
    id: 'custom-empty',
    name: 'Leeres Rätsel',
    rows,
    cols,
    fixedLetters: {},
    vBarriers: [],
    hBarriers: [],
    words: [],
  };
}

export function createDocumentFromSetup(setup: PuzzleSetup): PuzzleDocument {
  return {
    schemaVersion: 3,
    setup,
    bubbles: [],
    links: [],
    lineBubbles: { H: {}, V: {} },
    lineBubbleOrders: { H: {}, V: {} },
    exclusions: { lineBubbles: [], wordPlacements: [] },
    placements: [],
  };
}

export function getAllPresets(): readonly PuzzleSetup[] {
  return [createPreset168(), createMiniDemo(), createEmptySetup()];
}
