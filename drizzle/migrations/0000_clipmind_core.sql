
create table public.user_settings (
  user_id uuid primary key,
  max_upload_gb numeric not null default 5,
  default_clip_count int not null default 5,
  min_clip_seconds int not null default 20,
  max_clip_seconds int not null default 90,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.user_settings to authenticated;
grant all on public.user_settings to service_role;
alter table public.user_settings enable row level security;
create policy "own settings select" on public.user_settings for select to authenticated using (user_id = (select auth.uid()));
create policy "own settings insert" on public.user_settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own settings update" on public.user_settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint not null,
  duration_seconds numeric,
  storage_path text not null,
  upload_status text not null default 'uploading',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index videos_user_created_idx on public.videos (user_id, created_at desc);
grant select, insert, update, delete on public.videos to authenticated;
grant all on public.videos to service_role;
alter table public.videos enable row level security;
create policy "own videos select" on public.videos for select to authenticated using (user_id = (select auth.uid()));
create policy "own videos insert" on public.videos for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own videos update" on public.videos for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own videos delete" on public.videos for delete to authenticated using (user_id = (select auth.uid()));

create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  user_id uuid not null,
  requested_clips int not null,
  status text not null default 'queued',
  stage text not null default 'queued',
  progress numeric not null default 0,
  segment_count int not null default 0,
  segments_transcribed int not null default 0,
  segments_analyzed int not null default 0,
  clips_extracted int not null default 0,
  clips_selected int not null default 0,
  attempts int not null default 0,
  worker_id text,
  lease_expires_at timestamptz,
  error text,
  result_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index video_jobs_user_created_idx on public.video_jobs (user_id, created_at desc);
create index video_jobs_video_idx on public.video_jobs (video_id);
create index video_jobs_status_idx on public.video_jobs (status, created_at);
create unique index video_jobs_one_active on public.video_jobs (video_id) where status in ('queued','running');
grant select on public.video_jobs to authenticated;
grant all on public.video_jobs to service_role;
alter table public.video_jobs enable row level security;
create policy "own jobs select" on public.video_jobs for select to authenticated using (user_id = (select auth.uid()));

create table public.job_segments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs(id) on delete cascade,
  user_id uuid not null,
  idx int not null,
  start_sec numeric not null,
  end_sec numeric not null,
  transcribed boolean not null default false,
  analyzed boolean not null default false,
  unique (job_id, idx)
);
create index job_segments_user_idx on public.job_segments (user_id);
grant select on public.job_segments to authenticated;
grant all on public.job_segments to service_role;
alter table public.job_segments enable row level security;
create policy "own segments select" on public.job_segments for select to authenticated using (user_id = (select auth.uid()));

create table public.transcripts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs(id) on delete cascade,
  user_id uuid not null,
  segment_idx int not null,
  start_sec numeric not null,
  end_sec numeric not null,
  text text not null default '',
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (job_id, segment_idx)
);
create index transcripts_user_idx on public.transcripts (user_id);
grant select on public.transcripts to authenticated;
grant all on public.transcripts to service_role;
alter table public.transcripts enable row level security;
create policy "own transcripts select" on public.transcripts for select to authenticated using (user_id = (select auth.uid()));

create table public.detected_moments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs(id) on delete cascade,
  user_id uuid not null,
  segment_idx int not null,
  start_sec numeric not null,
  end_sec numeric not null,
  title text not null,
  reason text not null,
  category text,
  score numeric not null,
  selected boolean not null default false,
  rank int,
  created_at timestamptz not null default now()
);
create index detected_moments_job_idx on public.detected_moments (job_id, score desc);
create index detected_moments_user_idx on public.detected_moments (user_id);
grant select on public.detected_moments to authenticated;
grant all on public.detected_moments to service_role;
alter table public.detected_moments enable row level security;
create policy "own moments select" on public.detected_moments for select to authenticated using (user_id = (select auth.uid()));

create table public.generated_clips (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  moment_id uuid not null unique references public.detected_moments(id) on delete cascade,
  user_id uuid not null,
  rank int not null,
  title text not null,
  description text not null,
  start_sec numeric not null,
  end_sec numeric not null,
  duration_seconds numeric not null,
  storage_path text not null,
  size_bytes bigint,
  created_at timestamptz not null default now()
);
create index generated_clips_job_idx on public.generated_clips (job_id, rank);
create index generated_clips_user_idx on public.generated_clips (user_id, created_at desc);
create index generated_clips_video_idx on public.generated_clips (video_id);
grant select on public.generated_clips to authenticated;
grant all on public.generated_clips to service_role;
alter table public.generated_clips enable row level security;
create policy "own clips select" on public.generated_clips for select to authenticated using (user_id = (select auth.uid()));

-- Worker claims one job atomically; expired leases (crashed workers) are reclaimed and resume.
create or replace function public.claim_next_job(_worker text, _lease_seconds int)
returns setof public.video_jobs
language plpgsql security definer set search_path = public as $$
declare j public.video_jobs;
begin
  select * into j from public.video_jobs
   where status = 'queued' or (status = 'running' and lease_expires_at < now())
   order by created_at
   limit 1
   for update skip locked;
  if not found then return; end if;
  update public.video_jobs set status = 'running', worker_id = _worker,
    lease_expires_at = now() + make_interval(secs => _lease_seconds),
    attempts = attempts + 1, started_at = coalesce(started_at, now()), updated_at = now(), error = null
   where id = j.id returning * into j;
  return next j;
end $$;
revoke execute on function public.claim_next_job(text, int) from public, anon, authenticated;
grant execute on function public.claim_next_job(text, int) to service_role;

-- Storage: each user only reaches files in their own folder.
create policy "videos own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos own select" on storage.objects for select to authenticated
  using (bucket_id in ('videos','clips') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos own update" on storage.objects for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos own delete" on storage.objects for delete to authenticated
  using (bucket_id in ('videos','clips') and (storage.foldername(name))[1] = (select auth.uid())::text);
