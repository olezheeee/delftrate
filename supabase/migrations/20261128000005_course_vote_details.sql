-- DelftRate schema, part 13: how the votes of one course are spread.
--
-- The course card shows, for each rated criterion, a bar chart of the grades given. It
-- comes from here, so that the page never reads single votes: student ratings are private,
-- and this function hands out only counts.
--
-- The rules:
--   - A block is the subject of the course (empty professor_id) or one professor of the
--     course. A hidden professor is never returned, also not to an admin.
--   - A block is returned only while it has enough votes: the least of the vote counts of
--     its three criteria is at least min_votes(), as enough_votes in the stats functions.
--   - Student ratings and manual votes count together, one vote each.
--
-- course_vote_distribution: for each criterion of each block, one row for every whole
-- grade 0 to 10, also with 0 votes. A vote counts towards the whole number it rounds to,
-- halves rounded up: 6.5 counts towards 7.
--
-- Security definer: it reads all ratings and hands out only counts. An admin gets the same
-- as a student. Only signed-in users may call it.

-- The blocks of a course that are returned: the subject, and each professor who is not
-- hidden, while they have enough votes.
create function private.course_vote_blocks(p_course_id uuid)
returns table (professor_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select null::uuid
  from private.subject_stats s
  where s.course_id = p_course_id
    and least(s.difficulty_votes, s.exam_level_votes, s.interest_votes) >= public.min_votes()
  union all
  select p.professor_id
  from private.professor_stats p
  where p.course_id = p_course_id
    and not p.hidden
    and least(p.engagement_votes, p.understanding_votes, p.approachability_votes) >= public.min_votes();
$$;

create function public.course_vote_distribution(p_course_id uuid)
returns table (
  professor_id uuid,
  criterion public.criterion,
  value smallint,
  votes integer
)
language sql stable security definer
set search_path = ''
as $$
  with blocks as (
    select * from private.course_vote_blocks(p_course_id)
  ),
  grid as (
    select b.professor_id, c.criterion, g.value::smallint as value
    from blocks b
    cross join lateral unnest(
      case when b.professor_id is null
        then array['difficulty', 'exam_level', 'interest']::public.criterion[]
        else array['engagement', 'understanding', 'approachability']::public.criterion[]
      end
    ) as c(criterion)
    cross join generate_series(0, 10) as g(value)
  ),
  votes as (
    select null::uuid as professor_id, v.criterion, v.value, v.n
    from private.subject_votes v
    where v.course_id = p_course_id
    union all
    select v.professor_id, v.criterion, v.value, v.n
    from private.professor_votes v
    where v.course_id = p_course_id
  ),
  -- Halves round up, so 6.5 is a vote for 7.
  rounded as (
    select v.professor_id, v.criterion, floor(v.value + 0.5)::smallint as value, sum(v.n) as n
    from votes v
    group by v.professor_id, v.criterion, floor(v.value + 0.5)
  )
  select g.professor_id, g.criterion, g.value, coalesce(r.n, 0)::integer
  from grid g
  left join rounded r
    on r.professor_id is not distinct from g.professor_id
    and r.criterion = g.criterion
    and r.value = g.value
  order by g.professor_id nulls first, g.criterion, g.value;
$$;
grant execute on function public.course_vote_distribution(uuid) to authenticated;
