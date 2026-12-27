import { describe, expect, it } from 'vitest';
import {
  buildAlignPiece,
  buildAnchorClusters,
  findSharedCrossings,
  getClusterForWord,
  hasAnyPossibleAlignment,
  makeWordLinkId,
  projectClusterPlacement,
  validateAlignmentDrop,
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

  it('flags secondary cell letter mismatch or same-orientation overlap inside a cluster', () => {
    // Same orientation overlap: two H words sharing (0,0) through a V bridge
    const hA = word('BAHR', 'H');
    const hB = word('ARNO', 'H');
    const vB = word('EBEN', 'V');
    const overlapLinks: readonly WordLink[] = [
      { id: 'o1', hWordId: hA.id, vWordId: vB.id, hIndex: 0, vIndex: 1 }, // B at (0,0)
      { id: 'o2', hWordId: hB.id, vWordId: vB.id, hIndex: 0, vIndex: 1 }, // A at (0,0) -> overlap!
    ];
    const overlapClusters = buildAnchorClusters([hA, hB, vB], overlapLinks);
    expect(overlapClusters[0]!.isConsistent).toBe(false);

    // Secondary orthogonal mismatch: H1[0]=B == V1[0]=B, H1[1]=A, V2[0]=A (no link),
    // bridge forces H2 and V2 to cross at different letters.
    const h1 = word('BALL', 'H');
    const v1 = word('BROT', 'V');
    const h2 = word('ARNO', 'H'); // at row 1 (via R at v1[1]): (1,0)=A, (1,1)=R, (1,2)=N, (1,3)=O
    const v2 = word('LUST', 'V'); // at col 2 (via L at h1[2]): (0,2)=L, (1,2)=U != N!
    const mismatchLinks: readonly WordLink[] = [
      { id: 'm1', hWordId: h1.id, vWordId: v1.id, hIndex: 0, vIndex: 0 },
      { id: 'm2', hWordId: h2.id, vWordId: v1.id, hIndex: 1, vIndex: 1 },
      { id: 'm3', hWordId: h1.id, vWordId: v2.id, hIndex: 2, vIndex: 0 },
    ];
    const mismatchClusters = buildAnchorClusters([h1, v1, h2, v2], mismatchLinks);
    expect(mismatchClusters[0]!.isConsistent).toBe(false);
  });
});

describe('2D alignment piece helpers', () => {
  it('builds single-word H/V pieces and multi-word cluster pieces', () => {
    const hBus = word('BUS', 'H');
    const vAuto = word('AUTO', 'V');
    const pBus = buildAlignPiece([hBus, vAuto], [], hBus.id);
    expect(pBus.rows).toBe(1);
    expect(pBus.cols).toBe(3);
    expect(pBus.cells.map((c) => c.letter).join('')).toBe('BUS');

    const pAuto = buildAlignPiece([hBus, vAuto], [], vAuto.id);
    expect(pAuto.rows).toBe(4);
    expect(pAuto.cols).toBe(1);
    expect(pAuto.cells.find((c) => c.relRow === 1)?.letter).toBe('U');

    const hBahr = word('BAHR', 'H');
    const vEben = word('EBEN', 'V');
    const links: readonly WordLink[] = [
      { id: makeWordLinkId(hBahr.id, vEben.id, 0, 1), hWordId: hBahr.id, vWordId: vEben.id, hIndex: 0, vIndex: 1 },
    ];
    const pCluster = buildAlignPiece([hBahr, vEben], links, hBahr.id);
    expect(pCluster.wordIds).toContain(hBahr.id);
    expect(pCluster.wordIds).toContain(vEben.id);
    expect(pCluster.rows).toBe(4);
    expect(pCluster.cols).toBe(4);
  });

  it('detects whether two pieces share any orthogonal alignment', () => {
    const hBus = word('BUS', 'H');
    const vAuto = word('AUTO', 'V');
    const hArno = word('ARNO', 'H');
    const vMild = word('MILD', 'V');
    const hBahr = word('BAHR', 'H');
    const vEben = word('EBEN', 'V');
    const clusterLinks: readonly WordLink[] = [
      { id: makeWordLinkId(hBahr.id, vEben.id, 0, 1), hWordId: hBahr.id, vWordId: vEben.id, hIndex: 0, vIndex: 1 },
    ];

    expect(
      hasAnyPossibleAlignment(
        buildAlignPiece([hBus, vAuto], [], hBus.id),
        buildAlignPiece([hBus, vAuto], [], vAuto.id),
      ),
    ).toBe(true);

    expect(
      hasAnyPossibleAlignment(
        buildAlignPiece([hBus, hArno], [], hBus.id),
        buildAlignPiece([hBus, hArno], [], hArno.id),
      ),
    ).toBe(false);

    expect(
      hasAnyPossibleAlignment(
        buildAlignPiece([hArno, vMild], [], hArno.id),
        buildAlignPiece([hArno, vMild], [], vMild.id),
      ),
    ).toBe(false);

    expect(
      hasAnyPossibleAlignment(
        buildAlignPiece([hArno, hBahr, vEben], clusterLinks, hArno.id),
        buildAlignPiece([hArno, hBahr, vEben], clusterLinks, hBahr.id),
      ),
    ).toBe(true);
  });

  it('validates alignment drops for matching, mismatching, same-direction, cluster extension, and overlap conflicts', () => {
    const hBus = word('BUS', 'H');
    const vAuto = word('AUTO', 'V');
    const pBus = buildAlignPiece([hBus, vAuto], [], hBus.id);
    const pAuto = buildAlignPiece([hBus, vAuto], [], vAuto.id);

    const busU = pBus.cells.find((c) => c.letter === 'U')!;
    const busB = pBus.cells.find((c) => c.letter === 'B')!;
    const autoU = pAuto.cells.find((c) => c.letter === 'U')!;
    const autoA = pAuto.cells.find((c) => c.letter === 'A')!;

    const ok = validateAlignmentDrop([hBus, vAuto], [], autoU, busU);
    expect(ok).toEqual({
      ok: true,
      link: { hWordId: hBus.id, vWordId: vAuto.id, hIndex: 1, vIndex: 1, letter: 'U' },
    });

    const wrongLetter = validateAlignmentDrop([hBus, vAuto], [], autoA, busU);
    expect(wrongLetter.ok).toBe(false);

    const sameDir = validateAlignmentDrop([hBus, vAuto], [], busB, busU);
    expect(sameDir.ok).toBe(false);

    // Extend BAHR×EBEN cluster with ARNO at N (EBEN[3]=N, ARNO[2]=N)
    const hBahr = word('BAHR', 'H');
    const vEben = word('EBEN', 'V');
    const hArno = word('ARNO', 'H');
    const existing: readonly WordLink[] = [
      { id: makeWordLinkId(hBahr.id, vEben.id, 0, 1), hWordId: hBahr.id, vWordId: vEben.id, hIndex: 0, vIndex: 1 },
    ];
    const pCluster = buildAlignPiece([hBahr, vEben, hArno], existing, hBahr.id);
    const pArno = buildAlignPiece([hBahr, vEben, hArno], existing, hArno.id);
    const clusterN = pCluster.cells.find((c) => c.letter === 'N')!;
    const arnoN = pArno.cells.find((c) => c.letter === 'N')!;
    expect(validateAlignmentDrop([hBahr, vEben, hArno], existing, arnoN, clusterN).ok).toBe(true);

    // Secondary overlap: aligning ARNO[0]='A' onto EBEN[1]='B' would fail letter,
    // aligning ARNO[0]='A' onto EBEN[0]='E' fails letter; test real overlap with BAHR[1]='A' via new V word:
    const vBall = word('EBEN', 'V');
    const hOther = word('BROT', 'H');
    const pOther = buildAlignPiece([hBahr, vBall, hOther], existing, hOther.id);
    const clusterB = pCluster.cells.find((c) => c.letter === 'B')!;
    const otherB = pOther.cells.find((c) => c.letter === 'B')!;
    const overlapRes = validateAlignmentDrop([hBahr, vBall, hOther], existing, otherB, clusterB);
    expect(overlapRes.ok).toBe(false);
  });
});
