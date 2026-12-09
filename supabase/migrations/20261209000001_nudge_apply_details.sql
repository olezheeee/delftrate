-- Nudge: applying through the browser extension (build plan steps 5.11 and 5.12, apogee#23).
-- Runs after 20261208000003 (it replaces nudge_private.linkedin_daily_limit).
--
-- Two things:
--   * nudge.apply_details: what every application form asks first. One row per student: their
--     name as forms want it, phone, city and country, and their links. The student types it
--     in Settings on the Nudge site, and the extension fills it into the forms it applies on.
--     The email address is not here: forms get the one the student signs in with.
--     Nothing is stored about the forms themselves. What the extension did with an
--     application is a line in nudge.application_events, like every other step of it.
--   * A daily limit for LinkedIn Easy Apply, counted with the reads of LinkedIn pages
--     (nudge.claim_linkedin_read, kind 'easy_apply'). Like those limits it protects the
--     student's LinkedIn account, not our data, and it is refused until the student has
--     accepted the LinkedIn risk. The student's own daily cap (nudge.rules.daily_cap) applies
--     on top, on the Nudge site.
--     Applying is more than reading, and the risk text of version 1 said Nudge changes
--     nothing on LinkedIn. So the text gets version 2 (it now names Easy Apply), and an
--     Easy Apply is refused until the student accepted that version. Reads go on under
--     either version here; the Nudge site asks for the new text before it reads again.
--     The limit is per calendar day in Amsterdam, like the reads: around midnight two days'
--     worth can follow each other. The student's daily cap bounds that further.

create table nudge.apply_details (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- Never only white space: a blank name must not reach an employer's form.
  first_name text check (char_length(first_name) between 1 and 100 and first_name ~ '\S'),
  last_name text check (char_length(last_name) between 1 and 100 and last_name ~ '\S'),
  phone text check (char_length(phone) between 6 and 30 and phone ~ '[0-9]'),
  city text check (char_length(city) between 1 and 100 and city ~ '\S'),
  -- Where the student lives: ISO 3166-1 alpha-2, capitals.
  country text check (country ~ '^[A-Z]{2}$'),
  linkedin_url text check (char_length(linkedin_url) <= 300 and linkedin_url ~* '^https://'),
  github_url text check (char_length(github_url) <= 300 and github_url ~* '^https://'),
  website_url text check (char_length(website_url) <= 300 and website_url ~* '^https://'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_updated_at before update on nudge.apply_details
  for each row execute function nudge_private.set_updated_at();

-- Access: closed first, then the student's own row only.
alter table nudge.apply_details enable row level security;
revoke all on nudge.apply_details from public, anon, authenticated;
grant all on nudge.apply_details to service_role;
grant select, insert, update, delete on nudge.apply_details to authenticated;

create policy "Students read their own rows" on nudge.apply_details
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students create their own rows" on nudge.apply_details
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students update their own rows" on nudge.apply_details
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.apply_details
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The daily limits of 20261208000003, with one more kind:
--   easy_apply   one LinkedIn Easy Apply application started by the extension
-- nudge.linkedin_reads_today is left as it is: it lists the four kinds of reads for Settings,
-- and an application is not a read.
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
  end;
$$;
revoke all on function nudge_private.linkedin_daily_limit(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The risk text that can be accepted now: version 2, which says that Nudge sends Easy Apply
-- applications in the student's name. Raised here before LINKEDIN_RISK_VERSION on the site.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.linkedin_risk_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 2 $$;
revoke execute on function nudge_private.linkedin_risk_text_version() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claim, as in 20261208000003, with one more refusal:
--   55000  also for 'easy_apply' when the student accepted only the text of version 1,
--          which did not mention applying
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
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user and (p_kind <> 'easy_apply' or c.risk_text_version >= 2)
  ) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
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
