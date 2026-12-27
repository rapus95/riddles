import { describe, expect, it } from 'vitest';
import {
  buildAnchorClusters,
  findSharedCrossings,
  getClusterForWord,
  makeWordLinkId,
  projectClusterPlacement,
} from '../src/model/clusters.ts';
import { parseWordList } from '../src/model/parser.ts';
import type { WordEntry, WordLink } from '../src/model/types.ts';

function word(text: string, orientation: 'H' | 'V'): WordEntry {
  return parseWordList(text, orientation)[0]!;
}

describe('findSharedCrossings', () => {
  it('returns 0 crossings for disjoint words', () => {
    expect(findSharedCrossings(word('ARNO', 'H'), word('MILD', 'V'))).toEqual([]);
  });

  it('returns 1 crossing for BAHR (H) × EBEN (V)', () => {
    expect(findSharedCrossings(word('BAHR', 'H'), word('EBEN', 'V'))).toEqual([
      { hIndex: 0, vIndex: 1, letter: 'B' },
    ]);
  });

  it('returns all shared crossings for DARRE (H) × TRETER (V)', () => {
    const crossings = findSharedCrossings(word('DARRE', 'H'), word('TRETER', 'V'));
    // R at h=2,3 × v=1,5 = 4; E at h=4 × v=2,4 = 2 => 6 crossings
    expect(crossings.length).toBe(6);
    expect(crossings).toContainEqual({ hIndex: 2, vIndex: 1, letter: 'R' });
    expect(crossings).toContainEqual({ hIndex: 4, vIndex: 2, letter: 'E' });
  });
});

describe('buildAnchorClusters & projectClusterPlacement', () => {
  it('groups transitive chains into one rigid cluster and keeps disjoint sets separate', () => {
    const hBahr = word('BAHR', 'H');
    const vEben = word('EBEN', 'V');
    const hArno = word('ARNO', 'H');
    const hTest = word('TEST', 'H');
    const vSet = word('SET', 'V');

    const links: readonly WordLink[] = [
      // BAHR[0]='B' == EBEN[1]='B' -> if BAHR=(0,0), EBEN=(-1,0)
      { id: makeWordLinkId(hBahr.id, vEben.id, 0, 1), hWordId: hBahr.id, vWordId: vEben.id, hIndex: 0, vIndex: 1 },
      // ARNO[0]='A' ... wait use N at EBEN[3]='N' == ARNO[2]='N' -> ARNO=(2,-2)
      { id: makeWordLinkId(hArno.id, vEben.id, 2, 3), hWordId: hArno.id, vWordId: vEben.id, hIndex: 2, vIndex: 3 },
      // Disjoint pair: TEST[2]='S' == SET[0]='S'
      { id: makeWordLinkId(hTest.id, vSet.id, 2, 0), hWordId: hTest.id, vWordId: vSet.id, hIndex: 2, vIndex: 0 },
    ];

    const clusters = buildAnchorClusters([hBahr, vEben, hArno, hTest, vSet], links);
    expect(clusters.length).toBe(2);

    const bahrCluster = getClusterForWord(hBahr.id, clusters);
    expect(bahrCluster).not.toBeNull();
    expect(bahrCluster!.isConsistent).toBe(true);
    expect(bahrCluster!.members.length).toBe(3);

    // Project BAHR onto (9, 0) -> EBEN at (8, 0), ARNO at (11, -2)
    const projected = projectClusterPlacement(hBahr.id, 9, 0, bahrCluster);
    expect(projected).toContainEqual({ wordId: hBahr.id, row: 9, col: 0 });
    expect(projected).toContainEqual({ wordId: vEben.id, row: 8, col: 0 });
    expect(projected).toContainEqual({ wordId: hArno.id, row: 11, col: -2 });
  });

  it('marks consistent 4-cycles as consistent', () => {
    const h1 = word('BALL', 'H');
    const h2 = word('LIED', 'H');
    const v1 = word('BALL', 'V');
    const v2 = word('LIED', 'V');

    const links: readonly WordLink[] = [
      { id: 'l1', hWordId: h1.id, vWordId: v1.id, hIndex: 0, vIndex: 0 }, // (0,0)
      { id: 'l2', hWordId: h1.id, vWordId: v2.id, hIndex: 2, vIndex: 0 }, // v2 at (0,2)
      { id: 'l3', hWordId: h2.id, vWordId: v1.id, hIndex: 0, vIndex: 2 }, // h2 at (2,0)
      { id: 'l4', hWordId: h2.id, vWordId: v2.id, hIndex: 2, vIndex: 2 }, // (2,2) matches!
    ];
    const clusters = buildAnchorClusters([h1, h2, v1, v2], links);
    expect(clusters.length).toBe(1);
    expect(clusters[0]!.isConsistent).toBe(true);
  });

  it('flags contradictory cycles as inconsistent', () => {
    const h1 = word('BALL', 'H');
    const h2 = word('LIED', 'H');
    const v1 = word('BALL', 'V');
    const v2 = word('LIED', 'V');

    const links: readonly WordLink[] = [
      { id: 'l1', hWordId: h1.id, vWordId: v1.id, hIndex: 0, vIndex: 0 },
      { id: 'l2', hWordId: h1.id, vWordId: v2.id, hIndex: 2, vIndex: 0 },
      { id: 'l3', hWordId: h2.id, vWordId: v1.id, hIndex: 0, vIndex: 2 },
      // Contradicts l2/l3 geometry (hIndex 3 instead of 2):
      { id: 'l4', hWordId: h2.id, vWordId: v2.id, hIndex: 3, vIndex: 2 },
    ];
    const clusters = buildAnchorClusters([h1, h2, v1, v2], links);
    expect(clusters.length).toBe(1);
    expect(clusters[0]!.isConsistent).toBe(false);
    expect(clusters[0]!.inconsistencyReason).toBeTruthy();
  });
});
