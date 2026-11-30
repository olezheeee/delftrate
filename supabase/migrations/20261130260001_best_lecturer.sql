-- DelftRate schema, part 21: the best lecturer of a course taught in parallel.
--
-- In Calculus I and II many lecturers teach the same material at the same time, and each
-- student follows one of them or goes to several. On such a course a student chooses the
-- best lecturer they have been to, rates that lecturer, and the course page shows how many
-- students chose each lecturer. A course takes part when taught_in_parallel is true. The
-- course data sets the flag (taughtInParallel in data/courses/*.json) through the course
-- import, like first_cohort; nothing in the app changes it.
--
-- A vote is one row per student and course, and it hangs on the student's own rating of
-- that lecturer for that course: the composite foreign key (user_id, course_id,
-- professor_id) points at the primary key of professor_ratings. So a student can only
-- choose a lecturer they have rated, and the vote goes whenever that rating goes. The
-- ratings go in these cases, and the vote with them:
--   * the account is deleted: profiles cascade to subject_ratings, which cascade to
--     professor_ratings (20261124000001, 20261130230002);
--   * the course is deleted: courses cascade to subject_ratings in the same way;
--   * the lecturer's link to the course (course_professors) is deleted: professor_ratings
--     cascade from it;
--   * the course rating goes because the student's last part rating of a course with parts
--     was deleted (20261130220003): the professor ratings go with the subject rating.
-- A lecturer who is hidden keeps their votes, so nothing is lost when an admin hides and
-- shows them again, but a hidden lecturer is not counted and not shown.
--
-- Nobody reads another student's vote, admins included: the table has one select policy,
-- for the student's own row, and no insert, update or delete for anyone. Votes are written
-- only by set_best_professor().
--
-- The counts are shown only when the course has at least min_votes() votes in total. With
-- fewer, a count would reveal the choice of a student whose vote is known (for example
-- when they are the only one who voted). Below that threshold every count is null.

alter table public.courses add column taught_in_parallel boolean not null default false;

create table public.best_professor_votes (
  user_id uuid not null,
  course_id uuid not null,
  professor_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id),
  constraint best_professor_votes_rating_fkey foreign key (user_id, course_id, professor_id)
    references public.professor_ratings (user_id, course_id, professor_id) on delete cascade
);
create index best_professor_votes_course_professor_idx
  on public.best_professor_votes (course_id, professor_id);

alter table public.best_professor_votes enable row level security;

-- Signed-in users may read the table, but the policy below limits them to their own row.
-- No other privilege is granted. The new column of courses needs no grant: signed-in users
-- already have select on the whole table, and anon has select only on a list of columns
-- (20261126000003), which does not include this one.
grant select on public.best_professor_votes to authenticated;

-- Written like the policy of professor_ratings: a hidden lecturer's row is not visible
-- (professors are filtered by their own policy for everyone who is not an admin).
create policy "Users read their own best professor vote"
  on public.best_professor_votes for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.professors p where p.id = professor_id)
  );

-- Chooses the best lecturer of a course for the signed-in student, or changes the choice.
-- The checks follow submit_rating (20261130230003) in the same order and wording.
create function public.set_best_professor(p_course_id uuid, p_professor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_reason text;
begin
  if v_user is null then
    raise exception 'Sign in to rate a course.' using errcode = '42501';
  end if;

  if p_course_id is null or p_professor_id is null then
    raise exception 'A best lecturer vote needs a course and a lecturer.'
      using errcode = '23502';
  end if;

  if not exists (
    select 1
    from public.courses c
    join public.profiles u on u.programme_id = c.programme_id
    where c.id = p_course_id and u.id = v_user
  ) then
    raise exception 'You can rate only courses of your own programme.'
      using errcode = '42501';
  end if;

  -- Today's date in Amsterdam decides; see private.course_rateable_for.
  v_reason := private.course_rateable_for(
    p_course_id, v_user, (now() at time zone 'Europe/Amsterdam')::date
  );
  if v_reason = 'curriculum' then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  elsif v_reason is not null then
    raise exception 'You can rate this course once it has finished.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.courses c where c.id = p_course_id and c.taught_in_parallel
  ) then
    raise exception 'This course does not take a best lecturer vote.' using errcode = '22023';
  end if;

  -- A hidden professor gets the same answer as one who does not teach the course, so the
  -- message does not reveal that the professor exists.
  if not exists (
    select 1
    from public.course_professors cp
    join public.professors pr on pr.id = cp.professor_id
    where cp.course_id = p_course_id
      and cp.professor_id = p_professor_id
      and not pr.hidden
  ) then
    raise exception 'This professor does not teach this course.' using errcode = '23503';
  end if;

  if not exists (
    select 1 from public.professor_ratings r
    where r.user_id = v_user and r.course_id = p_course_id and r.professor_id = p_professor_id
  ) then
    raise exception 'Rate this lecturer before choosing them as the best.'
      using errcode = '22023';
  end if;

  -- Choosing the same lecturer again changes nothing, not even updated_at.
  insert into public.best_professor_votes as v (user_id, course_id, professor_id)
  values (v_user, p_course_id, p_professor_id)
  on conflict (user_id, course_id) do update set
    professor_id = excluded.professor_id,
    updated_at = now()
  where v.professor_id is distinct from excluded.professor_id;
end;
$$;
revoke execute on function public.set_best_professor(uuid, uuid) from public, anon;
grant execute on function public.set_best_professor(uuid, uuid) to authenticated;

-- How many students chose each visible lecturer of a course taught in parallel. Every
-- visible lecturer has a row, also with 0 votes. total is the number of votes on visible
-- lecturers; votes is null on every row while total is below min_votes(). A course that is
-- not taught in parallel, or does not exist, gives no rows.
create function public.best_professor_counts(p_course_id uuid)
returns table (professor_id uuid, votes integer, total integer)
language sql stable security definer
set search_path = ''
as $$
  with per_professor as (
    select cp.professor_id as pid, count(v.user_id)::integer as n
    from public.courses c
    join public.course_professors cp on cp.course_id = c.id
    join public.professors pr on pr.id = cp.professor_id and not pr.hidden
    left join public.best_professor_votes v
      on v.course_id = cp.course_id and v.professor_id = cp.professor_id
    where c.id = p_course_id and c.taught_in_parallel
    group by cp.professor_id
  ),
  summed as (
    select coalesce(sum(n), 0)::integer as t from per_professor
  )
  select
    p.pid,
    case when s.t >= public.min_votes() then p.n end,
    s.t
  from per_professor p
  cross join summed s;
$$;
revoke execute on function public.best_professor_counts(uuid) from public, anon;
grant execute on function public.best_professor_counts(uuid) to authenticated;
