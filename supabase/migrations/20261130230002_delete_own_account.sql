-- DelftRate schema: a student deletes their own account.
--
-- Removes the caller's account and, with it, everything that hangs on it: the profile, and
-- through the profile every subject rating and every professor rating the user gave. The
-- scores and vote counts of the courses drop accordingly, and the vote counts in
-- private.rating_counts count the deleted values as gone (their triggers fire on the cascade).
-- The part ratings of the user (20261130220002_part_ratings.sql) go through the profile too.
-- Their delete trigger (20261130220003_part_ratings_on_delete.sql) writes nothing back for a
-- profile that is being deleted, so it does not get in the way.
--
-- The only other column that points at a user is changed_by in the change logs of manual
-- votes and professor visibility. Both are already "on delete set null", so a deleted admin
-- stays in the log as "unknown" and no personal link is left.
--
-- The log of sign-in events kept by Supabase Auth (auth.audit_log_entries) holds the email
-- address too, so the entries of the account are removed with it, when that table exists.
--
-- An admin may delete their own account too, unless they are the last admin: the site must
-- never be left without one.
create function public.delete_own_account() returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Sign in to delete your account.' using errcode = '42501';
  end if;

  -- Lock the admin rows first, so two admins deleting themselves at the same moment cannot
  -- both see the other one and leave the site with none.
  perform 1 from public.profiles p where p.is_admin for update;

  if exists (select 1 from public.profiles p where p.id = v_user and p.is_admin)
    and not exists (select 1 from public.profiles p where p.is_admin and p.id <> v_user)
  then
    raise exception 'You are the last admin, so your account cannot be deleted. Make another account an admin first.'
      using errcode = 'P0001';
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
