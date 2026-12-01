// Early releases stored just the score. Even par (0) is a standing record.
export function islandRecord(value) {
  if (Number.isFinite(value)) return { score: value, strokes: [] };
  if (!Number.isFinite(value?.score)) return null;
  return { score: value.score, strokes: Array.isArray(value.strokes) ? value.strokes : [] };
}

export function finishIslandRound(previous, score, holes) {
  const record = islandRecord(previous);
  const improved = !record || score < record.score;
  if (improved || (score === record.score && !record.strokes.length)) {
    return { improved, record: { score, strokes: holes.map(hole => hole.strokes) } };
  }
  return { improved, record };
}
