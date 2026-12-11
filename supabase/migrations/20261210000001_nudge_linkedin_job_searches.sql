-- Nudge: LinkedIn job searches read by the student's extension (build plan step 3.10, apogee#64).
-- Runs after 20261209000003. It replaces nudge_private.linkedin_daily_limit,
-- nudge_private.linkedin_risk_text_version and nudge.claim_linkedin_read (last defined in
-- 20261209000001) and nudge.linkedin_reads_today (defined in 20261208000003).
--
-- The extension opens a LinkedIn job search in the student's own browser, reads the cards on
-- the page and hands them in. They go into a queue (nudge.linkedin_job_reads). The worker takes
-- the unprocessed rows, turns the cards into job listings and marks the row processed.
--
-- Design notes:
--   * Students cannot insert into the queue directly (no insert policy, no insert grant).
--     They add a row only through nudge.add_linkedin_job_read, which needs an unused 'jobs'
--     claim today: every row must be matched by a claim made with nudge.claim_linkedin_read,
--     so the daily limit of the kind 'jobs' also limits the queue.
--   * The worker re-checks every card before it stores a listing; it never trusts the queue.
--   * Known limit, said plainly: a student can still put made-up cards in a row, and the worker
--     stores them as LinkedIn listings. The checks here only bound the size and the number of
--     rows per day, not whether the cards are real.
--   * Job searches are reading more than the earlier kinds, and the risk text of version 2 did
--     not name them. So the text gets version 3, and a 'jobs' claim is refused until the student
--     accepted that version. Raised here before LINKEDIN_RISK_VERSION on the site.
--   * The limit is per calendar day in Amsterdam, like the other kinds.
--   * The worker uses the service role: it selects unprocessed rows, sets processed_at and
--     result, and deletes rows processed more than 7 days ago.

-- ---------------------------------------------------------------------------
-- The daily limits of 20261209000001, with one more kind:
--   jobs   one LinkedIn job search read by the extension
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
  end;
$$;
revoke all on function nudge_private.linkedin_daily_limit(text) from public, anon, authenticated;

-- Version 3 of the risk text names job searches.
create or replace function nudge_private.linkedin_risk_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 3 $$;
revoke execute on function nudge_private.linkedin_risk_text_version() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claim, as in 20261209000001, with one more refusal:
--   55000  also for 'jobs' when the student accepted a text older than version 3
-- ---------------------------------------------------------------------------
create or replace function nudge.claim_linkedin_read(p_kind text)
returns table (allowed boolean, used integer, daily_limit integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_daily_limit(p_kind);
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_used integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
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
      and (p_kind <> 'jobs' or c.risk_text_version >= 3)
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  -- Counts of earlier days are of no use after a month.
  delete from nudge_private.linkedin_reads r where r.user_id = v_user and r.day < v_day - 30;

  insert into nudge_private.linkedin_reads as r (user_id, day, kind, reads)
  values (v_user, v_day, p_kind, 1)
  on conflict (user_id, day, kind) do update set reads = r.reads + 1 where r.reads < v_limit
  returning r.reads into v_used;

  if v_used is null then
    return query select false, v_limit, v_limit;
  else
    return query select true, v_used, v_limit;
  end if;
end;
$$;
revoke execute on function nudge.claim_linkedin_read(text) from public, anon;
grant execute on function nudge.claim_linkedin_read(text) to authenticated;

-- Today's counts for Settings, now with job searches. Same shape as before.
create or replace function nudge.linkedin_reads_today()
returns table (kind text, used integer, daily_limit integer)
language sql stable security definer
set search_path = ''
as $$
  select k.kind, coalesce(r.reads, 0), nudge_private.linkedin_daily_limit(k.kind)
  from unnest(array['profile', 'connections', 'messages', 'thread', 'jobs']) as k (kind)
  left join nudge_private.linkedin_reads r
    on r.user_id = (select nudge_private.caller_with_live_session())
   and r.day = (now() at time zone 'Europe/Amsterdam')::date
   and r.kind = k.kind
  where (select nudge_private.caller_with_live_session()) is not null;
$$;
revoke execute on function nudge.linkedin_reads_today() from public, anon;
grant execute on function nudge.linkedin_reads_today() to authenticated;

-- ---------------------------------------------------------------------------
-- The queue.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_job_reads (
  id uuid primary key default gen_random_uuid(),
  -- To the connection row, not to auth.users, as nudge.linkedin_threads: switching LinkedIn off
  -- deletes the queued searches, and an insert locks that row, so it cannot slip past a
  -- switch-off that runs at the same time.
  user_id uuid not null default auth.uid() references nudge.linkedin_connections (user_id) on delete cascade,
  keywords text not null check (char_length(keywords) <= 100),
  country text not null check (country ~ '^[A-Z]{2}$'),
  cards jsonb not null check (
    jsonb_typeof(cards) = 'array'
    and jsonb_array_length(cards) <= 60
    and pg_column_size(cards) <= 300000
  ),
  read_at timestamptz not null default now(),
  processed_at timestamptz,
  result text check (char_length(result) <= 300)
);

-- The worker looks for what is not processed yet.
create index linkedin_job_reads_unprocessed_idx on nudge.linkedin_job_reads (read_at)
  where processed_at is null;
create index linkedin_job_reads_user_id_idx on nudge.linkedin_job_reads (user_id);
-- The worker removes processed rows after 7 days.
create index linkedin_job_reads_processed_idx on nudge.linkedin_job_reads (processed_at)
  where processed_at is not null;
-- At most 200 rows per student (10 searches a day, kept 7 days after processing), so the queue
-- cannot grow without bound while the worker is down.
create trigger cap_rows_per_student before insert on nudge.linkedin_job_reads
  for each row execute function nudge_private.cap_rows_per_student('200');

-- Access: closed first. Students read and delete their own rows; they add rows only through
-- nudge.add_linkedin_job_read.
alter table nudge.linkedin_job_reads enable row level security;
revoke all on nudge.linkedin_job_reads from public, anon, authenticated;
grant all on nudge.linkedin_job_reads to service_role;
-- Not the cards or the worker's result text (which may hold internal error messages).
grant select (id, keywords, country, read_at, processed_at) on nudge.linkedin_job_reads to authenticated;
grant delete on nudge.linkedin_job_reads to authenticated;

create policy "Students read their own rows" on nudge.linkedin_job_reads
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.linkedin_job_reads
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Add a read to the queue. Errors:
--   28000  not signed in
--   22023  invalid keywords, country or cards
--   55000  LinkedIn is not connected, or the risk text of version 3 is not accepted
--   54000  every 'jobs' claim of today was already used for a row (deleted rows included)
--   53400  the student's queue is full (200 rows)
-- ---------------------------------------------------------------------------
-- The first 15 minutes after midnight in Amsterdam, when yesterday's unused claims still count.
-- Its own function so the tests can move the clock.
create or replace function nudge_private.linkedin_just_after_midnight() returns boolean
language sql stable
set search_path = ''
as $$ select (now() at time zone 'Europe/Amsterdam')::time < time '00:15' $$;
revoke all on function nudge_private.linkedin_just_after_midnight() from public, anon, authenticated;

-- 'jobs' claims of one day that no row has used yet.
create or replace function nudge_private.linkedin_unused_job_claims(p_user uuid, p_day date) returns integer
language sql stable
set search_path = ''
as $$
  select coalesce(sum(r.reads) filter (where r.kind = 'jobs'), 0)::integer
       - coalesce(sum(r.reads) filter (where r.kind = 'jobs_added'), 0)::integer
  from nudge_private.linkedin_reads r
  where r.user_id = p_user and r.day = p_day and r.kind in ('jobs', 'jobs_added');
$$;
revoke all on function nudge_private.linkedin_unused_job_claims(uuid, date) from public, anon, authenticated;

create or replace function nudge.add_linkedin_job_read(p_keywords text, p_country text, p_cards jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_version integer;
  v_use_day date;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  -- Empty keywords are a search for every internship; control and direction characters are not
  -- keywords.
  if p_keywords is null or char_length(p_keywords) > 100
    or p_keywords ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]'
    or p_country is null
    or p_country <> all (array['NL', 'BE', 'DE', 'AT', 'CH', 'FR', 'ES', 'IT', 'PL', 'GB'])
    or p_cards is null or jsonb_typeof(p_cards) <> 'array'
    or jsonb_array_length(p_cards) > 60
    or pg_column_size(p_cards) > 300000
  then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  -- The connection row is locked until the end, so a switch-off cannot remove it between this
  -- check and the insert below.
  select c.risk_text_version into v_version
  from nudge.linkedin_connections c where c.user_id = v_user for key share;
  if not found then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if v_version < 3 then
    raise exception 'The LinkedIn risk text of version 3 is not accepted' using errcode = '55000';
  end if;

  -- One call at a time per student, so two parallel calls cannot both use one claim.
  perform pg_advisory_xact_lock(hashtextextended('nudge.linkedin_job_reads:' || v_user::text, 0));

  -- Every row uses one 'jobs' claim, counted per day: added rows are counted in
  -- nudge_private.linkedin_reads (kind 'jobs_added', on the day of the claim they used), not
  -- from the queue, because a student may delete their own queue rows and that must not free a
  -- claim again. In the first 15 minutes after midnight in Amsterdam an unused claim of
  -- yesterday is used first, so a search claimed just before midnight can still be added.
  if nudge_private.linkedin_just_after_midnight()
    and nudge_private.linkedin_unused_job_claims(v_user, v_day - 1) > 0 then
    v_use_day := v_day - 1;
  elsif nudge_private.linkedin_unused_job_claims(v_user, v_day) > 0 then
    v_use_day := v_day;
  else
    raise exception 'No unused job search claim' using errcode = '54000';
  end if;
  -- A full queue (the worker has been down) is its own error, not a used-up claim: the cap
  -- trigger below would raise 54000 too.
  if (select count(*) from nudge.linkedin_job_reads j where j.user_id = v_user) >= 200 then
    raise exception 'The queue of job searches is full' using errcode = '53400';
  end if;
  insert into nudge_private.linkedin_reads as r (user_id, day, kind, reads)
  values (v_user, v_use_day, 'jobs_added', 1)
  on conflict (user_id, day, kind) do update set reads = r.reads + 1;

  insert into nudge.linkedin_job_reads (user_id, keywords, country, cards)
  values (v_user, p_keywords, p_country, p_cards)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function nudge.add_linkedin_job_read(text, text, jsonb) from public, anon;
grant execute on function nudge.add_linkedin_job_read(text, text, jsonb) to authenticated;
