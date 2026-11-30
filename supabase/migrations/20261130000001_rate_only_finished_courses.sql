-- DelftRate schema: a course can be rated only once it has finished for the student.
--
-- The rule (the same as courseFinished() in lib/academic-year.ts):
--   * a course of an earlier year than the student's year can be rated;
--   * a course of a later year cannot;
--   * a course of the student's own year can be rated from the day after the exam week of
--     its last quarter. A course with no quarters, or a day outside the 2026-2027 calendar,
--     cannot be rated yet, because we cannot tell when it finishes.
-- Days are calendar days in Europe/Amsterdam.

-- The first day a course whose last quarter is q counts as finished: the day after the exam
-- week of that quarter (academic year 2026-2027). Null for any other number.
-- This mirrors lib/academic-year.ts (finishedOn). A new academic year must be added in both
-- places before it starts.
create function private.quarter_finished_on(q smallint) returns date
language sql immutable
set search_path = ''
return case q
  when 1 then date '2026-11-07'
  when 2 then date '2027-01-30'
  when 3 then date '2027-04-17'
  when 4 then date '2027-06-26'
end;

-- True when this student may rate this course on p_today (an Amsterdam calendar day).
-- False when the course or the student does not exist.
create function private.course_finished_for(p_course_id uuid, p_user uuid, p_today date)
returns boolean
language plpgsql stable
set search_path = ''
as $$
declare
  v_course_year smallint;
  v_quarters smallint[];
  v_student_year smallint;
begin
  select c.year, c.quarters into v_course_year, v_quarters
  from public.courses c where c.id = p_course_id;
  select u.year into v_student_year
  from public.profiles u where u.id = p_user;

  if v_course_year is null or v_student_year is null or p_today is null then
    return false;
  end if;
  if v_course_year < v_student_year then
    return true;
  end if;
  if v_course_year > v_student_year then
    return false;
  end if;
  -- The student's own year: we need the quarters, and a day inside the calendar we know.
  if coalesce(cardinality(v_quarters), 0) = 0 then
    return false;
  end if;
  -- First day of academic year 2026-2027 and of the next one (same as ACADEMIC_YEAR_2026).
  if p_today < date '2026-08-31' or p_today >= date '2027-08-30' then
    return false;
  end if;
  return p_today >= private.quarter_finished_on((select max(x) from unnest(v_quarters) as x));
end;
$$;

-- submit_rating is security definer and runs as its owner, which can call this directly.
-- Nobody else needs it.
revoke execute on function private.quarter_finished_on(smallint) from public;
revoke execute on function private.course_finished_for(uuid, uuid, date) from public;

-- Saves one complete rating, as before, and now also refuses a course that has not finished
-- for the student. Everything else is unchanged.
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
