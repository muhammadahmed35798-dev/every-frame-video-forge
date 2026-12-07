# ClipMind processing worker

Does the heavy work: downloads the uploaded video, measures it, cuts audio per 5-minute section, sends each for transcription and AI analysis through the app, ranks moments across the whole video, and cuts the final clips with FFmpeg.

## Deploy (any Docker host: Railway, Fly.io, Render, a VPS)
1. Build from this folder with the included `Dockerfile`.
2. Set environment variables:
   - `APP_URL` – your app's address, e.g. `https://your-app.lovable.app`
   - `WORKER_API_KEY` – the same value saved as `WORKER_API_KEY` in the app's secrets
3. Give it disk space of at least 1.3× your largest video (a 10-hour video can be 10–50 GB).
4. Run more copies to process more videos at once; each copy takes one job at a time.

Crashed jobs are picked up again after 10 minutes and resume from the last finished section.
