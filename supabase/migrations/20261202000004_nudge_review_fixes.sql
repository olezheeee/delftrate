-- Nudge: fixes from the review of the first three Nudge migrations. Written to run on a
-- database that already has 20261202000001..3 applied, so it only replaces functions and
-- updates rows; nothing in DelftRate's own tables or policies changes.
--
--   1. A blocked account (auth.users.banned_until in the future) never gets or uses a
--      sign-in handoff token.
--   2. issue_handoff_token refuses with its own error codes, so the site can tell its
--      refusals apart from any other permission error:
--        NUD01  the email address is not confirmed
--        NUD02  the DelftRate registration is not finished (no profile)
--        NUD03  the account is blocked
--      (28000 signed out, 22023 malformed hash and 54000 too many live tokens stay as they were.)
--   3. Every issue clears used and expired tokens of all students, not only the caller's,
--      and expires_at is indexed for that.
--   4. The student-files bucket gets its settings even when it existed before
--      20261202000003 (which left an existing bucket as it was, possibly public).
--   5. A student cannot backdate or postdate a line in nudge.activity_log.

-- ---------------------------------------------------------------------------
-- 1-3. Handoff tokens.
-- ---------------------------------------------------------------------------
create index if not exists handoff_tokens_expires_at_idx
  on nudge_private.handoff_tokens (expires_at);

create or replace function nudge.issue_handoff_token(p_token_hash text, p_state_hash text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_live integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  -- An account without a confirmed email address never gets a token.
  if not exists (
    select 1 from auth.users u where u.id = v_user and u.email_confirmed_at is not null
  ) then
    raise exception 'Email address not confirmed' using errcode = 'NUD01';
  end if;

  -- Nor does a blocked account.
  if exists (
    select 1 from auth.users u where u.id = v_user and u.banned_until > now()
  ) then
    raise exception 'Account blocked' using errcode = 'NUD03';
  end if;

  -- Nor does a registration that is not finished: the address is confirmed before the
  -- password and the DelftRate profile are saved, and such an account can still be removed
  -- by public.cancel_unfinished_registration. Only read here; nothing in DelftRate changes.
  if not exists (select 1 from public.profiles p where p.id = v_user) then
    raise exception 'Registration not finished' using errcode = 'NUD02';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_state_hash is null or p_state_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid hash' using errcode = '22023';
  end if;

  -- Used and expired tokens are worth nothing: remove them, whoever they belonged to, so
  -- the table never grows with students who stopped coming back.
  delete from nudge_private.handoff_tokens t
  where t.used_at is not null or t.expires_at <= now();

  -- One issue at a time per student, so the limit below cannot be beaten in parallel.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));

  select count(*) into v_live
  from nudge_private.handoff_tokens t
  where t.user_id = v_user and t.used_at is null and t.expires_at > now();
  if v_live >= 5 then
    raise exception 'Too many unused sign-in tokens' using errcode = '54000';
  end if;

  insert into nudge_private.handoff_tokens (token_hash, state_hash, user_id)
  values (p_token_hash, p_state_hash, v_user);
end;
$$;
revoke execute on function nudge.issue_handoff_token(text, text) from public, anon;
grant execute on function nudge.issue_handoff_token(text, text) to authenticated;

create or replace function nudge.consume_handoff_token(p_token_hash text, p_state_hash text) returns uuid
language sql security definer
set search_path = ''
as $$
  update nudge_private.handoff_tokens t
  set used_at = now()
  from auth.users u
  where t.token_hash = p_token_hash
    and t.state_hash = p_state_hash
    and t.used_at is null
    and t.expires_at > now()
    and u.id = t.user_id
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
  returning t.user_id;
$$;
revoke execute on function nudge.consume_handoff_token(text, text)
  from public, anon, authenticated;
grant execute on function nudge.consume_handoff_token(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. The bucket's settings, also on a bucket that was there before.
-- ---------------------------------------------------------------------------
update storage.buckets
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array[
      'application/pdf',
      'application/zip',
      'application/x-zip-compressed',
      'text/plain',
      'text/csv',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword'
    ]
where id = 'student-files';

-- ---------------------------------------------------------------------------
-- 5. The time of an activity line is the time it was written. For every role that row
-- level security applies to (anon, authenticated: the students), `at` is set to now()
-- whatever was sent. The server (service_role) and the owner bypass row level security
-- and may still write an earlier time, for example when importing.
-- A student cannot get around this: they own neither the table nor the trigger, so they
-- cannot drop or disable it, and they have no update right on the table.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.activity_log_at_now() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from pg_catalog.pg_roles r
    where r.rolname = current_user and (r.rolbypassrls or r.rolsuper)
  ) then
    new.at = now();
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.activity_log_at_now() from public;

drop trigger if exists activity_log_at_now on nudge.activity_log;
create trigger activity_log_at_now before insert on nudge.activity_log
  for each row execute function nudge_private.activity_log_at_now();
