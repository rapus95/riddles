import { describe, expect, it } from 'vitest';
import {
  countMatchingByOrientation,
  matchesCrossToggles,
  previewToggleLengthCounts,
  previewToggleLetterCounts,
} from '../src/model/crossFilters.ts';
import { createPreset168 } from '../src/model/presets.ts';

describe('crossFilters flip-preview counts', () => {
  it('computes H/V flip-preview counts for letter and length toggles on preset #168', () => {
    const words = createPreset168().words;

    const total = countMatchingByOrientation(words, [], []);
    expect(total).toEqual({ h: 35, v: 37 });

    // No filter active: preview for 'Z' equals exact H/V words containing 'Z'
    const zExpectedH = words.filter((w) => w.orientation === 'H' && w.text.includes('Z')).length;
    const zExpectedV = words.filter((w) => w.orientation === 'V' && w.text.includes('Z')).length;
    expect(previewToggleLetterCounts(words, [], [], 'Z')).toEqual({
      h: zExpectedH,
      v: zExpectedV,
    });

    // 'R' selected: flipping 'R' off returns full (35, 37)
    expect(previewToggleLetterCounts(words, ['R'], [], 'R')).toEqual({ h: 35, v: 37 });

    // 'R' selected: flipping 'A' on returns words containing BOTH 'R' and 'A'
    const raExpectedH = words.filter(
      (w) => w.orientation === 'H' && w.text.includes('R') && w.text.includes('A'),
    ).length;
    const raExpectedV = words.filter(
      (w) => w.orientation === 'V' && w.text.includes('R') && w.text.includes('A'),
    ).length;
    expect(previewToggleLetterCounts(words, ['R'], [], 'A')).toEqual({
      h: raExpectedH,
      v: raExpectedV,
    });

    // Length toggle interaction
    const r4H = words.filter(
      (w) => w.orientation === 'H' && w.length === 4 && w.text.includes('R'),
    ).length;
    const r4V = words.filter(
      (w) => w.orientation === 'V' && w.length === 4 && w.text.includes('R'),
    ).length;
    expect(previewToggleLengthCounts(words, ['R'], [], 4)).toEqual({ h: r4H, v: r4V });
    expect(previewToggleLengthCounts(words, ['R'], [4], 4)).toEqual(
      countMatchingByOrientation(words, ['R'], []),
    );

    const bahr = words.find((w) => w.id === 'H:BAHR')!;
    expect(matchesCrossToggles(bahr, ['B', 'R'], [4])).toBe(true);
    expect(matchesCrossToggles(bahr, ['B', 'Z'], [4])).toBe(false);
  });
});
