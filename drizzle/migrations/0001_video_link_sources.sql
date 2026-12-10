ALTER TABLE public.videos ADD COLUMN source_url text;
COMMENT ON COLUMN public.videos.source_url IS 'Optional public video source URL; null for browser uploads. Downloaded by the external worker.';