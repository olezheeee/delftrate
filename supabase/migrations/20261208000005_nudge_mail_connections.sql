-- Nudge mail connections (build plan step 4.6, apogee#22; Sahil's proposal, approved by Oleg
-- on 8 December): a student's Gmail or Outlook, connected so Nudge can send mail from it
-- (sending only for now; reading replies asks for more access later), and the history of what
-- was said to each contact. Runs after 20261202000001
-- (nudge.contacts, nudge.activity_log), 20261207000002 (nudge_private.cap_rows_per_student) and
-- 20261207000006 (nudge_private.caller_with_live_session).
--
-- What is stored, and what is not:
--   * nudge.mail_connections: one row per student and provider: which address, which scopes
--     Google or Microsoft granted, when it was last used. The refresh token is NOT in this
--     table. It is a secret in Supabase Vault (encrypted at rest, with a key that is not in
--     this database); the row only holds the id of that secret (secret_id). Students cannot
--     select secret_id, and cannot read vault.secrets or vault.decrypted_secrets at all.
--   * Only the Nudge server (service_role) reads a token back, through nudge.read_mail_token.
--     The access token is never stored: the server asks for a new one when it needs one.
--   * nudge.linked_accounts still never holds tokens. It stays the student's own list of
--     which sites they use.
--   * nudge.contact_events: what happened with a contact (mail sent or received, LinkedIn
--     message, call, meeting, note), with a short subject and summary. Not whole mails.
--
-- Whenever a connection row disappears (the student disconnects, Google or Microsoft revokes
-- access, or the account is deleted and the row goes with it), the Vault secret goes with it:
-- a trigger does it, so no path leaves a token behind.

create table nudge.mail_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  -- The address that was connected, as the provider reported it.
  email text not null check (char_length(email) <= 320 and position('@' in email) > 0),
  -- What the provider granted: at most 20, each 1 to 200 characters, none empty or null.
  -- (A check cannot hold a subquery: the cast to varchar(200) cuts longer entries, so the
  -- array is only equal to its cast when none was longer.)
  scopes text[] not null default '{}' check (
    cardinality(scopes) <= 20
    and array_position(scopes, null) is null
    and array_position(scopes, '') is null
    and scopes = (scopes::varchar(200)[])::text[]
  ),
  -- The Vault secret that holds the refresh token. Not readable by students.
  secret_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (user_id, provider)
);

create trigger set_updated_at before update on nudge.mail_connections
  for each row execute function nudge_private.set_updated_at();

-- Removes the Vault secret of a connection that is gone, whichever way it went. Runs with the
-- rights of its owner, because nobody else may touch vault.secrets.
create function nudge_private.mail_connections_drop_secret() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from vault.secrets s where s.id = old.secret_id;
  return null;
end;
$$;
revoke execute on function nudge_private.mail_connections_drop_secret() from public, anon, authenticated;

create trigger mail_connections_drop_secret after delete on nudge.mail_connections
  for each row execute function nudge_private.mail_connections_drop_secret();

alter table nudge.mail_connections enable row level security;
revoke all on nudge.mail_connections from public, anon, authenticated;
grant all on nudge.mail_connections to service_role;

-- Students see their connections, everything except the secret's id. They change nothing
-- directly: the server connects, and the functions below disconnect.
grant select (id, user_id, provider, email, scopes, created_at, updated_at, last_used_at)
  on nudge.mail_connections to authenticated;
create policy "Students read their own mail connections" on nudge.mail_connections
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The functions below are in schema nudge, not nudge_private, because the Nudge server calls
-- them through the Data API, which only exposes nudge (the same reason as nudge.vault_open).
-- ---------------------------------------------------------------------------

-- Save: the server stores a student's refresh token after they connected a mailbox, or the
-- new one after Microsoft rotated it. Only the server (service_role) may call it.
--   22023  an argument is missing, blank or too long, or there is no such account
--   42501  the account is blocked
-- A first connect creates the Vault secret and the row in one transaction. Two first
-- connects at the same moment: the second fails on the unique key (user_id, provider) and
-- rolls back, its own secret with it; the server retries it once, which then replaces. The log line is written when a connection is created
-- or its address changes, not for a new token with the same address (Microsoft rotates the
-- refresh token on every refresh).
create function nudge.save_mail_token(
  p_user_id uuid,
  p_provider text,
  p_email text,
  p_scopes text[],
  p_refresh_token text
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_banned_until timestamptz;
  v_old nudge.mail_connections%rowtype;
  v_secret uuid;
begin
  if p_user_id is null or p_provider is null or p_provider not in ('google', 'microsoft')
     or p_email is null or p_email !~ '\S' or p_scopes is null
     or p_refresh_token is null or char_length(p_refresh_token) not between 1 and 8000
     or p_refresh_token !~ '\S' then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  -- The account first, then the connection: the order an account deletion takes its locks.
  select u.banned_until into v_banned_until from auth.users u
  where u.id = p_user_id for key share;
  if not found then
    raise exception 'No such account' using errcode = '22023';
  end if;
  -- Nothing is done in the name of a blocked account.
  if v_banned_until is not null and v_banned_until > now() then
    raise exception 'That account is blocked' using errcode = '42501';
  end if;

  select c.* into v_old from nudge.mail_connections c
  where c.user_id = p_user_id and c.provider = p_provider for update;

  if found then
    perform vault.update_secret(v_old.secret_id, p_refresh_token);
    update nudge.mail_connections c
    set email = p_email, scopes = p_scopes
    where c.id = v_old.id;
    if v_old.email is distinct from p_email then
      insert into nudge.activity_log (user_id, actor, action, subject_type, details)
      values (p_user_id, 'system', 'mail_connected', 'mail',
        jsonb_build_object('provider', p_provider, 'email', p_email));
    end if;
  else
    -- No name, so names can never clash.
    v_secret := vault.create_secret(p_refresh_token, null, 'Nudge mail token');
    insert into nudge.mail_connections (user_id, provider, email, scopes, secret_id)
    values (p_user_id, p_provider, p_email, p_scopes, v_secret);
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (p_user_id, 'system', 'mail_connected', 'mail',
      jsonb_build_object('provider', p_provider, 'email', p_email));
  end if;
end;
$$;
revoke execute on function nudge.save_mail_token(uuid, text, text, text[], text) from public, anon, authenticated;
grant execute on function nudge.save_mail_token(uuid, text, text, text[], text) to service_role;

-- Read: the server asks for a student's refresh token, to get an access token. No row means
-- no rows back. Records when it was last used.
--   22023  an argument is missing
--   42501  the account is blocked
create function nudge.read_mail_token(p_user_id uuid, p_provider text)
returns table (email text, scopes text[], refresh_token text)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_banned_until timestamptz;
  v_conn nudge.mail_connections%rowtype;
  v_token text;
begin
  if p_user_id is null or p_provider is null then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  select u.banned_until into v_banned_until from auth.users u
  where u.id = p_user_id for key share;
  if not found then
    return;
  end if;
  if v_banned_until is not null and v_banned_until > now() then
    raise exception 'That account is blocked' using errcode = '42501';
  end if;

  select c.* into v_conn from nudge.mail_connections c
  where c.user_id = p_user_id and c.provider = p_provider for update;
  if not found then
    return;
  end if;

  select d.decrypted_secret into v_token from vault.decrypted_secrets d
  where d.id = v_conn.secret_id;
  if v_token is null then
    return;
  end if;

  update nudge.mail_connections c set last_used_at = now() where c.id = v_conn.id;
  return query select v_conn.email, v_conn.scopes, v_token;
end;
$$;
revoke execute on function nudge.read_mail_token(uuid, text) from public, anon, authenticated;
grant execute on function nudge.read_mail_token(uuid, text) to service_role;

-- Drop: Google or Microsoft has revoked access (or refused the token), so the server removes
-- the connection. The trigger removes the secret. Returns whether there was a connection.
create function nudge.drop_mail_connection(p_user_id uuid, p_provider text, p_reason text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_removed integer;
begin
  if p_user_id is null or p_provider is null or p_provider not in ('google', 'microsoft')
     or p_reason is null or p_reason !~ '\S' or char_length(p_reason) > 200 then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  delete from nudge.mail_connections c
  where c.user_id = p_user_id and c.provider = p_provider;
  get diagnostics v_removed = row_count;

  if v_removed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (p_user_id, 'system', 'mail_disconnected', 'mail',
      jsonb_build_object('provider', p_provider, 'reason', p_reason));
  end if;
  return v_removed > 0;
end;
$$;
revoke execute on function nudge.drop_mail_connection(uuid, text, text) from public, anon, authenticated;
grant execute on function nudge.drop_mail_connection(uuid, text, text) to service_role;

-- Disconnect: the signed-in student removes their own connection (and with it the token).
-- Returns whether there was one.
create function nudge.disconnect_mail(p_provider text) returns boolean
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
  if p_provider is null or p_provider not in ('google', 'microsoft') then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  delete from nudge.mail_connections c
  where c.user_id = v_user and c.provider = p_provider;
  get diagnostics v_removed = row_count;

  if v_removed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (v_user, 'student', 'mail_disconnected', 'mail',
      jsonb_build_object('provider', p_provider));
  end if;
  return v_removed > 0;
end;
$$;
revoke execute on function nudge.disconnect_mail(text) from public, anon;
grant execute on function nudge.disconnect_mail(text) to authenticated;

-- ---------------------------------------------------------------------------
-- What happened with a contact, newest first. The student's own rows, like the other tables
-- that hold their data. The foreign key includes user_id, so an event can never point at
-- another student's contact.
-- ---------------------------------------------------------------------------
create table nudge.contact_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid not null,
  kind text not null check (kind in ('email_sent', 'email_received', 'linkedin_sent',
    'linkedin_received', 'call', 'meeting', 'note')),
  happened_at timestamptz not null default now(),
  subject text check (char_length(subject) <= 300),
  summary text check (char_length(summary) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (contact_id, user_id) references nudge.contacts (id, user_id) on delete cascade
);
create index contact_events_user_id_idx on nudge.contact_events (user_id);
create index contact_events_contact_idx on nudge.contact_events (contact_id, happened_at desc);

create trigger set_updated_at before update on nudge.contact_events
  for each row execute function nudge_private.set_updated_at();
create trigger cap_rows_per_student before insert on nudge.contact_events
  for each row execute function nudge_private.cap_rows_per_student('5000');

alter table nudge.contact_events enable row level security;
revoke all on nudge.contact_events from public, anon, authenticated;
grant all on nudge.contact_events to service_role;
grant select, insert, update, delete on nudge.contact_events to authenticated;

create policy "Students read their own rows" on nudge.contact_events
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students create their own rows" on nudge.contact_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students update their own rows" on nudge.contact_events
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.contact_events
  for delete to authenticated using (user_id = (select auth.uid()));
