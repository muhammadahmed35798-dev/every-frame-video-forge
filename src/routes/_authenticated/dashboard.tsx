import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Film, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteVideo, listDashboard } from "@/lib/videos.functions";
import { formatBytes, formatTime, STAGES } from "@/lib/clip-selection";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

const dashboardQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => listDashboard(), refetchInterval: 5000 });

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — ClipMind AI" }, { name: "description", content: "Your videos and clip jobs." }, { property: "og:title", content: "Dashboard — ClipMind AI" }, { property: "og:description", content: "Your videos and clip jobs." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery),
  component: Dashboard,
});

const stageLabel = (s: string) => STAGES.find((x) => x.key === s)?.label ?? (s === "queued" ? "Waiting for processing server" : s);

function Dashboard() {
  const { data } = useSuspenseQuery(dashboardQuery);
  const qc = useQueryClient();
  const del = useServerFn(deleteVideo);
  const delM = useMutation({
    mutationFn: (videoId: string) => del({ data: { videoId } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["dashboard"] }); toast.success("Video deleted"); },
    onError: (e) => toast.error(e.message),
  });

  const totalClips = data.jobs.filter((j) => j.status === "completed").reduce((a, j) => a + j.clips_extracted, 0);

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">{data.videos.length} videos · {totalClips} clips generated</p>
        </div>
        <Button asChild className="bg-brand text-primary-foreground"><Link to="/upload"><Plus className="size-4" /> New video</Link></Button>
      </div>

      {data.videos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center">
          <Film className="mx-auto size-10 text-muted-foreground" />
          <p className="mt-4 font-medium">No videos yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Upload a long recording and get clips back automatically.</p>
          <Button asChild className="mt-6 bg-brand text-primary-foreground"><Link to="/upload">Upload a video</Link></Button>
        </div>
      ) : (
        <ul className="grid gap-3">
          {data.videos.map((v) => {
            const job = data.jobs.find((j) => j.video_id === v.id);
            return (
              <li key={v.id} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate font-medium">{v.file_name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatBytes(v.size_bytes)}{v.duration_seconds ? ` · ${formatTime(Number(v.duration_seconds))}` : ""} · {new Date(v.created_at).toLocaleDateString()}
                  </p>
                  {job && (job.status === "running" || job.status === "queued") && (
                    <div className="mt-3 max-w-md"><Progress value={Number(job.progress)} /><p className="mt-1 text-xs text-muted-foreground">{stageLabel(job.stage)} · {Math.round(Number(job.progress))}%</p></div>
                  )}
                  {job?.status === "failed" && <p className="mt-2 text-xs text-destructive">Processing failed</p>}
                  {v.upload_status !== "uploaded" && !job && <p className="mt-2 text-xs text-muted-foreground">Upload not finished — re-select the same file on the Upload page to resume.</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {job?.status === "completed" && <Button asChild size="sm" className="bg-brand text-primary-foreground"><Link to="/clips/$jobId" params={{ jobId: job.id }}>View {job.clips_extracted} clips</Link></Button>}
                  {job && job.status !== "completed" && <Button asChild size="sm" variant="secondary"><Link to="/jobs/$jobId" params={{ jobId: job.id }}>Progress</Link></Button>}
                  <Button size="sm" variant="ghost" aria-label={`Delete ${v.file_name}`} disabled={delM.isPending} onClick={() => { if (confirm("Delete this video and all its clips?")) delM.mutate(v.id); }}><Trash2 className="size-4" /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
