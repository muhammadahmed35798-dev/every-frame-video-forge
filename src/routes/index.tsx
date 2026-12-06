import { createFileRoute, Link } from "@tanstack/react-router";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ClipMind AI — Long videos in, viral clips out" },
      { name: "description", content: "Upload podcasts, streams and lectures up to 10 hours long. AI watches the whole thing and cuts the best short-form clips for you." },
      { property: "og:title", content: "ClipMind AI — Long videos in, viral clips out" },
      { property: "og:description", content: "Upload videos up to 10 hours. AI finds and cuts the best moments automatically." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const steps = [
  { n: "01", t: "Upload anything long", d: "Podcasts, livestreams, lectures, interviews. Resumable uploads, so a dropped connection never costs you progress." },
  { n: "02", t: "Pick how many clips", d: "3, 5, 10, 20 or your own number. No timeline, no trimming, no scrubbing." },
  { n: "03", t: "AI reads every minute", d: "Full timestamped transcript, then context-aware analysis of every section — beginning, middle and the very end." },
  { n: "04", t: "Download real clips", d: "Separate, playable video files that start and end on full sentences, with a title and the reason each was picked." },
];

function Landing() {
  return (
    <div className="min-h-screen overflow-hidden">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
          <Button asChild className="bg-brand text-primary-foreground"><Link to="/auth">Get started</Link></Button>
        </nav>
      </header>

      <section className="relative">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden="true" />
        <div className="relative mx-auto max-w-4xl px-6 pb-20 pt-20 text-center sm:pt-28">
          <p className="animate-fade-up mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-accent" /> Handles recordings up to 10 hours
          </p>
          <h1 className="animate-fade-up text-5xl font-bold leading-[1.05] sm:text-7xl">
            Hours of footage.<br /><span className="text-brand">The best moments, cut for you.</span>
          </h1>
          <p className="animate-fade-up mx-auto mt-6 max-w-2xl text-lg text-muted-foreground [animation-delay:120ms]">
            Upload a long video, choose how many clips you want, and click once. ClipMind listens to the whole recording, finds the moments worth posting, and hands you finished clips.
          </p>
          <div className="animate-fade-up mt-10 flex flex-wrap justify-center gap-3 [animation-delay:200ms]">
            <Button asChild size="lg" className="bg-brand shadow-glow text-primary-foreground"><Link to="/auth">Generate my first clips</Link></Button>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-24 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <div key={s.n} className="rounded-2xl border border-border bg-card/60 p-6">
            <div className="text-brand font-display text-sm font-semibold">{s.n}</div>
            <h3 className="mt-3 text-lg font-semibold">{s.t}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{s.d}</p>
          </div>
        ))}
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} ClipMind AI</footer>
    </div>
  );
}
