import { describe, expect, it } from "vitest";
import { normalizeVideoUrl, assertSourceSize } from "@/lib/video-links";
import { effectiveMaxUploadBytes, planSegments } from "@/lib/clip-selection";

describe("video links", () => {
  it("accepts and canonicalizes one public YouTube video", () => {
    expect(normalizeVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=20").url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(normalizeVideoUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ").kind).toBe("youtube");
    expect(() => normalizeVideoUrl("https://youtube.com/playlist?list=123")).toThrow();
  });
  it("accepts signed direct video links without stripping their access query", () => {
    expect(normalizeVideoUrl("https://cdn.videos.org/podcast.mp4?token=abc#t=30")).toEqual({ url: "https://cdn.videos.org/podcast.mp4?token=abc", kind: "direct", fileName: "podcast.mp4" });
  });
  it("refuses local addresses, credentials, non-HTTPS and custom ports", () => {
    for (const url of ["https://127.0.0.1/a.mp4", "https://[::1]/a.mp4", "https://localhost/a.mp4", "https://metadata.internal/a", "https://2130706433/a", "https://user:pass@cdn.videos.org/a", "http://cdn.videos.org/a", "https://cdn.videos.org:8443/a"]) {
      expect(() => normalizeVideoUrl(url)).toThrow();
    }
  });
  it("applies the configured file-size limit to link downloads, not duration", () => {
    const max = effectiveMaxUploadBytes(2);
    expect(() => assertSourceSize(2 * 1024 ** 3, max)).not.toThrow();
    expect(() => assertSourceSize(2 * 1024 ** 3 + 1, max)).toThrow();
    expect(planSegments(10 * 3600).at(-1)?.end).toBe(36000);
  });
});