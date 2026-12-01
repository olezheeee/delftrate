-- DelftRate schema, part 30: students who voted in person.
--
-- Some students give their ratings in person, and an admin enters them as manual votes. They
-- have no account, so the "students" total on the home page left them out. An admin now sets
-- how many such students there are, and site_totals() adds that number to the registered
-- accounts.
--
--   1. in_person_voters: one row with the number. Admins read it; the only way to change it
--      is set_in_person_voters(), which checks the count the admin's slider showed.
--   2. in_person_voter_changes: who changed the number, when, from what to what.
--   3. site_totals(): students = registered accounts + in-person voters.
--   4. admin_change_log(): also lists the changes of this number (kind 'in_person') and names
--      the part of a manual vote change (20261201000001_part_manual_votes.sql).

create table public.in_person_voters (
  -- One row only: the key can only be true.
  id boolean primary key default true check (id),
  count integer not null default 0 check (count between 0 and 1000)
);
insert into public.in_person_voters (id, count) values (true, 0);

create table public.in_person_voter_changes (
  id bigint generated always as identity primary key,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now(),
  old_count integer not null,
  new_count integer not null
);
create index in_person_voter_changes_changed_at_idx
  on public.in_person_voter_changes (changed_at desc);

create function private.log_in_person_voters_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.in_person_voter_changes (changed_by, old_count, new_count)
  values ((select auth.uid()), old.count, new.count);
  return null;
end;
$$;

create trigger in_person_voters_log_change
  after update of count on public.in_person_voters
  for each row
  when (old.count is distinct from new.count)
  execute function private.log_in_person_voters_change();

alter table public.in_person_voters enable row level security;
alter table public.in_person_voter_changes enable row level security;
revoke all on public.in_person_voters from anon, authenticated;
revoke all on public.in_person_voter_changes from anon, authenticated;
grant select on public.in_person_voters to authenticated;
grant select on public.in_person_voter_changes to authenticated;

create policy "Admins read the in-person voters" on public.in_person_voters for select
  to authenticated using ((select public.is_admin()));
create policy "Admins read the in-person voter log" on public.in_person_voter_changes for select
  to authenticated using ((select public.is_admin()));

-- Sets the number of students who voted in person. Admins only. The write happens only when
-- the stored number is still the one the admin's page showed (p_expected_count); otherwise
-- nothing is written or logged and the error is PT409, as for manual votes.
-- Security definer, because the table has no write privileges for the API roles; the admin
-- check is therefore the first thing it does.
create function public.set_in_person_voters(p_expected_count integer, p_count integer)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can change this.' using errcode = '42501';
  end if;
  if p_expected_count is null or p_count is null then
    raise exception 'Both numbers are required.' using errcode = '23502';
  end if;

  update public.in_person_voters v
  set count = p_count
  where v.count = p_expected_count;

  if not found then
    raise exception 'Someone else changed this number in the meantime.' using errcode = 'PT409';
  end if;
end;
$$;
revoke all on function public.set_in_person_voters(integer, integer) from public, anon;
grant execute on function public.set_in_person_voters(integer, integer) to authenticated;

-- The totals of the home page. Votes and courses as before (20261127000001_site_totals.sql);
-- students are the accounts that finished registering plus the students who voted in person.
create or replace function public.site_totals()
returns table (votes integer, students integer, courses integer)
language sql stable security definer
set search_path = ''
as $$
  select
    (
      (select coalesce(sum(least(s.difficulty_votes, s.exam_level_votes, s.interest_votes)), 0)
         from private.subject_stats s)
      + (select coalesce(sum(least(p.engagement_votes, p.understanding_votes, p.approachability_votes)), 0)
           from private.professor_stats p
          where not p.hidden)
    )::integer,
    (
      (select count(*) from public.profiles)
      + coalesce((select v.count from public.in_person_voters v), 0)
    )::integer,
    (select count(*) from public.courses)::integer;
$$;

-- The change log, with two additions: a vote change of a part carries the part's id and name
-- (the name is null when the part is gone), and the changes of the in-person voters are a
-- third kind, 'in_person', with only the old and the new number. Those belong to no course,
-- so a list for one course leaves them out. The return type changes, so the function is
-- replaced.
drop function public.admin_change_log(uuid, integer);

create function public.admin_change_log(
  p_course_id uuid default null,
  p_limit integer default 200
)
returns table (
  kind text,
  changed_at timestamptz,
  changed_by_email text,
  course_id uuid,
  course_code text,
  professor_id uuid,
  professor_name text,
  criterion public.criterion,
  value smallint,
  old_count smallint,
  new_count smallint,
  hidden boolean,
  part_id uuid,
  part_name text
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read this.' using errcode = '42501';
  end if;

  return query
  select
    l.kind, l.changed_at, u.email::text, l.course_id, c.code, l.professor_id, pr.name,
    l.criterion, l.value, l.old_count, l.new_count, l.hidden, l.part_id, pt.name
  from (
    select
      'votes'::text as kind, v.changed_at, v.changed_by, v.id as sort_id,
      v.course_id, v.professor_id, v.criterion, v.value, v.old_count, v.new_count,
      null::boolean as hidden, v.part_id
    from public.manual_vote_changes v
    where p_course_id is null or v.course_id = p_course_id
    union all
    select
      'visibility'::text, h.changed_at, h.changed_by, h.id,
      null::uuid, h.professor_id, null::public.criterion, null::smallint, null::smallint,
      null::smallint, h.hidden, null::uuid
    from public.professor_visibility_changes h
    where p_course_id is null
      or exists (
        select 1 from public.course_professors cp
        where cp.course_id = p_course_id and cp.professor_id = h.professor_id
      )
    union all
    select
      'in_person'::text, i.changed_at, i.changed_by, i.id,
      null::uuid, null::uuid, null::public.criterion, null::smallint, i.old_count::smallint,
      i.new_count::smallint, null::boolean, null::uuid
    from public.in_person_voter_changes i
    where p_course_id is null
  ) l
  left join auth.users u on u.id = l.changed_by
  left join public.courses c on c.id = l.course_id
  left join public.professors pr on pr.id = l.professor_id
  left join public.course_parts pt on pt.id = l.part_id
  order by l.changed_at desc, l.sort_id desc
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
end;
$$;
revoke all on function public.admin_change_log(uuid, integer) from public, anon;
grant execute on function public.admin_change_log(uuid, integer) to authenticated;
