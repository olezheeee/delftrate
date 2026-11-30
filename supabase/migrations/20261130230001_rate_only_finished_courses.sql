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
-- This migration only adds the helper function quarter_finished_on. The rating functions (submit_rating and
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

-- The rating functions are security definer and run as their owner, which can call this
-- directly. Nobody else needs it.
revoke execute on function private.quarter_finished_on(smallint) from public;
