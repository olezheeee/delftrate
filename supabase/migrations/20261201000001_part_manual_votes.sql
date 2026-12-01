-- DelftRate schema, part 29: manual votes for the parts of a course.
--
-- A course with parts is rated per part (part 17), and a course whose parts are separate
-- subjects (AE1110-I, Calculus I) shows each part on its own page with its own subject rating.
-- Manual votes existed only for the course as a whole, so an admin could not enter the votes
-- of one part. This adds them:
--
--   1. part_manual_votes: per part, subject criterion and value, a count. Like manual_votes,
--      but closed further: admins read it, and the only way to write is
--      set_part_manual_votes(), so the expected-count check cannot be skipped.
--   2. The change log (manual_vote_changes) records the part of such a change.
--   3. The averages and counts of a part (private.part_stats, course_part_stats(),
--      calendar_part_scores()) count the part's manual votes together with the student
--      ratings, one vote each, as the course-level averages do.
--
-- The manual votes of a part count for that part only. The rating of the course as a whole
-- keeps its own manual votes (manual_votes without a professor), and the site totals and the
-- ranks read those as before.

create table public.part_manual_votes (
  id bigint generated always as identity primary key,
  part_id uuid not null,
  -- Repeated from the part, so the database checks that the part belongs to the course.
  course_id uuid not null,
  criterion public.criterion not null
    constraint part_manual_votes_subject_criterion
    check (criterion in ('difficulty', 'exam_level', 'interest')),
  value smallint not null check (value between 0 and 10),
  count smallint not null check (count between 0 and 50),
  foreign key (part_id, course_id)
    references public.course_parts (id, course_id) on delete cascade,
  constraint part_manual_votes_one_count_per_value unique (part_id, criterion, value)
);
create index part_manual_votes_course_id_idx on public.part_manual_votes (course_id);

-- The log gets the part. A plain id, like the course and the professor: the log outlives it.
alter table public.manual_vote_changes add column part_id uuid;
create index manual_vote_changes_part_id_idx on public.manual_vote_changes (part_id);

create function private.log_part_manual_vote_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  -- A row that disappears (its part or its course was removed) is logged as a change to zero.
  v_row public.part_manual_votes := case when tg_op = 'DELETE' then old else new end;
  v_old smallint := case when tg_op = 'INSERT' then 0 else old.count end;
  v_new smallint := case when tg_op = 'DELETE' then 0 else new.count end;
begin
  if v_new <> v_old then
    insert into public.manual_vote_changes
      (changed_by, course_id, part_id, criterion, value, old_count, new_count)
    values
      ((select auth.uid()), v_row.course_id, v_row.part_id, v_row.criterion, v_row.value,
       v_old, v_new);
  end if;
  return null;
end;
$$;

create trigger part_manual_votes_log_change
  after insert or update or delete on public.part_manual_votes
  for each row execute function private.log_part_manual_vote_change();

-- Admins read; nobody writes through the API. set_part_manual_votes() below is the one way in.
alter table public.part_manual_votes enable row level security;
revoke all on public.part_manual_votes from anon, authenticated;
grant select on public.part_manual_votes to authenticated;

create policy "Admins read part manual votes" on public.part_manual_votes for select
  to authenticated using ((select public.is_admin()));

-- Sets the number of manual votes of one value for one subject criterion of one part.
-- The same rules as set_manual_votes(): admins only, and the write happens only when the
-- stored count is still the one the admin's editor showed (p_expected_count; a missing row
-- counts as 0). Otherwise nothing is written or logged and the error is PT409.
-- Security definer, because the table has no write privileges for the API roles; the admin
-- check is therefore the first thing it does. The trigger still logs the admin who called it.
create function public.set_part_manual_votes(
  p_part_id uuid,
  p_criterion public.criterion,
  p_value smallint,
  p_expected_count smallint,
  p_count smallint
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course uuid;
begin
  if not public.is_admin() then
    raise exception 'Only admins can change manual votes.' using errcode = '42501';
  end if;
  if p_expected_count is null then
    raise exception 'The count the editor showed is required.' using errcode = '23502';
  end if;

  select cp.course_id into v_course from public.course_parts cp where cp.id = p_part_id;
  if v_course is null then
    raise exception 'This part does not exist.' using errcode = '23503';
  end if;

  if p_expected_count = 0 then
    insert into public.part_manual_votes as m (part_id, course_id, criterion, value, count)
    values (p_part_id, v_course, p_criterion, p_value, p_count)
    on conflict on constraint part_manual_votes_one_count_per_value
    do update set count = excluded.count
    where m.count = 0;
  else
    update public.part_manual_votes m
    set count = p_count
    where m.part_id = p_part_id
      and m.criterion = p_criterion
      and m.value = p_value
      and m.count = p_expected_count;
  end if;

  if not found then
    raise exception 'Someone else changed these votes in the meantime.' using errcode = 'PT409';
  end if;
end;
$$;
revoke all on function public.set_part_manual_votes(uuid, public.criterion, smallint, smallint, smallint)
  from public, anon;
grant execute on function public.set_part_manual_votes(uuid, public.criterion, smallint, smallint, smallint)
  to authenticated;

-- Every subject vote of a part as (part, criterion, value, number of votes).
create view private.part_votes as
  select part_id, 'difficulty'::public.criterion as criterion, difficulty as value, 1 as n
    from public.part_ratings
  union all
  select part_id, 'exam_level', exam_level, 1 from public.part_ratings
  union all
  select part_id, 'interest', interest, 1 from public.part_ratings
  union all
  select part_id, criterion, value, count from public.part_manual_votes;

-- One row per part, also for a part without votes. "votes" is now the smallest of the three
-- counts, the number that decides the minimum, as for a course. Without manual votes that is
-- the number of students who rated the part, as it was. The three counts are new columns at
-- the end.
create or replace view private.part_stats as
  select
    p.id as part_id,
    p.course_id,
    p.name,
    p.position,
    sum(v.value * v.n) filter (where v.criterion = 'difficulty')
      / nullif(sum(v.n) filter (where v.criterion = 'difficulty'), 0) as difficulty,
    sum(v.value * v.n) filter (where v.criterion = 'exam_level')
      / nullif(sum(v.n) filter (where v.criterion = 'exam_level'), 0) as exam_level,
    sum(v.value * v.n) filter (where v.criterion = 'interest')
      / nullif(sum(v.n) filter (where v.criterion = 'interest'), 0) as interest,
    least(
      coalesce(sum(v.n) filter (where v.criterion = 'difficulty'), 0),
      coalesce(sum(v.n) filter (where v.criterion = 'exam_level'), 0),
      coalesce(sum(v.n) filter (where v.criterion = 'interest'), 0)
    )::integer as votes,
    coalesce(sum(v.n) filter (where v.criterion = 'difficulty'), 0)::integer as difficulty_votes,
    coalesce(sum(v.n) filter (where v.criterion = 'exam_level'), 0)::integer as exam_level_votes,
    coalesce(sum(v.n) filter (where v.criterion = 'interest'), 0)::integer as interest_votes
  from public.course_parts p
  left join private.part_votes v on v.part_id = p.id
  group by p.id, p.course_id, p.name, p.position;

-- course_part_stats() also returns the count per criterion, which the admin panel shows next
-- to each average. The return type changes, so the function is replaced.
drop function public.course_part_stats(uuid);

create function public.course_part_stats(p_course_id uuid)
returns table (
  part_id uuid,
  difficulty numeric,
  exam_level numeric,
  interest numeric,
  votes integer,
  enough_votes boolean,
  difficulty_votes integer,
  exam_level_votes integer,
  interest_votes integer
)
language sql stable security definer
set search_path = ''
as $$
  with caller as (select public.is_admin() as is_admin)
  select
    s.part_id,
    case when caller.is_admin or s.votes >= public.min_votes() then s.difficulty end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.exam_level end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.interest end,
    s.votes,
    s.votes >= public.min_votes(),
    s.difficulty_votes,
    s.exam_level_votes,
    s.interest_votes
  from private.part_stats s, caller
  where s.course_id = p_course_id
  order by s.position;
$$;
revoke all on function public.course_part_stats(uuid) from public, anon;
grant execute on function public.course_part_stats(uuid) to authenticated;
