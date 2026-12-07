import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Circle } from "lucide-react";
import { toast } from "sonner";
import { cancelJob, getJob, retryJob } from "@/lib/videos.functions";
import { formatTime, STAGES } from "@/lib/clip-selection";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

const jobQuery = (jobId: string) =>
  queryOptions({
    queryKey: ["job", jobId],
    queryFn: async () => { const r = await getJob({ data: { jobId } }); if (!r) throw notFound(); return r; },
    refetchInterval: (q) => { const s = q.state.data?.job.status; return s === "queued" || s === "running" ? 3000 : false; },
  });

export const Route = createFileRoute("/_authenticated/jobs/$jobId")({
  head: () => ({ meta: [{ title: "Processing — ClipMind AI" }, { name: "description", content: "Live processing status." }, { property: "og:title", content: "Processing — ClipMind AI" }, { property: "og:description", content: "Live processing status." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(jobQuery(params.jobId)),
  component: JobPage,
  notFoundComponent: () => <p className="text-muted-foreground">Job not found.</p>,
  errorComponent: () => <p className="text-destructive">Couldn't load this job.</p>,
});

function JobPage() {
  const { jobId } = Route.useParams();
  const { data } = useSuspenseQuery(jobQuery(jobId));
  const { job, video } = data;
  const qc = useQueryClient();
  const retry = useServerFn(retryJob);
  const cancel = useServerFn(cancelJob);
  const retryM = useMutation({ mutationFn: () => retry({ data: { jobId } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["job", jobId] }), onError: (e) => toast.error(e.message) });
  const cancelM = useMutation({ mutationFn: () => cancel({ data: { jobId } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["job", jobId] }), onError: (e) => toast.error(e.message) });

  const currentIdx = job.status === "completed" ? STAGES.length - 1 : Math.max(1, STAGES.findIndex((s) => s.key === job.stage));
  const detail = (key: string) => {
    if (key === "transcribing" && job.segment_count) return `${job.segments_transcribed} / ${job.segment_count} sections`;
    if ((key === "analyzing" || key === "identifying") && job.segment_count) return `${job.segments_analyzed} / ${job.segment_count} sections`;
    if (key === "extracting_clips" && job.clips_selected) return `${job.clips_extracted} / ${job.clips_selected} clips`;
    return null;
  };

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="truncate text-3xl font-semibold">{video?.file_name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{job.requested_clips} clips requested{video?.duration_seconds ? ` · ${formatTime(Number(video.duration_seconds))} long` : ""}</p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center justify-between text-sm"><span>{job.status === "queued" ? "Waiting for the processing server to pick this up" : job.status}</span><span className="font-display text-lg">{Math.round(Number(job.progress))}%</span></div>
        <Progress value={Number(job.progress)} className="mt-3" />
        <ol className="mt-6 grid gap-3">
          {STAGES.map((s, i) => {
            const done = i < currentIdx || job.status === "completed";
            const active = i === currentIdx && job.status === "running";
            return (
              <li key={s.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                {done ? <Check className="size-4 text-success" /> : active ? <Loader2 className="size-4 animate-spin text-accent" /> : <Circle className="size-4 text-muted-foreground/40" />}
                <span className={done || active ? "text-foreground" : "text-muted-foreground"}>{s.label}</span>
                <span className="text-xs text-muted-foreground">{active || done ? detail(s.key) : null}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {job.status === "failed" && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-medium">Processing stopped</p>
          <p className="mt-1 text-muted-foreground">{job.error ?? "Unknown error"}</p>
          <Button className="mt-3" size="sm" onClick={() => retryM.mutate()} disabled={retryM.isPending}>Retry from where it stopped</Button>
        </div>
      )}
      {job.status === "cancelled" && <Button onClick={() => retryM.mutate()} disabled={retryM.isPending}>Resume processing</Button>}
      {(job.status === "running" || job.status === "queued") && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>You can close this page — processing continues in the background.</span>
          <Button size="sm" variant="ghost" onClick={() => cancelM.mutate()} disabled={cancelM.isPending}>Cancel</Button>
        </div>
      )}
      {job.status === "completed" && <Button asChild size="lg" className="bg-brand text-primary-foreground"><Link to="/clips/$jobId" params={{ jobId }}>View clips</Link></Button>}
    </div>
  );
}
