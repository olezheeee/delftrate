-- Nudge: what a student fills in on Day 2 of the build plan (Nudge steps 2.1 to 2.3, 2.8).
-- Runs on a database that has 20261202000001..4 applied. Nothing in DelftRate's own tables
-- or policies changes; degree and year are read from public.profiles as they are.
--
--   * nudge.profiles            skills, languages, availability, target roles, countries
--   * nudge.profile_facts       facts about the student, each with its own id, read from a CV
--                               or typed in, and confirmed by the student before use
--   * nudge.writing_samples     texts the drafting step may learn the student's style from
--   * nudge.aspirational_companies  at most five, one per position 1 to 5
--   * nudge.rules               companies never to apply to, by name as well as by id
--
-- Every new student-owned table follows the rules of 20261202000001: user_id is filled from
-- the signed-in user, row level security is on, and a student reads and changes only their
-- own rows.

-- ---------------------------------------------------------------------------
-- Profile columns. Lists are bounded so a profile can never grow without limit.
-- Countries are ISO 3166-1 alpha-2 codes in capitals.
-- ---------------------------------------------------------------------------
alter table nudge.profiles
  add column skills text[] not null default '{}'
    check (cardinality(skills) <= 60),
  add column languages text[] not null default '{}'
    check (cardinality(languages) <= 20),
  add column availability text
    check (char_length(availability) <= 500),
  add column target_roles text[] not null default '{}'
    check (cardinality(target_roles) <= 20),
  add column countries text[] not null default '{}'
    check (cardinality(countries) <= 60
      and array_to_string(countries, ',') ~ '^([A-Z]{2}(,|$))*$'),
  -- Set when the student finishes onboarding; null means onboarding is still to do.
  add column onboarded_at timestamptz;

-- profile_facts links to the CV it was read from. A plain link to a document id would let
-- a student attach a fact to another student's document (foreign key checks bypass row
-- level security), so the link is on (id, user_id), as elsewhere in the schema.
alter table nudge.documents add constraint documents_id_user_id_key unique (id, user_id);

create table nudge.profile_facts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('education', 'experience', 'project', 'skill',
    'language', 'achievement', 'certificate', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  source text not null default 'manual' check (source in ('cv', 'manual', 'linkedin')),
  document_id uuid,
  -- Null until the student confirms the fact. Only confirmed facts are used in drafts.
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, user_id) references nudge.documents (id, user_id)
    on delete set null (document_id)
);
create index profile_facts_user_id_idx on nudge.profile_facts (user_id);

create table nudge.writing_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index writing_samples_user_id_idx on nudge.writing_samples (user_id);

-- At most five: position runs from 1 to 5 and is unique per student, so a sixth row has
-- nowhere to go. company_id is set when the company is in the shared list; company_name is
-- always filled, so a company that is not in the list can still be picked.
create table nudge.aspirational_companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  company_id uuid references nudge.companies (id) on delete set null,
  company_name text not null check (char_length(btrim(company_name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, position)
);
create unique index aspirational_companies_user_name_idx
  on nudge.aspirational_companies (user_id, lower(btrim(company_name)));

-- Replaces the student's whole list in one transaction, so a failed save never leaves it
-- half written or empty. Security invoker: row level security applies as for any student
-- write, and user_id is filled from the signed-in user by its default.
-- p_companies: [{"company_id": uuid or null, "company_name": text}, ...] in order, at most 5.
create function nudge.set_aspirational_companies(p_companies jsonb) returns void
language plpgsql security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_companies is null or jsonb_typeof(p_companies) <> 'array'
     or jsonb_array_length(p_companies) > 5 then
    raise exception 'Invalid list of companies' using errcode = '22023';
  end if;

  delete from nudge.aspirational_companies a where a.user_id = auth.uid();

  insert into nudge.aspirational_companies (position, company_id, company_name)
  select e.ord::smallint,
         nullif(e.value ->> 'company_id', '')::uuid,
         e.value ->> 'company_name'
  from jsonb_array_elements(p_companies) with ordinality as e(value, ord);
end;
$$;
revoke execute on function nudge.set_aspirational_companies(jsonb) from public, anon;
grant execute on function nudge.set_aspirational_companies(jsonb) to authenticated;

-- Students cannot add rows to the shared companies list, so excluded_company_ids alone
-- could only name companies the server already knows. Names cover the rest.
alter table nudge.rules
  add column excluded_company_names text[] not null default '{}'
    check (cardinality(excluded_company_names) <= 200);

-- ---------------------------------------------------------------------------
-- updated_at, access.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profile_facts', 'writing_samples', 'aspirational_companies']
  loop
    execute format(
      'create trigger set_updated_at before update on nudge.%I
         for each row execute function nudge_private.set_updated_at()', t);
    execute format('alter table nudge.%I enable row level security', t);
    execute format('revoke all on nudge.%I from anon, authenticated', t);
    execute format('grant all on nudge.%I to service_role', t);
    execute format('grant select, insert, update, delete on nudge.%I to authenticated', t);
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
