import type {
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
