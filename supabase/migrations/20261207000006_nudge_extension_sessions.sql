-- Nudge extension sessions: a record of every Supabase session the Nudge site mints for its
-- browser extension (/extension/connect), so the site can cap them, list them in Settings and
-- end them. Only session ids are stored, never a token, so a copy of this table cannot be
-- used to sign in.
-- Runs after 20261207000001. It does not need the other Nudge migrations of 7 December.
--
-- Where things live: the table is in nudge_private, which is never exposed, and no role of
-- the API has a right on it. Students reach it only through the three functions for them in
-- nudge; the Nudge server records through the fourth, with the service role.
--
-- The functions read and delete rows of auth.sessions, which belongs to Supabase Auth. They
-- run as their owner (postgres). Checked on the development project on 7 December 2026, by
-- reading the catalogue (no session was deleted there): auth.sessions.id and user_id are
-- uuid, created_at and not_after are timestamptz and refreshed_at is timestamp without time
-- zone (Supabase Auth writes it in UTC); postgres has the delete right on auth.sessions and
-- skips its row level security; and deleting a session removes its refresh tokens with it
-- (refresh_tokens_session_id_fkey is on delete cascade). Not checked on production.
--
-- What ending a session does and does not do. Its refresh tokens are gone, so it cannot be
-- renewed, and Supabase Auth (getUser, which every extension route of the Nudge site asks)
-- refuses its access token at once. The access token itself stays a valid signature until
-- it expires, at most an hour: sent straight to the Data API it still reads and writes the
-- student's own rows until then. Nothing in a database can take a signed token back. The
-- functions for students below do refuse a caller whose own session is over, so an ended
-- session cannot list or end the others.

create table nudge_private.extension_sessions (
  -- auth.sessions.id of the minted session (the session_id claim of its access token). No
  -- foreign key: auth.sessions belongs to Supabase Auth. A row whose session is gone is ignored
  -- by the functions below. It is removed the next time this student connects or ends a
  -- session after it is an hour old, and with the account; nothing removes it before that.
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- The order in which sessions were recorded. "The newest three" goes by this, not by
  -- created_at: two records can carry the same time, and a record that waited for another
  -- one of the same student can carry an earlier time than the one it waited for.
  recorded bigint generated always as identity
);
create index extension_sessions_user_id_idx on nudge_private.extension_sessions (user_id, created_at);

-- Closed: row level security on with no policies, and no grants to the API roles.
alter table nudge_private.extension_sessions enable row level security;
revoke all on nudge_private.extension_sessions from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Record: the Nudge server, with the service role, right after it minted a session.
--   * At most 10 connects per student per hour. Past that it raises 54000, and the server
--     ends the session it just minted. Ending sessions does not win connects back: a
--     record counts for its hour whether its session still lives or not.
--   * At most 3 live extension sessions per student: the older ones are ended.
-- One call at a time per student, so neither limit can be beaten by calls in parallel.
-- Recording a session that is already recorded changes nothing, so the server may retry.
-- ---------------------------------------------------------------------------
create function nudge.record_extension_session(p_user uuid, p_session_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  if p_user is null or p_session_id is null then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  -- The account row first, as deleting the account takes it first: a connect and a deletion
  -- at the same moment then wait for each other instead of deadlocking.
  perform 1 from auth.users u where u.id = p_user for key share;
  if not found then
    raise exception 'No such session' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('nudge.extension:' || p_user::text, 0));

  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_user) then
    raise exception 'No such session' using errcode = '22023';
  end if;

  -- Rows whose session is gone are forgotten once they no longer count toward the hourly limit.
  delete from nudge_private.extension_sessions e
  where e.user_id = p_user
    and e.created_at <= now() - interval '1 hour'
    and not exists (select 1 from auth.sessions s where s.id = e.session_id);

  if exists (select 1 from nudge_private.extension_sessions e where e.session_id = p_session_id) then
    return;
  end if;

  select count(*) into v_recent from nudge_private.extension_sessions e
  where e.user_id = p_user and e.created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'Too many extension connects' using errcode = '54000';
  end if;

  insert into nudge_private.extension_sessions (session_id, user_id)
  values (p_session_id, p_user);

  -- Ends all but the newest 3 that are still alive (a session past its not_after is over,
  -- as in the list below), and never the one just recorded.
  delete from auth.sessions s
  where s.user_id = p_user
    and s.id <> p_session_id
    and s.id in (
      select e.session_id
      from nudge_private.extension_sessions e
      join auth.sessions live on live.id = e.session_id and live.user_id = e.user_id
      where e.user_id = p_user
        and (live.not_after is null or live.not_after > now())
      order by e.recorded desc
      offset 3
    );
end;
$$;
revoke execute on function nudge.record_extension_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function nudge.record_extension_session(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The signed-in student, but only while the session they are calling with still exists
-- (the session_id claim of their access token); otherwise null. So a session that was ended
-- cannot use the functions below for the hour its access token may still have.
-- Only called by those functions, as their owner; no role of the API may call it.
-- ---------------------------------------------------------------------------
create function nudge_private.caller_with_live_session() returns uuid
language sql stable
set search_path = ''
as $$
  select s.user_id
  from auth.sessions s
  where s.user_id = (select auth.uid())
    and s.id::text = nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id'
    and (s.not_after is null or s.not_after > now());
$$;
revoke all on function nudge_private.caller_with_live_session() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- List: the signed-in student's live extension sessions, for Settings. Always the caller's,
-- so never anyone else's, and only sessions recorded above: never the website's own.
-- ---------------------------------------------------------------------------
create function nudge.list_extension_sessions()
returns table (session_id uuid, connected_at timestamptz, last_used_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select e.session_id, e.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.created_at)
  from nudge_private.extension_sessions e
  join auth.sessions s on s.id = e.session_id and s.user_id = e.user_id
  where e.user_id = (select nudge_private.caller_with_live_session())
    and (s.not_after is null or s.not_after > now())
  order by e.recorded desc;
$$;
revoke execute on function nudge.list_extension_sessions() from public, anon;
grant execute on function nudge.list_extension_sessions() to authenticated;

-- ---------------------------------------------------------------------------
-- End: the signed-in student ends one of their extension sessions, or all of them. Two
-- functions, so that a call for one session that arrives without its id can never end them
-- all. Only sessions recorded here for this student: never the website session, another
-- device, or anything of another student.
-- The records stay until they are an hour old, so ending sessions does not reset the
-- hourly limit on connects.
-- ---------------------------------------------------------------------------

-- Does the work for the two functions below. p_session_id null means all of p_user's.
-- Returns how many sessions were ended. Not callable through the API.
create function nudge_private.end_extension_sessions(p_user uuid, p_session_id uuid) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_ended integer;
begin
  if p_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('nudge.extension:' || p_user::text, 0));

  delete from auth.sessions s
  using nudge_private.extension_sessions e
  where e.user_id = p_user
    and (p_session_id is null or e.session_id = p_session_id)
    and s.id = e.session_id
    and s.user_id = p_user;
  get diagnostics v_ended = row_count;

  delete from nudge_private.extension_sessions e
  where e.user_id = p_user
    and e.created_at <= now() - interval '1 hour'
    and not exists (select 1 from auth.sessions s where s.id = e.session_id);

  return v_ended;
end;
$$;
revoke all on function nudge_private.end_extension_sessions(uuid, uuid)
  from public, anon, authenticated;

-- One session. True when it was ended; false when it is not a live extension session of
-- the caller (already over, the website's own, someone else's, or unknown).
create function nudge.end_extension_session(p_session_id uuid) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_session_id is null then
    raise exception 'Which session?' using errcode = '22023';
  end if;
  return nudge_private.end_extension_sessions(
    nudge_private.caller_with_live_session(), p_session_id) > 0;
end;
$$;
revoke execute on function nudge.end_extension_session(uuid) from public, anon;
grant execute on function nudge.end_extension_session(uuid) to authenticated;

-- All of the caller's extension sessions. Returns how many were ended.
create function nudge.end_all_extension_sessions() returns integer
language plpgsql security definer
set search_path = ''
as $$
begin
  return nudge_private.end_extension_sessions(nudge_private.caller_with_live_session(), null);
end;
$$;
revoke execute on function nudge.end_all_extension_sessions() from public, anon;
grant execute on function nudge.end_all_extension_sessions() to authenticated;
