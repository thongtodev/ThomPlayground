// Stages: the whole song, or an Admin-defined part of the master map.
// A part keeps the master notes and converts them to the part's own clock.
export function stageKey(section) {
  return section ? 'part-' + section.startMs + '-' + section.endMs : 'vocal';
}

export function sliceStage(map, section) {
  const audioDurationMs = map.audioDurationMs ?? map.durationMs;
  if (!section) return { ...map, audioDurationMs, startMs: map.startMs || 0 };
  const { startMs, endMs } = section;
  if (
    !Number.isInteger(startMs) ||
    !Number.isInteger(endMs) ||
    startMs < 0 ||
    endMs > map.durationMs ||
    startMs >= endMs
  )
    throw Error('Mốc thời gian nằm ngoài bài hát.');
  const notes = map.notes
    .filter((n) => n.atMs >= startMs && n.atMs < endMs)
    .map((n) => {
      let durationMs = Math.min(n.durationMs, Math.max(0, endMs - 60 - n.atMs));
      if (durationMs < 200) durationMs = 0;
      return {
        ...n,
        atMs: n.atMs - startMs,
        durationMs,
        type: durationMs ? 'hold' : 'tap',
      };
    });
  if (!notes.length) throw Error('Màn này chưa có nốt. Hãy chỉnh lại mốc thời gian.');
  const clip = (list) =>
    (list || [])
      .filter(([a, b]) => a < endMs && b > startMs)
      .map(([a, b]) => [Math.max(a, startMs) - startMs, Math.min(b, endMs) - startMs]);
  return {
    ...map,
    notes,
    phrases: clip(map.phrases),
    vocals: clip(map.vocals),
    beats: (map.beats || []).filter((b) => b >= startMs && b < endMs).map((b) => b - startMs),
    startMs: (map.startMs || 0) + startMs,
    endMs: (map.startMs || 0) + endMs,
    durationMs: endMs - startMs,
    audioDurationMs,
  };
}

export function validateSections(rows, map) {
  const found = new Set();
  return rows.map((row) => {
    const name = String(row.name || '').trim();
    if (!name || name.length > 80) throw Error('Tên màn cần từ 1 đến 80 ký tự.');
    sliceStage(map, row);
    const key = stageKey(row);
    if (found.has(key)) throw Error('Hai màn đang có cùng mốc đầu và cuối.');
    found.add(key);
    return { name, startMs: row.startMs, endMs: row.endMs };
  });
}

/**
 * Pre-roll before the clock reaches 0 (start of the stage audio): the first
 * tile must be seen entering from the top edge for a full fall plus a short
 * get-ready beat. Returns 0 when the intro is already long enough.
 */
export function leadInMs(map, readyMs = 500) {
  const first = map.notes[0]?.atMs ?? Infinity;
  return Math.max(0, Math.round(map.approachMs + readyMs - first));
}
