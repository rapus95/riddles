import type {
  AlignPiece,
  AlignPieceCell,
  AlignmentValidation,
  AnchorCluster,
  ClusterMember,
  PlacedWord,
  SharedCrossing,
  WordEntry,
  WordLink,
} from './types.ts';

export function makeWordLinkId(
  hWordId: string,
  vWordId: string,
  hIndex: number,
  vIndex: number,
): string {
  return `${hWordId}@${hIndex}×${vWordId}@${vIndex}`;
}

export function findSharedCrossings(
  hWord: WordEntry,
  vWord: WordEntry,
): readonly SharedCrossing[] {
  if (hWord.orientation === vWord.orientation) return [];
  const h = hWord.orientation === 'H' ? hWord : vWord;
  const v = vWord.orientation === 'V' ? vWord : hWord;
  const results: SharedCrossing[] = [];

  for (let hi = 0; hi < h.text.length; hi += 1) {
    const hc = h.text[hi];
    for (let vi = 0; vi < v.text.length; vi += 1) {
      if (hc !== undefined && hc === v.text[vi]) {
        results.push({ hIndex: hi, vIndex: vi, letter: hc });
      }
    }
  }

  return results;
}

type AdjEdge = {
  readonly linkId: string;
  readonly to: string;
  /** Delta der Startkoordinate von `from` nach `to`. */
  readonly dr: number;
  readonly dc: number;
};

export function buildAnchorClusters(
  words: readonly WordEntry[],
  links: readonly WordLink[],
): readonly AnchorCluster[] {
  const wordMap = new Map<string, WordEntry>();
  for (const w of words) wordMap.set(w.id, w);

  const adj = new Map<string, AdjEdge[]>();
  const ensureAdj = (id: string): AdjEdge[] => {
    let list = adj.get(id);
    if (!list) {
      list = [];
      adj.set(id, list);
    }
    return list;
  };

  for (const link of links) {
    const h = wordMap.get(link.hWordId);
    const v = wordMap.get(link.vWordId);
    if (!h || !v) continue;

    // Kreuzungspunkt: (hRow, hCol + hIndex) == (vRow + vIndex, vCol)
    // => vRow = hRow - vIndex, vCol = hCol + hIndex
    const dr = -link.vIndex;
    const dc = link.hIndex;
    ensureAdj(link.hWordId).push({ linkId: link.id, to: link.vWordId, dr, dc });
    ensureAdj(link.vWordId).push({ linkId: link.id, to: link.hWordId, dr: -dr, dc: -dc });
  }

  const visited = new Set<string>();
  const clusters: AnchorCluster[] = [];

  for (const startId of adj.keys()) {
    if (visited.has(startId)) continue;

    const coords = new Map<string, readonly [number, number]>();
    const linkIds = new Set<string>();
    const queue: string[] = [startId];
    coords.set(startId, [0, 0]);
    visited.add(startId);

    let isConsistent = true;
    let inconsistencyReason: string | undefined;

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const curPos = coords.get(cur)!;
      const edges = adj.get(cur) ?? [];

      for (const edge of edges) {
        linkIds.add(edge.linkId);
        const expectedRow = curPos[0] + edge.dr;
        const expectedCol = curPos[1] + edge.dc;
        const existing = coords.get(edge.to);

        if (existing) {
          if (existing[0] !== expectedRow || existing[1] !== expectedCol) {
            isConsistent = false;
            const curWord = wordMap.get(cur)?.text ?? cur;
            const toWord = wordMap.get(edge.to)?.text ?? edge.to;
            inconsistencyReason = `Widerspruch im Anker-Zyklus zwischen ${curWord} und ${toWord}`;
          }
        } else {
          coords.set(edge.to, [expectedRow, expectedCol]);
          visited.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    // Auf (minRow=0, minCol=0) normalisieren für saubere 2D-Vorschau
    let minR = Infinity;
    let minC = Infinity;
    for (const [r, c] of coords.values()) {
      if (r < minR) minR = r;
      if (c < minC) minC = c;
    }

    const members: ClusterMember[] = [];
    for (const [wordId, [r, c]] of coords.entries()) {
      const w = wordMap.get(wordId);
      if (!w) continue;
      members.push({
        wordId,
        orientation: w.orientation,
        relRow: r - minR,
        relCol: c - minC,
      });
    }

    members.sort((a, b) => a.wordId.localeCompare(b.wordId));

    // Sekundäre 2D-Zellen-Prüfung (Überlappung gleicher Richtung / widersprüchlicher Buchstabe)
    if (isConsistent) {
      const cellMap = new Map<string, { readonly letter: string; readonly orientation: 'H' | 'V'; readonly text: string }[]>();
      outer: for (const m of members) {
        const w = wordMap.get(m.wordId);
        if (!w) continue;
        for (let i = 0; i < w.text.length; i += 1) {
          const r = m.orientation === 'H' ? m.relRow : m.relRow + i;
          const c = m.orientation === 'H' ? m.relCol + i : m.relCol;
          const k = `${r},${c}`;
          const letter = w.text[i] ?? '';
          const prevList = cellMap.get(k) ?? [];
          for (const prev of prevList) {
            if (prev.orientation === m.orientation) {
              isConsistent = false;
              inconsistencyReason = `Überlappung gleicher Richtung zwischen ${prev.text} und ${w.text}`;
              break outer;
            }
            if (prev.letter !== letter) {
              isConsistent = false;
              inconsistencyReason = `Buchstaben-Konflikt (${prev.letter} ≠ ${letter}) zwischen ${prev.text} und ${w.text}`;
              break outer;
            }
          }
          prevList.push({ letter, orientation: m.orientation, text: w.text });
          cellMap.set(k, prevList);
        }
      }
    }

    const sortedLinkIds = Array.from(linkIds).sort();
    const id = `cluster:${members.map((m) => m.wordId).join('|')}`;

    clusters.push({
      id,
      members,
      linkIds: sortedLinkIds,
      isConsistent,
      ...(inconsistencyReason !== undefined ? { inconsistencyReason } : {}),
    });
  }

  clusters.sort((a, b) => a.id.localeCompare(b.id));
  return clusters;
}

export function getClusterForWord(
  wordId: string,
  clusters: readonly AnchorCluster[],
): AnchorCluster | null {
  for (const cluster of clusters) {
    if (cluster.members.some((m) => m.wordId === wordId)) {
      return cluster;
    }
  }
  return null;
}

export function projectClusterPlacement(
  anchorWordId: string,
  row: number,
  col: number,
  cluster: AnchorCluster | null,
): readonly PlacedWord[] {
  if (!cluster) {
    return [{ wordId: anchorWordId, row, col }];
  }

  const anchor = cluster.members.find((m) => m.wordId === anchorWordId);
  if (!anchor) {
    return [{ wordId: anchorWordId, row, col }];
  }

  const baseRow = row - anchor.relRow;
  const baseCol = col - anchor.relCol;

  return cluster.members.map((m) => ({
    wordId: m.wordId,
    row: baseRow + m.relRow,
    col: baseCol + m.relCol,
  }));
}

export function buildAlignPiece(
  words: readonly WordEntry[],
  links: readonly WordLink[],
  wordId: string,
): AlignPiece {
  const wordMap = new Map<string, WordEntry>();
  for (const w of words) wordMap.set(w.id, w);

  const clusters = buildAnchorClusters(words, links);
  const cluster = getClusterForWord(wordId, clusters);

  const members: readonly ClusterMember[] = cluster
    ? cluster.members
    : (() => {
        const w = wordMap.get(wordId);
        if (!w) return [];
        return [{ wordId: w.id, orientation: w.orientation, relRow: 0, relCol: 0 }];
      })();

  if (members.length === 0) {
    return { id: wordId, label: wordId, rows: 0, cols: 0, wordIds: [], cells: [] };
  }

  let maxR = 0;
  let maxC = 0;
  const cellMap = new Map<string, {
    relRow: number;
    relCol: number;
    letter: string;
    hWordId?: string;
    hIndex?: number;
    vWordId?: string;
    vIndex?: number;
  }>();

  for (const m of members) {
    const w = wordMap.get(m.wordId);
    if (!w) continue;
    for (let i = 0; i < w.text.length; i += 1) {
      const r = m.orientation === 'H' ? m.relRow : m.relRow + i;
      const c = m.orientation === 'H' ? m.relCol + i : m.relCol;
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
      const k = `${r},${c}`;
      const existing = cellMap.get(k);
      if (!existing) {
        cellMap.set(k, {
          relRow: r,
          relCol: c,
          letter: w.text[i] ?? '',
          ...(m.orientation === 'H'
            ? { hWordId: w.id, hIndex: i }
            : { vWordId: w.id, vIndex: i }),
        });
      } else {
        if (m.orientation === 'H') {
          existing.hWordId = w.id;
          existing.hIndex = i;
        } else {
          existing.vWordId = w.id;
          existing.vIndex = i;
        }
      }
    }
  }

  const cells: AlignPieceCell[] = Array.from(cellMap.values()).sort(
    (a, b) => a.relRow - b.relRow || a.relCol - b.relCol,
  );
  const wordIds = members.map((m) => m.wordId);
  const label = members
    .map((m) => wordMap.get(m.wordId)?.text ?? m.wordId)
    .join(' × ');

  return {
    id: cluster ? cluster.id : wordId,
    label,
    rows: maxR + 1,
    cols: maxC + 1,
    wordIds,
    cells,
  };
}

function canCellsCross(cellA: AlignPieceCell, cellB: AlignPieceCell): {
  readonly ok: true;
  readonly hWordId: string;
  readonly vWordId: string;
  readonly hIndex: number;
  readonly vIndex: number;
  readonly letter: string;
} | { readonly ok: false; readonly reason: string } {
  if (cellA.letter !== cellB.letter) {
    return { ok: false, reason: `${cellA.letter} ≠ ${cellB.letter}` };
  }
  if (cellA.hWordId !== undefined && cellA.hIndex !== undefined && cellB.vWordId !== undefined && cellB.vIndex !== undefined) {
    return {
      ok: true,
      hWordId: cellA.hWordId,
      vWordId: cellB.vWordId,
      hIndex: cellA.hIndex,
      vIndex: cellB.vIndex,
      letter: cellA.letter,
    };
  }
  if (cellA.vWordId !== undefined && cellA.vIndex !== undefined && cellB.hWordId !== undefined && cellB.hIndex !== undefined) {
    return {
      ok: true,
      hWordId: cellB.hWordId,
      vWordId: cellA.vWordId,
      hIndex: cellB.hIndex,
      vIndex: cellA.vIndex,
      letter: cellA.letter,
    };
  }
  return { ok: false, reason: 'Gleiche Richtung (nur H × V)' };
}

export function hasAnyPossibleAlignment(
  pieceA: AlignPiece,
  pieceB: AlignPiece,
): boolean {
  if (pieceA.id === pieceB.id) return false;
  for (const a of pieceA.cells) {
    for (const b of pieceB.cells) {
      if (canCellsCross(a, b).ok) return true;
    }
  }
  return false;
}

export function validateAlignmentDrop(
  words: readonly WordEntry[],
  existingLinks: readonly WordLink[],
  cellA: AlignPieceCell,
  cellB: AlignPieceCell,
): AlignmentValidation {
  const pair = canCellsCross(cellA, cellB);
  if (!pair.ok) {
    return pair;
  }

  const id = makeWordLinkId(pair.hWordId, pair.vWordId, pair.hIndex, pair.vIndex);
  const testLink: WordLink = {
    id,
    hWordId: pair.hWordId,
    vWordId: pair.vWordId,
    hIndex: pair.hIndex,
    vIndex: pair.vIndex,
  };
  const nextLinks = existingLinks.some((l) => l.id === id)
    ? existingLinks
    : [...existingLinks, testLink];

  const clusters = buildAnchorClusters(words, nextLinks);
  const merged = getClusterForWord(pair.hWordId, clusters);
  if (merged && !merged.isConsistent) {
    return {
      ok: false,
      reason: merged.inconsistencyReason ?? 'Kollision im Anker-Cluster',
    };
  }

  return {
    ok: true,
    link: {
      hWordId: pair.hWordId,
      vWordId: pair.vWordId,
      hIndex: pair.hIndex,
      vIndex: pair.vIndex,
      letter: pair.letter,
    },
  };
}
