-- Nudge: LinkedIn search settings and unlimited mode (apogee#139).
-- Runs after 20261222000004. It replaces nudge_private.count_linkedin_read,
-- nudge.claim_linkedin_job_search and nudge.linkedin_job_search_last_runs (last defined in
-- 20261221000003), nudge.linkedin_reads_today and nudge.add_linkedin_job_read (last defined in
-- 20261210000001), and the row cap trigger of nudge.linkedin_job_reads.
--
-- A student can choose which roles and countries "Find internships on LinkedIn" searches, and
-- can switch on unlimited mode, in which one click runs every combination of them. Searches
-- still start only when the student clicks.
--
-- Design notes:
--   * nudge.linkedin_search_settings holds one row per student: their roles, their countries
--     (null = follow the profile) and when they accepted the warning of unlimited mode.
--     Students read their own row and write it only through nudge.save_linkedin_search_settings
--     and nudge.set_linkedin_unlimited, so the record of the acceptance has the database's
--     clock and a version the database knows.
--   * The row references the connection row: switching LinkedIn off removes the settings and
--     the acceptance, and both setters lock the connection row, so a switch-off at the same
--     time cannot leave a row behind.
--   * Unlimited mode raises the daily limit of job searches from 10 to 1000 (a technical cap).
--     The limit is read at every claim: after switching it off, a student who already used
--     more than 10 today is refused. nudge.linkedin_reads_today can then report more used than
--     the limit.
--   * The queue holds 2000 rows per student instead of 200. The 12-hour skip across students
--     is unchanged.
--   * nudge.linkedin_job_search_last_runs takes 1000 pairs instead of 50.
--   * Known limit, said plainly: in unlimited mode a student can mark up to 1000 searches a
--     day as run with cards that are not real, instead of 10, and so keep them away from the
--     other students for 12 hours each. The same raises how many made-up cards one student can
--     put in the queue, and how much the queue of one student can hold.
--   * Known limit: processed rows stay 7 days, so a student who runs more than 2000 searches
--     in that time finds the queue full (53400); a claim made for such a search is used up.

-- ---------------------------------------------------------------------------
-- The settings. Closed first.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_search_settings (
  user_id uuid primary key references nudge.linkedin_connections (user_id) on delete cascade,
  -- Null: the roles of the profile.
  roles text[] check (roles is null or (array_ndims(roles) = 1 and cardinality(roles) between 1 and 20)),
  -- Null: the countries of the profile.
  countries text[] check (countries is null or (array_ndims(countries) = 1 and cardinality(countries) between 1 and 10
    and countries <@ array['NL', 'BE', 'DE', 'AT', 'CH', 'FR', 'ES', 'IT', 'PL', 'GB'])),
  -- Set by nudge.set_linkedin_unlimited only. Both null: unlimited mode is off.
  unlimited_accepted_at timestamptz,
  unlimited_text_version smallint check (unlimited_text_version > 0),
  updated_at timestamptz not null default now(),
  check ((unlimited_accepted_at is null) = (unlimited_text_version is null))
);
create trigger set_updated_at before update on nudge.linkedin_search_settings
  for each row execute function nudge_private.set_updated_at();

alter table nudge.linkedin_search_settings enable row level security;
revoke all on nudge.linkedin_search_settings from public, anon, authenticated;
grant all on nudge.linkedin_search_settings to service_role;
grant select on nudge.linkedin_search_settings to authenticated;
create policy "Students read their own rows" on nudge.linkedin_search_settings
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The version of the warning of unlimited mode that can be accepted now. Raise it in a new
-- migration before the site shows a new text. An acceptance of an older version no longer
-- raises the limit.
-- ---------------------------------------------------------------------------
create function nudge_private.linkedin_unlimited_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 1 $$;
revoke all on function nudge_private.linkedin_unlimited_text_version() from public, anon, authenticated;

-- How many job searches this student may claim today.
create function nudge_private.linkedin_jobs_limit(p_user uuid) returns integer
language sql stable
set search_path = ''
as $$
  select case when exists (
      select 1 from nudge.linkedin_search_settings s
      where s.user_id = p_user
        and s.unlimited_accepted_at is not null
        and s.unlimited_text_version = nudge_private.linkedin_unlimited_text_version()
    ) then 1000
    else nudge_private.linkedin_daily_limit('jobs')
  end;
$$;
revoke all on function nudge_private.linkedin_jobs_limit(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Save which roles and countries are searched; null = follow the profile. Unlimited mode is
-- not touched. Errors:
--   28000  not signed in
--   55000  LinkedIn is not connected, or the risk text of version 3 is not accepted
--   22023  roles: not 1 to 20, or one is null, empty, over 100 characters, not trimmed, has
--          control or direction characters, or is there twice (case and spaces ignored);
--          countries: not 1 to 10 of the ten, or one is there twice
-- ---------------------------------------------------------------------------
create function nudge.save_linkedin_search_settings(p_roles text[], p_countries text[]) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_version integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  -- The connection row is locked until the end, as in nudge.add_linkedin_job_read.
  select c.risk_text_version into v_version
  from nudge.linkedin_connections c where c.user_id = v_user for key share;
  if not found then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if v_version < 3 then
    raise exception 'The LinkedIn risk text of version 3 is not accepted' using errcode = '55000';
  end if;

  if p_roles is not null then
    if coalesce(array_ndims(p_roles), 0) <> 1 or cardinality(p_roles) > 20
      or exists (
        select 1 from unnest(p_roles) as r (role)
        where r.role is null
          or char_length(r.role) not between 1 and 100
          or r.role ~ '^\s|\s$'
          or r.role ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]'
      )
      or (select count(distinct nudge_private.linkedin_search_key(r.role)) from unnest(p_roles) as r (role))
         <> cardinality(p_roles)
    then
      raise exception 'Invalid arguments' using errcode = '22023';
    end if;
  end if;
  if p_countries is not null then
    if coalesce(array_ndims(p_countries), 0) <> 1 or cardinality(p_countries) > 10
      or exists (
        select 1 from unnest(p_countries) as c (country)
        where c.country is null
          or c.country <> all (array['NL', 'BE', 'DE', 'AT', 'CH', 'FR', 'ES', 'IT', 'PL', 'GB'])
      )
      or (select count(distinct c.country) from unnest(p_countries) as c (country)) <> cardinality(p_countries)
    then
      raise exception 'Invalid arguments' using errcode = '22023';
    end if;
  end if;

  insert into nudge.linkedin_search_settings as s (user_id, roles, countries)
  values (v_user, p_roles, p_countries)
  on conflict (user_id) do update set roles = excluded.roles, countries = excluded.countries;
end;
$$;
revoke execute on function nudge.save_linkedin_search_settings(text[], text[]) from public, anon;
grant execute on function nudge.save_linkedin_search_settings(text[], text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Switch unlimited mode on (accepting its warning of the given version) or off. Repeating the
-- current state changes and logs nothing. Errors:
--   28000  not signed in
--   55000  LinkedIn is not connected, or the risk text of version 3 is not accepted
--   22023  p_on is null, or switching on with another version than the current one
-- ---------------------------------------------------------------------------
create function nudge.set_linkedin_unlimited(p_on boolean, p_version integer) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_version integer;
  v_changed integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  select c.risk_text_version into v_version
  from nudge.linkedin_connections c where c.user_id = v_user for key share;
  if not found then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if v_version < 3 then
    raise exception 'The LinkedIn risk text of version 3 is not accepted' using errcode = '55000';
  end if;
  if p_on is null
    or (p_on and p_version is distinct from nudge_private.linkedin_unlimited_text_version())
  then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  if p_on then
    insert into nudge.linkedin_search_settings as s (user_id, unlimited_accepted_at, unlimited_text_version)
    values (v_user, now(), p_version)
    on conflict (user_id) do update
      set unlimited_accepted_at = excluded.unlimited_accepted_at,
          unlimited_text_version = excluded.unlimited_text_version
      where s.unlimited_text_version is distinct from excluded.unlimited_text_version;
  else
    update nudge.linkedin_search_settings s
    set unlimited_accepted_at = null, unlimited_text_version = null
    where s.user_id = v_user and s.unlimited_accepted_at is not null;
  end if;
  get diagnostics v_changed = row_count;

  if v_changed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (v_user, 'student',
      case when p_on then 'linkedin_unlimited_accepted' else 'linkedin_unlimited_switched_off' end,
      'linkedin',
      case when p_on then jsonb_build_object('version', p_version) end);
  end if;
end;
$$;
revoke execute on function nudge.set_linkedin_unlimited(boolean, integer) from public, anon;
grant execute on function nudge.set_linkedin_unlimited(boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- As in 20261221000003 and 20261210000001, with the student's own limit for 'jobs'. The
-- grants of the replaced functions stay.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.count_linkedin_read(p_user uuid, p_kind text) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_limit integer := case when p_kind = 'jobs' then nudge_private.linkedin_jobs_limit(p_user)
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

create or replace function nudge.claim_linkedin_job_search(p_keywords text, p_country text)
returns table (allowed boolean, skipped boolean, used integer, daily_limit integer, last_run_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_jobs_limit(v_user);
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

create or replace function nudge.linkedin_reads_today()
returns table (kind text, used integer, daily_limit integer)
language sql stable security definer
set search_path = ''
as $$
  select k.kind, coalesce(r.reads, 0), case when k.kind = 'jobs'
      then nudge_private.linkedin_jobs_limit((select nudge_private.caller_with_live_session()))
      else nudge_private.linkedin_daily_limit(k.kind) end
  from unnest(array['profile', 'connections', 'messages', 'thread', 'jobs']) as k (kind)
  left join nudge_private.linkedin_reads r
    on r.user_id = (select nudge_private.caller_with_live_session())
   and r.day = (now() at time zone 'Europe/Amsterdam')::date
   and r.kind = k.kind
  where (select nudge_private.caller_with_live_session()) is not null;
$$;

-- ---------------------------------------------------------------------------
-- The queue holds 2000 rows per student, in the trigger and in the check of
-- nudge.add_linkedin_job_read (otherwise as in 20261210000001).
-- ---------------------------------------------------------------------------
drop trigger cap_rows_per_student on nudge.linkedin_job_reads;
create trigger cap_rows_per_student before insert on nudge.linkedin_job_reads
  for each row execute function nudge_private.cap_rows_per_student('2000');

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
  if (select count(*) from nudge.linkedin_job_reads j where j.user_id = v_user) >= 2000 then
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

-- ---------------------------------------------------------------------------
-- As in 20261221000003, with at most 1000 pairs.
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
    or coalesce(array_length(p_keywords, 1), 0) > 1000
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
