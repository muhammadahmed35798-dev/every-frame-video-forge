import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { getClips } from "@/lib/videos.functions";
import { formatTime } from "@/lib/clip-selection";
import { Button } from "@/components/ui/button";

const clipsQuery = (jobId: string) =>
  queryOptions({
    queryKey: ["clips", jobId],
    queryFn: async () => { const r = await getClips({ data: { jobId } }); if (!r) throw notFound(); return r; },
    staleTime: 1000 * 60 * 30,
  });

export const Route = createFileRoute("/_authenticated/clips/$jobId")({
  head: () => ({ meta: [{ title: "Your clips — ClipMind AI" }, { name: "description", content: "Generated clips ready to download." }, { property: "og:title", content: "Your clips — ClipMind AI" }, { property: "og:description", content: "Generated clips ready to download." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(clipsQuery(params.jobId)),
  component: ClipsPage,
  notFoundComponent: () => <p className="text-muted-foreground">Clips not found.</p>,
  errorComponent: () => <p className="text-destructive">Couldn't load clips.</p>,
});

function triggerDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function ClipsPage() {
  const { jobId } = Route.useParams();
  const { data } = useSuspenseQuery(clipsQuery(jobId));

  async function downloadAll() {
    for (const c of data.clips) {
      if (c.downloadUrl) triggerDownload(c.downloadUrl);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold">{data.clips.length} clips generated</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">From {data.videoName}</p>
        </div>
        {data.clips.length > 0 && <Button onClick={downloadAll} className="bg-brand text-primary-foreground"><Download className="size-4" /> Download all</Button>}
      </div>
      {data.job.result_note && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{data.job.result_note}</p>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {data.clips.map((c) => (
          <article key={c.id} className="overflow-hidden rounded-2xl border border-border bg-card">
            {c.url ? <video src={c.url} controls preload="none" className="aspect-video w-full bg-black" /> : <div className="aspect-video bg-muted" />}
            <div className="grid gap-2 p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded bg-primary/20 px-1.5 py-0.5 text-foreground">#{c.rank}</span>
                <span>{formatTime(c.duration)} long</span><span>·</span><span>at {formatTime(c.start)}–{formatTime(c.end)}</span>
              </div>
              <h2 className="font-semibold leading-snug">{c.title}</h2>
              <p className="text-sm text-muted-foreground">{c.description}</p>
              {c.downloadUrl && <Button asChild variant="secondary" size="sm" className="mt-2"><a href={c.downloadUrl}><Download className="size-4" /> Download</a></Button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
