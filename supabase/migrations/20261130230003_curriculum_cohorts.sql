-- DelftRate schema: courses that only newer cohorts took, and electives.
--
-- The CSE curriculum changed in 2026-2027. A course new in that curriculum has first_cohort
-- 2026: students who started in 2026 or later rate it by its own year and quarters. Null
-- means every cohort took it. The data files set it (firstCohort in data/courses/*.json)
-- through the course import.
--
-- A new course may name the old course it replaced (previous_code, previous_year,
-- previous_quarters; the data files say "previously"). A student of an older cohort may rate
-- the new course only when it has such a predecessor, and then it counts as finished by the
-- predecessor's year and quarters, because that is when they took it. Without a predecessor
-- an older cohort may not rate it at all.
--
-- A student's cohort is 2026 - (year - 1) during academic year 2026-2027 (the same as
-- studentCohort() in lib/academic-year.ts). A new academic year must update that constant
-- here and there, together with the calendar.
--
-- is_elective marks electives; their quarters may be the empty list (not known yet). The
-- public calendar shows them apart, so anon may read that column.
--
-- Signed-in users read courses with the table-wide grant, so they see the new columns.
--
-- There is one decision point for a rating: private.course_rateable_for, used by
-- submit_rating and submit_part_rating. It builds on private.quarter_finished_on
-- (20261130230001_rate_only_finished_courses.sql).
--
-- A student can no longer change their own year. The rating rules trust profiles.year, and
-- the access rules of the first release let a user update it through the API:
-- PATCH /rest/v1/profiles {"year": 5} would have unlocked every course. The column grant and
-- the update policy go; the year is set once, when the profile is made (insert), and a change
-- goes through an admin with the service role. The app only ever inserts profiles
-- (app/account/actions.ts, app/(auth)/actions.ts).
--
-- The site has bachelor years only (1 to 3), and the year decides what a student may rate.
-- A user inserts their own profile, so without a limit a year of 4 or 5 would unlock every
-- course.
alter table public.profiles add constraint profiles_year_bachelor check (year between 1 and 3);
alter table public.courses
  add column first_cohort smallint check (first_cohort between 2000 and 2100),
  add column previous_code text,
  add column previous_year smallint check (previous_year between 1 and 5),
  add column previous_quarters smallint[]
    constraint courses_previous_quarters_valid
    check (previous_quarters is null or private.is_quarter_list(previous_quarters)),
  add column is_elective boolean not null default false,
  add constraint courses_previous_complete check (
    (previous_code is null and previous_year is null and previous_quarters is null)
    or (previous_code is not null and previous_year is not null and previous_quarters is not null
        and first_cohort is not null)
  );

-- The public calendar reads courses through a column grant (migration 20261126000003).
grant select (is_elective) on public.courses to anon;

revoke update (year) on public.profiles from authenticated;
drop policy "Users update their own profile" on public.profiles;

-- The finished rule of a course taken in p_course_year during p_quarters, for a student in
-- p_student_year, on p_today: the same as courseFinished() in lib/academic-year.ts, without
-- cohorts. An earlier year is finished, a later one is not, and the student's own year
-- finishes the day after the exam week of its last quarter (none, or a day outside the
-- 2026-2027 calendar, is not finished).
create function private.finished_for_year(
  p_course_year smallint, p_quarters smallint[], p_student_year smallint, p_today date
) returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_course_year is null or p_student_year is null or p_today is null then
    return false;
  end if;
  if p_course_year < p_student_year then
    return true;
  end if;
  if p_course_year > p_student_year then
    return false;
  end if;
  if coalesce(cardinality(p_quarters), 0) = 0 then
    return false;
  end if;
  -- First day of academic year 2026-2027 and of the next one (same as ACADEMIC_YEAR_2026).
  if p_today < date '2026-08-31' or p_today >= date '2027-08-30' then
    return false;
  end if;
  return p_today >= private.quarter_finished_on((select max(x) from unnest(p_quarters) as x));
end;
$$;

-- Null when this student may rate this course on p_today (an Amsterdam calendar day), else
-- the reason:
--   'curriculum'  the student's cohort is older than the course's first_cohort and the course
--                 has no predecessor, so the student never took it;
--   'finished'    the course has not finished for the student yet, or never will this year.
-- A student of an older cohort is judged by the predecessor's year and quarters, everyone
-- else by the course's own. A missing course or student gives 'finished'.
create function private.course_rateable_for(p_course_id uuid, p_user uuid, p_today date)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  c_cohort_year constant smallint := 2026; -- the cohort of year-1 students in 2026-2027
  v_found boolean;
  v_year smallint;
  v_quarters smallint[];
  v_first_cohort smallint;
  v_previous_year smallint;
  v_previous_quarters smallint[];
  v_student_year smallint;
begin
  select true, c.year, c.quarters, c.first_cohort, c.previous_year, c.previous_quarters
    into v_found, v_year, v_quarters, v_first_cohort, v_previous_year, v_previous_quarters
  from public.courses c where c.id = p_course_id;
  select u.year into v_student_year
  from public.profiles u where u.id = p_user;

  if v_found is null or v_student_year is null then
    return 'finished';
  end if;

  if v_first_cohort is not null and c_cohort_year - (v_student_year - 1) < v_first_cohort then
    if v_previous_year is null then
      return 'curriculum';
    end if;
    v_year := v_previous_year;
    v_quarters := v_previous_quarters;
  end if;

  if private.finished_for_year(v_year, v_quarters, v_student_year, p_today) then
    return null;
  end if;
  return 'finished';
end;
$$;
revoke execute on function private.finished_for_year(smallint, smallint[], smallint, date) from public;
revoke execute on function private.course_rateable_for(uuid, uuid, date) from public;

-- submit_rating as migration 20261130220002 left it (with its "rated per part" check), and the
-- rateable rule: after the programme check, one call decides whether the course is rateable
-- for this student today, and says why not. A student who will never be allowed (curriculum)
-- is not told to wait. The grants of the function are kept by create or replace.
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
  v_reason text;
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

  -- Today's date in Amsterdam decides; see private.course_rateable_for.
  v_reason := private.course_rateable_for(
    p_course_id, v_user, (now() at time zone 'Europe/Amsterdam')::date
  );
  if v_reason = 'curriculum' then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  elsif v_reason is not null then
    raise exception 'You can rate this course once it has finished.' using errcode = '42501';
  end if;

  if exists (select 1 from public.course_parts cp where cp.course_id = p_course_id) then
    raise exception 'This course is rated per part.' using errcode = '22023';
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

-- submit_part_rating as migration 20261130220002 made it (migration 20261130220003 does not
-- change it), with the same rateable rule in the same place. A course with parts is judged by
-- the course's own year, quarters, first_cohort and predecessor, like any other course: the
-- quarters of its parts are not used, so a student rates all parts of a course once the
-- whole course has finished for them, not each part after its own exam. The grants are kept.
create or replace function public.submit_part_rating(
  p_course_id uuid,
  p_professor_id uuid,
  p_part_ids uuid[],
  p_difficulty numeric[],
  p_exam_level numeric[],
  p_interest numeric[],
  p_engagement numeric,
  p_understanding numeric,
  p_approachability numeric
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_scalars numeric[] := array[p_engagement, p_understanding, p_approachability];
  v_reason text;
begin
  if v_user is null then
    raise exception 'Sign in to rate a course.' using errcode = '42501';
  end if;

  if p_course_id is null or p_professor_id is null
     or p_part_ids is null or p_difficulty is null or p_exam_level is null
     or p_interest is null
     or array_position(v_scalars, null) is not null
     or cardinality(p_part_ids) = 0
     or array_ndims(p_part_ids) is distinct from 1
     or array_ndims(p_difficulty) is distinct from 1
     or array_ndims(p_exam_level) is distinct from 1
     or array_ndims(p_interest) is distinct from 1
     or cardinality(p_difficulty) <> cardinality(p_part_ids)
     or cardinality(p_exam_level) <> cardinality(p_part_ids)
     or cardinality(p_interest) <> cardinality(p_part_ids)
     or array_position(p_part_ids, null) is not null
     or array_position(p_difficulty, null) is not null
     or array_position(p_exam_level, null) is not null
     or array_position(p_interest, null) is not null then
    raise exception 'A rating needs a course, a professor, at least one part and all values.'
      using errcode = '23502';
  end if;

  if (select count(distinct x) from unnest(p_part_ids) as x) <> cardinality(p_part_ids) then
    raise exception 'Each part may appear once in a rating.' using errcode = '22023';
  end if;

  if exists (
       select 1 from unnest(v_scalars || p_difficulty || p_exam_level || p_interest) as v
       where not private.is_rating_value(v)
     ) then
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

  -- Today's date in Amsterdam decides; see private.course_rateable_for.
  v_reason := private.course_rateable_for(
    p_course_id, v_user, (now() at time zone 'Europe/Amsterdam')::date
  );
  if v_reason = 'curriculum' then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  elsif v_reason is not null then
    raise exception 'You can rate this course once it has finished.' using errcode = '42501';
  end if;

  -- One student's posts wait for each other, so the mean below always sees all their parts.
  perform 1 from public.profiles where id = v_user for no key update;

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

  if (
    select count(*) from public.course_parts cp
    where cp.course_id = p_course_id and cp.id = any (p_part_ids)
  ) <> cardinality(p_part_ids) then
    raise exception 'This part does not belong to this course.' using errcode = '23503';
  end if;

  insert into public.part_ratings as r
    (user_id, part_id, course_id, difficulty, exam_level, interest)
  select v_user, x.part_id, p_course_id, x.difficulty, x.exam_level, x.interest
  from unnest(p_part_ids, p_difficulty, p_exam_level, p_interest)
    as x(part_id, difficulty, exam_level, interest)
  on conflict (user_id, part_id) do update set
    difficulty = excluded.difficulty,
    exam_level = excluded.exam_level,
    interest = excluded.interest,
    updated_at = now();

  -- The course-level rating: the mean over all of the student's part ratings of the course,
  -- rounded half up to the nearest 0.5.
  insert into public.subject_ratings as r
    (user_id, course_id, difficulty, exam_level, interest)
  select
    v_user, p_course_id,
    round(avg(pr.difficulty) * 2) / 2,
    round(avg(pr.exam_level) * 2) / 2,
    round(avg(pr.interest) * 2) / 2
  from public.part_ratings pr
  where pr.user_id = v_user and pr.course_id = p_course_id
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
