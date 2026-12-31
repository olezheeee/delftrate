// A throwaway Postgres for tests, built from the real migration files.
//
// PGlite is Postgres compiled to run inside Node, so the tests need no Docker and no
// Supabase project. The prelude below recreates the parts of a Supabase project the
// migrations rely on: the API roles, auth.users and auth.uid().
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const SUPABASE_DIR = join(import.meta.dirname, "..");

// Like a Supabase project, new tables and functions in public start out open to the API
// roles. The migrations have to close them, and the tests prove that they do.
const PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    -- A requested new address waits here until it is confirmed ('' when there is none).
    email_change text default '',
    encrypted_password text,
    email_confirmed_at timestamptz,
    -- A blocked account: blocked until this moment (null when not blocked).
    banned_until timestamptz
  );
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid;
  $$;

  -- Stand-ins for Supabase Auth's sessions and their refresh tokens (the real tables are
  -- richer). The column types are those of a hosted project: refreshed_at has no time zone.
  -- Like there, the API roles get nothing on them.
  create table auth.sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz default now(),
    refreshed_at timestamp,
    not_after timestamptz
  );
  create table auth.refresh_tokens (
    id bigint generated always as identity primary key,
    session_id uuid references auth.sessions (id) on delete cascade,
    token text
  );

  -- Stand-ins for what hosted Supabase provides in its storage schema (the real tables are
  -- richer). Row level security on buckets and objects is already enabled there, so it is
  -- enabled here.
  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[],
    created_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  -- Like Supabase's: the path segments without the last one ('a/b/c.pdf' gives {a,b}).
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:greatest(cardinality(string_to_array(name, '/')) - 1, 0)];
  $$;
  -- Hosted Supabase grants everything on both tables to all three API roles, anon included,
  -- and leaves the rest to row level security. The same here, so a test of what a signed-out
  -- visitor may do tests the policies, not a missing grant. (The default privileges below
  -- do not cover this schema.)
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.buckets, storage.objects to anon, authenticated, service_role;

  -- A stand-in for Supabase Vault (the supabase_vault extension, schema vault), with the
  -- real function signatures. The real one encrypts what it stores, with a key that is not in
  -- the database; this one keeps the text as it is. Like there, the API roles get nothing.
  create schema vault;
  revoke all on schema vault from public;
  create table vault.secrets (
    id uuid primary key default gen_random_uuid(),
    name text unique,
    description text not null default '',
    secret text not null,
    key_id uuid,
    nonce bytea,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  revoke all on vault.secrets from public;
  create function vault.create_secret(
    new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null
  ) returns uuid language plpgsql as $$
  declare v_id uuid;
  begin
    insert into vault.secrets (secret, name, description, key_id)
    values (new_secret, new_name, coalesce(new_description, ''), new_key_id)
    returning id into v_id;
    return v_id;
  end;
  $$;
  create function vault.update_secret(
    secret_id uuid, new_secret text default null, new_name text default null,
    new_description text default null, new_key_id uuid default null
  ) returns void language plpgsql as $$
  begin
    update vault.secrets s set
      secret = coalesce(new_secret, s.secret),
      name = coalesce(new_name, s.name),
      description = coalesce(new_description, s.description),
      key_id = coalesce(new_key_id, s.key_id),
      updated_at = now()
    where s.id = update_secret.secret_id;
  end;
  $$;
  create view vault.decrypted_secrets as
    select s.id, s.name, s.description, s.secret, s.secret as decrypted_secret, s.key_id, s.nonce,
      s.created_at, s.updated_at
    from vault.secrets s;
  revoke all on vault.decrypted_secrets from public;
  revoke execute on all functions in schema vault from public;

  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export function migrationFiles(): string[] {
  const dir = join(SUPABASE_DIR, "migrations");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => join(dir, name));
}

// `before`: apply only the migrations whose file name sorts before this one (for tests that
// set something up before a migration runs). `only`: apply only the migrations whose file
// name it accepts (for tests that compare the database with and without some migrations).
export async function createTestDatabase(
  options: { seed?: boolean; before?: string; only?: (fileName: string) => boolean } = {},
): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(PRELUDE);
  for (const file of migrationFiles()) {
    if (options.before && basename(file) >= options.before) break;
    if (options.only && !options.only(basename(file))) continue;
    await db.exec(readFileSync(file, "utf8"));
  }
  if (options.seed) {
    await db.exec(readFileSync(join(SUPABASE_DIR, "seed.sql"), "utf8"));
  }
  return db;
}

// Runs `run` the way the API would for this caller: as the signed-in user with this id, or
// as a signed-out visitor when the id is null. Changes are kept when `run` succeeds and
// rolled back when it throws.
export async function as<T>(
  db: PGlite,
  userId: string | null,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      userId ? JSON.stringify({ sub: userId, role: "authenticated" }) : "",
    ]);
    return run(tx);
  });
}

// Creates an account with a profile, as the owner of the database (no access rules apply).
export async function createUser(
  db: PGlite,
  user: { programme: "AE" | "CSE"; year?: number; admin?: boolean },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users default values returning id",
  );
  const id = rows[0].id;
  await db.query(
    "insert into public.profiles (id, programme_id, year, is_admin) values ($1, $2, $3, $4)",
    [id, user.programme, user.year ?? 1, user.admin ?? false],
  );
  return id;
}
