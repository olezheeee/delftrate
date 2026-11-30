-- DelftRate schema: a course can be rated only once it has finished for the student.
--
-- The rule (the same as courseFinished() in lib/academic-year.ts):
--   * a course of an earlier year than the student's year can be rated;
--   * a course of a later year cannot;
--   * a course of the student's own year can be rated from the day after the exam week of
--     its last quarter. A course with no quarters, or a day outside the 2026-2027 calendar,
--     cannot be rated yet, because we cannot tell when it finishes.
-- Days are calendar days in Europe/Amsterdam.
--
-- This migration only adds the helper functions. The rating functions (submit_rating and
-- submit_part_rating) start using the rule in 20261130230003_curriculum_cohorts.sql, which
-- adds the curriculum part of it. It runs after the course parts migrations
-- (20261130220001-3) on purpose: 20261130220002 replaces submit_rating, and a rating rule
-- written before it would be lost.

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

-- The rating functions are security definer and run as their owner, which can call these
-- directly. Nobody else needs them.
revoke execute on function private.quarter_finished_on(smallint) from public;
revoke execute on function private.course_finished_for(uuid, uuid, date) from public;
