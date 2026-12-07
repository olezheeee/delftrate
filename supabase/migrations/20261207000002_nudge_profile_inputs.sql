-- Nudge: what a student fills in on Day 2 of the build plan (Nudge steps 2.1 to 2.3, 2.8).
-- Runs after 20261207000001. Nothing in DelftRate's own tables or policies changes; degree
-- and year are read from public.profiles as they are.
--
--   * nudge.profiles            skills, languages, availability, target roles, countries
--   * nudge.profile_facts       facts about the student, each with its own id, read from a CV
--                               or typed in, and confirmed by the student before use
--   * nudge.writing_samples     texts the drafting step may learn the student's style from
--   * nudge.aspirational_companies  at most five, one per position 1 to 5
--   * nudge.rules               companies never to apply to, by name as well as by id
--   * nudge.answers             the limits of the answer library, which had none
--
-- Every new student-owned table follows the rules of 20261202000001: user_id is filled from
-- the signed-in user, row level security is on, and a student reads and changes only their
-- own rows.
--
-- Students also write here through the API, past the Nudge site's own checks, so every limit
-- the site applies is a check here too. Text limits are on the text as stored, not on a
-- trimmed copy, so spaces around it cannot get past them.
--
-- The checks on columns that were already there (nudge.answers, rules.excluded_company_ids)
-- are tested against the rows that exist, so this migration fails on a database where a row
-- breaks one. Count such rows before pushing; the development project had none on
-- 7 December 2026.

-- ---------------------------------------------------------------------------
-- A list of texts is fine when it is a plain list and every entry is there (not null), has
-- at most p_max characters and matches p_pattern. The default pattern asks for one character
-- that is not white space, so an empty or blank entry is refused. An entry is one line of
-- plain text: no control characters, and none of the invisible characters that hide text or
-- turn its direction around (some of these lists are shown on a public page).
-- Used in check constraints, which run as whoever writes the row: hence the execute right
-- for the student and the server. It reads nothing, so it tells nobody anything.
-- ---------------------------------------------------------------------------
create function nudge_private.text_list_ok(p_list text[], p_max integer, p_pattern text default '\S')
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(array_ndims(p_list), 1) = 1
    and not exists (
      select 1 from unnest(p_list) as e(entry)
      where e.entry is null or char_length(e.entry) > p_max or e.entry !~ p_pattern
        or e.entry ~ '[\u0001-\u001F\u007F-\u009F\u200B\u2028-\u202E\u2060\u2066-\u2069\uFEFF]'
    );
$$;
revoke all on function nudge_private.text_list_ok(text[], integer, text) from public, anon;
grant execute on function nudge_private.text_list_ok(text[], integer, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Profile columns. Lists are bounded in how many entries they hold and in how long each
-- entry is, so a profile can never grow without limit. The entry lengths are those of the
-- Nudge site (LIMITS in lib/profile/types.ts). Countries are ISO 3166-1 alpha-2 codes in
-- capitals.
-- ---------------------------------------------------------------------------
alter table nudge.profiles
  add column skills text[] not null default '{}'
    check (cardinality(skills) <= 60 and nudge_private.text_list_ok(skills, 80)),
  add column languages text[] not null default '{}'
    check (cardinality(languages) <= 20 and nudge_private.text_list_ok(languages, 80)),
  add column availability text
    check (char_length(availability) <= 500),
  add column target_roles text[] not null default '{}'
    check (cardinality(target_roles) <= 20 and nudge_private.text_list_ok(target_roles, 80)),
  add column countries text[] not null default '{}'
    check (cardinality(countries) <= 60
      and nudge_private.text_list_ok(countries, 2, '^[A-Z]{2}$')),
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
  body text not null check (char_length(body) <= 2000 and body ~ '\S'),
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

-- A fact whose text or kind changes is no longer the fact the student confirmed. Whoever
-- changes it, the student or the server, it goes back to unconfirmed, unless the same
-- statement sets confirmed_at itself (the student confirming the new text). Drafts and the
-- public portfolio use confirmed facts only, so neither can show a text nobody confirmed.
create function nudge_private.profile_fact_unconfirm_on_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.body is distinct from old.body or new.kind is distinct from old.kind)
     and new.confirmed_at is not distinct from old.confirmed_at then
    new.confirmed_at = null;
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.profile_fact_unconfirm_on_change() from public;

create trigger profile_fact_unconfirm_on_change before update on nudge.profile_facts
  for each row execute function nudge_private.profile_fact_unconfirm_on_change();

create table nudge.writing_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) <= 200 and title ~ '\S'),
  body text not null check (char_length(body) <= 20000 and body ~ '\S'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index writing_samples_user_id_idx on nudge.writing_samples (user_id);

-- A student keeps at most this many rows in a table: the number is the trigger's argument.
-- Each row is bounded above, and this bounds how many there are, so what the drafting step
-- reads for one student has a limit. It holds for every writer, the server included. Two
-- inserts at once wait for each other. Past the limit: error 54000.
-- Security invoker on purpose: the count runs under row level security, so a student who
-- sends a row with someone else's user_id counts none of that student's rows and learns
-- nothing about them (the row is then refused by its policy), and the lock a student takes
-- is always their own.
create function nudge_private.cap_rows_per_student() returns trigger
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_max integer := tg_argv[0]::integer;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(
    'nudge.cap:' || tg_table_name || ':' || coalesce(auth.uid(), new.user_id)::text, 0));
  execute format('select count(*) from %I.%I t where t.user_id = $1', tg_table_schema, tg_table_name)
    into v_count using new.user_id;
  if v_count >= v_max then
    raise exception 'Too many rows in %', tg_table_name using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.cap_rows_per_student() from public;

create trigger cap_rows_per_student before insert on nudge.profile_facts
  for each row execute function nudge_private.cap_rows_per_student('500');
create trigger cap_rows_per_student before insert on nudge.writing_samples
  for each row execute function nudge_private.cap_rows_per_student('50');

-- At most five: position runs from 1 to 5 and is unique per student, so a sixth row has
-- nowhere to go. company_id is set when the company is in the shared list; company_name is
-- always filled, so a company that is not in the list can still be picked. A company takes
-- one place only, whether it is told apart by its name or by its id.
create table nudge.aspirational_companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  company_id uuid references nudge.companies (id) on delete set null,
  company_name text not null check (char_length(company_name) <= 200 and company_name ~ '\S'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, position)
);
create unique index aspirational_companies_user_name_idx
  on nudge.aspirational_companies (user_id, lower(btrim(company_name)));
create unique index aspirational_companies_user_company_idx
  on nudge.aspirational_companies (user_id, company_id) where company_id is not null;
create index aspirational_companies_company_id_idx on nudge.aspirational_companies (company_id);

-- Replaces the student's whole list in one transaction, so a failed save never leaves it
-- half written or empty. Security invoker: row level security applies as for any student
-- write, and user_id is filled from the signed-in user by its default.
-- p_companies: [{"company_id": uuid or null, "company_name": text}, ...] in order, at most 5.
create function nudge.set_aspirational_companies(p_companies jsonb) returns void
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_companies is null or jsonb_typeof(p_companies) <> 'array'
     or jsonb_array_length(p_companies) > 5 then
    raise exception 'Invalid list of companies' using errcode = '22023';
  end if;

  -- One save at a time per student. Without this, two saves at the same moment (a double
  -- click, two tabs) each delete what they see and then collide on the positions, and one
  -- of them fails. With it the second waits, sees the first one's rows and replaces them.
  perform pg_advisory_xact_lock(hashtextextended('nudge.aspirational:' || v_user::text, 0));

  -- Every entry is an object whose name is a text and whose id is a text or missing; a
  -- number or an object would otherwise be stored as its text.
  if exists (
    select 1 from jsonb_array_elements(p_companies) as e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
       or jsonb_typeof(e.value -> 'company_name') is distinct from 'string'
       or coalesce(jsonb_typeof(e.value -> 'company_id'), 'null') not in ('string', 'null')
  ) then
    raise exception 'Invalid list of companies' using errcode = '22023';
  end if;

  delete from nudge.aspirational_companies a where a.user_id = v_user;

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
    check (cardinality(excluded_company_names) <= 200
      and nudge_private.text_list_ok(excluded_company_names, 200));

-- At most 200 excluded companies in all, as on the Rules screen. The list of ids had no
-- limit of its own.
alter table nudge.rules
  add constraint rules_excluded_company_ids_check
    check (coalesce(array_ndims(excluded_company_ids), 1) = 1
      and array_position(excluded_company_ids, null) is null),
  add constraint rules_excluded_companies_count
    check (cardinality(excluded_company_ids) + cardinality(excluded_company_names) <= 200);

-- ---------------------------------------------------------------------------
-- The answer library (20261202000001) is part of the profile and had no limits. They are
-- those of the Nudge site (LIMITS in lib/profile/types.ts), and at most 500 answers.
-- ---------------------------------------------------------------------------
alter table nudge.answers
  add constraint answers_question_check check (char_length(question) <= 500 and question ~ '\S'),
  add constraint answers_answer_check check (char_length(answer) <= 10000 and answer ~ '\S'),
  add constraint answers_tags_check
    check (cardinality(tags) <= 10 and nudge_private.text_list_ok(tags, 40));

create trigger cap_rows_per_student before insert on nudge.answers
  for each row execute function nudge_private.cap_rows_per_student('500');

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
