-- DelftRate schema, part 18: the course rating follows when part ratings go.
--
-- A student's rating of a course with parts is worked out from their part ratings (part 17),
-- but only when they post one. Part ratings also go without a post: an admin removes a part,
-- and its ratings go with it. The course rating would then still count the removed part. So
-- whenever part ratings are deleted, the course rating of each student concerned is worked
-- out again from the part ratings that are left, the same way as in submit_part_rating().
-- When none is left while the course still has parts, the course rating goes too: it would
-- be a vote on the course with no part rating behind it. (Their lecturer ratings of the
-- course go with it, as a professor rating cannot exist without the subject rating.) When
-- the course has no parts left at all, it is an ordinary course again and the rating stays.
--
-- Changing or deleting the course rating is an ordinary change of subject_ratings, so the
-- rating_counts trigger (part 14) counts it like any other.
--
-- Part ratings are also deleted when the whole course or the student's account is deleted.
-- Then the course rating is being deleted by the same cascade, so nothing is written for a
-- course or profile that no longer exists: an update there would find nothing, and a
-- course rating must never be written back for it.

create function private.rederive_course_ratings() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Wait for submit_part_rating() of the same students, which locks the profile the same
  -- way, so the mean below sees every part rating the other post saved. In order of id, so
  -- two such deletes cannot deadlock. A deleted profile is not found and not locked.
  perform 1
  from public.profiles u
  where u.id in (select g.user_id from gone g)
  order by u.id
  for no key update;

  -- The mean of what is left, rounded half up to the nearest 0.5 as in submit_part_rating().
  -- Only an existing course rating is changed, and only when a value differs, so an
  -- unchanged rating is not counted as changed.
  with affected as (
    select distinct g.user_id, g.course_id
    from gone g
    join public.profiles u on u.id = g.user_id
    join public.courses c on c.id = g.course_id
  ),
  mean as (
    select
      a.user_id,
      a.course_id,
      round(avg(pr.difficulty) * 2) / 2 as difficulty,
      round(avg(pr.exam_level) * 2) / 2 as exam_level,
      round(avg(pr.interest) * 2) / 2 as interest
    from affected a
    join public.part_ratings pr on pr.user_id = a.user_id and pr.course_id = a.course_id
    group by a.user_id, a.course_id
  )
  update public.subject_ratings s set
    difficulty = m.difficulty,
    exam_level = m.exam_level,
    interest = m.interest,
    updated_at = now()
  from mean m
  where s.user_id = m.user_id
    and s.course_id = m.course_id
    and (s.difficulty, s.exam_level, s.interest)
      is distinct from (m.difficulty, m.exam_level, m.interest);

  -- No part rating left, on a course that still has parts: the course rating goes.
  delete from public.subject_ratings s
  using (
    select distinct g.user_id, g.course_id
    from gone g
    join public.profiles u on u.id = g.user_id
    join public.courses c on c.id = g.course_id
  ) a
  where s.user_id = a.user_id
    and s.course_id = a.course_id
    and exists (select 1 from public.course_parts cp where cp.course_id = a.course_id)
    and not exists (
      select 1 from public.part_ratings pr
      where pr.user_id = a.user_id and pr.course_id = a.course_id
    );

  return null;
end;
$$;

-- Once per statement, with every deleted row in "gone": removing a part with a hundred
-- ratings works out each student's course rating once, not after every single row.
create trigger part_ratings_rederive_course
  after delete on public.part_ratings
  referencing old table as gone
  for each statement execute function private.rederive_course_ratings();
