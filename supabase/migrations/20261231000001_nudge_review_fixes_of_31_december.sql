-- Fixes from the release review of 31 December (pull request #115). The migrations they correct
-- are merged, so they are corrected by this new file, not edited. Runs after 20261207000002
-- and 20261207000007 (nudge_private.cap_rows_per_student), 20261207000006
-- (nudge_private.caller_with_live_session), 20261209000002 (nudge.apply_queue) and
-- 20261227000001 (nudge.linkedin_link_rests).

-- ---------------------------------------------------------------------------
-- 1. nudge.apply_queue was the one table students insert into that had no limit on rows:
-- "unique (user_id, job_id)" does not tell rows with an empty job_id apart, and each row may
-- carry a reading of 30000 characters. Now at most 10000 rows per student, like the other
-- tables. That is far more than a student queues: a row is one job, and it stays after the
-- job was sent or left out. Rows that are already there stay, also above the limit.
-- The limit holds for the worker's inserts too (it counts the rows of new.user_id).
-- ---------------------------------------------------------------------------
create trigger cap_rows_per_student before insert on nudge.apply_queue
  for each row execute function nudge_private.cap_rows_per_student('10000');

-- ---------------------------------------------------------------------------
-- 2. nudge.linkedin_link_rests() took the caller from auth.uid(), so it still answered for a
-- session the student had ended, until its access token ran out. The other functions of
-- 20261227000001 already refuse such a token. For an ended session the list is now empty.
-- ---------------------------------------------------------------------------
create or replace function nudge.linkedin_link_rests() returns uuid[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(r.job_id), '{}')
  from (select nudge_private.caller_with_live_session() as id) u
  cross join lateral nudge_private.linkedin_link_rests(u.id) as r (job_id)
  where u.id is not null
    and exists (select 1 from nudge.apply_queue q where q.user_id = u.id and q.job_id = r.job_id)
$$;
-- "create or replace" keeps the function's access rules; said again so this file stands alone.
revoke all on function nudge.linkedin_link_rests() from public, anon;
grant execute on function nudge.linkedin_link_rests() to authenticated;
