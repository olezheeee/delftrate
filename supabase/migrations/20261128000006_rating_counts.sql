-- DelftRate schema, part 14: how many student votes came in and went, month by month.
--
-- A student rating keeps only its current values, so when a student changes a rating, the
-- old value and the time are lost. A trend of the averages over time, which may come back
-- later, needs exactly that. So from now on every change is counted here: for each course,
-- professor (empty for the subject), criterion, value and month (in Europe/Amsterdam), how
-- many votes of that value came in and how many went. A rating that is changed counts its
-- old value as gone and its new one as come in; a rating that is deleted, also because an
-- account is deleted, counts all its values as gone.
--
-- Counts, not a row per change, on purpose. Who gave a vote is not needed for a trend, and
-- a log that could be read back later as each student's history would undo the privacy of
-- the ratings: rows of single changes, even without a user id or a time, stay in the order
-- they were written, so the rows of one submission would sit together. A count holds no
-- user, no time within the month and no grouping.
--
-- What this does not hide is a student's latest change from someone who can read the live
-- database itself (an operator, a copy of it). That person can read every student's current
-- ratings anyway, and the count rows a submission changes carry the id of the same
-- transaction as that student's rating (Postgres' xmin) and are the last rows written on
-- disk, until another submission changes them. Writing the counts later, from a scheduled
-- job, would remove that link too. Through the API nothing in this table can be read.
--
-- The counts stay complete: per course, professor, criterion and value, the sum of votes_in
-- minus votes_out is always the number of ratings that exist with that value. The backfill
-- at the end counts the votes that exist when this migration runs, in the month they were
-- first given. The course and the professor are plain ids, as in manual_vote_changes: the
-- counts outlive them.
--
-- Nobody reads this table through the API. A function with security definer will, later,
-- and it has to take care that it gives away counts and averages only.

create table private.rating_counts (
  course_id uuid not null,
  -- Set for the three professor criteria, empty for the three subject criteria.
  professor_id uuid,
  criterion public.criterion not null,
  value numeric(3, 1) not null,
  -- The first day of the month, in Europe/Amsterdam.
  month date not null,
  votes_in integer not null default 0 check (votes_in >= 0),
  votes_out integer not null default 0 check (votes_out >= 0),
  constraint rating_counts_one_row
    unique nulls not distinct (course_id, professor_id, criterion, value, month)
);

-- Closed by default, as the other tables. No policies and no grants: only the owner and
-- security definer functions can touch it.
alter table private.rating_counts enable row level security;
revoke all on private.rating_counts from anon, authenticated;

-- Counts the changes of one rating row. The three criteria go in as arrays with their old
-- and new values; a missing side is null, so an insert has no old values and a delete has
-- no new ones. A value that is the same before and after is not a change and counts nothing.
-- All changes of the row go in one statement, in a fixed order of criterion and value: two
-- students who change the same values the opposite way at the same moment then wait for
-- each other instead of deadlocking, which would make one of the two ratings fail.
create function private.count_rating_changes(
  p_course_id uuid,
  p_professor_id uuid,
  p_criteria public.criterion[],
  p_old numeric[],
  p_new numeric[]
) returns void
language sql
set search_path = ''
as $$
  insert into private.rating_counts as c
    (course_id, professor_id, criterion, value, month, votes_in, votes_out)
  select p_course_id, p_professor_id, x.criterion, x.value,
    date_trunc('month', now() at time zone 'Europe/Amsterdam')::date,
    sum(x.came)::integer, sum(x.went)::integer
  from (
    select p_criteria[i] as criterion, p_old[i] as value, 0 as came, 1 as went
    from generate_subscripts(p_criteria, 1) as i
    where p_old[i] is distinct from p_new[i] and p_old[i] is not null
    union all
    select p_criteria[i], p_new[i], 1, 0
    from generate_subscripts(p_criteria, 1) as i
    where p_old[i] is distinct from p_new[i] and p_new[i] is not null
  ) as x
  group by x.criterion, x.value
  order by x.criterion, x.value
  on conflict on constraint rating_counts_one_row do update set
    votes_in = c.votes_in + excluded.votes_in,
    votes_out = c.votes_out + excluded.votes_out;
$$;

-- Security definer: the student who rates has no access to the counts, and the trigger
-- writes them on their behalf. A delete that comes from a cascade (a deleted account or course)
-- fires it too.
create function private.log_subject_rating_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_criteria public.criterion[] := array['difficulty', 'exam_level', 'interest']::public.criterion[];
  v_none numeric[] := array[null, null, null]::numeric[];
begin
  if tg_op = 'INSERT' then
    perform private.count_rating_changes(new.course_id, null, v_criteria, v_none,
      array[new.difficulty, new.exam_level, new.interest]);
  elsif tg_op = 'UPDATE' and old.course_id is distinct from new.course_id then
    -- A rating moved to another course (an admin fix): its votes leave the old course and
    -- come in at the new one, whether or not the values changed.
    perform private.count_rating_changes(old.course_id, null, v_criteria,
      array[old.difficulty, old.exam_level, old.interest], v_none);
    perform private.count_rating_changes(new.course_id, null, v_criteria, v_none,
      array[new.difficulty, new.exam_level, new.interest]);
  elsif tg_op = 'UPDATE' then
    perform private.count_rating_changes(new.course_id, null, v_criteria,
      array[old.difficulty, old.exam_level, old.interest],
      array[new.difficulty, new.exam_level, new.interest]);
  else
    perform private.count_rating_changes(old.course_id, null, v_criteria,
      array[old.difficulty, old.exam_level, old.interest], v_none);
  end if;
  return null;
end;
$$;

create function private.log_professor_rating_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_criteria public.criterion[] :=
    array['engagement', 'understanding', 'approachability']::public.criterion[];
  v_none numeric[] := array[null, null, null]::numeric[];
begin
  if tg_op = 'INSERT' then
    perform private.count_rating_changes(new.course_id, new.professor_id, v_criteria, v_none,
      array[new.engagement, new.understanding, new.approachability]);
  elsif tg_op = 'UPDATE'
    and (old.course_id, old.professor_id) is distinct from (new.course_id, new.professor_id) then
    -- Moved to another professor or course (for example two copies of a professor merged).
    perform private.count_rating_changes(old.course_id, old.professor_id, v_criteria,
      array[old.engagement, old.understanding, old.approachability], v_none);
    perform private.count_rating_changes(new.course_id, new.professor_id, v_criteria, v_none,
      array[new.engagement, new.understanding, new.approachability]);
  elsif tg_op = 'UPDATE' then
    perform private.count_rating_changes(new.course_id, new.professor_id, v_criteria,
      array[old.engagement, old.understanding, old.approachability],
      array[new.engagement, new.understanding, new.approachability]);
  else
    perform private.count_rating_changes(old.course_id, old.professor_id, v_criteria,
      array[old.engagement, old.understanding, old.approachability], v_none);
  end if;
  return null;
end;
$$;

create trigger subject_ratings_log_change
  after insert or update or delete on public.subject_ratings
  for each row execute function private.log_subject_rating_change();

create trigger professor_ratings_log_change
  after insert or update or delete on public.professor_ratings
  for each row execute function private.log_professor_rating_change();

-- Backfill: the votes that exist now, counted in the month they were first given. The
-- triggers above only see changes from here on, so this keeps the counts complete. (The
-- database tests run this statement on its own: keep it the last statement of the file.)
insert into private.rating_counts (course_id, professor_id, criterion, value, month, votes_in)
select v.course_id, v.professor_id, v.criterion, v.value, v.month, count(*)::integer
from (
  select r.course_id, null::uuid as professor_id, c.criterion, c.value,
    date_trunc('month', r.created_at at time zone 'Europe/Amsterdam')::date as month
  from public.subject_ratings r
  cross join lateral (values
    ('difficulty'::public.criterion, r.difficulty),
    ('exam_level'::public.criterion, r.exam_level),
    ('interest'::public.criterion, r.interest)
  ) as c(criterion, value)
  union all
  select r.course_id, r.professor_id, c.criterion, c.value,
    date_trunc('month', r.created_at at time zone 'Europe/Amsterdam')::date
  from public.professor_ratings r
  cross join lateral (values
    ('engagement'::public.criterion, r.engagement),
    ('understanding'::public.criterion, r.understanding),
    ('approachability'::public.criterion, r.approachability)
  ) as c(criterion, value)
) as v
group by v.course_id, v.professor_id, v.criterion, v.value, v.month;
