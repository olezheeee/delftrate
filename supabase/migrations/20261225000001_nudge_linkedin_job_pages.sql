-- Nudge: LinkedIn job pages read by the student's extension (apogee#141, delftrate#110).
-- Runs after 20261224000001. It replaces nudge_private.linkedin_unlimited_text_version (last
-- defined in 20261224000001), nudge_private.linkedin_risk_text_version and
-- nudge_private.linkedin_daily_limit (last defined in 20261210000001),
-- nudge.claim_linkedin_read (last defined in 20261221000003), and
-- nudge_private.linkedin_jobs_limit, nudge_private.count_linkedin_read and
-- nudge.linkedin_reads_today (last defined in 20261224000001).
--
-- A LinkedIn job found through a search has a title and no text, so it is never read by the AI,
-- has no score and can never be applied to automatically. The extension now opens the job's
-- page in the student's own browser and reads the text and how one applies. Every student's
-- pages add to one shared result per job, so a page is read once and not once per student.
--
-- Design notes:
--   * nudge.linkedin_page_reads is the queue, as nudge.linkedin_job_reads is for searches:
--     students add a row only through nudge.add_linkedin_job_page, the worker (service role)
--     checks it, writes nudge.linkedin_job_pages and jobs.description, and marks it processed.
--   * nudge.linkedin_job_pages is the shared result. Students read job_id, apply_kind and
--     read_at. apply_url is never readable by students: it came from another student's browser
--     and nobody checked it.
--   * A page is claimed with nudge.claim_linkedin_job_page before it is opened, in
--     nudge_private.linkedin_page_claims (one row per job). A claim holds the job for 15
--     minutes against other students and lasts one hour for the student who made it. The claim
--     is used up by adding the page, so one claim gives one queue row and no more.
--   * A page that cannot be read (no text, a LinkedIn check) would be tried again by everyone
--     for ever, so after 3 claims the job rests until 7 days after the last one, when the
--     count starts again.
--   * The claim row is locked by the insert (on conflict do update), so two claims of one job
--     at once are serialised: the second sees the first one's claim. A claim that is skipped or
--     over the daily limit changes nothing in the row (an empty row may be left behind).
--     nudge_private.linkedin_page_claims rows go with their job.
--   * Reading job pages is reading more than the earlier kinds, so the risk text gets version 4,
--     and a page is not claimed or added until the student accepted it. Job searches keep
--     needing version 3 only.
--   * The daily limit is 40 pages, and 1000 in unlimited mode, the same technical cap as the
--     searches. The queue holds 2000 rows per student.
--   * Known limit, said plainly: the queue can hold made-up text and a made-up apply address,
--     and a student who claims a job can do that for it. The worker checks what it stores and
--     the extension compares the posting's text again before it sends an application.

-- ---------------------------------------------------------------------------
-- Version 4 of the risk text names job pages.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.linkedin_risk_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 4 $$;

-- Version 2 of the warning before unlimited mode names job pages (1000 a day), so unlimited mode
-- is off until the student accepts it again.
create or replace function nudge_private.linkedin_unlimited_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 2 $$;

-- ---------------------------------------------------------------------------
-- The daily limits of 20261210000001, with one more kind:
--   job_page   one LinkedIn job page read by the extension
-- ---------------------------------------------------------------------------
create or replace function nudge_private.linkedin_daily_limit(p_kind text) returns integer
language sql immutable
set search_path = ''
as $$
  select case p_kind
    when 'profile' then 5
    when 'connections' then 3
    when 'messages' then 4
    when 'thread' then 40
    when 'easy_apply' then 15
    when 'jobs' then 10
    when 'job_page' then 40
  end;
$$;

-- Has this student switched on unlimited mode, with the warning that is shown now.
create function nudge_private.linkedin_is_unlimited(p_user uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from nudge.linkedin_search_settings s
    where s.user_id = p_user
      and s.unlimited_accepted_at is not null
      and s.unlimited_text_version = nudge_private.linkedin_unlimited_text_version()
  );
$$;
revoke all on function nudge_private.linkedin_is_unlimited(uuid) from public, anon, authenticated;

-- How many job searches this student may claim today, as before.
create or replace function nudge_private.linkedin_jobs_limit(p_user uuid) returns integer
language sql stable
set search_path = ''
as $$
  select case when nudge_private.linkedin_is_unlimited(p_user) then 1000
    else nudge_private.linkedin_daily_limit('jobs')
  end;
$$;

-- How many job pages this student may claim today.
create function nudge_private.linkedin_job_page_limit(p_user uuid) returns integer
language sql stable
set search_path = ''
as $$
  select case when nudge_private.linkedin_is_unlimited(p_user) then 1000
    else nudge_private.linkedin_daily_limit('job_page')
  end;
$$;
revoke all on function nudge_private.linkedin_job_page_limit(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- As in 20261224000001, with the student's own limit for 'job_page' too.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.count_linkedin_read(p_user uuid, p_kind text) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_limit integer := case p_kind
    when 'jobs' then nudge_private.linkedin_jobs_limit(p_user)
    when 'job_page' then nudge_private.linkedin_job_page_limit(p_user)
    else nudge_private.linkedin_daily_limit(p_kind) end;
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_used integer;
begin
  -- Counts of earlier days are of no use after a month.
  delete from nudge_private.linkedin_reads r where r.user_id = p_user and r.day < v_day - 30;

  insert into nudge_private.linkedin_reads as r (user_id, day, kind, reads)
  values (p_user, v_day, p_kind, 1)
  on conflict (user_id, day, kind) do update set reads = r.reads + 1 where r.reads < v_limit
  returning r.reads into v_used;
  return v_used;
end;
$$;

-- ---------------------------------------------------------------------------
-- As in 20261221000003, but not for 'job_page' either:
--   22023  'job_page' is claimed with nudge.claim_linkedin_job_page
-- ---------------------------------------------------------------------------
create or replace function nudge.claim_linkedin_read(p_kind text)
returns table (allowed boolean, used integer, daily_limit integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_daily_limit(p_kind);
  v_used integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_kind = 'jobs' then
    raise exception 'Job searches are claimed with nudge.claim_linkedin_job_search' using errcode = '22023';
  end if;
  if p_kind = 'job_page' then
    raise exception 'Job pages are claimed with nudge.claim_linkedin_job_page' using errcode = '22023';
  end if;
  if v_limit is null then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  -- Same code, its own message: the student is connected but accepted an older text.
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user
      and (p_kind <> 'easy_apply' or c.risk_text_version >= 2)
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  v_used := nudge_private.count_linkedin_read(v_user, p_kind);
  if v_used is null then
    return query select false, v_limit, v_limit;
  else
    return query select true, v_used, v_limit;
  end if;
end;
$$;

-- As in 20261224000001, with job pages.
create or replace function nudge.linkedin_reads_today()
returns table (kind text, used integer, daily_limit integer)
language sql stable security definer
set search_path = ''
as $$
  select k.kind, coalesce(r.reads, 0), case k.kind
      when 'jobs' then nudge_private.linkedin_jobs_limit((select nudge_private.caller_with_live_session()))
      when 'job_page' then nudge_private.linkedin_job_page_limit((select nudge_private.caller_with_live_session()))
      else nudge_private.linkedin_daily_limit(k.kind) end
  from unnest(array['profile', 'connections', 'messages', 'thread', 'jobs', 'job_page']) as k (kind)
  left join nudge_private.linkedin_reads r
    on r.user_id = (select nudge_private.caller_with_live_session())
   and r.day = (now() at time zone 'Europe/Amsterdam')::date
   and r.kind = k.kind
  where (select nudge_private.caller_with_live_session()) is not null;
$$;

-- ---------------------------------------------------------------------------
-- The shared result, one row per job. Written by the worker only.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_job_pages (
  job_id uuid primary key references nudge.jobs (id) on delete cascade,
  -- easy_apply: an Easy Apply button. external: applied to on the employer's own site. closed:
  -- no longer accepts applications. applied: the student who read it had applied before, which
  -- hides the button. unknown: neither button was found.
  apply_kind text not null check (apply_kind in ('easy_apply', 'external', 'closed', 'applied', 'unknown')),
  apply_url text check (apply_url is null or (char_length(apply_url) <= 2000 and apply_url ~* '^https://')),
  read_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on nudge.linkedin_job_pages
  for each row execute function nudge_private.set_updated_at();

alter table nudge.linkedin_job_pages enable row level security;
revoke all on nudge.linkedin_job_pages from public, anon, authenticated;
grant all on nudge.linkedin_job_pages to service_role;
-- Not apply_url: it came from another student's browser and is unchecked.
grant select (job_id, apply_kind, read_at) on nudge.linkedin_job_pages to authenticated;
create policy "Students read job pages" on nudge.linkedin_job_pages
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- The queue.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_page_reads (
  id uuid primary key default gen_random_uuid(),
  -- To the connection row, as nudge.linkedin_job_reads: switching LinkedIn off deletes the
  -- queued pages.
  user_id uuid not null default auth.uid() references nudge.linkedin_connections (user_id) on delete cascade,
  job_id uuid not null references nudge.jobs (id) on delete cascade,
  apply_kind text not null check (apply_kind in ('easy_apply', 'external', 'closed', 'applied', 'unknown')),
  apply_url text check (apply_url is null or (char_length(apply_url) <= 2000 and apply_url ~* '^https://')),
  description text check (char_length(description) <= 30000),
  read_at timestamptz not null default now(),
  processed_at timestamptz,
  result text check (char_length(result) <= 300)
);

-- The worker looks for what is not processed yet, and removes processed rows after 7 days.
create index linkedin_page_reads_unprocessed_idx on nudge.linkedin_page_reads (read_at)
  where processed_at is null;
create index linkedin_page_reads_user_id_idx on nudge.linkedin_page_reads (user_id);
create index linkedin_page_reads_processed_idx on nudge.linkedin_page_reads (processed_at)
  where processed_at is not null;
-- A claim looks for a page of the job that waits for the worker.
create index linkedin_page_reads_job_id_idx on nudge.linkedin_page_reads (job_id);
create trigger cap_rows_per_student before insert on nudge.linkedin_page_reads
  for each row execute function nudge_private.cap_rows_per_student('2000');

-- Access: closed first. Students read and delete their own rows; they add rows only through
-- nudge.add_linkedin_job_page.
alter table nudge.linkedin_page_reads enable row level security;
revoke all on nudge.linkedin_page_reads from public, anon, authenticated;
grant all on nudge.linkedin_page_reads to service_role;
-- Not the text, the apply address or the worker's result text.
grant select (id, job_id, read_at, processed_at) on nudge.linkedin_page_reads to authenticated;
grant delete on nudge.linkedin_page_reads to authenticated;

create policy "Students read their own rows" on nudge.linkedin_page_reads
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.linkedin_page_reads
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- What one student's browser changed for every student: a job closed, or a text removed because
-- it changed on LinkedIn. The worker writes and counts it, to limit how much one student can do
-- in a day. Students have no access, and it does not go when LinkedIn is switched off. The
-- worker removes rows after 7 days.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_page_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references nudge.jobs (id) on delete cascade,
  kind text not null check (kind in ('closed', 'changed')),
  created_at timestamptz not null default now()
);
create index linkedin_page_reports_user_id_idx on nudge.linkedin_page_reports (user_id, kind, created_at);
create index linkedin_page_reports_job_id_idx on nudge.linkedin_page_reports (job_id);
alter table nudge.linkedin_page_reports enable row level security;
revoke all on nudge.linkedin_page_reports from public, anon, authenticated;
grant all on nudge.linkedin_page_reports to service_role;

-- ---------------------------------------------------------------------------
-- The claims. Closed first; only the security definer functions and the service role use them.
-- ---------------------------------------------------------------------------
create table nudge_private.linkedin_page_claims (
  job_id uuid primary key references nudge.jobs (id) on delete cascade,
  -- Cleared when the page is added: the claim is used up.
  claimed_by uuid references auth.users (id) on delete set null,
  claimed_at timestamptz,
  tries smallint not null default 0
);
alter table nudge_private.linkedin_page_claims enable row level security;
revoke all on nudge_private.linkedin_page_claims from public, anon, authenticated;
grant all on nudge_private.linkedin_page_claims to service_role;

-- The open LinkedIn jobs without a text, newest first: what nudge.linkedin_pages_to_read walks,
-- so it stops at the batch's size instead of sorting every open job.
create index jobs_open_without_text_idx on nudge.jobs (source_id, posted_at desc nulls last, id)
  where status = 'open' and description is null;

-- ---------------------------------------------------------------------------
-- Claim a job page before the extension opens it. Errors:
--   28000  not signed in
--   22023  p_job_id is null
--   55000  LinkedIn is not connected, or the risk text of version 4 is not accepted
-- Returns skipped = true (and allowed = false, nothing counted) when the page need not or must
-- not be read now: the job does not exist, is not open, is not from LinkedIn, has no numeric
-- LinkedIn id or has a text already; a read of it waits for the worker; another student claimed
-- it less than 15 minutes ago; or it was claimed 3 times, the last one less than 7 days ago.
-- allowed = false with skipped = false when the daily limit is reached. linkedin_id is given
-- only with allowed = true.
-- ---------------------------------------------------------------------------
create function nudge.claim_linkedin_job_page(p_job_id uuid)
returns table (allowed boolean, skipped boolean, linkedin_id text, used integer, daily_limit integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_job_page_limit(v_user);
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_linkedin_id text;
  v_claimed_by uuid;
  v_claimed_at timestamptz;
  v_tries smallint;
  v_skip boolean := true;
  v_used integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_job_id is null then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user and c.risk_text_version >= 4
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  -- Only a LinkedIn job gets a claim row.
  select j.external_id into v_linkedin_id
  from nudge.jobs j
  join nudge.job_sources s on s.id = j.source_id
  where j.id = p_job_id and s.slug = 'linkedin' and j.status = 'open' and j.external_id ~ '^[0-9]{1,20}$';

  if found then
    -- The insert takes the lock (do update, which changes nothing), so two claims of one job
    -- are serialised. What follows is read after the lock, and so sees what the other did.
    insert into nudge_private.linkedin_page_claims as p (job_id)
    values (p_job_id)
    on conflict (job_id) do update set job_id = excluded.job_id
    returning p.claimed_by, p.claimed_at, p.tries into v_claimed_by, v_claimed_at, v_tries;

    v_skip :=
      exists (select 1 from nudge.jobs j where j.id = p_job_id and j.description is not null)
      or exists (select 1 from nudge.linkedin_page_reads r where r.job_id = p_job_id and r.processed_at is null)
      -- The student's own claim does not hold them back: a read that failed may be tried again.
      or coalesce(v_claimed_by <> v_user and v_claimed_at > now() - interval '15 minutes', false)
      or coalesce(v_tries >= 3 and v_claimed_at > now() - interval '7 days', false);
  end if;

  if v_skip then
    return query select false, true, null::text,
      coalesce((select r.reads from nudge_private.linkedin_reads r
                where r.user_id = v_user and r.day = v_day and r.kind = 'job_page'), 0),
      v_limit;
    return;
  end if;

  v_used := nudge_private.count_linkedin_read(v_user, 'job_page');
  if v_used is null then
    return query select false, false, null::text, v_limit, v_limit;
    return;
  end if;

  update nudge_private.linkedin_page_claims p
  set claimed_by = v_user,
      claimed_at = now(),
      tries = case when p.claimed_at > now() - interval '7 days' then p.tries + 1 else 1 end
  where p.job_id = p_job_id;
  return query select true, false, v_linkedin_id, v_used, v_limit;
end;
$$;
revoke execute on function nudge.claim_linkedin_job_page(uuid) from public, anon;
grant execute on function nudge.claim_linkedin_job_page(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Add what was read to the queue. Errors:
--   28000  not signed in
--   22023  invalid kind, apply address or text (a text is needed unless the job is closed)
--   55000  LinkedIn is not connected, or the risk text of version 4 is not accepted
--   53400  the student's queue is full (2000 rows)
--   54000  no unused claim of this job by this student from the last hour
-- ---------------------------------------------------------------------------
create function nudge.add_linkedin_job_page(p_job_id uuid, p_apply_kind text, p_apply_url text, p_description text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_version integer;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_job_id is null
    or p_apply_kind is null or p_apply_kind <> all (array['easy_apply', 'external', 'closed', 'applied', 'unknown'])
    or (p_description is null and p_apply_kind <> 'closed')
    or char_length(p_description) not between 200 and 30000
    or char_length(p_apply_url) > 2000
    or p_apply_url !~* '^https://'
  then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  -- The connection row is locked until the end, as in nudge.add_linkedin_job_read.
  select c.risk_text_version into v_version
  from nudge.linkedin_connections c where c.user_id = v_user for key share;
  if not found then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if v_version < 4 then
    raise exception 'The LinkedIn risk text of version 4 is not accepted' using errcode = '55000';
  end if;

  -- One call at a time per student, so the count of the queue holds until the insert.
  perform pg_advisory_xact_lock(hashtextextended('nudge.linkedin_page_reads:' || v_user::text, 0));
  -- A full queue (the worker has been down) is its own error: the cap trigger would raise
  -- 54000, which here means there is no claim.
  if (select count(*) from nudge.linkedin_page_reads r where r.user_id = v_user) >= 2000 then
    raise exception 'The queue of job pages is full' using errcode = '53400';
  end if;

  -- Using up the claim and checking it is one statement, so two calls cannot both use it.
  update nudge_private.linkedin_page_claims p
  set claimed_by = null
  where p.job_id = p_job_id and p.claimed_by = v_user and p.claimed_at > now() - interval '1 hour';
  if not found then
    raise exception 'No unused claim of this job page' using errcode = '54000';
  end if;

  insert into nudge.linkedin_page_reads (user_id, job_id, apply_kind, apply_url, description)
  values (v_user, p_job_id, p_apply_kind, p_apply_url, p_description)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function nudge.add_linkedin_job_page(uuid, text, text, text) from public, anon;
grant execute on function nudge.add_linkedin_job_page(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The jobs whose page this student could claim now, newest first: an array of
-- {id, title, country}. jsonb, because the API cuts a set of rows at 1000. At most 5000.
-- The same jobs are left out as nudge.claim_linkedin_job_page skips. Errors:
--   28000  not signed in
--   22023  p_limit is null or below 0
--   55000  LinkedIn is not connected, or the risk text of version 4 is not accepted
-- ---------------------------------------------------------------------------
create function nudge.linkedin_pages_to_read(p_limit integer) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_list jsonb;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_limit is null or p_limit < 0 then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user and c.risk_text_version >= 4
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  select coalesce(
      jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'country', t.country)
        order by t.posted_at desc nulls last, t.id),
      '[]'::jsonb)
  into v_list
  from (
    select j.id, j.title, j.country, j.posted_at
    from nudge.jobs j
    where j.source_id = (select s.id from nudge.job_sources s where s.slug = 'linkedin')
      and j.status = 'open' and j.description is null
      and j.external_id ~ '^[0-9]{1,20}$'
      and not exists (
        select 1 from nudge.linkedin_page_reads r where r.job_id = j.id and r.processed_at is null)
      and not exists (
        select 1 from nudge_private.linkedin_page_claims p
        where p.job_id = j.id
          and ((p.claimed_by <> v_user and p.claimed_at > now() - interval '15 minutes')
            or (p.tries >= 3 and p.claimed_at > now() - interval '7 days')))
    order by j.posted_at desc nulls last, j.id
    limit least(p_limit, 5000)
  ) t;
  return v_list;
end;
$$;
revoke execute on function nudge.linkedin_pages_to_read(integer) from public, anon;
grant execute on function nudge.linkedin_pages_to_read(integer) to authenticated;
