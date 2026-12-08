-- Nudge LinkedIn connection (build plan step 3.9, apogee#16): what the browser extension reads
-- from LinkedIn in the student's own browser, and the record that the student accepted the
-- risk first. Runs after 20261207000006 (it uses nudge_private.caller_with_live_session) and
-- 20261207000002 (nudge_private.cap_rows_per_student).
--
-- What is stored, and what is not:
--   * nudge.linkedin_connections: one row per student who accepted the risk. When they
--     accepted and which version of the text, their own profile as read, and when each
--     kind of page was last read. No LinkedIn password, cookie or token: the extension reads
--     pages in the student's browser and never sends the LinkedIn session anywhere.
--   * nudge.linkedin_threads: the student's recent LinkedIn conversations, one row each,
--     with the messages as shown on the page. This is other people's private text. It is the
--     student's own row like everything else, and it is deleted when LinkedIn is switched off.
--   * nudge_private.linkedin_reads: how many LinkedIn pages were opened per student, per day
--     and per kind. Kept when LinkedIn is switched off, so switching off and on again does
--     not win reads back.
-- Connections are not stored here: they become rows of nudge.contacts, as the ZIP import's do,
-- and stay when LinkedIn is switched off (they are the student's contacts by then).
--
-- The daily limits are enforced here, not in the extension: the extension asks
-- nudge.claim_linkedin_read before it opens a LinkedIn page. They protect the student's
-- LinkedIn account, not our data. An extension that someone changed could skip the question,
-- but it would only put that person's own LinkedIn account at risk.

create table nudge.linkedin_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Set by nudge.accept_linkedin_risk only, with the database's clock.
  risk_accepted_at timestamptz not null default now(),
  -- Which version of the risk text the student saw (LINKEDIN_RISK_VERSION on the Nudge site).
  risk_text_version smallint not null check (risk_text_version > 0),
  profile_url text check (char_length(profile_url) <= 300),
  full_name text check (char_length(full_name) <= 200),
  headline text check (char_length(headline) <= 500),
  location text check (char_length(location) <= 200),
  -- The profile's sections as read: { "about": "...", "experience": "...", ... }.
  profile_sections jsonb check (profile_sections is null
    or (jsonb_typeof(profile_sections) = 'object' and octet_length(profile_sections::text) <= 60000)),
  profile_read_at timestamptz,
  connections_read_at timestamptz,
  messages_read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table nudge.linkedin_threads (
  id uuid primary key default gen_random_uuid(),
  -- To the connection row, not to auth.users: a conversation cannot outlive the acceptance.
  -- An insert locks that row, so it cannot slip past a switch-off that runs at the same
  -- time: it either lands before and is deleted with the row, or is refused after.
  user_id uuid not null default auth.uid() references nudge.linkedin_connections (user_id) on delete cascade,
  -- LinkedIn's id of the conversation, from its address. Null for a conversation that was
  -- only seen in the list (an unread one is not opened, so LinkedIn keeps showing it as
  -- unread): those rows are replaced on every read.
  thread_key text check (char_length(thread_key) between 1 and 200),
  participant_name text not null check (char_length(participant_name) <= 300 and participant_name ~ '\S'),
  participant_url text check (char_length(participant_url) <= 300),
  -- The time as LinkedIn showed it in the list ("Nov 27", "10:42 AM"), and our reading of it.
  last_activity_text text check (char_length(last_activity_text) <= 60),
  last_activity_at timestamptz,
  snippet text check (char_length(snippet) <= 500),
  unread boolean not null default false,
  -- [{ "sender": "...", "fromMe": true, "sentText": "Nov 27 2:07 PM", "sentAt": "...", "body": "..." }]
  messages jsonb not null default '[]' check (jsonb_typeof(messages) = 'array'
    and jsonb_array_length(messages) <= 200 and octet_length(messages::text) <= 100000),
  messages_read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index linkedin_threads_user_id_idx on nudge.linkedin_threads (user_id);
-- One row per conversation that has been opened.
create unique index linkedin_threads_user_key_idx on nudge.linkedin_threads (user_id, thread_key)
  where thread_key is not null;

create trigger cap_rows_per_student before insert on nudge.linkedin_threads
  for each row execute function nudge_private.cap_rows_per_student('300');

create trigger set_updated_at before update on nudge.linkedin_connections
  for each row execute function nudge_private.set_updated_at();
create trigger set_updated_at before update on nudge.linkedin_threads
  for each row execute function nudge_private.set_updated_at();

create table nudge_private.linkedin_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The day in Amsterdam, where the students are.
  day date not null,
  kind text not null,
  reads integer not null check (reads > 0),
  primary key (user_id, day, kind)
);

-- ---------------------------------------------------------------------------
-- Access.
-- ---------------------------------------------------------------------------
alter table nudge.linkedin_connections enable row level security;
alter table nudge.linkedin_threads enable row level security;
alter table nudge_private.linkedin_reads enable row level security;

revoke all on nudge.linkedin_connections, nudge.linkedin_threads from public, anon, authenticated;
-- Closed: row level security on with no policies, and no grants to the API roles.
revoke all on nudge_private.linkedin_reads from public, anon, authenticated, service_role;

grant all on nudge.linkedin_connections, nudge.linkedin_threads to service_role;

-- The student reads their row and updates what was read. They cannot create or delete it,
-- and cannot touch the record of their acceptance: that goes through the functions below.
grant select on nudge.linkedin_connections to authenticated;
grant update (profile_url, full_name, headline, location, profile_sections, profile_read_at,
  connections_read_at, messages_read_at) on nudge.linkedin_connections to authenticated;
create policy "Students read their own LinkedIn connection" on nudge.linkedin_connections
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students update their own LinkedIn connection" on nudge.linkedin_connections
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on nudge.linkedin_threads to authenticated;
create policy "Students read their own rows" on nudge.linkedin_threads
  for select to authenticated using (user_id = (select auth.uid()));
-- A conversation can only be stored while the risk is accepted: without the row above there
-- is nothing to attach it to, and switching LinkedIn off must leave nothing behind.
create policy "Students create their own rows" on nudge.linkedin_threads
  for insert to authenticated with check (user_id = (select auth.uid())
    and exists (select 1 from nudge.linkedin_connections c where c.user_id = (select auth.uid())));
create policy "Students update their own rows" on nudge.linkedin_threads
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.linkedin_threads
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- How many LinkedIn pages of each kind a student may have opened per day. One place, used by
-- the two functions below. Null for a kind that does not exist.
--   profile      the student's own profile page
--   connections  the connections list (one read scrolls through all of it)
--   messages     the conversation list
--   thread       one conversation opened from that list
-- ---------------------------------------------------------------------------
create function nudge_private.linkedin_daily_limit(p_kind text) returns integer
language sql immutable
set search_path = ''
as $$
  select case p_kind
    when 'profile' then 5
    when 'connections' then 3
    when 'messages' then 4
    when 'thread' then 40
  end;
$$;
revoke all on function nudge_private.linkedin_daily_limit(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Accept: the signed-in student accepts the risk text of the given version. Accepting again
-- with the same or an older version changes nothing; a newer text is recorded with a new time. Every
-- acceptance also goes into the activity log, which students cannot change.
-- ---------------------------------------------------------------------------
-- The version of the risk text that can be accepted now. Raise it here, in a new migration,
-- before LINKEDIN_RISK_VERSION is raised on the Nudge site: a version the database does not
-- know is refused, so the record never names a text that did not exist.
create function nudge_private.linkedin_risk_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 1 $$;
revoke execute on function nudge_private.linkedin_risk_text_version() from public, anon, authenticated;

create function nudge.accept_linkedin_risk(p_version integer) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_changed integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_version is null or p_version < 1 or p_version > nudge_private.linkedin_risk_text_version() then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  insert into nudge.linkedin_connections as c (user_id, risk_text_version)
  values (v_user, p_version)
  on conflict (user_id) do update
    set risk_accepted_at = now(), risk_text_version = excluded.risk_text_version
    where c.risk_text_version < excluded.risk_text_version;
  get diagnostics v_changed = row_count;

  if v_changed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (v_user, 'student', 'linkedin_risk_accepted', 'linkedin',
      jsonb_build_object('version', p_version));
  end if;
end;
$$;
revoke execute on function nudge.accept_linkedin_risk(integer) from public, anon;
grant execute on function nudge.accept_linkedin_risk(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Switch off: removes the acceptance, the profile as read and every stored conversation.
-- Returns whether LinkedIn was on. The contacts made from connections stay, and so does the
-- count of today's reads.
-- ---------------------------------------------------------------------------
create function nudge.switch_off_linkedin() returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_removed integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  delete from nudge.linkedin_threads t where t.user_id = v_user;
  delete from nudge.linkedin_connections c where c.user_id = v_user;
  get diagnostics v_removed = row_count;

  if v_removed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type)
    values (v_user, 'student', 'linkedin_switched_off', 'linkedin');
  end if;
  return v_removed > 0;
end;
$$;
revoke execute on function nudge.switch_off_linkedin() from public, anon;
grant execute on function nudge.switch_off_linkedin() to authenticated;

-- ---------------------------------------------------------------------------
-- Claim: the extension asks this before it opens a LinkedIn page. It counts the read and
-- says whether it is within today's limit. Two calls at once cannot both take the last read.
--   28000  not signed in (or the session has ended)
--   22023  no such kind
--   55000  the student has not accepted the risk (or switched LinkedIn off)
-- ---------------------------------------------------------------------------
create function nudge.claim_linkedin_read(p_kind text)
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

-- ---------------------------------------------------------------------------
-- Today's reads of the signed-in student, one row per kind, for Settings.
-- ---------------------------------------------------------------------------
create function nudge.linkedin_reads_today()
returns table (kind text, used integer, daily_limit integer)
language sql stable security definer
set search_path = ''
as $$
  select k.kind, coalesce(r.reads, 0), nudge_private.linkedin_daily_limit(k.kind)
  from unnest(array['profile', 'connections', 'messages', 'thread']) as k (kind)
  left join nudge_private.linkedin_reads r
    on r.user_id = (select nudge_private.caller_with_live_session())
   and r.day = (now() at time zone 'Europe/Amsterdam')::date
   and r.kind = k.kind
  where (select nudge_private.caller_with_live_session()) is not null;
$$;
revoke execute on function nudge.linkedin_reads_today() from public, anon;
grant execute on function nudge.linkedin_reads_today() to authenticated;
