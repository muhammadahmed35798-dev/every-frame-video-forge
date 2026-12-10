export type VideoLink = { url: string; kind: "youtube" | "direct"; fileName: string };
export function normalizeVideoUrl(value: string): VideoLink;
export function assertSourceSize(size: number, maxBytes: number): void;