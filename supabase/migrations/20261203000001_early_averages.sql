-- DelftRate schema, part 31: early averages from 3 votes.
--
-- Until now an average stayed hidden until its block had min_votes() = 5 votes. A new course
-- therefore showed nothing for a long time. From now on a block shows an "early" average from
-- early_min_votes() = 3 votes, rounded to the nearest 0.5. From 5 votes the average is exact,
-- as before.
--
-- Why 3 and not 2: with two votes each of the two voters could work out the other's exact
-- grade from the average and their own vote. With three that is no longer possible.
-- Why round to 0.5: it blurs the difference between the average before and after one new
-- vote for someone who has not rated the block, so one before/after comparison does not give
-- away a single vote. It does not protect against a student who rated the block: ratings are
-- upserts, so they can re-post their own rating with other values and watch where the
-- rounded average flips. With 3 votes that yields the sum of the other two, and a later
-- single vote exactly; the same as what exact averages already allow from 5 votes.
--
-- Everything else keeps min_votes() = 5: the ranks, the vote distribution, the number of
-- best-professor votes and the "without professor" calendar rows are untouched, and so is
-- everything built on enough_votes in lib/score.ts. Admins still get exact averages at every
-- count. Early numbers on the calendar are worked out from the rounded averages, with the
-- same sum as lib/score.ts (combinedScore); change them together.
--
-- The three stats functions get a last column averages_shown (votes >= early_min_votes()).
-- calendar_scores() and calendar_part_scores() get three flags saying which of their numbers
-- come from an early block. Their return types change, so the functions are replaced.

create function public.early_min_votes() returns integer
language sql immutable
set search_path = ''
return 3;
grant execute on function public.early_min_votes() to anon, authenticated;

-- Subject averages. Hidden below early_min_votes(), rounded to 0.5 below min_votes(), exact
-- from min_votes() and for admins.
drop function public.course_subject_stats(uuid);

create function public.course_subject_stats(p_course_id uuid default null)
returns table (
  course_id uuid,
  difficulty numeric,
  exam_level numeric,
  interest numeric,
  difficulty_votes integer,
  exam_level_votes integer,
  interest_votes integer,
  votes integer,
  enough_votes boolean,
  averages_shown boolean
)
language sql stable security definer
set search_path = ''
as $$
  with caller as (select public.is_admin() as is_admin),
  blocks as (
    select
      s.*,
      least(s.difficulty_votes, s.exam_level_votes, s.interest_votes) as block_votes
    from private.subject_stats s
    where p_course_id is null or s.course_id = p_course_id
  )
  select
    b.course_id,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.difficulty
      when b.block_votes >= public.early_min_votes() then round(b.difficulty * 2) / 2 end,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.exam_level
      when b.block_votes >= public.early_min_votes() then round(b.exam_level * 2) / 2 end,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.interest
      when b.block_votes >= public.early_min_votes() then round(b.interest * 2) / 2 end,
    b.difficulty_votes,
    b.exam_level_votes,
    b.interest_votes,
    b.block_votes,
    b.block_votes >= public.min_votes(),
    b.block_votes >= public.early_min_votes()
  from blocks b, caller;
$$;
revoke all on function public.course_subject_stats(uuid) from public, anon;
grant execute on function public.course_subject_stats(uuid) to authenticated;

-- Professor averages: the same rules. Rows of hidden professors go to admins only.
drop function public.course_professor_stats(uuid);

create function public.course_professor_stats(p_course_id uuid default null)
returns table (
  course_id uuid,
  professor_id uuid,
  hidden boolean,
  engagement numeric,
  understanding numeric,
  approachability numeric,
  engagement_votes integer,
  understanding_votes integer,
  approachability_votes integer,
  votes integer,
  enough_votes boolean,
  averages_shown boolean
)
language sql stable security definer
set search_path = ''
as $$
  with caller as (select public.is_admin() as is_admin),
  blocks as (
    select
      s.*,
      least(s.engagement_votes, s.understanding_votes, s.approachability_votes) as block_votes
    from private.professor_stats s
    where p_course_id is null or s.course_id = p_course_id
  )
  select
    b.course_id,
    b.professor_id,
    b.hidden,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.engagement
      when b.block_votes >= public.early_min_votes() then round(b.engagement * 2) / 2 end,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.understanding
      when b.block_votes >= public.early_min_votes() then round(b.understanding * 2) / 2 end,
    case when caller.is_admin or b.block_votes >= public.min_votes() then b.approachability
      when b.block_votes >= public.early_min_votes() then round(b.approachability * 2) / 2 end,
    b.engagement_votes,
    b.understanding_votes,
    b.approachability_votes,
    b.block_votes,
    b.block_votes >= public.min_votes(),
    b.block_votes >= public.early_min_votes()
  from blocks b, caller
  where caller.is_admin or not b.hidden;
$$;
revoke all on function public.course_professor_stats(uuid) from public, anon;
grant execute on function public.course_professor_stats(uuid) to authenticated;

-- Part averages: the same rules, on the votes of the part (student ratings and manual votes).
drop function public.course_part_stats(uuid);

create function public.course_part_stats(p_course_id uuid)
returns table (
  part_id uuid,
  difficulty numeric,
  exam_level numeric,
  interest numeric,
  votes integer,
  enough_votes boolean,
  difficulty_votes integer,
  exam_level_votes integer,
  interest_votes integer,
  averages_shown boolean
)
language sql stable security definer
set search_path = ''
as $$
  with caller as (select public.is_admin() as is_admin)
  select
    s.part_id,
    case when caller.is_admin or s.votes >= public.min_votes() then s.difficulty
      when s.votes >= public.early_min_votes() then round(s.difficulty * 2) / 2 end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.exam_level
      when s.votes >= public.early_min_votes() then round(s.exam_level * 2) / 2 end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.interest
      when s.votes >= public.early_min_votes() then round(s.interest * 2) / 2 end,
    s.votes,
    s.votes >= public.min_votes(),
    s.difficulty_votes,
    s.exam_level_votes,
    s.interest_votes,
    s.votes >= public.early_min_votes()
  from private.part_stats s, caller
  where s.course_id = p_course_id
  order by s.position;
$$;
revoke all on function public.course_part_stats(uuid) from public, anon;
grant execute on function public.course_part_stats(uuid) to authenticated;

-- The calendar. A block counts from early_min_votes() votes; an early block (3-4 votes) is
-- worked out from its averages rounded to 0.5. A *_early flag is true only when its number is
-- not null and comes from an early block; score_early is true when the subject or the chosen
-- professor is early. The default professor is a full one (5+ votes) before an early one,
-- then the one with the best teaching (rounded to 6 decimals), more votes, the lower id.
drop function public.calendar_scores();

create function public.calendar_scores()
returns table (
  code text,
  score double precision,
  load double precision,
  teach double precision,
  score_early boolean,
  load_early boolean,
  teach_early boolean
)
language sql stable security definer
set search_path = ''
as $$
  with subject_blocks as (
    select
      s.*,
      least(s.difficulty_votes, s.exam_level_votes, s.interest_votes) as votes
    from private.subject_stats s
  ),
  subject as (
    select
      b.course_id,
      b.votes < public.min_votes() as early,
      (case when b.votes < public.min_votes() then round(b.difficulty * 2) / 2 else b.difficulty end)::double precision as difficulty,
      (case when b.votes < public.min_votes() then round(b.exam_level * 2) / 2 else b.exam_level end)::double precision as exam_level,
      (case when b.votes < public.min_votes() then round(b.interest * 2) / 2 else b.interest end)::double precision as interest
    from subject_blocks b
    where b.votes >= public.early_min_votes()
  ),
  subject_load as (
    select s.course_id, s.early, (s.difficulty + s.exam_level) / 2 as load, s.interest
    from subject s
  ),
  professor_blocks as (
    select
      p.*,
      least(p.engagement_votes, p.understanding_votes, p.approachability_votes) as votes
    from private.professor_stats p
    where not p.hidden
  ),
  professor as (
    select
      b.course_id,
      b.professor_id,
      b.votes,
      b.votes < public.min_votes() as early,
      ((case when b.votes < public.min_votes() then round(b.engagement * 2) / 2 else b.engagement end)::double precision
        + (case when b.votes < public.min_votes() then round(b.understanding * 2) / 2 else b.understanding end)::double precision
        + (case when b.votes < public.min_votes() then round(b.approachability * 2) / 2 else b.approachability end)::double precision) / 3 as teach
    from professor_blocks b
    where b.votes >= public.early_min_votes()
  ),
  best as (
    select distinct on (p.course_id) p.course_id, p.teach, p.early
    from professor p
    order by
      p.course_id,
      p.early,
      floor(p.teach * 1000000 + 0.5::double precision) desc,
      p.votes desc,
      p.professor_id
  )
  select
    c.code,
    0.65::double precision * s.load
      + 0.23::double precision * (10 - b.teach)
      + 0.12::double precision * (10 - s.interest),
    s.load,
    b.teach,
    coalesce(s.early or b.early, false)
      and (0.65::double precision * s.load
        + 0.23::double precision * (10 - b.teach)
        + 0.12::double precision * (10 - s.interest)) is not null,
    coalesce(s.early, false),
    coalesce(b.early, false)
  from public.courses c
  left join subject_load s on s.course_id = c.id
  left join best b on b.course_id = c.id
  where s.course_id is not null or b.course_id is not null;
$$;
grant execute on function public.calendar_scores() to anon, authenticated;

-- The same for the parts. The part's votes already include its manual votes. The lecturers
-- of a part are chosen as for a course: full before early.
drop function public.calendar_part_scores();

create function public.calendar_part_scores()
returns table (
  code text,
  part text,
  score double precision,
  load double precision,
  teach double precision,
  score_early boolean,
  load_early boolean,
  teach_early boolean
)
language sql stable security definer
set search_path = ''
as $$
  with part as (
    select
      s.part_id,
      s.votes < public.min_votes() as early,
      (case when s.votes < public.min_votes() then round(s.difficulty * 2) / 2 else s.difficulty end)::double precision as difficulty,
      (case when s.votes < public.min_votes() then round(s.exam_level * 2) / 2 else s.exam_level end)::double precision as exam_level,
      (case when s.votes < public.min_votes() then round(s.interest * 2) / 2 else s.interest end)::double precision as interest
    from private.part_stats s
    where s.votes >= public.early_min_votes()
  ),
  part_load as (
    select p.part_id, p.early, (p.difficulty + p.exam_level) / 2 as load, p.interest
    from part p
  ),
  professor_blocks as (
    select
      p.*,
      least(p.engagement_votes, p.understanding_votes, p.approachability_votes) as votes
    from private.professor_stats p
    where not p.hidden
  ),
  professor as (
    select
      b.course_id,
      b.professor_id,
      b.votes,
      b.votes < public.min_votes() as early,
      ((case when b.votes < public.min_votes() then round(b.engagement * 2) / 2 else b.engagement end)::double precision
        + (case when b.votes < public.min_votes() then round(b.understanding * 2) / 2 else b.understanding end)::double precision
        + (case when b.votes < public.min_votes() then round(b.approachability * 2) / 2 else b.approachability end)::double precision) / 3 as teach
    from professor_blocks b
    where b.votes >= public.early_min_votes()
  ),
  best as (
    select distinct on (l.part_id) l.part_id, p.teach, p.early
    from public.course_part_professors l
    join professor p on p.course_id = l.course_id and p.professor_id = l.professor_id
    order by
      l.part_id,
      p.early,
      floor(p.teach * 1000000 + 0.5::double precision) desc,
      p.votes desc,
      p.professor_id
  )
  select
    c.code,
    cp.name,
    0.65::double precision * s.load
      + 0.23::double precision * (10 - b.teach)
      + 0.12::double precision * (10 - s.interest),
    s.load,
    b.teach,
    coalesce(s.early or b.early, false)
      and (0.65::double precision * s.load
        + 0.23::double precision * (10 - b.teach)
        + 0.12::double precision * (10 - s.interest)) is not null,
    coalesce(s.early, false),
    coalesce(b.early, false)
  from public.course_parts cp
  join public.courses c on c.id = cp.course_id
  left join part_load s on s.part_id = cp.id
  left join best b on b.part_id = cp.id
  where s.part_id is not null or b.part_id is not null
  order by c.code, cp.position;
$$;
grant execute on function public.calendar_part_scores() to anon, authenticated;
