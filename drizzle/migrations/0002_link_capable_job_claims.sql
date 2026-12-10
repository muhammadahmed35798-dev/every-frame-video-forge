CREATE OR REPLACE FUNCTION public.claim_next_job(_worker text, _lease_seconds int)
RETURNS SETOF public.video_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.video_jobs;
BEGIN
 SELECT vj.* INTO j FROM public.video_jobs vj JOIN public.videos v ON v.id = vj.video_id
 WHERE v.source_url IS NULL AND (vj.status = 'queued' OR (vj.status = 'running' AND vj.lease_expires_at < now()))
 ORDER BY vj.created_at LIMIT 1 FOR UPDATE OF vj SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE public.video_jobs SET status = 'running', worker_id = _worker,
 lease_expires_at = now() + make_interval(secs => _lease_seconds), attempts = attempts + 1,
 started_at = coalesce(started_at, now()), updated_at = now(), error = null
 WHERE id = j.id RETURNING * INTO j;
 RETURN NEXT j;
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_next_job(text,int) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_job(text,int) TO service_role;

CREATE FUNCTION public.claim_next_job_v2(_worker text, _lease_seconds int, _supports_links boolean)
RETURNS SETOF public.video_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.video_jobs;
BEGIN
 SELECT vj.* INTO j FROM public.video_jobs vj JOIN public.videos v ON v.id = vj.video_id
 WHERE (_supports_links OR v.source_url IS NULL) AND (vj.status = 'queued' OR (vj.status = 'running' AND vj.lease_expires_at < now()))
 ORDER BY vj.created_at LIMIT 1 FOR UPDATE OF vj SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE public.video_jobs SET status = 'running', worker_id = _worker,
 lease_expires_at = now() + make_interval(secs => _lease_seconds), attempts = attempts + 1,
 started_at = coalesce(started_at, now()), updated_at = now(), error = null
 WHERE id = j.id RETURNING * INTO j;
 RETURN NEXT j;
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_next_job_v2(text,int,boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_job_v2(text,int,boolean) TO service_role;