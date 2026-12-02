-- Nudge schema: the tables of the sister app that shares this Supabase project.
-- Nothing here touches a DelftRate table. Everything starts closed: row level security is on
-- for every table, anon gets nothing, and each grant and policy below is explicit.
--   * nudge          exposed to the Data API (add it to the exposed schemas in the dashboard)
--   * nudge_private  never exposed; helper functions live here

create schema nudge;
create schema nudge_private;
revoke all on schema nudge from public;
revoke all on schema nudge_private from public;
grant usage on schema nudge to authenticated, service_role;

-- No "alter default privileges in schema nudge revoke ...": a per-schema revoke cannot take
-- away anything granted globally, and nothing is granted per schema here, so it would do
-- nothing. Tables and sequences are closed explicitly below, and every function revokes its
-- own execute right (Postgres gives it to public by default).

-- Keeps updated_at honest on every update (an insert takes the default or the value sent).
create function nudge_private.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function nudge_private.set_updated_at() from public;

create type nudge.application_status as enum
  ('saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn');

-- ---------------------------------------------------------------------------
-- Shared tables: the same rows for every student. Students read; only the server
-- (service_role) writes.
-- ---------------------------------------------------------------------------
create table nudge.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text unique,
  website text,
  linkedin_url text,
  country char(2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table nudge.job_sources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  kind text check (kind in ('aggregator', 'scraper', 'email_alert', 'manual')),
  base_url text,
  created_at timestamptz not null default now()
);

create table nudge.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references nudge.companies (id) on delete set null,
  source_id uuid references nudge.job_sources (id) on delete set null,
  external_id text,
  url text,
  title text not null,
  location text,
  country char(2),
  posted_at timestamptz,
  closes_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'closed')),
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, external_id)
);
create index jobs_company_id_idx on nudge.jobs (company_id);

create table nudge.curated_items (
  id uuid primary key default gen_random_uuid(),
  kind text check (kind in ('event', 'mentorship', 'competition', 'sponsor', 'graduate_scheme',
    'research_programme', 'niche_employer', 'grant')),
  title text not null,
  url text,
  -- A DelftRate programme id, kept as plain text on purpose: no link to DelftRate tables.
  programme_id text,
  company_id uuid references nudge.companies (id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  details jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index curated_items_company_id_idx on nudge.curated_items (company_id);

-- ---------------------------------------------------------------------------
-- Student-owned tables. Every row belongs to one user (user_id, filled from the
-- signed-in user). The (id, user_id) unique keys exist for the composite foreign keys
-- below: foreign key checks bypass row level security, so a plain link to an id could
-- attach a student's row to another student's application or contact.
-- ---------------------------------------------------------------------------
create table nudge.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table nudge.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id uuid references nudge.companies (id) on delete set null,
  full_name text not null,
  email text,
  linkedin_url text,
  role_title text,
  relationship text,
  status text,
  last_contact_at timestamptz,
  next_step text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table nudge.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  job_id uuid references nudge.jobs (id) on delete set null,
  company_id uuid references nudge.companies (id) on delete set null,
  title text,
  -- Free text, for applications entered by hand without a company row.
  company_name text,
  status nudge.application_status not null default 'saved',
  channel text,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index applications_user_job_idx on nudge.applications (user_id, job_id)
  where job_id is not null;

create table nudge.application_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  application_id uuid not null,
  kind text not null,
  occurred_at timestamptz not null default now(),
  details jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (application_id, user_id) references nudge.applications (id, user_id) on delete cascade
);
create index application_events_application_idx on nudge.application_events (application_id);

-- Deleting the application or contact only clears the link (never user_id).
create table nudge.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  location text,
  source text not null default 'own' check (source in ('own', 'google', 'outlook')),
  external_id text,
  application_id uuid,
  contact_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (application_id, user_id) references nudge.applications (id, user_id)
    on delete set null (application_id),
  foreign key (contact_id, user_id) references nudge.contacts (id, user_id)
    on delete set null (contact_id)
);

create table nudge.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text check (kind in ('cv', 'linkedin_export', 'generated', 'other')),
  -- Always inside the owner's own folder of the storage bucket.
  storage_path text not null unique check (storage_path like user_id::text || '/%'),
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  application_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (application_id, user_id) references nudge.applications (id, user_id)
    on delete set null (application_id)
);

create table nudge.answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question text not null,
  answer text not null,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table nudge.rules (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  auto_apply boolean not null default false,
  paused boolean not null default false,
  min_match_score smallint check (min_match_score between 0 and 100),
  daily_cap smallint not null default 5 check (daily_cap between 0 and 50),
  excluded_company_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Credentials (passwords, OAuth tokens) are never stored here.
create table nudge.linked_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text check (provider in ('google', 'microsoft', 'linkedin', 'portal')),
  account_label text,
  status text,
  scopes text[] not null default '{}',
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only for students: they can add and read lines, never change or remove them.
create table nudge.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null default 'student' check (actor in ('student', 'system')),
  action text not null,
  subject_type text,
  subject_id text,
  details jsonb
);

create index contacts_user_id_idx on nudge.contacts (user_id);
create index applications_user_id_idx on nudge.applications (user_id);
create index application_events_user_id_idx on nudge.application_events (user_id);
create index calendar_events_user_id_idx on nudge.calendar_events (user_id);
create index documents_user_id_idx on nudge.documents (user_id);
create index answers_user_id_idx on nudge.answers (user_id);
create index linked_accounts_user_id_idx on nudge.linked_accounts (user_id);
create index activity_log_user_id_idx on nudge.activity_log (user_id);

-- ---------------------------------------------------------------------------
-- updated_at is set by the database on every update.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['companies', 'jobs', 'curated_items', 'profiles', 'contacts',
    'applications', 'application_events', 'calendar_events', 'documents', 'answers',
    'rules', 'linked_accounts']
  loop
    execute format(
      'create trigger set_updated_at before update on nudge.%I
         for each row execute function nudge_private.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Access: closed first, then explicit grants and one policy per command.
-- ---------------------------------------------------------------------------
alter table nudge.companies enable row level security;
alter table nudge.job_sources enable row level security;
alter table nudge.jobs enable row level security;
alter table nudge.curated_items enable row level security;
alter table nudge.profiles enable row level security;
alter table nudge.contacts enable row level security;
alter table nudge.applications enable row level security;
alter table nudge.application_events enable row level security;
alter table nudge.calendar_events enable row level security;
alter table nudge.documents enable row level security;
alter table nudge.answers enable row level security;
alter table nudge.rules enable row level security;
alter table nudge.linked_accounts enable row level security;
alter table nudge.activity_log enable row level security;

revoke all on all tables in schema nudge from anon, authenticated;
revoke all on all sequences in schema nudge from anon, authenticated;

-- The server worker writes with service_role (which also skips row level security).
grant all on all tables in schema nudge to service_role;
grant all on all sequences in schema nudge to service_role;

-- Shared tables: students read everything, change nothing.
grant select on nudge.companies, nudge.job_sources, nudge.jobs, nudge.curated_items
  to authenticated;

create policy "Students read companies" on nudge.companies
  for select to authenticated using (true);
create policy "Students read job sources" on nudge.job_sources
  for select to authenticated using (true);
create policy "Students read jobs" on nudge.jobs
  for select to authenticated using (true);
create policy "Students read curated items" on nudge.curated_items
  for select to authenticated using (true);

-- Student-owned tables with a user_id: full control of their own rows only.
grant select, insert, update, delete on
  nudge.contacts, nudge.applications, nudge.application_events, nudge.calendar_events,
  nudge.documents, nudge.answers, nudge.rules, nudge.linked_accounts
  to authenticated;

do $$
declare t text;
begin
  foreach t in array array['contacts', 'applications', 'application_events', 'calendar_events',
    'documents', 'answers', 'rules', 'linked_accounts']
  loop
    execute format('create policy "Students read their own rows" on nudge.%I
      for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "Students create their own rows" on nudge.%I
      for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Students update their own rows" on nudge.%I
      for update to authenticated using (user_id = (select auth.uid()))
      with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Students delete their own rows" on nudge.%I
      for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Profiles: keyed on id, and never deleted by the student.
grant select, insert, update on nudge.profiles to authenticated;
create policy "Students read their own profile" on nudge.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Students create their own profile" on nudge.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "Students update their own profile" on nudge.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Activity log: read and add only, and only as the student.
grant select, insert on nudge.activity_log to authenticated;
create policy "Students read their own activity" on nudge.activity_log
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students add their own activity" on nudge.activity_log
  for insert to authenticated
  with check (user_id = (select auth.uid()) and actor = 'student');
-- The identity column needs no grant on its sequence: Postgres does not check it for
-- identity columns, so students get no sequence rights at all.
