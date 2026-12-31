-- Found by the review of pull request #116. nudge.issue_handoff_token took the caller from
-- auth.uid(), so an access token still got a sign-in token after the student had ended its
-- session, until the access token ran out, and Nudge then gave a new session that outlived the
-- one that was ended. The caller now comes from nudge_private.caller_with_live_session()
-- (20261207000006): the student of the access token, when its session is there and not past
-- its end. Without one the answer is 28000, signed out, as before for no user and for an
-- account that is gone (its sessions go with it, so that case needs no check of its own).
-- Everything else is as in 20261202000005, section 3.
create or replace function nudge.issue_handoff_token(p_token_hash text, p_state_hash text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_live integer;
begin
  -- Nobody signed in, a session that was ended, or an account deleted on another device.
  if v_user is null or not exists (select 1 from auth.users u where u.id = v_user) then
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
-- "create or replace" keeps the function's access rules; said again so this file stands alone.
revoke execute on function nudge.issue_handoff_token(text, text) from public, anon;
grant execute on function nudge.issue_handoff_token(text, text) to authenticated;
