-- Nudge extension sessions: a record of every Supabase session the Nudge site mints for its
-- browser extension (/extension/connect), so the site can cap them, list them in Settings and
-- end them. Only session ids are stored, never a token, so a copy of this table cannot be
-- used to sign in.
-- Runs after 20261207000001. It does not need the other Nudge migrations of 7 December.
--
-- Where things live: the table is in nudge_private, which is never exposed, and no role of
-- the API has a right on it. Students reach it only through the two functions for them in
-- nudge; the Nudge server records through the third, with the service role.
--
-- The functions read and delete rows of auth.sessions, which belongs to Supabase Auth. They
-- run as their owner (postgres). Checked on the development project on 7 December 2026:
-- auth.sessions.id and user_id are uuid, created_at is timestamptz and refreshed_at is
-- timestamp without time zone (Supabase Auth writes it in UTC); postgres has the delete
-- right on auth.sessions and skips its row level security; and deleting a session removes
-- its refresh tokens with it (refresh_tokens_session_id_fkey is on delete cascade).

create table nudge_private.extension_sessions (
  -- auth.sessions.id of the minted session (the session_id claim of its access token). No
  -- foreign key: auth.sessions belongs to Supabase Auth. A row whose session is gone is ignored
  -- by the functions below and forgotten once it is an hour old.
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

  -- Ends all but the newest 3 that are still alive, and never the one just recorded.
  -- Deleting the auth.sessions row removes its refresh tokens, and getUser (used by every
  -- extension route) refuses its access token at once.
  delete from auth.sessions s
  where s.user_id = p_user
    and s.id <> p_session_id
    and s.id in (
      select e.session_id
      from nudge_private.extension_sessions e
      join auth.sessions live on live.id = e.session_id and live.user_id = e.user_id
      where e.user_id = p_user
      order by e.recorded desc
      offset 3
    );
end;
$$;
revoke execute on function nudge.record_extension_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function nudge.record_extension_session(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- List: the signed-in student's live extension sessions, for Settings. Always auth.uid(),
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
  where e.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by e.recorded desc;
$$;
revoke execute on function nudge.list_extension_sessions() from public, anon;
grant execute on function nudge.list_extension_sessions() to authenticated;

-- ---------------------------------------------------------------------------
-- End: the signed-in student ends one of their extension sessions, or all of them (null).
-- Only sessions recorded here for this student: never the website session, another device,
-- or anything of another student. Returns how many sessions were ended.
-- The records stay until they are an hour old, so ending sessions does not reset the
-- hourly limit on connects.
-- ---------------------------------------------------------------------------
create function nudge.end_extension_sessions(p_session_id uuid default null) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_ended integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('nudge.extension:' || v_user::text, 0));

  delete from auth.sessions s
  using nudge_private.extension_sessions e
  where e.user_id = v_user
    and (p_session_id is null or e.session_id = p_session_id)
    and s.id = e.session_id
    and s.user_id = v_user;
  get diagnostics v_ended = row_count;

  delete from nudge_private.extension_sessions e
  where e.user_id = v_user
    and e.created_at <= now() - interval '1 hour'
    and not exists (select 1 from auth.sessions s where s.id = e.session_id);

  return v_ended;
end;
$$;
revoke execute on function nudge.end_extension_sessions(uuid) from public, anon;
grant execute on function nudge.end_extension_sessions(uuid) to authenticated;
