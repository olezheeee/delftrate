-- DelftRate schema, part 13: how the votes of one course are spread, and how they moved.
--
-- The course card shows, for each rated criterion, a bar chart of the grades given and a
-- line of the average over time. Both come from here, so that the page never reads single
-- votes: student ratings are private, and these functions hand out only counts and
-- averages.
--
-- The rules are the same for both:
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
-- course_vote_trend: the running average of each criterion at the end of each month in
-- which its votes changed. Months are calendar months in Europe/Amsterdam; month is the
-- first day. A student rating counts with its current value from the month it was made
-- (it is not known what an edited rating said before). Manual votes come from the log
-- manual_vote_changes: each row adds new_count - old_count votes of its value in the month
-- it was logged, so a vote that was later removed is taken back in that later month.
-- votes is the number of votes up to the end of the month.
--
-- Not every month is a point of the line. Student ratings are private: two points that
-- differ by one student's votes would give away what that student gave, and so would a
-- point that is that student's votes alone. So the line always ends on the last month,
-- which is the average the card shows anyway, and from there back in time a month is a
-- point only when it has at least min_votes() votes, at least min_votes() votes were added
-- or taken back between it and the next point, and the student ratings between the two are
-- none or at least min_votes(). "Added or taken back" counts every change, so a correction
-- that swaps votes without changing their number still makes a point, and the line never
-- stays behind the card. The student ratings are counted on their own because manual votes
-- that are entered and taken back again would otherwise make up the gap around one rating.
--
-- Security definer: it reads all ratings and the log, and hands out only counts and
-- averages. An admin gets the same as a student. Only signed-in users may call it.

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

create function public.course_vote_trend(p_course_id uuid)
returns table (
  professor_id uuid,
  criterion public.criterion,
  month date,
  average double precision,
  votes integer
)
language sql stable security definer
set search_path = ''
as $$
  with recursive blocks as (
    select * from private.course_vote_blocks(p_course_id)
  ),
  -- Every change of the votes: when, of which value, by how many votes (negative when
  -- manual votes were taken back).
  changes as (
    select null::uuid as professor_id, x.criterion, r.created_at as at, x.value, 1 as n, 1 as rating
    from public.subject_ratings r
    cross join lateral (values
      ('difficulty'::public.criterion, r.difficulty),
      ('exam_level'::public.criterion, r.exam_level),
      ('interest'::public.criterion, r.interest)
    ) as x(criterion, value)
    where r.course_id = p_course_id
    union all
    select r.professor_id, x.criterion, r.created_at, x.value, 1, 1
    from public.professor_ratings r
    cross join lateral (values
      ('engagement'::public.criterion, r.engagement),
      ('understanding'::public.criterion, r.understanding),
      ('approachability'::public.criterion, r.approachability)
    ) as x(criterion, value)
    where r.course_id = p_course_id
    union all
    select m.professor_id, m.criterion, m.changed_at, m.value::numeric,
      (m.new_count - m.old_count)::integer, 0
    from public.manual_vote_changes m
    where m.course_id = p_course_id
  ),
  monthly as (
    select
      c.professor_id,
      c.criterion,
      date_trunc('month', c.at at time zone 'Europe/Amsterdam')::date as month,
      sum(c.n) as added,
      sum(abs(c.n)) as moved,
      sum(c.rating) as rated,
      sum(c.value * c.n) as total
    from changes c
    join blocks b on b.professor_id is not distinct from c.professor_id
    group by 1, 2, 3
  ),
  running as (
    select
      m.professor_id,
      m.criterion,
      m.month,
      sum(m.added) over w as votes,
      sum(m.moved) over w as moved,
      sum(m.rated) over w as rated,
      sum(m.total) over w as total
    from monthly m
    window w as (partition by m.professor_id, m.criterion order by m.month)
  ),
  -- Numbered from the last month back: 1 is the last.
  numbered as (
    select r.*, row_number() over (partition by r.professor_id, r.criterion order by r.month desc) as i
    from running r
  ),
  -- From the last month back in time: whether the month is a point, and base_moved and
  -- base_rated, the counts at the next point. The last month is always a point. moved
  -- and rated count up to the end of each month, so the differences are what came between.
  walk as (
    select n.professor_id, n.criterion, n.i, n.month, n.votes, n.total,
      n.votes >= public.min_votes() as shown,
      n.moved::numeric as base_moved,
      n.rated::numeric as base_rated
    from numbered n
    where n.i = 1
    union all
    select n.professor_id, n.criterion, n.i, n.month, n.votes, n.total,
      p.point,
      (case when p.point then n.moved else w.base_moved end)::numeric,
      (case when p.point then n.rated else w.base_rated end)::numeric
    from walk w
    join numbered n
      on n.professor_id is not distinct from w.professor_id
      and n.criterion = w.criterion
      and n.i = w.i + 1
    cross join lateral (
      select n.votes >= public.min_votes()
        and w.base_moved - n.moved >= public.min_votes()
        and (w.base_rated - n.rated = 0 or w.base_rated - n.rated >= public.min_votes()) as point
    ) p
  )
  select
    w.professor_id,
    w.criterion,
    w.month,
    w.total::double precision / w.votes,
    w.votes::integer
  from walk w
  where w.shown
  order by w.professor_id nulls first, w.criterion, w.month;
$$;
grant execute on function public.course_vote_trend(uuid) to authenticated;
