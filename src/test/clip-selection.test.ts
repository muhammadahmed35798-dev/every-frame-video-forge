import { describe, expect, it } from "vitest";
import { effectiveMaxUploadBytes, planSegments, planWindows, selectMoments, snapToLines, workerConcurrency } from "@/lib/clip-selection";

describe("planSegments", () => {
  it("covers a 10-hour video completely with no gaps", () => {
    const d = 10 * 3600;
    const segs = planSegments(d);
    expect(segs[0]?.start).toBe(0);
    expect(segs.at(-1)?.end).toBe(d);
    for (let i = 1; i < segs.length; i++) expect(segs[i]?.start).toBe(segs[i - 1]?.end);
    expect(segs.length).toBe(120);
  });
  it("accepts videos longer than 10 hours too", () => {
    expect(planSegments(14 * 3600 + 7).at(-1)?.end).toBe(14 * 3600 + 7);
  });
});

describe("upload limit", () => {
  it("is size-based and capped at storage capacity", () => {
    expect(effectiveMaxUploadBytes(2)).toBe(2 * 1024 ** 3);
    expect(effectiveMaxUploadBytes(50)).toBe(5 * 1024 ** 3);
  });
});

describe("workerConcurrency", () => {
  it("scales with video length", () => {
    expect(workerConcurrency(1800)).toBe(1);
    expect(workerConcurrency(10 * 3600)).toBe(8);
    expect(workerConcurrency(2 * 3600)).toBeGreaterThan(workerConcurrency(3600));
  });
});

describe("selectMoments", () => {
  const c = (id: string, start: number, end: number, score: number) => ({ id, start, end, score });
  it("returns the requested count of non-overlapping best moments", () => {
    const out = selectMoments([c("a", 0, 30, 90), c("b", 10, 40, 95), c("d", 100, 130, 70), c("e", 200, 230, 80)], 3);
    expect(out.map((m) => m.id)).toEqual(["b", "e", "d"]);
  });
  it("returns fewer instead of padding with weak moments", () => {
    expect(selectMoments([c("a", 0, 30, 90), c("b", 50, 80, 20)], 5).map((m) => m.id)).toEqual(["a"]);
  });
});

describe("planWindows", () => {
  const silences = [
    { start: 24, end: 26 },
    { start: 50, end: 52 },
    { start: 78, end: 80 },
    { start: 100, end: 101 },
  ];
  it("cuts at speech pauses and never skips audio", () => {
    const w = planWindows(0, 120, silences);
    expect(w.map((x) => [x.start, x.end])).toEqual([[0, 25], [25, 51], [51, 79], [79, 100.5], [100.5, 120]]);
    expect(w[0]?.start).toBe(0);
    expect(w.at(-1)?.end).toBe(120);
    for (let i = 1; i < w.length; i++) expect(w[i]?.start).toBe(w[i - 1]?.end);
  });
  it("keeps every window between 8 and 45 seconds", () => {
    for (const x of planWindows(0, 120, silences)) {
      expect(x.end - x.start).toBeGreaterThanOrEqual(8);
      expect(x.end - x.start).toBeLessThanOrEqual(45);
    }
    const none = planWindows(0, 120, []);
    expect(none.map((x) => x.end - x.start)).toEqual([45, 45, 30]);
  });
  it("returns one window for a section shorter than the minimum", () => {
    expect(planWindows(0, 5, [])).toEqual([{ idx: 0, start: 0, end: 5 }]);
  });
});

describe("snapToLines", () => {
  it("extends edges to whole lines", () => {
    const lines = [{ start: 10, end: 14, text: "x" }, { start: 30, end: 36, text: "y" }];
    expect(snapToLines(12, 33, lines, 0)).toEqual({ start: 10, end: 36 });
  });
});
