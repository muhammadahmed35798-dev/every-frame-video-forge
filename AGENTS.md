<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Heavy video work (download, ffmpeg, long jobs) runs in the external `worker/` (Node + ffmpeg, Docker); the app never processes video in a request. Why: hosted functions have short time limits.
- Worker talks to the app only via `/api/public/worker/$action`, authenticated with the `WORKER_API_KEY` bearer. AI calls (transcription, moment analysis) stay in the app via the Lovable AI Gateway so no AI key lives on the worker.
- Videos are split into fixed sections with original timestamps (`planSegments`); per-section progress lives in `job_segments` so failed jobs resume. Ranking refuses to run until every section is analyzed, so nothing is skipped.
- The gateway's speech models return no timestamps, so transcript timing comes from silence-aligned windows (`planWindows`) that the worker transcribes one at a time; a transcript line must never span a whole section. Why: clip boundaries are derived from line timing.
- Uploads go straight from the browser to storage with resumable (tus) uploads; limits are file-size only (user setting, capped by storage capacity), never duration.
- Job progress shown in the UI comes only from job counters written by the backend (`computeProgress`), never timers.
- Selection logic lives in `src/lib/clip-selection.ts` with tests in `src/test/clip-selection.test.ts`.
- Video-link validation is shared from `worker/video-links.mjs`; downloads live in `worker/download-source.mjs` with public-only pinned DNS, bounded bytes, and a guarded proxy for yt-dlp. Why: link imports must not expose the worker's private network or process video inside app requests.
- Link jobs require the worker's `video_links` claim capability; legacy workers claim only file uploads. Why: deployed older workers cannot process link sources safely.
