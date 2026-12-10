# Roadmap
- [ ] Add public video links alongside file uploads, with safe worker downloads and size limits
- [ ] Verify a signed-in link submission through processing and a downloadable clip
- [x] Deploy `worker/` to a host (Railway) with APP_URL and WORKER_API_KEY — worker claimed and completed a job (2 clips)
- [x] End-to-end test with a real video (9.4 min test video → 4 clips, previews play, download verified)
- [x] Live site re-published so it holds the current WORKER_API_KEY (it was rejecting the worker with 401)
