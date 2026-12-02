-- Nudge: fixes from the review of the sixth release. Written to run on a database that
-- already has 20261202000001..4 applied, so it only replaces functions and policies.
--
--   1. Deleting an account: the site first asks whether delete_own_account would refuse
--      (public.own_account_deletion_refusal), before it removes the student's files. Both
--      functions take the refusal from one helper, private.account_deletion_refusal, so the
--      rule lives in one place.
--   2. Only an account that still has a DelftRate profile can add or change files in the
--      student-files bucket. Profiles are deleted with the account, so this shuts out an
--      access token that outlives a deleted account, and an account whose registration is
--      not finished (which public.cancel_unfinished_registration may still delete).
--   3. issue_handoff_token treats a token whose account no longer exists as signed out
--      (28000), not as an unconfirmed address (NUD01).

-- ---------------------------------------------------------------------------
-- 1. Why the caller's account cannot be deleted, or null when it can.
-- ---------------------------------------------------------------------------

-- The one place for the refusals of delete_own_account. Not callable through the API (schema
-- private is not exposed and the API roles have no right on it); the two functions below
-- run as its owner.
create or replace function private.account_deletion_refusal(p_user uuid) returns text
language sql stable
set search_path = ''
as $$
  select case
    when p_user is null then 'Sign in to delete your account.'
    -- The site must never be left without an admin.
    when exists (select 1 from public.profiles p where p.id = p_user and p.is_admin)
      and not exists (select 1 from public.profiles p where p.is_admin and p.id <> p_user)
      then 'You are the last admin, so your account cannot be deleted. Make another account an admin first.'
  end;
$$;
revoke all on function private.account_deletion_refusal(uuid) from public, anon, authenticated;

-- Read-only: asked by the site before it removes the student's files, so a refusal leaves
-- the files alone. Security definer because a student cannot see the other admins.
create or replace function public.own_account_deletion_refusal() returns text
language sql stable security definer
set search_path = ''
as $$
  select private.account_deletion_refusal((select auth.uid()));
$$;
revoke execute on function public.own_account_deletion_refusal() from public, anon;
grant execute on function public.own_account_deletion_refusal() to authenticated;

-- The same as in 20261130230002_delete_own_account.sql, with the refusal taken from the
-- helper above. The messages and error codes are unchanged.
create or replace function public.delete_own_account() returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_refusal text;
begin
  -- Lock the admin rows first, so two admins deleting themselves at the same moment cannot
  -- both see the other one and leave the site with none.
  if v_user is not null then
    perform 1 from public.profiles p where p.is_admin for update;
  end if;

  v_refusal := private.account_deletion_refusal(v_user);
  if v_refusal is not null then
    raise exception using
      message = v_refusal,
      errcode = case when v_user is null then '42501' else 'P0001' end;
  end if;

  -- Supabase keeps a log of sign-in events in auth.audit_log_entries, and its rows hold the
  -- email address of the person (traits.user_id and actor_id point at the account). Deleting
  -- the account would leave that address behind, so the rows of this user go first. The table
  -- may be missing (the test database has none), hence the check and the dynamic SQL.
  -- Not yet checked on a hosted Supabase project: look at the payload there before relying on it.
  if to_regclass('auth.audit_log_entries') is not null then
    execute 'delete from auth.audit_log_entries
      where payload->>''actor_id'' = $1 or payload->''traits''->>''user_id'' = $1'
    using v_user::text;
  end if;

  delete from auth.users u where u.id = v_user;
end;
$$;
revoke execute on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Files only for an account with a profile.
-- ---------------------------------------------------------------------------

-- True when the caller has a DelftRate profile. No parameter, so it can only ever tell a
-- student about themselves. The Storage policies run as the student, hence the usage right
-- on nudge_private and the execute right for authenticated (the schema's table and other
-- functions stay closed: each has its own revoke).
create or replace function nudge_private.caller_has_profile() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()));
$$;
revoke all on function nudge_private.caller_has_profile() from public, anon;
grant usage on schema nudge_private to authenticated;
grant execute on function nudge_private.caller_has_profile() to authenticated;

drop policy if exists "nudge: students add files to their own folder" on storage.objects;
create policy "nudge: students add files to their own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select nudge_private.caller_has_profile())
  );

-- Both clauses, so a file cannot be moved into another student's folder.
drop policy if exists "nudge: students change their own files" on storage.objects;
create policy "nudge: students change their own files" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select nudge_private.caller_has_profile())
  )
  with check (
    bucket_id = 'student-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select nudge_private.caller_has_profile())
  );

-- ---------------------------------------------------------------------------
-- 3. Handoff tokens: as in 20261202000004, plus the check for a deleted account.
-- ---------------------------------------------------------------------------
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

  -- An access token stays valid until it expires, also after its account was deleted on
  -- another device. Such a caller is signed out, not unconfirmed.
  if not exists (select 1 from auth.users u where u.id = v_user) then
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
