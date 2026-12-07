-- Nudge password vault (Nudge build-plan step 4.11): a student's logins for job sites that
-- need an account, kept for automatic applying.
--
-- What is stored. The username and password are sealed on the Nudge server with a PUBLIC key
-- before they reach this database. They can only be opened with the matching PRIVATE key,
-- which is held by the Nudge worker and nowhere else: not here, and not on the website. A
-- copy of this database, or of the website's settings, opens nothing.
--
-- Who may do what:
--   * a student saves, replaces and removes their own logins, and sees for which site each
--     one is and when it was used. They cannot read the sealed text back;
--   * the worker (service_role) cannot read the sealed text from the table either. It gets a
--     sealed login only from nudge.vault_open, which writes a line to nudge.vault_log in the
--     same step. Every use is logged because there is no way to use a login without the log.
--     It has to name the student it is working for, and gets nothing for anyone else's login;
--   * the log is written by this database only. Students read their own lines; nobody can
--     add, change or remove one through the API.

create table nudge.vault_credentials (
  -- Chosen by the Nudge server: the sealed login is bound to this id, the student and the site.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The host name the login is for, lower case. The worker signs in on this host only, so
  -- it is a public name: no IP address, and no name that only exists inside a network.
  -- (The same rules as normalizeSite in Nudge's lib/vault/site.ts; students can also write
  -- here through the API, past that function.)
  site text not null check (
    site ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$'
    and position('.' in site) > 0
    and position('..' in site) = 0
    and site !~ '^[0-9.]+$'
    and site !~ '[.](local|localhost|internal|test|invalid|example)$'
  ),
  -- What the screens show instead of the username, for example "o•••@gmail.com".
  username_hint text not null check (char_length(username_hint) between 1 and 80),
  -- The sealed username and password (base64url). Useless without the worker's private key.
  sealed text not null
    check (sealed ~ '^[A-Za-z0-9_-]+$' and char_length(sealed) between 252 and 8000),
  -- Which key pair sealed it, so the key can be replaced.
  key_id text not null check (key_id ~ '^[0-9a-f]{16}$'),
  created_at timestamptz not null default now(),
  -- When the login itself was last saved or replaced (a use does not change it).
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (user_id, site)
);

-- One line for every time a login is saved, replaced, removed or used.
create table nudge.vault_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Not a foreign key: the line stays when the login is removed.
  credential_id uuid not null,
  site text not null,
  at timestamptz not null default now(),
  event text not null check (event in ('saved', 'replaced', 'removed', 'used')),
  -- Why the worker opened it; set for 'used' only.
  purpose text check (purpose in ('apply', 'create_account', 'check_login')),
  application_id uuid references nudge.applications (id) on delete set null,
  check ((event = 'used') = (purpose is not null)),
  check (event = 'used' or application_id is null)
);
create index vault_log_user_id_idx on nudge.vault_log (user_id, id desc);
create index vault_log_application_id_idx on nudge.vault_log (application_id)
  where application_id is not null;

-- ---------------------------------------------------------------------------
-- Rules that hold for every writer, whatever its rights.
-- ---------------------------------------------------------------------------

-- A student saves or replaces a login at most 100 times in 24 hours. Every save and every
-- replacement adds a log line that nobody can remove, so without this one account could fill
-- the log. Removing a login is never limited. Callers hold the student's lock.
create function nudge_private.vault_check_daily_changes(p_user_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select count(*) from nudge.vault_log l
      where l.user_id = p_user_id and l.event in ('saved', 'replaced')
        and l.at > now() - interval '24 hours') >= 100 then
    raise exception 'Too many changes to saved logins today' using errcode = '53400';
  end if;
end;
$$;
revoke all on function nudge_private.vault_check_daily_changes(uuid) from public;

-- A student has at most 30 saved logins. Two saves at once wait for each other.
create function nudge_private.vault_credentials_before_insert() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('nudge.vault:' || new.user_id::text, 0));
  if (select count(*) from nudge.vault_credentials c where c.user_id = new.user_id) >= 30 then
    raise exception 'Too many saved logins' using errcode = '54000';
  end if;
  perform nudge_private.vault_check_daily_changes(new.user_id);
  new.created_at = now();
  new.updated_at = now();
  new.last_used_at = null;
  return new;
end;
$$;
revoke all on function nudge_private.vault_credentials_before_insert() from public;

-- A login never moves to another row, student or site: the sealed text is bound to all three.
create function nudge_private.vault_credentials_before_update() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.user_id is distinct from old.user_id
     or new.site is distinct from old.site then
    raise exception 'A saved login cannot be moved' using errcode = '42501';
  end if;
  new.created_at = old.created_at;
  -- A new key id is a replacement too: with the wrong one the login cannot be opened.
  if new.sealed is distinct from old.sealed or new.key_id is distinct from old.key_id then
    perform pg_advisory_xact_lock(hashtextextended('nudge.vault:' || new.user_id::text, 0));
    perform nudge_private.vault_check_daily_changes(new.user_id);
    new.updated_at = now();
  else
    new.updated_at = old.updated_at;
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.vault_credentials_before_update() from public;

-- Writes the log line for a save, a replacement and a removal. Runs with the rights of its
-- owner, because nobody else may write to the log.
create function nudge_private.vault_credentials_log() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into nudge.vault_log (user_id, credential_id, site, event)
    values (new.user_id, new.id, new.site, 'saved');
  elsif tg_op = 'UPDATE' then
    if new.sealed is distinct from old.sealed or new.key_id is distinct from old.key_id then
      insert into nudge.vault_log (user_id, credential_id, site, event)
      values (new.user_id, new.id, new.site, 'replaced');
    end if;
  elsif tg_op = 'DELETE' then
    -- When the whole account is being deleted, its log goes with it: nothing to add.
    if exists (select 1 from auth.users u where u.id = old.user_id) then
      insert into nudge.vault_log (user_id, credential_id, site, event)
      values (old.user_id, old.id, old.site, 'removed');
    end if;
  end if;
  return null;
end;
$$;
revoke all on function nudge_private.vault_credentials_log() from public;

create trigger vault_credentials_before_insert before insert on nudge.vault_credentials
  for each row execute function nudge_private.vault_credentials_before_insert();
create trigger vault_credentials_before_update before update on nudge.vault_credentials
  for each row execute function nudge_private.vault_credentials_before_update();
create trigger vault_credentials_log after insert or update or delete on nudge.vault_credentials
  for each row execute function nudge_private.vault_credentials_log();

-- ---------------------------------------------------------------------------
-- Access: closed first, then explicit grants, column by column.
-- ---------------------------------------------------------------------------
alter table nudge.vault_credentials enable row level security;
alter table nudge.vault_log enable row level security;
revoke all on nudge.vault_credentials, nudge.vault_log
  from public, anon, authenticated, service_role;

-- Everything except `sealed` can be read: by the student for their own rows (the policy
-- below), and by the worker for all rows, to know which sites a student has a login for.
grant select (id, user_id, site, username_hint, key_id, created_at, updated_at, last_used_at)
  on nudge.vault_credentials to authenticated, service_role;
-- A student saves a login (user_id is always their own: it is not in this list, so the
-- default auth.uid() applies), replaces what is sealed, or removes the row.
grant insert (id, site, username_hint, sealed, key_id) on nudge.vault_credentials to authenticated;
grant update (username_hint, sealed, key_id) on nudge.vault_credentials to authenticated;
grant delete on nudge.vault_credentials to authenticated;

create policy "Students read their own saved logins" on nudge.vault_credentials
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students save their own logins" on nudge.vault_credentials
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students replace their own saved logins" on nudge.vault_credentials
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students remove their own saved logins" on nudge.vault_credentials
  for delete to authenticated using (user_id = (select auth.uid()));

-- The log: read only.
grant select on nudge.vault_log to authenticated, service_role;
create policy "Students read their own vault log" on nudge.vault_log
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Use: the worker asks for one sealed login of one student, for one stated purpose. The log
-- line and the sealed login come from the same call, in one transaction. A call that is
-- refused raises an error, so it logs nothing and returns nothing.
--   p_user_id   the student the worker is doing this job for. A login of anyone else is
--               treated as not existing.
--   p_key_ids   the ids of the private keys the worker holds. A login sealed with another
--               key is refused here, before a use is logged that could not have happened.
--   p_application_id   required for 'apply', and always an application of that student.
-- ---------------------------------------------------------------------------
create function nudge.vault_open(
  p_credential_id uuid,
  p_user_id uuid,
  p_purpose text,
  p_key_ids text[],
  p_application_id uuid default null
) returns table (id uuid, user_id uuid, site text, sealed text, key_id text)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_login nudge.vault_credentials%rowtype;
  v_banned_until timestamptz;
begin
  if p_purpose is null or p_purpose not in ('apply', 'create_account', 'check_login') then
    raise exception 'Invalid purpose' using errcode = '22023';
  end if;
  if p_user_id is null or p_key_ids is null then
    raise exception 'The student and the key ids are required' using errcode = '22023';
  end if;
  if p_purpose = 'apply' and p_application_id is null then
    raise exception 'A use to apply needs its application' using errcode = '22023';
  end if;

  -- Locks are taken in the order an account deletion takes them: the account first, then
  -- the login. The other way round, a deletion at the same moment could deadlock with this.
  select u.banned_until into v_banned_until from auth.users u
  where u.id = p_user_id for key share;
  if not found then
    return;
  end if;
  -- Nothing is done in the name of a blocked account.
  if v_banned_until is not null and v_banned_until > now() then
    raise exception 'That account is blocked' using errcode = '42501';
  end if;

  select c.* into v_login from nudge.vault_credentials c
  where c.id = p_credential_id and c.user_id = p_user_id for update;
  if not found then
    return;
  end if;

  if not (v_login.key_id = any (p_key_ids)) then
    raise exception 'Sealed with a key the worker does not hold' using errcode = '42501';
  end if;

  -- A use can only be tied to an application of the same student.
  if p_application_id is not null and not exists (
    select 1 from nudge.applications a
    where a.id = p_application_id and a.user_id = v_login.user_id
  ) then
    raise exception 'That application is not this student''s' using errcode = '42501';
  end if;

  insert into nudge.vault_log (user_id, credential_id, site, event, purpose, application_id)
  values (v_login.user_id, v_login.id, v_login.site, 'used', p_purpose, p_application_id);
  update nudge.vault_credentials c set last_used_at = now() where c.id = v_login.id;

  return query select v_login.id, v_login.user_id, v_login.site, v_login.sealed, v_login.key_id;
end;
$$;
revoke execute on function nudge.vault_open(uuid, uuid, text, text[], uuid)
  from public, anon, authenticated;
grant execute on function nudge.vault_open(uuid, uuid, text, text[], uuid) to service_role;
