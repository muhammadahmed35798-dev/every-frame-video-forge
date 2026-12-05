import { timingSafeEqual } from "node:crypto";

export function verifyWorker(request: Request): boolean {
  const expected = process.env["WORKER_API_KEY"];
  const got = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!expected || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
