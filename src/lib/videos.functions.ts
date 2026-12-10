import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { effectiveMaxUploadBytes } from "./clip-selection";
import { normalizeVideoUrl } from "./video-links";

const VIDEO_EXT = /\.(mp4|mov|mkv|webm|avi|m4v|mpg|mpeg|wmv|flv|ts|mts|3gp)$/i;

/** Link sources are downloaded on the external worker, never during an app request. */
export const createLinkJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ url: z.string().trim().min(1).max(4096), clipCount: z.number().int().min(1).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const source = normalizeVideoUrl(data.url);
    const id = crypto.randomUUID();
    const { error } = await context.supabase.from("videos").insert({
      id, user_id: context.userId, file_name: source.fileName, size_bytes: 0,
      source_url: source.url, storage_path: `${context.userId}/${id}/source.mp4`, upload_status: "linked",
    });
    if (error) throw new Error(error.message);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: job, error: jobError } = await supabaseAdmin.from("video_jobs")
      .insert({ video_id: id, user_id: context.userId, requested_clips: data.clipCount }).select("id").single();
    if (jobError || !job) {
      await context.supabase.from("videos").delete().eq("id", id);
      throw new Error(jobError?.message ?? "Could not queue this video link.");
    }
    return { jobId: job.id };
  });

export const getSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.from("user_settings").select("*").eq("user_id", context.userId).maybeSingle();
    return {
      maxUploadGb: Number(data?.max_upload_gb ?? 5),
      defaultClipCount: data?.default_clip_count ?? 5,
      minClipSeconds: data?.min_clip_seconds ?? 20,
      maxClipSeconds: data?.max_clip_seconds ?? 90,
    };
  });

export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        maxUploadGb: z.number().min(0.1).max(5),
        defaultClipCount: z.number().int().min(1).max(100),
        minClipSeconds: z.number().int().min(5).max(600),
        maxClipSeconds: z.number().int().min(10).max(900),
      })
      .refine((v) => v.maxClipSeconds > v.minClipSeconds, "Max clip length must be longer than min")
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("user_settings").upsert({
      user_id: context.userId,
      max_upload_gb: data.maxUploadGb,
      default_clip_count: data.defaultClipCount,
      min_clip_seconds: data.minClipSeconds,
      max_clip_seconds: data.maxClipSeconds,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Registers an upload. Validates type and size only; duration is never a reason to reject. */
export const createVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      fileName: z.string().min(1).max(300),
      sizeBytes: z.number().int().positive(),
      mimeType: z.string().max(100),
      durationSeconds: z.number().positive().nullable(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    if (!data.mimeType.startsWith("video/") && !VIDEO_EXT.test(data.fileName)) throw new Error("That file isn't a supported video format.");
    const { data: s } = await context.supabase.from("user_settings").select("max_upload_gb").eq("user_id", context.userId).maybeSingle();
    const max = effectiveMaxUploadBytes(s ? Number(s.max_upload_gb) : null);
    if (data.sizeBytes > max) throw new Error(`File is larger than your upload limit of ${(max / 1024 ** 3).toFixed(1)} GB.`);
    const id = crypto.randomUUID();
    const ext = (data.fileName.match(/\.[a-z0-9]+$/i)?.[0] ?? ".mp4").toLowerCase();
    const storagePath = `${context.userId}/${id}/source${ext}`;
    const { error } = await context.supabase.from("videos").insert({
      id,
      user_id: context.userId,
      file_name: data.fileName,
      size_bytes: data.sizeBytes,
      mime_type: data.mimeType || null,
      duration_seconds: data.durationSeconds,
      storage_path: storagePath,
    });
    if (error) throw new Error(error.message);
    return { id, storagePath };
  });

export const markUploaded = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ videoId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: v } = await context.supabase.from("videos").select("storage_path").eq("id", data.videoId).single();
    if (!v) throw new Error("Video not found");
    const folder = v.storage_path.split("/").slice(0, -1).join("/");
    const { data: files } = await context.supabase.storage.from("videos").list(folder);
    if (!files?.some((f) => v.storage_path.endsWith(f.name))) throw new Error("Upload hasn't finished in storage yet.");
    await context.supabase.from("videos").update({ upload_status: "uploaded", updated_at: new Date().toISOString() }).eq("id", data.videoId);
    return { ok: true };
  });

/** Queues a job. The unique active-job index blocks duplicate processing of the same video. */
export const startJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ videoId: z.string().uuid(), clipCount: z.number().int().min(1).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: v } = await context.supabase.from("videos").select("id,upload_status").eq("id", data.videoId).single();
    if (!v) throw new Error("Video not found");
    if (v.upload_status !== "uploaded") throw new Error("Video upload isn't complete yet.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: active } = await supabaseAdmin.from("video_jobs").select("id").eq("video_id", v.id).in("status", ["queued", "running"]).maybeSingle();
    if (active) return { jobId: active.id };
    const { data: job, error } = await supabaseAdmin
      .from("video_jobs")
      .insert({ video_id: v.id, user_id: context.userId, requested_clips: data.clipCount })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { jobId: job.id };
  });

export const retryJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: j } = await context.supabase.from("video_jobs").select("id,status").eq("id", data.jobId).single();
    if (!j) throw new Error("Job not found");
    if (j.status !== "failed" && j.status !== "cancelled") throw new Error("Only failed or cancelled jobs can be retried.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Keeps saved segment progress, so the retry resumes instead of starting over.
    const { error } = await supabaseAdmin.from("video_jobs").update({ status: "queued", error: null, attempts: 0, updated_at: new Date().toISOString() }).eq("id", j.id);
    if (error) throw new Error("This video already has a job in progress.");
    return { ok: true };
  });

export const cancelJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: j } = await context.supabase.from("video_jobs").select("id,status").eq("id", data.jobId).single();
    if (!j) throw new Error("Job not found");
    if (j.status !== "queued" && j.status !== "running") return { ok: true };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("video_jobs").update({ status: "cancelled", lease_expires_at: null, updated_at: new Date().toISOString() }).eq("id", j.id);
    return { ok: true };
  });

export const listDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: videos } = await context.supabase
      .from("videos")
      .select("id,file_name,size_bytes,duration_seconds,upload_status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    const { data: jobs } = await context.supabase
      .from("video_jobs")
      .select("id,video_id,status,stage,progress,requested_clips,clips_extracted,created_at")
      .order("created_at", { ascending: false })
      .limit(300);
    return { videos: videos ?? [], jobs: jobs ?? [] };
  });

export const getJob = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: job } = await context.supabase.from("video_jobs").select("*").eq("id", data.jobId).maybeSingle();
    if (!job) return null;
    const { data: video } = await context.supabase.from("videos").select("id,file_name,size_bytes,duration_seconds").eq("id", job.video_id).single();
    return { job, video };
  });

export const getClips = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: job } = await context.supabase.from("video_jobs").select("id,status,result_note,requested_clips,video_id").eq("id", data.jobId).maybeSingle();
    if (!job) return null;
    const { data: video } = await context.supabase.from("videos").select("file_name").eq("id", job.video_id).single();
    const { data: clips } = await context.supabase.from("generated_clips").select("*").eq("job_id", job.id).order("rank");
    const list = clips ?? [];
    const paths = list.map((c) => c.storage_path);
    const bucket = context.supabase.storage.from("clips");
    const signed = paths.length ? (await bucket.createSignedUrls(paths, 60 * 60 * 6)).data ?? [] : [];
    const dl = paths.length ? (await bucket.createSignedUrls(paths, 60 * 60 * 6, { download: true })).data ?? [] : [];
    return {
      job,
      videoName: video?.file_name ?? "",
      clips: list.map((c, i) => ({
        id: c.id,
        rank: c.rank,
        title: c.title,
        description: c.description,
        start: Number(c.start_sec),
        end: Number(c.end_sec),
        duration: Number(c.duration_seconds),
        sizeBytes: c.size_bytes,
        url: signed[i]?.signedUrl ?? null,
        downloadUrl: dl[i]?.signedUrl ?? null,
      })),
    };
  });

export const deleteVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ videoId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: v } = await context.supabase.from("videos").select("id,storage_path").eq("id", data.videoId).single();
    if (!v) throw new Error("Video not found");
    const { data: clips } = await context.supabase.from("generated_clips").select("storage_path").eq("video_id", v.id);
    if (clips?.length) await context.supabase.storage.from("clips").remove(clips.map((c) => c.storage_path));
    await context.supabase.storage.from("videos").remove([v.storage_path]);
    const { error } = await context.supabase.from("videos").delete().eq("id", v.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
