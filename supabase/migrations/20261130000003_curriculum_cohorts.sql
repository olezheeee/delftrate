-- DelftRate schema: courses that only newer cohorts took.
--
-- The CSE curriculum changed in 2026-2027. A course new in that curriculum has first_cohort
-- 2026: only students who started in 2026 or later may rate it. Null means every cohort took
-- it. The data files set it (firstCohort in data/courses/*.json) through the course import.
--
-- A student's cohort is 2026 - (year - 1) during academic year 2026-2027 (the same as
-- studentCohort() in lib/academic-year.ts). A new academic year must update that constant
-- here and there, together with the calendar.
--
-- Signed-in users read courses with the table-wide grant, so they see the new column; the
-- column grant of anon (five columns) is left as it is.
--
-- A student can no longer change their own year. The rating rules (course_finished_for and
-- course_in_curriculum_for) trust profiles.year, and the access rules of the first release
-- let a user update it through the API: PATCH /rest/v1/profiles {"year": 5} would have
-- unlocked every course. The column grant and the update policy go; the year is set once,
-- when the profile is made (insert), and a change goes through an admin with the service role.
-- The app only ever inserts profiles (app/account/actions.ts, app/(auth)/actions.ts).
alter table public.courses
  add column first_cohort smallint check (first_cohort between 2000 and 2100);

revoke update (year) on public.profiles from authenticated;
drop policy "Users update their own profile" on public.profiles;

-- True when the course belongs to the student's curriculum: it has no first_cohort, or the
-- student's cohort is at least that. False when the course or the student does not exist.
create function private.course_in_curriculum_for(p_course_id uuid, p_user uuid)
returns boolean
language plpgsql stable
set search_path = ''
as $$
declare
  c_cohort_year constant smallint := 2026; -- the cohort of year-1 students in 2026-2027
  v_found boolean;
  v_first_cohort smallint;
  v_student_year smallint;
begin
  select true, c.first_cohort into v_found, v_first_cohort
  from public.courses c where c.id = p_course_id;
  select u.year into v_student_year
  from public.profiles u where u.id = p_user;

  if v_found is null or v_student_year is null then
    return false;
  end if;
  return v_first_cohort is null or c_cohort_year - (v_student_year - 1) >= v_first_cohort;
end;
$$;
revoke execute on function private.course_in_curriculum_for(uuid, uuid) from public;

-- Same as before, with one more check after the programme check: the course must belong to the
-- student's curriculum, so a student who will never be allowed is not told to wait.
create or replace function public.submit_rating(
  p_course_id uuid,
  p_professor_id uuid,
  p_difficulty numeric,
  p_exam_level numeric,
  p_interest numeric,
  p_engagement numeric,
  p_understanding numeric,
  p_approachability numeric
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_values numeric[] := array[
    p_difficulty, p_exam_level, p_interest,
    p_engagement, p_understanding, p_approachability
  ];
begin
  if v_user is null then
    raise exception 'Sign in to rate a course.' using errcode = '42501';
  end if;

  if p_course_id is null or p_professor_id is null
     or array_position(v_values, null) is not null then
    raise exception 'A rating needs a course, a professor and all six values.'
      using errcode = '23502';
  end if;

  if exists (select 1 from unnest(v_values) as v where not private.is_rating_value(v)) then
    raise exception 'Every value must be between 0 and 10, in steps of 0.5.'
      using errcode = '23514';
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

  if not private.course_in_curriculum_for(p_course_id, v_user) then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  end if;

  -- Only a course that has finished for this student, judged by today's date in Amsterdam.
  if not private.course_finished_for(
    p_course_id, v_user, (now() at time zone 'Europe/Amsterdam')::date
  ) then
    raise exception 'You can rate this course once it has finished.' using errcode = '42501';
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

  insert into public.subject_ratings as r
    (user_id, course_id, difficulty, exam_level, interest)
  values
    (v_user, p_course_id, p_difficulty, p_exam_level, p_interest)
  on conflict (user_id, course_id) do update set
    difficulty = excluded.difficulty,
    exam_level = excluded.exam_level,
    interest = excluded.interest,
    updated_at = now();

  insert into public.professor_ratings as r
    (user_id, course_id, professor_id, engagement, understanding, approachability)
  values
    (v_user, p_course_id, p_professor_id, p_engagement, p_understanding, p_approachability)
  on conflict (user_id, course_id, professor_id) do update set
    engagement = excluded.engagement,
    understanding = excluded.understanding,
    approachability = excluded.approachability,
    updated_at = now();
end;
$$;
grant execute on function public.submit_rating(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric)
  to authenticated;
