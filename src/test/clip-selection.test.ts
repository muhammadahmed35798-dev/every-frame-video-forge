import { describe, expect, it } from "vitest";
import { effectiveMaxUploadBytes, planSegments, selectMoments, snapToLines, workerConcurrency } from "@/lib/clip-selection";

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

describe("snapToLines", () => {
  it("extends edges to whole lines", () => {
    const lines = [{ start: 10, end: 14, text: "x" }, { start: 30, end: 36, text: "y" }];
    expect(snapToLines(12, 33, lines, 0)).toEqual({ start: 10, end: 36 });
  });
});
