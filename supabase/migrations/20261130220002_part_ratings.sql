-- DelftRate schema, part 17: ratings of the parts of a course.
--
-- A course with parts (part 16) is rated per part: a student rates each part they took with
-- the three subject values (difficulty, exam level, interest). Their rating of the course
-- itself is not typed in; the database writes it, as the mean of their part ratings for that
-- course, rounded half up to the nearest 0.5. So one student is still one vote on the
-- course, and every course-level average, rank, total and count works unchanged, because it
-- reads subject_ratings as before. The lecturer ratings stay per course and professor.
--
-- A student may rate some parts now and others later. The course-level rating is always the
-- mean over all of that student's part ratings for the course, not only the ones just sent.

create table public.part_ratings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  part_id uuid not null,
  -- Repeated from the part, so the database checks that the part belongs to the course.
  course_id uuid not null,
  difficulty numeric(3, 1) not null check (private.is_rating_value(difficulty)),
  exam_level numeric(3, 1) not null check (private.is_rating_value(exam_level)),
  interest numeric(3, 1) not null check (private.is_rating_value(interest)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, part_id),
  foreign key (part_id, course_id)
    references public.course_parts (id, course_id) on delete cascade
);
create index part_ratings_part_id_idx on public.part_ratings (part_id);
create index part_ratings_course_user_idx on public.part_ratings (course_id, user_id);

-- Closed by default: a student reads only their own rows, and writing goes through
-- submit_part_rating(), as for the other ratings.
alter table public.part_ratings enable row level security;
grant select on public.part_ratings to authenticated;

create policy "Users read their own part ratings"
  on public.part_ratings for select
  to authenticated
  using (user_id = (select auth.uid()));

-- One row per part, also for a part without votes.
create view private.part_stats as
  select
    p.id as part_id,
    p.course_id,
    p.name,
    p.position,
    avg(r.difficulty) as difficulty,
    avg(r.exam_level) as exam_level,
    avg(r.interest) as interest,
    count(r.user_id)::integer as votes
  from public.course_parts p
  left join public.part_ratings r on r.part_id = p.id
  group by p.id, p.course_id, p.name, p.position;

-- Averages and vote count of every part of a course, in the order of the course page.
-- The averages are null while the part has fewer than min_votes() votes, unless the caller
-- is an admin, as in course_subject_stats().
create function public.course_part_stats(p_course_id uuid)
returns table (
  part_id uuid,
  difficulty numeric,
  exam_level numeric,
  interest numeric,
  votes integer,
  enough_votes boolean
)
language sql stable security definer
set search_path = ''
as $$
  with caller as (select public.is_admin() as is_admin)
  select
    s.part_id,
    case when caller.is_admin or s.votes >= public.min_votes() then s.difficulty end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.exam_level end,
    case when caller.is_admin or s.votes >= public.min_votes() then s.interest end,
    s.votes,
    s.votes >= public.min_votes()
  from private.part_stats s, caller
  where s.course_id = p_course_id
  order by s.position;
$$;
grant execute on function public.course_part_stats(uuid) to authenticated;

-- The score of every part for the public calendar: the same structure as calendar_scores(),
-- with the part's own subject ratings and the best rated of the part's lecturers (their
-- ratings are per course). Parts with neither a load nor a teaching value are left out.
-- The same sum as lib/score.ts (combinedScore), calendar_scores() and course_ranks():
-- change all together.
create function public.calendar_part_scores()
returns table (
  code text,
  part text,
  score double precision,
  load double precision,
  teach double precision
)
language sql stable security definer
set search_path = ''
as $$
  with part as (
    select
      s.part_id,
      s.course_id,
      s.name,
      s.position,
      (s.difficulty::double precision + s.exam_level::double precision) / 2 as load,
      s.interest::double precision as interest
    from private.part_stats s
    where s.votes >= public.min_votes()
  ),
  professor as (
    select
      p.course_id,
      p.professor_id,
      least(p.engagement_votes, p.understanding_votes, p.approachability_votes) as votes,
      (p.engagement::double precision + p.understanding::double precision
        + p.approachability::double precision) / 3 as teach
    from private.professor_stats p
    where not p.hidden
      and least(p.engagement_votes, p.understanding_votes, p.approachability_votes) >= public.min_votes()
  ),
  best as (
    select distinct on (l.part_id) l.part_id, p.teach
    from public.course_part_professors l
    join professor p on p.course_id = l.course_id and p.professor_id = l.professor_id
    order by
      l.part_id,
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
    b.teach
  from public.course_parts cp
  join public.courses c on c.id = cp.course_id
  left join part s on s.part_id = cp.id
  left join best b on b.part_id = cp.id
  where s.part_id is not null or b.part_id is not null
  order by c.code, cp.position;
$$;
grant execute on function public.calendar_part_scores() to anon, authenticated;

-- Saves a student's ratings of some parts of a course, and the rating of one lecturer.
-- The three subject values per part go in as arrays, one entry per part, in the order of
-- p_part_ids. Rating a part again replaces its values. The student's course-level subject
-- rating is then worked out from all their part ratings for the course. Everything is saved
-- in one step, or nothing is.
create function public.submit_part_rating(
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
grant execute on function public.submit_part_rating(uuid, uuid, uuid[], numeric[], numeric[], numeric[], numeric, numeric, numeric)
  to authenticated;

-- submit_rating() stays as it was, with one more check: a course with parts is rated with
-- submit_part_rating() only, because the course-level rating of such a course is always
-- worked out from its part ratings. A rating typed in directly would be overwritten by the
-- next part rating, or would stand beside part ratings that disagree with it. The grants of
-- the function are kept by create or replace.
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
