-- DelftRate schema: a student rates a part of a course once the part's own quarter has ended.
--
-- Until now a course with parts, such as Calculus I (Part A in Q1, Part B in Q2), could be
-- rated only when the whole course had finished, so Part A waited for the exam week of Q2
-- although its exam was long over. From now on a part opens the day after the exam week of
-- its own quarter, for a student judged by the course's own year and quarters. This replaces
-- the rule written in 20261130230003_curriculum_cohorts.sql, where submit_part_rating said
-- that parts are judged by the course's quarters. Courses without parts do not change.
--
--   * A part is open when its whole course is open (private.course_rateable_for is null).
--   * Otherwise it is open when the student is not refused by curriculum, is judged by the
--     course's own timing (not by a predecessor, which took the old course in other
--     quarters) and the part's quarter has finished for the student's year.
--   * While only some parts are open, a lecturer can be rated only when they teach an open
--     part, and the best lecturer vote is allowed as soon as one part is open, for such a
--     lecturer only.
--
-- The rule is mirrored by partRateableReason in lib/academic-year.ts. The cohort constant
-- (2026) now sits in three places that a new academic year must update together:
-- course_rateable_for, part_rateable_for and lib/academic-year.ts, besides the calendar dates
-- of quarter_finished_on and finished_for_year.
--
-- submit_part_rating and set_best_professor are replaced with the same signatures, so their
-- grants are kept. submit_rating is not replaced: a course with parts is not rated through it.

-- Today's calendar day in Amsterdam, the day submit_part_rating and set_best_professor judge
-- by (submit_rating, which is not replaced here, still computes it inline). One function, so
-- the database tests can pin the day (they replace it in their throwaway database).
create function private.rating_today() returns date
language sql stable
set search_path = ''
return (now() at time zone 'Europe/Amsterdam')::date;

-- Null when this student may rate this part on p_today, else 'curriculum' or 'finished' (the
-- same meanings as in course_rateable_for). A part is open when its whole course is, or, for
-- a student judged by the course's own year and quarters, from the day after the exam week of
-- the part's own quarter. A student of an older cohort (judged by the predecessor) waits for
-- the whole course. A missing part or student gives 'finished'.
create function private.part_rateable_for(p_part_id uuid, p_user uuid, p_today date)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  c_cohort_year constant smallint := 2026; -- same constant as course_rateable_for and lib/academic-year.ts
  v_course uuid;
  v_quarter smallint;
  v_year smallint;
  v_first_cohort smallint;
  v_student_year smallint;
  v_reason text;
begin
  select cp.course_id, cp.quarter, c.year, c.first_cohort
    into v_course, v_quarter, v_year, v_first_cohort
  from public.course_parts cp
  join public.courses c on c.id = cp.course_id
  where cp.id = p_part_id;
  if v_course is null then
    return 'finished';
  end if;

  v_reason := private.course_rateable_for(v_course, p_user, p_today);
  if v_reason is distinct from 'finished' then
    return v_reason; -- null (the whole course is open) or 'curriculum'
  end if;

  select u.year into v_student_year from public.profiles u where u.id = p_user;
  if v_student_year is null then
    return 'finished';
  end if;
  if v_first_cohort is not null and c_cohort_year - (v_student_year - 1) < v_first_cohort then
    return 'finished';
  end if;

  if private.finished_for_year(v_year, array[v_quarter], v_student_year, p_today) then
    return null;
  end if;
  return 'finished';
end;
$$;

-- Like the other private functions: the rating functions run as their owner and call these
-- directly. Nobody else needs them.
revoke execute on function private.rating_today() from public;
revoke execute on function private.part_rateable_for(uuid, uuid, date) from public;

-- submit_part_rating as 20261130230003_curriculum_cohorts.sql made it, with the open-part rule
-- in place of the whole-course rule, and the lecturer check for a partly open course.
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
  v_today date := private.rating_today();
  v_partial boolean := false;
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

  -- Today's date in Amsterdam decides; see private.course_rateable_for. When the whole course
  -- has not finished, each part opens after its own quarter (private.part_rateable_for).
  v_reason := private.course_rateable_for(p_course_id, v_user, v_today);
  if v_reason = 'curriculum' then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  elsif v_reason is not null then
    if not exists (
      select 1 from public.course_parts cp
      where cp.course_id = p_course_id
        and private.part_rateable_for(cp.id, v_user, v_today) is null
    ) then
      raise exception 'You can rate this course once it has finished.' using errcode = '42501';
    end if;
    if exists (
      select 1 from public.course_parts cp
      where cp.course_id = p_course_id and cp.id = any (p_part_ids)
        and private.part_rateable_for(cp.id, v_user, v_today) is not null
    ) then
      raise exception 'You can rate this part once it has finished.' using errcode = '42501';
    end if;
    v_partial := true;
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

  -- While only some parts are open, the lecturer must teach one of them.
  if v_partial and not exists (
    select 1 from public.course_part_professors l
    where l.course_id = p_course_id and l.professor_id = p_professor_id
      and private.part_rateable_for(l.part_id, v_user, v_today) is null
  ) then
    raise exception 'You can rate this lecturer once a part they teach has finished.'
      using errcode = '42501';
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

-- set_best_professor as 20261130260001_best_lecturer.sql made it (its grants are kept), except
-- that a course with a part that is open counts as open: the vote follows the rating of a
-- lecturer, which may now be saved while only some parts have finished. Until the whole
-- course is open the lecturer must teach an open part, as in submit_part_rating: else the
-- vote could go to a lecturer whom the rating itself would refuse.
create or replace function public.set_best_professor(p_course_id uuid, p_professor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_reason text;
  v_today date := private.rating_today();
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
  v_reason := private.course_rateable_for(p_course_id, v_user, v_today);
  if v_reason = 'curriculum' then
    raise exception 'You can rate only courses of your own curriculum.' using errcode = '42501';
  elsif v_reason is not null and not exists (
    select 1 from public.course_parts cp
    where cp.course_id = p_course_id
      and private.part_rateable_for(cp.id, v_user, v_today) is null
  ) then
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

  -- While only some parts are open (v_reason is 'finished' here), the lecturer must teach one
  -- of them, as in submit_part_rating.
  if v_reason is not null and not exists (
    select 1 from public.course_part_professors l
    where l.course_id = p_course_id and l.professor_id = p_professor_id
      and private.part_rateable_for(l.part_id, v_user, v_today) is null
  ) then
    raise exception 'You can rate this lecturer once a part they teach has finished.'
      using errcode = '42501';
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
