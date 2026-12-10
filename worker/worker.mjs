// ClipMind processing worker. Runs anywhere with Node 20+ and ffmpeg (see Dockerfile).
// Env: APP_URL (your app's URL), WORKER_API_KEY (same value as in the app's secrets),
//      WORK_DIR (optional, default /tmp/clipmind), WORKER_ID (optional).
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rm, stat, readFile, statfs } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import os from "node:os";
import { downloadSource } from "./download-source.mjs";

const APP_URL = (process.env.APP_URL ?? "").replace(/\/$/, "");
const KEY = process.env.WORKER_API_KEY ?? "";
const WORK_DIR = process.env.WORK_DIR ?? "/tmp/clipmind";
const WORKER_ID = process.env.WORKER_ID ?? `${os.hostname()}-${process.pid}`;
if (!APP_URL || !KEY) { console.error("Set APP_URL and WORKER_API_KEY"); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Cancelled extends Error {}

async function api(action, body, { form } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${APP_URL}/api/public/worker/${action}`, {
      method: "POST",
      headers: form ? { authorization: `Bearer ${KEY}` } : { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: form ?? JSON.stringify(body),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
    if (res.ok) return res.json();
    const text = await res.text();
    if (res.status === 409 && /cancelled/i.test(text)) throw new Cancelled(text);
    if ((res.status === 0 || res.status >= 500 || res.status === 429) && attempt < 4) { await sleep(2000 * 2 ** attempt); continue; }
    const err = new Error(`${action} failed (${res.status}): ${text.slice(0, 500)}`);
    err.retryable = res.status === 0 || res.status >= 500 || res.status === 429;
    throw err;
  }
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-1500)}`))));
  });
}

/** Same as run(), but resolves with stdout + stderr (needed by silencedetect, which logs to stderr). */
function runLogged(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => { err += d; if (err.length > 400000) err = err.slice(-200000); });
    p.on("close", (code) => (code === 0 ? resolve(out + "\n" + err) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-1500)}`))));
  });
}

/** Speech pauses in one audio file, in seconds relative to that file. */
async function silencesOf(audioPath) {
  const text = await runLogged("ffmpeg", ["-hide_banner", "-nostats", "-i", audioPath, "-af", "silencedetect=noise=-30dB:d=0.35", "-f", "null", "-"]);
  const out = [];
  let cur = null;
  for (const line of text.split("\n")) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (s) { cur = { start: Math.max(0, Number(s[1])), end: null }; continue; }
    const e = /silence_end:\s*(-?[\d.]+)/.exec(line);
    if (e && cur) {
      cur.end = Number(e[1]);
      if (cur.end > cur.start) out.push({ start: cur.start, end: cur.end });
      cur = null;
    }
  }
  return out;
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  });
  await Promise.all(workers);
}

/** More parallel sections for longer videos, bounded by CPU count. */
function concurrencyFor(durationSec) {
  const byLength = Math.max(1, Math.min(8, Math.ceil((durationSec / 3600) * 1.5)));
  return Math.max(1, Math.min(byLength, os.cpus().length * 2));
}

async function processJob({ job, video, settings }) {
  const dir = path.join(WORK_DIR, job.id);
  await mkdir(dir, { recursive: true });
  const hb = setInterval(async () => {
    try { const r = await api("heartbeat", { jobId: job.id }); if (r.cancelled) console.log("job cancelled remotely"); } catch {}
  }, 60_000);
  try {
    // 1. Download the source to disk (streamed, never held in memory).
    await api("stage", { jobId: job.id, stage: "preparing" });
    let src = path.join(dir, "source" + (path.extname(video.fileName) || ".mp4"));
    if (video.sourceUrl) {
      const fs = await statfs(WORK_DIR);
      const maxBytes = Number(settings.maxSourceBytes ?? 5 * 1024 ** 3);
      // Reserve space for clips as well; adapt the download cap to available disk.
      const available = Math.floor(fs.bavail * fs.bsize / 1.3);
      if (available <= 0) throw Object.assign(new Error("Not enough disk space on the worker for this video"), { retryable: false });
      const downloaded = await downloadSource(video.sourceUrl, dir, Math.min(maxBytes, available));
      src = downloaded.path;
      await api("source-ready", { jobId: job.id, sizeBytes: downloaded.size });
    } else {
    const have = await stat(src).then((s) => s.size).catch(() => 0);
    if (have !== Number(video.sizeBytes)) {
      const fs = await statfs(WORK_DIR);
      if (fs.bavail * fs.bsize < Number(video.sizeBytes) * 1.3) throw Object.assign(new Error("Not enough disk space on the worker for this video"), { retryable: false });
      console.log(`downloading ${video.fileName} (${(video.sizeBytes / 1e9).toFixed(2)} GB)`);
      const res = await fetch(video.downloadUrl);
      if (!res.ok || !res.body) throw new Error(`download failed ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(src));
    }
    }

    // 2. Measure real duration and plan sections (no duration limit).
    const probe = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", src]));
    const duration = Number(probe.format?.duration);
    if (!duration) throw Object.assign(new Error("Could not read video duration — file may be corrupt"), { retryable: false });
    const { segments } = await api("plan", { jobId: job.id, durationSeconds: duration });
    const conc = concurrencyFor(duration);
    console.log(`${segments.length} sections, concurrency ${conc}`);

    // 3. Transcribe every section not already done, in windows that end on real speech
    //    pauses: the speech models return no timestamps, so a window's own span is its timing.
    await api("stage", { jobId: job.id, stage: "extracting_audio" });
    await mapLimit(segments.filter((s) => !s.transcribed), conc, async (s) => {
      const out = path.join(dir, `a${s.idx}.mp3`);
      await run("ffmpeg", ["-y", "-v", "error", "-ss", String(s.start_sec), "-to", String(s.end_sec), "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", out]);
      const { windows } = await api("windows", { jobId: job.id, idx: s.idx, silences: await silencesOf(out) });
      for (const [w, win] of windows.entries()) {
        const part = path.join(dir, `a${s.idx}-${w}.mp3`);
        await run("ffmpeg", ["-y", "-v", "error", "-ss", String(win.start - s.start_sec), "-t", String(win.end - win.start), "-i", out, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", part]);
        const form = new FormData();
        form.set("jobId", job.id);
        form.set("idx", String(s.idx));
        form.set("win", String(w));
        form.set("startSec", String(win.start));
        form.set("endSec", String(win.end));
        form.set("final", String(w === windows.length - 1));
        form.set("audio", new Blob([await readFile(part)], { type: "audio/mpeg" }), `a${s.idx}-${w}.mp3`);
        await api("transcribe", null, { form });
        await rm(part, { force: true });
      }
      await rm(out, { force: true });
    });

    // 4. Analyze every section with surrounding context.
    await api("stage", { jobId: job.id, stage: "analyzing" });
    await mapLimit(segments.filter((s) => !s.analyzed), conc, (s) => api("analyze", { jobId: job.id, idx: s.idx }));

    // 5. Rank across the whole video.
    await api("stage", { jobId: job.id, stage: "ranking" });
    const { moments } = await api("rank", { jobId: job.id });

    // 6. Cut clips (frame-accurate re-encode at high quality, audio kept in sync).
    await mapLimit(moments.filter((m) => !m.alreadyDone), Math.min(conc, 4), async (m) => {
      const out = path.join(dir, `clip-${m.rank}.mp4`);
      await run("ffmpeg", ["-y", "-v", "error", "-ss", String(m.start), "-i", src, "-t", String(m.end - m.start),
        "-map", "0:v:0?", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-avoid_negative_ts", "make_zero", out]);
      const size = (await stat(out)).size;
      const { path: p, signedUrl } = await api("clip-upload-url", { jobId: job.id, momentId: m.id });
      const put = await fetch(signedUrl, { method: "PUT", headers: { "content-type": "video/mp4", "x-upsert": "true" }, body: await readFile(out) });
      if (!put.ok) throw new Error(`clip upload failed ${put.status}: ${await put.text()}`);
      await api("clip-complete", { jobId: job.id, momentId: m.id, path: p, sizeBytes: size });
      await rm(out, { force: true });
    });

    await api("complete", { jobId: job.id });
    console.log(`job ${job.id} complete: ${moments.length} clips`);
    await rm(dir, { recursive: true, force: true }); // clean temp files
  } catch (e) {
    if (e instanceof Cancelled) { console.log("cancelled"); await rm(dir, { recursive: true, force: true }); return; }
    console.error(`job ${job.id} failed:`, e);
    // Keep the downloaded source on retryable errors so the retry skips re-downloading.
    if (e.retryable === false) await rm(dir, { recursive: true, force: true });
    await api("fail", { jobId: job.id, error: String(e.message ?? e).slice(0, 1900), retryable: e.retryable !== false }).catch(() => {});
  } finally {
    clearInterval(hb);
  }
}

async function main() {
  await mkdir(WORK_DIR, { recursive: true });
  console.log(`ClipMind worker ${WORKER_ID} polling ${APP_URL}`);
  for (;;) {
    try {
      const claimed = await api("claim", { workerId: WORKER_ID, capabilities: ["video_links"] });
      if (claimed.job) { await processJob(claimed); continue; }
    } catch (e) { console.error("poll error:", e.message); }
    await sleep(10_000);
  }
}
main();
