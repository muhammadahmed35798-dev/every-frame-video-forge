import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { UploadCloud, FileVideo, Link2, Loader2 } from "lucide-react";
import { createVideo, createLinkJob, markUploaded, startJob } from "@/lib/videos.functions";
import { normalizeVideoUrl } from "@/lib/video-links";
import { effectiveMaxUploadBytes, formatBytes, formatTime } from "@/lib/clip-selection";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { settingsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/upload")({
  head: () => ({ meta: [{ title: "Upload or video link — ClipMind AI" }, { name: "description", content: "Upload a long video or paste a public video link and choose how many clips you want." }, { property: "og:title", content: "Upload or video link — ClipMind AI" }, { property: "og:description", content: "Generate clips from a file, public YouTube video, or direct video link." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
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
  const [mode, setMode] = useState<"file" | "link">("file");
  const [url, setUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const create = useServerFn(createVideo);
  const mark = useServerFn(markUploaded);
  const start = useServerFn(startJob);
  const startLink = useServerFn(createLinkJob);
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
    mutationFn: () => {
      if (!uploaded) throw new Error("Upload a video first.");
      return start({ data: { videoId: uploaded.videoId, clipCount: count } });
    },
    onSuccess: (r) => navigate({ to: "/jobs/$jobId", params: { jobId: r.jobId } }),
    onError: (e) => toast.error(e.message),
  });
  const linkGen = useMutation({
    mutationFn: () => startLink({ data: { url: normalizeVideoUrl(url).url, clipCount: count } }),
    onSuccess: (r) => navigate({ to: "/jobs/$jobId", params: { jobId: r.jobId } }),
    onError: (e) => setLinkError(e.message),
  });

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="text-3xl font-semibold">Add a video</h1>
        <p className="mt-1 text-sm text-muted-foreground">Any length — up to 10 hours and beyond. Limit: {formatBytes(maxBytes)} per file.</p>
      </div>

      <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Video source">
        <Button type="button" role="tab" aria-selected={mode === "file"} aria-controls="file-source" id="file-tab" variant={mode === "file" ? "secondary" : "ghost"} disabled={uploading || linkGen.isPending || gen.isPending} onClick={() => setMode("file")}><UploadCloud />Upload file</Button>
        <Button type="button" role="tab" aria-selected={mode === "link"} aria-controls="link-source" id="link-tab" variant={mode === "link" ? "secondary" : "ghost"} disabled={uploading || linkGen.isPending || gen.isPending} onClick={() => setMode("link")}><Link2 />Video link</Button>
      </div>

      {mode === "link" && <div id="link-source" role="tabpanel" aria-labelledby="link-tab" className="grid gap-3">
        <label htmlFor="video-url" className="text-sm font-medium">Video link</label>
        <Input id="video-url" type="url" placeholder="https://www.youtube.com/watch?v=…" value={url} disabled={linkGen.isPending} aria-invalid={!!linkError} aria-describedby={linkError ? "link-error" : "link-sources"} onChange={(e) => { setUrl(e.target.value); setLinkError(null); }} />
        <p id="link-sources" className="text-xs text-muted-foreground">Public YouTube videos or direct video files (MP4, MOV, WebM…). Only use videos you own or have permission to clip.</p>
        {linkError && <p id="link-error" role="alert" className="break-words text-sm text-destructive">{linkError}</p>}
      </div>}

      {mode === "file" && <div id="file-source" role="tabpanel" aria-labelledby="file-tab" className="grid gap-6">
      <Button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void pick(f); }}
        disabled={uploading}
        variant="ghost"
        className={`h-auto w-full flex-col gap-3 whitespace-normal rounded-lg border-2 border-dashed px-5 py-10 text-center transition-colors ${drag ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/60"}`}
      >
        <UploadCloud className="size-10 text-accent" />
        <span className="font-medium">Drag and drop a video, or browse files</span>
        <span className="text-xs text-muted-foreground">MP4, MOV, MKV, WebM, AVI and other common formats</span>
      </Button>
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
      </div>}

      {(mode === "link" || uploaded) && (
        <div className="grid gap-4 border-t border-border pt-5">
          <h2 className="text-lg font-semibold">How many clips do you want?</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Number of clips">
            {PRESETS.map((n) => (
              <Button key={n} type="button" variant="outline" disabled={linkGen.isPending || gen.isPending} role="radio" aria-checked={!custom && count === n} onClick={() => { setCustom(false); setCount(n); }}
                className={`rounded-lg border px-4 py-2 text-sm ${!custom && count === n ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{n} Clips</Button>
            ))}
            <Button type="button" variant="outline" disabled={linkGen.isPending || gen.isPending} role="radio" aria-checked={custom} onClick={() => setCustom(true)}
              className={`rounded-lg border px-4 py-2 text-sm ${custom ? "border-primary bg-primary/15" : "border-border text-muted-foreground hover:text-foreground"}`}>Custom Number</Button>
          </div>
          {custom && <Input type="number" min={1} max={100} disabled={linkGen.isPending || gen.isPending} aria-label="Custom number of clips" value={count} onChange={(e) => setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} className="w-32" />}
          <Button size="lg" onClick={() => mode === "link" ? linkGen.mutate() : gen.mutate()} disabled={gen.isPending || linkGen.isPending || (mode === "link" && !url.trim())} className="bg-brand shadow-glow text-primary-foreground">{linkGen.isPending || gen.isPending ? <><Loader2 className="animate-spin" />Starting…</> : "Generate Clips"}</Button>
        </div>
      )}
    </div>
  );
}
