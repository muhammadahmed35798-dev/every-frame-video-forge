import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { UploadCloud, FileVideo } from "lucide-react";
import { createVideo, markUploaded, startJob } from "@/lib/videos.functions";
import { effectiveMaxUploadBytes, formatBytes, formatTime } from "@/lib/clip-selection";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { settingsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/upload")({
  head: () => ({ meta: [{ title: "Upload — ClipMind AI" }, { name: "description", content: "Upload a long video and choose how many clips you want." }, { property: "og:title", content: "Upload — ClipMind AI" }, { property: "og:description", content: "Upload a long video and choose how many clips you want." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  component: UploadPage,
});

const PRESETS = [3, 5, 10, 15, 20];

/** Reads duration from file metadata only; the browser never loads the full video into memory. */
function probeDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (d: number | null) => { URL.revokeObjectURL(url); resolve(d); };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null); // e.g. MKV in some browsers; the processing server measures it instead
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

type Uploaded = { videoId: string };

function UploadPage() {
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [drag, setDrag] = useState(false);
  const [count, setCount] = useState<number>(settings.defaultClipCount);
  const [custom, setCustom] = useState(!PRESETS.includes(settings.defaultClipCount));
  const create = useServerFn(createVideo);
  const mark = useServerFn(markUploaded);
  const start = useServerFn(startJob);
  const maxBytes = effectiveMaxUploadBytes(settings.maxUploadGb);

  async function pick(f: File) {
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|mkv|webm|avi|m4v|mpg|mpeg|wmv|flv|ts|mts|3gp)$/i.test(f.name)) {
      toast.error("Please choose a video file (MP4, MOV, MKV, WebM…)."); return;
    }
    if (f.size > maxBytes) { toast.error(`This file is ${formatBytes(f.size)}, over your ${formatBytes(maxBytes)} upload limit.`); return; }
    setFile(f); setUploaded(null); setProgress(0);
    setDuration(await probeDuration(f));
  }

  async function upload() {
    if (!file) return;
    setUploading(true);
    try {
      const { id, storagePath } = await create({ data: { fileName: file.name, sizeBytes: file.size, mimeType: file.type, durationSeconds: duration } });
      const { data: s } = await supabase.auth.getSession();
      const token = s.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const { Upload } = await import("tus-js-client");
      await new Promise<void>((resolve, reject) => {
        const up = new Upload(file, {
          endpoint: `${import.meta.env['VITE_SUPABASE_URL']}/storage/v1/upload/resumable`,
          retryDelays: [0, 2000, 5000, 10000, 20000, 30000, 60000],
          headers: { authorization: `Bearer ${token}`, "x-upsert": "true" },
          uploadDataDuringCreation: true,
          removeFingerprintOnSuccess: true,
          // Fingerprint keyed on the file so re-selecting it after a dropped connection resumes.
          metadata: { bucketName: "videos", objectName: storagePath, contentType: file.type || "video/mp4", cacheControl: "3600" },
          chunkSize: 6 * 1024 * 1024, // required chunk size for resumable storage uploads
          onError: (e) => reject(e),
          onProgress: (sent, total) => setProgress((sent / total) * 100),
          onSuccess: () => resolve(),
        });
        up.findPreviousUploads().then((prev) => {
          const p = prev[0];
          if (p) up.resumeFromPreviousUpload(p);
          up.start();
        });
      });
      await mark({ data: { videoId: id } });
      setUploaded({ videoId: id });
      toast.success("Upload complete");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed. Choose the same file again to resume.");
    } finally {
      setUploading(false);
    }
  }

  const gen = useMutation({
    mutationFn: () => start({ data: { videoId: uploaded!.videoId, clipCount: count } }),
    onSuccess: (r) => navigate({ to: "/jobs/$jobId", params: { jobId: r.jobId } }),
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="text-3xl font-semibold">Upload a video</h1>
        <p className="mt-1 text-sm text-muted-foreground">Any length — up to 10 hours and beyond. Limit: {formatBytes(maxBytes)} per file.</p>
      </div>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void pick(f); }}
        disabled={uploading}
        className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-12 text-center transition-colors ${drag ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/60"}`}
      >
        <UploadCloud className="size-10 text-accent" />
        <span className="font-medium">Drag and drop a video, or browse files</span>
        <span className="text-xs text-muted-foreground">MP4, MOV, MKV, WebM, AVI and other common formats</span>
      </button>
      <input ref={inputRef} type="file" accept="video/*,.mkv,.mov,.mp4,.webm,.avi,.m4v,.ts,.mts" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />

      {file && (
        <div className="grid gap-4 rounded-2xl border border-border bg-card p-5">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
            <FileVideo className="size-8 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="truncate font-medium">{file.name}</p>
              <p className="text-xs text-muted-foreground">{formatBytes(file.size)} · {duration ? formatTime(duration) : "duration measured during processing"}</p>
            </div>
          </div>
          {(uploading || progress > 0) && <div><Progress value={progress} /><p className="mt-1 text-xs text-muted-foreground">{uploaded ? "Uploaded" : `Uploading… ${progress.toFixed(1)}%`}</p></div>}
          {!uploaded && <Button onClick={upload} disabled={uploading} className="bg-brand text-primary-foreground">{uploading ? "Uploading…" : "Upload video"}</Button>}
        </div>
      )}

      {uploaded && (
        <div className="grid gap-4 rounded-2xl border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">How many clips do you want?</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Number of clips">
            {PRESETS.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={!custom && count === n} onClick={() => { setCustom(false); setCount(n); }}
                className={`rounded-lg border px-4 py-2 text-sm ${!custom && count === n ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{n} Clips</button>
            ))}
            <button type="button" role="radio" aria-checked={custom} onClick={() => setCustom(true)}
              className={`rounded-lg border px-4 py-2 text-sm ${custom ? "border-primary bg-primary/15" : "border-border text-muted-foreground hover:text-foreground"}`}>Custom Number</button>
          </div>
          {custom && <Input type="number" min={1} max={100} aria-label="Custom number of clips" value={count} onChange={(e) => setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} className="w-32" />}
          <Button size="lg" onClick={() => gen.mutate()} disabled={gen.isPending} className="bg-brand shadow-glow text-primary-foreground">Generate Clips</Button>
        </div>
      )}
    </div>
  );
}
