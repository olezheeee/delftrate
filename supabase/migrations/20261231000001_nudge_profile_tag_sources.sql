-- Nudge: how a student has each skill and language on their profile (apogee#65): taught to
-- themselves, from a course or a diploma, or from work or a project. The site reads and writes
-- it as the student (apogee lib/profile/).
--
-- A source of a tag that is no longer on the profile is removed by the site, not the database.
-- There is no certificate file yet. Nothing that exists changes. Apply before the Nudge site
-- that uses it is deployed, though the profile page works without it.

create table nudge.profile_tag_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  field text not null check (field in ('skills', 'languages')),
  -- The same rule as the lists in nudge.profiles.
  tag text not null check (nudge_private.text_list_ok(array[tag], 80)),
  -- The tag in lower case, written by the site (tagKey in apogee lib/profile/tagSources.ts).
  -- Not generated with lower(tag): Postgres and JavaScript lower a few letters differently
  -- (a Turkish capital I with a dot, a Greek final sigma), and two tags the site tells apart
  -- would then share one row. Twice the length of a tag, as lowering can add a character.
  tag_key text not null check (nudge_private.text_list_ok(array[tag_key], 160)),
  kind text not null check (kind in ('self_taught', 'course', 'diploma', 'work_project')),
  detail text check (detail is null or nudge_private.text_list_ok(array[detail], 200)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_tag_sources_detail_needed
    check (kind not in ('course', 'work_project') or detail is not null),
  -- Also serves lookups by user.
  unique (user_id, field, tag_key)
);

-- A profile holds at most 60 skills and 20 languages. The cap sits well above 80 because the
-- site saves with "insert ... on conflict (user_id, field, tag_key) do update", whose new row
-- has a new id, so at the cap even a change to an existing row is refused.
create trigger cap_rows_per_student before insert on nudge.profile_tag_sources
  for each row execute function nudge_private.cap_rows_per_student('200');

-- Access: closed first, then what students need.
alter table nudge.profile_tag_sources enable row level security;

revoke all on nudge.profile_tag_sources from public, anon, authenticated;
grant all on nudge.profile_tag_sources to service_role;
grant select, insert, update, delete on nudge.profile_tag_sources to authenticated;

create policy "Students read their own tag sources" on nudge.profile_tag_sources
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students add their own tag sources" on nudge.profile_tag_sources
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students change their own tag sources" on nudge.profile_tag_sources
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own tag sources" on nudge.profile_tag_sources
  for delete to authenticated using (user_id = (select auth.uid()));

comment on table nudge.profile_tag_sources is 'How a student has each skill and language on their Nudge profile (apogee lib/profile/).';
