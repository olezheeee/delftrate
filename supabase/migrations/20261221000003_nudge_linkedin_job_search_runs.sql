-- Nudge: one shared pool of LinkedIn job searches (apogee#115, follows apogee#64).
-- Runs after 20261210000001. It replaces nudge.claim_linkedin_read (last defined in
-- 20261210000001): a 'jobs' claim is no longer made with it.
--
-- Every student's search adds to one pool of listings. So a search (the same words, the same
-- country) that any student ran recently is skipped, and students are spread over the searches
-- that have gone longest without a run. The site must be able to decide that, but row-level
-- security stops a student reading other students' queue rows, hence these functions.
--
-- Design notes:
--   * nudge_private.linkedin_job_search_runs holds one row per search (country and normalised
--     words): when it was last claimed, by whom (until it is stored), and when its cards were
--     last stored. It is closed to students and to anon; only the functions below read it.
--     No user id leaves it:
--     nudge.linkedin_job_search_last_runs tells a student when a search was last stored by
--     someone, never by whom.
--   * A claim is made with nudge.claim_linkedin_job_search(words, country). It skips a search
--     that was stored in the last 12 hours or claimed in the last 15 minutes, and a skipped
--     search counts no claim. Otherwise it counts one 'jobs' claim like before (same day in
--     Amsterdam, same limit of 10) and marks the search as claimed by the student.
--   * 15 minutes: someone else is running that search right now. A claimed search whose read
--     failed (the tab was closed, LinkedIn showed a check) is free again soon, without waiting
--     12 hours. The student who claimed it is not held back by their own claim: they may try
--     again at once, which counts one more claim.
--   * The search row is locked by the insert (on conflict do update), so two claims of the same
--     search at once are serialised: the second one sees the first one's claim and is skipped.
--     The cleanup of old rows passes over rows another claim holds (skip locked), so two claims
--     at once never wait for each other's rows.
--   * A search counts as stored only when the student who claimed it adds cards under the same
--     words (trigger on nudge.linkedin_job_reads, within an hour of the claim). Cards posted
--     under other words, or by another student, mark nothing, so nobody can block a search for
--     everyone by posting cards for it. Who claimed a search is forgotten once it is stored.
--     Known limit, like the made-up cards of 20261210000001: the student who claimed a search
--     can mark it stored with cards that are not real, and so keep up to 10 searches a day away
--     from the others for 12 hours each.
--   * Rows of the run table that have not been claimed or stored for 30 days, or never were,
--     are deleted by the claim function, which keeps the table small.
--   * nudge.claim_linkedin_read('jobs') is now refused with 22023. The site that is deployed
--     now still calls it, so the site of apogee#115 must be deployed right after this
--     migration. Job searches were never run live, so nothing in use breaks.

-- ---------------------------------------------------------------------------
-- The key of a search: lower case, white space collapsed, trimmed.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.linkedin_search_key(p_keywords text) returns text
language sql immutable
set search_path = ''
as $$ select lower(btrim(regexp_replace(p_keywords, '\s+', ' ', 'g'))) $$;
revoke all on function nudge_private.linkedin_search_key(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The runs. Closed first; only the security definer functions and the service role use it.
-- ---------------------------------------------------------------------------
create table nudge_private.linkedin_job_search_runs (
  country text not null check (country ~ '^[A-Z]{2}$'),
  keywords_key text not null check (char_length(keywords_key) <= 100),
  last_claimed_at timestamptz,
  last_claimed_by uuid references auth.users (id) on delete set null,
  last_stored_at timestamptz,
  primary key (country, keywords_key)
);
alter table nudge_private.linkedin_job_search_runs enable row level security;
revoke all on nudge_private.linkedin_job_search_runs from public, anon, authenticated;
grant all on nudge_private.linkedin_job_search_runs to service_role;

-- Is a search recent: stored in the last 12 hours, or claimed in the last 15 minutes (someone
-- is running it now; if that read failed, the search is free again soon).
create or replace function nudge_private.linkedin_search_is_recent(p_stored timestamptz, p_claimed timestamptz)
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(p_stored > now() - interval '12 hours', false)
      or coalesce(p_claimed > now() - interval '15 minutes', false);
$$;
revoke all on function nudge_private.linkedin_search_is_recent(timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Counting one read of a kind for a student, as nudge.claim_linkedin_read did: returns the new
-- count of today, or null when the daily limit is reached.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.count_linkedin_read(p_user uuid, p_kind text) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_limit integer := nudge_private.linkedin_daily_limit(p_kind);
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
revoke all on function nudge_private.count_linkedin_read(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claim, as in 20261210000001, but not for 'jobs':
--   22023  'jobs' is claimed with nudge.claim_linkedin_job_search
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
revoke execute on function nudge.claim_linkedin_read(text) from public, anon;
grant execute on function nudge.claim_linkedin_read(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Claim a job search. Errors:
--   28000  not signed in
--   22023  invalid keywords or country
--   55000  LinkedIn is not connected, or the risk text of version 3 is not accepted
-- Returns skipped = true (and allowed = false, no claim counted) when the search is recent
-- (stored in the last 12 hours, or claimed in the last 15 minutes by another student);
-- allowed = false with skipped = false when the daily limit of 10 is reached.
-- last_run_at is when the search was last stored by anyone, before this claim.
-- ---------------------------------------------------------------------------
create or replace function nudge.claim_linkedin_job_search(p_keywords text, p_country text)
returns table (allowed boolean, skipped boolean, used integer, daily_limit integer, last_run_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_daily_limit('jobs');
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_key text;
  v_stored timestamptz;
  v_claimed timestamptz;
  v_claimed_by uuid;
  v_used integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  -- As in nudge.add_linkedin_job_read.
  if p_keywords is null or char_length(p_keywords) > 100
    or p_keywords ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]'
    or p_country is null
    or p_country <> all (array['NL', 'BE', 'DE', 'AT', 'CH', 'FR', 'ES', 'IT', 'PL', 'GB'])
  then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user and c.risk_text_version >= 3
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  v_key := nudge_private.linkedin_search_key(p_keywords);

  -- Lock the search, so two claims of it at once are serialised. The insert itself takes the
  -- lock (do update, which changes nothing): with do nothing and a select after it, the cleanup
  -- of another claim could delete the row in between, and this claim would then mark nothing.
  insert into nudge_private.linkedin_job_search_runs as s (country, keywords_key)
  values (p_country, v_key)
  on conflict (country, keywords_key) do update set keywords_key = excluded.keywords_key
  returning s.last_stored_at, s.last_claimed_at, s.last_claimed_by into v_stored, v_claimed, v_claimed_by;

  -- Keeps the table small: rows unused for 30 days, and rows that were never claimed (a claim
  -- at the daily limit leaves one), but not the row of this claim. Rows that another claim
  -- holds are passed over: waiting for them could leave two claims waiting for each other.
  delete from nudge_private.linkedin_job_search_runs s
  where (s.country, s.keywords_key) in (
    select d.country, d.keywords_key
    from nudge_private.linkedin_job_search_runs d
    where coalesce(greatest(d.last_claimed_at, d.last_stored_at), '-infinity'::timestamptz) < now() - interval '30 days'
      and not (d.country = p_country and d.keywords_key = v_key)
    for update skip locked
  );

  -- The student's own claim does not hold them back: a read that failed may be tried again.
  if nudge_private.linkedin_search_is_recent(v_stored, case when v_claimed_by = v_user then null else v_claimed end) then
    return query select false, true,
      coalesce((select r.reads from nudge_private.linkedin_reads r
                where r.user_id = v_user and r.day = v_day and r.kind = 'jobs'), 0),
      v_limit, v_stored;
    return;
  end if;

  v_used := nudge_private.count_linkedin_read(v_user, 'jobs');
  if v_used is null then
    return query select false, false, v_limit, v_limit, v_stored;
    return;
  end if;

  update nudge_private.linkedin_job_search_runs s
  set last_claimed_at = now(), last_claimed_by = v_user
  where s.country = p_country and s.keywords_key = v_key;
  return query select true, false, v_used, v_limit, v_stored;
end;
$$;
revoke execute on function nudge.claim_linkedin_job_search(text, text) from public, anon;
grant execute on function nudge.claim_linkedin_job_search(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- When were these searches last stored, so the site can order them. One row per given pair, in
-- the given order, words as given. It tells a student when a search was last stored by someone,
-- never by whom. A search the student claimed themselves and that is not stored yet is not
-- recent for them, as in the claim. Only for students who connected LinkedIn: the others have
-- no use for what students search for. Errors:
--   28000  not signed in
--   55000  LinkedIn is not connected
--   22023  an array is null, the lengths differ, or there are more than 50 pairs
-- ---------------------------------------------------------------------------
create or replace function nudge.linkedin_job_search_last_runs(p_keywords text[], p_countries text[])
returns table (keywords text, country text, last_run_at timestamptz, recent boolean)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if p_keywords is null or p_countries is null
    or coalesce(array_length(p_keywords, 1), 0) <> coalesce(array_length(p_countries, 1), 0)
    or coalesce(array_length(p_keywords, 1), 0) > 50
  then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  return query
    select p.kw, p.co, s.last_stored_at,
      coalesce(nudge_private.linkedin_search_is_recent(
        s.last_stored_at, case when s.last_claimed_by = v_user then null else s.last_claimed_at end), false)
    from unnest(p_keywords, p_countries) with ordinality as p (kw, co, n)
    left join nudge_private.linkedin_job_search_runs s
      on s.country = p.co and s.keywords_key = nudge_private.linkedin_search_key(p.kw)
    order by p.n;
end;
$$;
revoke execute on function nudge.linkedin_job_search_last_runs(text[], text[]) from public, anon;
grant execute on function nudge.linkedin_job_search_last_runs(text[], text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- A search is stored when the student who claimed it adds cards under the same words. Who
-- claimed it is forgotten then: it is of no use any more, and it is a student's search words.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.mark_linkedin_job_search_stored() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update nudge_private.linkedin_job_search_runs s
  set last_stored_at = now(), last_claimed_by = null
  where s.country = new.country
    and s.keywords_key = nudge_private.linkedin_search_key(new.keywords)
    and s.last_claimed_by = new.user_id
    and s.last_claimed_at > now() - interval '1 hour';
  return new;
end;
$$;
revoke all on function nudge_private.mark_linkedin_job_search_stored() from public, anon, authenticated;

create trigger mark_job_search_stored after insert on nudge.linkedin_job_reads
  for each row execute function nudge_private.mark_linkedin_job_search_stored();
