-- Nudge sign-in handoff: one-time tokens for the "Continue with DelftRate" button.
--
-- DelftRate makes a random code for the signed-in student and calls issue_handoff_token
-- with the sha256 hex of that code and of a state value. The browser is then sent to Nudge,
-- whose server calls consume_handoff_token with the service role and gets the user id back,
-- exactly once.
--
-- Only hashes are ever stored here, never the code or the state value itself, so a copy of
-- this table cannot be used to sign in.
--
-- Where things live: the two functions are in schema nudge because that schema is exposed to
-- the API and they are called through it. The table is in nudge_private, which is never
-- exposed, so nobody can read or write it through the API at all.

create table nudge_private.handoff_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  state_hash text not null check (state_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 seconds',
  used_at timestamptz
);
create index handoff_tokens_user_id_idx on nudge_private.handoff_tokens (user_id);

-- Closed: row level security on with no policies, and no grants to the API roles.
alter table nudge_private.handoff_tokens enable row level security;
revoke all on nudge_private.handoff_tokens from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Issue: the signed-in student asks for a token for themselves. There is no user
-- parameter, the user is always auth.uid().
-- ---------------------------------------------------------------------------
create function nudge.issue_handoff_token(p_token_hash text, p_state_hash text) returns void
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
    raise exception 'Email address not confirmed' using errcode = '42501';
  end if;

  -- Nor does a registration that is not finished: the address is confirmed before the
  -- password and the DelftRate profile are saved, and such an account can still be removed
  -- by public.cancel_unfinished_registration. Only read here; nothing in DelftRate changes.
  if not exists (select 1 from public.profiles p where p.id = v_user) then
    raise exception 'Registration not finished' using errcode = '42501';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_state_hash is null or p_state_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid hash' using errcode = '22023';
  end if;

  -- One issue at a time per student, so the limit below cannot be beaten in parallel.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));

  delete from nudge_private.handoff_tokens t
  where t.user_id = v_user and (t.used_at is not null or t.expires_at <= now());

  select count(*) into v_live from nudge_private.handoff_tokens t where t.user_id = v_user;
  if v_live >= 5 then
    raise exception 'Too many unused sign-in tokens' using errcode = '54000';
  end if;

  insert into nudge_private.handoff_tokens (token_hash, state_hash, user_id)
  values (p_token_hash, p_state_hash, v_user);
end;
$$;
revoke execute on function nudge.issue_handoff_token(text, text) from public, anon;
grant execute on function nudge.issue_handoff_token(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Consume: the Nudge server, with the service role only. One statement marks the token
-- used and returns the user, so two parallel requests can never both succeed. A wrong
-- state hash matches nothing and leaves the token usable. Returns null when nothing matched.
-- ---------------------------------------------------------------------------
create function nudge.consume_handoff_token(p_token_hash text, p_state_hash text) returns uuid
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
  returning t.user_id;
$$;
revoke execute on function nudge.consume_handoff_token(text, text)
  from public, anon, authenticated;
grant execute on function nudge.consume_handoff_token(text, text) to service_role;
