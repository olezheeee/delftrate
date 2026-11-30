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
alter table public.courses
  add column first_cohort smallint check (first_cohort between 2000 and 2100);

-- Same as before, with one more check at the top: a course the student's cohort did not take
-- is never finished for them, whatever its year.
create or replace function private.course_finished_for(p_course_id uuid, p_user uuid, p_today date)
returns boolean
language plpgsql stable
set search_path = ''
as $$
declare
  c_cohort_year constant smallint := 2026; -- the cohort of year-1 students in 2026-2027
  v_course_year smallint;
  v_quarters smallint[];
  v_first_cohort smallint;
  v_student_year smallint;
begin
  select c.year, c.quarters, c.first_cohort into v_course_year, v_quarters, v_first_cohort
  from public.courses c where c.id = p_course_id;
  select u.year into v_student_year
  from public.profiles u where u.id = p_user;

  if v_course_year is null or v_student_year is null or p_today is null then
    return false;
  end if;
  if v_first_cohort is not null and c_cohort_year - (v_student_year - 1) < v_first_cohort then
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
