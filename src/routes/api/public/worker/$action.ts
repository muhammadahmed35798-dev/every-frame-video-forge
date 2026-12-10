import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { verifyWorker } from "@/lib/worker.server";
import { computeProgress, effectiveMaxUploadBytes, planSegments, planWindows, selectMoments, snapToLines, type TranscriptLine } from "@/lib/clip-selection";
import { assertSourceSize } from "@/lib/video-links";

const LEASE_SECONDS = 600;

// Endpoints the external processing worker calls. Every call is authenticated with WORKER_API_KEY.
export const Route = createFileRoute("/api/public/worker/$action")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!verifyWorker(request)) return new Response("Unauthorized", { status: 401 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin;

        const loadJob = async (jobId: string) => {
          const { data, error } = await db.from("video_jobs").select("*").eq("id", jobId).single();
          if (error) throw new Error(error.message);
          return data;
        };
        const updateJob = async (jobId: string, patch: Record<string, unknown>) => {
          const job = await loadJob(jobId);
          const merged = { ...job, ...patch } as typeof job;
          const progress = computeProgress(merged);
          const { error } = await db
            .from("video_jobs")
            .update({ ...patch, progress, updated_at: new Date().toISOString(), lease_expires_at: new Date(Date.now() + LEASE_SECONDS * 1000).toISOString() })
            .eq("id", jobId);
          if (error) throw new Error(error.message);
        };
        const assertRunning = async (jobId: string) => {
          const j = await loadJob(jobId);
          if (j.status !== "running") throw new HttpError(409, `Job is ${j.status}`);
          return j;
        };

        try {
          switch (params.action) {
            case "claim": {
              const { workerId, capabilities } = z.object({ workerId: z.string().min(1).max(100), capabilities: z.array(z.string().max(50)).max(10).default([]) }).parse(await request.json());
              const { data, error } = capabilities.includes("video_links")
                ? await db.rpc("claim_next_job_v2", { _worker: workerId, _lease_seconds: LEASE_SECONDS, _supports_links: true })
                : await db.rpc("claim_next_job", { _worker: workerId, _lease_seconds: LEASE_SECONDS });
              if (error) throw new Error(error.message);
              const job = data?.[0];
              if (!job) return Response.json({ job: null });
              const { data: video } = await db.from("videos").select("*").eq("id", job.video_id).single();
              if (!video) throw new Error("Video missing");
              let downloadUrl: string | null = null;
              if (!video.source_url) {
                const { data: signed, error: sErr } = await db.storage.from("videos").createSignedUrl(video.storage_path, 60 * 60 * 24);
                if (sErr || !signed) throw new Error(sErr?.message ?? "Video download unavailable");
                downloadUrl = signed.signedUrl;
              }
              const { data: segments } = await db.from("job_segments").select("idx,start_sec,end_sec,transcribed,analyzed").eq("job_id", job.id).order("idx");
              const { data: settings } = await db.from("user_settings").select("*").eq("user_id", job.user_id).maybeSingle();
              return Response.json({
                job,
                video: { id: video.id, fileName: video.file_name, sizeBytes: video.size_bytes, durationSeconds: video.duration_seconds, downloadUrl, sourceUrl: video.source_url },
                segments: segments ?? [],
                settings: { minClip: settings?.min_clip_seconds ?? 20, maxClip: settings?.max_clip_seconds ?? 90, maxSourceBytes: effectiveMaxUploadBytes(settings ? Number(settings.max_upload_gb) : null) },
              });
            }
            case "source-ready": {
              const b = z.object({ jobId: z.string().uuid(), sizeBytes: z.number().int().positive() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { data: video } = await db.from("videos").select("source_url").eq("id", job.video_id).single();
              if (!video?.source_url) throw new HttpError(400, "Not a link source");
              const { data: settings } = await db.from("user_settings").select("max_upload_gb").eq("user_id", job.user_id).maybeSingle();
              try { assertSourceSize(b.sizeBytes, effectiveMaxUploadBytes(settings ? Number(settings.max_upload_gb) : null)); }
              catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "Invalid source size"); }
              const { error } = await db.from("videos").update({ size_bytes: b.sizeBytes, updated_at: new Date().toISOString() }).eq("id", job.video_id);
              if (error) throw new Error(error.message);
              return Response.json({ ok: true });
            }
            case "stage": {
              const b = z.object({ jobId: z.string().uuid(), stage: z.enum(["preparing", "extracting_audio", "transcribing", "analyzing", "identifying", "ranking", "extracting_clips"]) }).parse(await request.json());
              await assertRunning(b.jobId);
              await updateJob(b.jobId, { stage: b.stage });
              return Response.json({ ok: true });
            }
            case "plan": {
              const b = z.object({ jobId: z.string().uuid(), durationSeconds: z.number().positive() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { count } = await db.from("job_segments").select("id", { count: "exact", head: true }).eq("job_id", b.jobId);
              if (!count) {
                const segs = planSegments(b.durationSeconds);
                const rows = segs.map((s) => ({ job_id: b.jobId, user_id: job.user_id, idx: s.idx, start_sec: s.start, end_sec: s.end }));
                for (let i = 0; i < rows.length; i += 500) {
                  const { error } = await db.from("job_segments").upsert(rows.slice(i, i + 500), { onConflict: "job_id,idx", ignoreDuplicates: true });
                  if (error) throw new Error(error.message);
                }
                await db.from("videos").update({ duration_seconds: b.durationSeconds }).eq("id", job.video_id);
                await updateJob(b.jobId, { segment_count: segs.length, stage: "extracting_audio" });
              }
              const { data: segments } = await db.from("job_segments").select("idx,start_sec,end_sec,transcribed,analyzed").eq("job_id", b.jobId).order("idx");
              return Response.json({ segments: segments ?? [] });
            }
            case "windows": {
              const b = z
                .object({
                  jobId: z.string().uuid(),
                  idx: z.coerce.number().int().min(0),
                  silences: z.array(z.object({ start: z.number().min(0), end: z.number().min(0) })).max(20000).default([]),
                })
                .parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { data: seg } = await db.from("job_segments").select("*").eq("job_id", b.jobId).eq("idx", b.idx).single();
              if (!seg) throw new HttpError(404, "segment missing");
              const base = Number(seg.start_sec);
              const windows = planWindows(
                base,
                Number(seg.end_sec),
                b.silences.map((s) => ({ start: base + s.start, end: base + s.end })),
              );
              return Response.json({ windows });
            }
            case "transcribe": {
              const form = await request.formData();
              const meta = z
                .object({
                  jobId: z.string().uuid(),
                  idx: z.coerce.number().int().min(0),
                  win: z.coerce.number().int().min(0).default(0),
                  startSec: z.coerce.number().min(0),
                  endSec: z.coerce.number().min(0),
                  final: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
                })
                .parse({
                  jobId: form.get("jobId"),
                  idx: form.get("idx"),
                  win: form.get("win") ?? 0,
                  startSec: form.get("startSec"),
                  endSec: form.get("endSec"),
                  final: form.get("final") ?? "false",
                });
              const file = form.get("audio");
              if (!(file instanceof Blob)) throw new HttpError(400, "audio missing");
              const job = await assertRunning(meta.jobId);
              const { data: seg } = await db.from("job_segments").select("*").eq("job_id", meta.jobId).eq("idx", meta.idx).single();
              if (!seg) throw new HttpError(404, "segment missing");
              const segStart = Number(seg.start_sec);
              const segEnd = Number(seg.end_sec);
              if (meta.startSec >= meta.endSec || meta.startSec < segStart - 1 || meta.endSec > segEnd + 1) {
                throw new HttpError(400, "window outside segment");
              }
              if (!seg.transcribed) {
                const { transcribeChunk } = await import("@/lib/ai.server");
                const lines = await transcribeChunk(file, meta.startSec, meta.endSec);
                // The first window of a section starts the transcript over, so a resumed
                // section never keeps lines from the attempt that failed.
                const { data: tr } = await db
                  .from("transcripts")
                  .select("lines")
                  .eq("job_id", meta.jobId)
                  .eq("segment_idx", meta.idx)
                  .maybeSingle();
                const merged = [...(meta.win === 0 ? [] : ((tr?.lines ?? []) as TranscriptLine[])), ...lines].sort(
                  (a, b) => a.start - b.start,
                );
                const { error } = await db.from("transcripts").upsert(
                  {
                    job_id: meta.jobId,
                    user_id: job.user_id,
                    segment_idx: meta.idx,
                    start_sec: seg.start_sec,
                    end_sec: seg.end_sec,
                    text: merged.map((l) => l.text).join(" "),
                    lines: merged,
                  },
                  { onConflict: "job_id,segment_idx" },
                );
                if (error) throw new Error(error.message);
                if (meta.final) {
                  await db.from("job_segments").update({ transcribed: true }).eq("id", seg.id);
                  const { count } = await db.from("job_segments").select("id", { count: "exact", head: true }).eq("job_id", meta.jobId).eq("transcribed", true);
                  await updateJob(meta.jobId, { stage: "transcribing", segments_transcribed: count ?? 0 });
                }
              }
              return Response.json({ ok: true });
            }
            case "analyze": {
              const b = z.object({ jobId: z.string().uuid(), idx: z.number().int().min(0) }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { data: seg } = await db.from("job_segments").select("*").eq("job_id", b.jobId).eq("idx", b.idx).single();
              if (!seg) throw new HttpError(404, "segment missing");
              if (!seg.analyzed) {
                const { data: tr } = await db.from("transcripts").select("segment_idx,lines").eq("job_id", b.jobId).in("segment_idx", [b.idx - 1, b.idx, b.idx + 1]);
                const get = (i: number) => ((tr ?? []).find((t) => t.segment_idx === i)?.lines ?? []) as TranscriptLine[];
                const prev = get(b.idx - 1);
                const next = get(b.idx + 1);
                const { data: settings } = await db.from("user_settings").select("*").eq("user_id", job.user_id).maybeSingle();
                const { findMoments } = await import("@/lib/ai.server");
                const minClip = settings?.min_clip_seconds ?? 20;
                const maxClip = settings?.max_clip_seconds ?? 90;
                const allLines = [...prev, ...get(b.idx), ...next];
                const moments = await findMoments({
                  segStart: Number(seg.start_sec),
                  segEnd: Number(seg.end_sec),
                  before: prev.filter((l) => l.start >= Number(seg.start_sec) - 90),
                  lines: get(b.idx),
                  after: next.filter((l) => l.end <= Number(seg.end_sec) + 120),
                  minClip,
                  maxClip,
                });
                await db.from("detected_moments").delete().eq("job_id", b.jobId).eq("segment_idx", b.idx);
                if (moments.length) {
                  const rows = moments.map((m) => {
                    const snapped = snapToLines(m.start, m.end, allLines);
                    return { job_id: b.jobId, user_id: job.user_id, segment_idx: b.idx, start_sec: snapped.start, end_sec: snapped.end, title: m.title, reason: m.reason, category: m.category, score: Math.max(0, Math.min(100, m.score)) };
                  });
                  const { error } = await db.from("detected_moments").insert(rows);
                  if (error) throw new Error(error.message);
                }
                await db.from("job_segments").update({ analyzed: true }).eq("id", seg.id);
                const { count } = await db.from("job_segments").select("id", { count: "exact", head: true }).eq("job_id", b.jobId).eq("analyzed", true);
                await updateJob(b.jobId, { stage: (count ?? 0) * 2 >= job.segment_count ? "identifying" : "analyzing", segments_analyzed: count ?? 0 });
              }
              return Response.json({ ok: true });
            }
            case "rank": {
              const b = z.object({ jobId: z.string().uuid() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { count: pending } = await db.from("job_segments").select("id", { count: "exact", head: true }).eq("job_id", b.jobId).eq("analyzed", false);
              if (pending) throw new HttpError(409, `${pending} segments not analyzed yet`);
              const { data: all } = await db.from("detected_moments").select("*").eq("job_id", b.jobId);
              const cands = (all ?? []).map((m) => ({ ...m, start: Number(m.start_sec), end: Number(m.end_sec), score: Number(m.score) }));
              const picked = selectMoments(cands, job.requested_clips);
              await db.from("detected_moments").update({ selected: false, rank: null }).eq("job_id", b.jobId);
              for (const [i, m] of picked.entries()) {
                await db.from("detected_moments").update({ selected: true, rank: i + 1 }).eq("id", m.id);
              }
              const note = picked.length < job.requested_clips
                ? `Only ${picked.length} strong standalone moment${picked.length === 1 ? "" : "s"} found out of ${job.requested_clips} requested. We didn't pad the results with weak or duplicate clips.`
                : null;
              await updateJob(b.jobId, { stage: "extracting_clips", clips_selected: picked.length, result_note: note });
              const { data: done } = await db.from("generated_clips").select("moment_id").eq("job_id", b.jobId);
              const doneIds = new Set((done ?? []).map((d) => d.moment_id));
              return Response.json({
                moments: picked.map((m, i) => ({ id: m.id, rank: i + 1, start: m.start, end: m.end, title: m.title, alreadyDone: doneIds.has(m.id) })),
              });
            }
            case "clip-upload-url": {
              const b = z.object({ jobId: z.string().uuid(), momentId: z.string().uuid() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const path = `${job.user_id}/${job.id}/${b.momentId}.mp4`;
              const { data, error } = await db.storage.from("clips").createSignedUploadUrl(path, { upsert: true });
              if (error) throw new Error(error.message);
              return Response.json({ path, signedUrl: data.signedUrl });
            }
            case "clip-complete": {
              const b = z.object({ jobId: z.string().uuid(), momentId: z.string().uuid(), path: z.string(), sizeBytes: z.number().int().nonnegative() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { data: m } = await db.from("detected_moments").select("*").eq("id", b.momentId).eq("job_id", b.jobId).single();
              if (!m || !m.selected || m.rank == null) throw new HttpError(404, "moment not selected");
              const { error } = await db.from("generated_clips").upsert(
                { job_id: b.jobId, video_id: job.video_id, moment_id: m.id, user_id: job.user_id, rank: m.rank, title: m.title, description: m.reason, start_sec: m.start_sec, end_sec: m.end_sec, duration_seconds: Number(m.end_sec) - Number(m.start_sec), storage_path: b.path, size_bytes: b.sizeBytes },
                { onConflict: "moment_id" },
              );
              if (error) throw new Error(error.message);
              const { count } = await db.from("generated_clips").select("id", { count: "exact", head: true }).eq("job_id", b.jobId);
              await updateJob(b.jobId, { clips_extracted: count ?? 0 });
              return Response.json({ ok: true });
            }
            case "complete": {
              const b = z.object({ jobId: z.string().uuid() }).parse(await request.json());
              const job = await assertRunning(b.jobId);
              const { count } = await db.from("generated_clips").select("id", { count: "exact", head: true }).eq("job_id", b.jobId);
              if ((count ?? 0) < job.clips_selected) throw new HttpError(409, "Not all clips are uploaded yet");
              await updateJob(b.jobId, { status: "completed", stage: "completed", completed_at: new Date().toISOString(), lease_expires_at: null });
              return Response.json({ ok: true });
            }
            case "heartbeat": {
              const b = z.object({ jobId: z.string().uuid() }).parse(await request.json());
              const j = await loadJob(b.jobId);
              if (j.status !== "running") return Response.json({ cancelled: true });
              await db.from("video_jobs").update({ lease_expires_at: new Date(Date.now() + LEASE_SECONDS * 1000).toISOString() }).eq("id", b.jobId);
              return Response.json({ cancelled: false });
            }
            case "fail": {
              const b = z.object({ jobId: z.string().uuid(), error: z.string().max(2000), retryable: z.boolean() }).parse(await request.json());
              const j = await loadJob(b.jobId);
              if (j.status !== "running") return Response.json({ ok: true });
              // Retryable failures go back to the queue (keeping saved progress) up to 3 attempts.
              const requeue = b.retryable && j.attempts < 3;
              await db.from("video_jobs").update({ status: requeue ? "queued" : "failed", error: b.error, lease_expires_at: null, updated_at: new Date().toISOString() }).eq("id", b.jobId);
              return Response.json({ ok: true, requeued: requeue });
            }
            default:
              return new Response("Not found", { status: 404 });
          }
        } catch (e) {
          if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
          if (e instanceof z.ZodError) return Response.json({ error: "Invalid input" }, { status: 400 });
          console.error("worker endpoint error", params.action, e);
          return Response.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
        }
      },
    },
  },
});

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
