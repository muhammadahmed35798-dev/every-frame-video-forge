// Pure, client-safe logic for segment planning and moment selection.

export const ABSOLUTE_MAX_UPLOAD_GB = 5;

export type Segment = { idx: number; start: number; end: number };

/** Splits a video of any length into analysis segments that keep original timestamps. No duration cap. */
export function planSegments(durationSec: number, segmentSec = 300): Segment[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  const out: Segment[] = [];
  let start = 0;
  let idx = 0;
  while (start < durationSec) {
    const end = Math.min(durationSec, start + segmentSec);
    out.push({ idx, start, end });
    start = end;
    idx += 1;
  }
  // Fold a tiny trailing remainder into the previous segment so nothing is skipped or wasted.
  const last = out[out.length - 1];
  const prev = out[out.length - 2];
  if (last && prev && last.end - last.start < 30) {
    prev.end = last.end;
    out.pop();
  }
  return out;
}

/** Worker parallelism grows with video length (1 for short, up to 8 for very long). */
export function workerConcurrency(durationSec: number): number {
  const hours = durationSec / 3600;
  return Math.max(1, Math.min(8, Math.ceil(hours * 1.5)));
}

/** Upload limit is the user's configured size, never above the storage capacity. Duration is never checked. */
export function effectiveMaxUploadBytes(configuredGb: number | null | undefined): number {
  const gb = configuredGb && configuredGb > 0 ? Math.min(configuredGb, ABSOLUTE_MAX_UPLOAD_GB) : ABSOLUTE_MAX_UPLOAD_GB;
  return Math.floor(gb * 1024 * 1024 * 1024);
}

export type TranscriptLine = { start: number; end: number; text: string };

/** Moves clip edges outward to whole transcript lines so words and sentences are never cut. */
export function snapToLines(
  start: number,
  end: number,
  lines: TranscriptLine[],
  padSec = 0.3,
): { start: number; end: number } {
  let s = start;
  let e = end;
  for (const l of lines) {
    if (l.start <= s && l.end > s) s = l.start;
    if (l.start < e && l.end >= e) e = l.end;
  }
  return { start: Math.max(0, s - padSec), end: e + padSec };
}

export type Silence = { start: number; end: number };

/**
 * Splits one section into transcription windows whose edges land on real speech pauses,
 * so every window's text carries an honest time span (the speech models return no timestamps).
 * `silences` must be in the same absolute seconds as the section bounds. Windows stay contiguous.
 */
export function planWindows(
  sectionStart: number,
  sectionEnd: number,
  silences: Silence[],
  target = 25,
  min = 8,
  max = 45,
): Segment[] {
  const out: Segment[] = [];
  const gaps = silences
    .filter((s) => s.end > s.start)
    .map((s) => ({ start: s.start, end: s.end }))
    .sort((a, b) => a.start - b.start);

  let cursor = sectionStart;
  let idx = 0;
  while (cursor < sectionEnd - 0.05) {
    const desired = cursor + target;
    const limit = Math.min(sectionEnd, cursor + max);
    const floor = cursor + min;
    let cut = limit;
    let best = Infinity;
    for (const g of gaps) {
      const at = (g.start + g.end) / 2;
      if (at <= floor || at > limit) continue;
      const d = Math.abs(at - desired);
      if (d < best) {
        best = d;
        cut = at;
      }
    }
    // A trailing sliver is merged into this window instead of becoming its own.
    if (sectionEnd - cut < min) cut = sectionEnd;
    out.push({ idx, start: cursor, end: cut });
    cursor = cut;
    idx += 1;
  }
  return out;
}

export type Candidate = { id: string; start: number; end: number; score: number };

/**
 * Picks up to `count` strongest moments: highest score first, never overlapping
 * another pick, never below `minScore`. Returns fewer when not enough quality moments exist.
 */
export function selectMoments<T extends Candidate>(candidates: T[], count: number, minScore = 55): T[] {
  const sorted = [...candidates].filter((c) => c.score >= minScore && c.end > c.start).sort((a, b) => b.score - a.score);
  const picked: T[] = [];
  for (const c of sorted) {
    if (picked.length >= count) break;
    const overlaps = picked.some((p) => c.start < p.end && c.end > p.start);
    if (!overlaps) picked.push(c);
  }
  return picked;
}

export const STAGES = [
  { key: "uploading", label: "Uploading video" },
  { key: "preparing", label: "Preparing video" },
  { key: "extracting_audio", label: "Extracting audio" },
  { key: "transcribing", label: "Transcribing video" },
  { key: "analyzing", label: "Analyzing conversations" },
  { key: "identifying", label: "Identifying best moments" },
  { key: "ranking", label: "Ranking selected moments" },
  { key: "extracting_clips", label: "Extracting clips" },
  { key: "completed", label: "Clips ready" },
] as const;

/** Progress comes only from recorded job counters, never from timers. */
export function computeProgress(j: {
  stage: string;
  segment_count: number;
  segments_transcribed: number;
  segments_analyzed: number;
  clips_extracted: number;
  clips_selected: number;
}): number {
  const seg = Math.max(1, j.segment_count);
  switch (j.stage) {
    case "queued":
      return 0;
    case "preparing":
      return 2;
    case "extracting_audio":
    case "transcribing":
      return 5 + 45 * (j.segments_transcribed / seg);
    case "analyzing":
    case "identifying":
      return 50 + 30 * (j.segments_analyzed / seg);
    case "ranking":
      return 82;
    case "extracting_clips":
      return 85 + 15 * (j.clips_extracted / Math.max(1, j.clips_selected));
    case "completed":
      return 100;
    default:
      return 0;
  }
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export function formatBytes(b: number): string {
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(b / 1024)} KB`;
}
