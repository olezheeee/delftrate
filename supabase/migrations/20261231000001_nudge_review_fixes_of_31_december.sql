-- Fixes from the release review of 31 December (pull request #115). The migrations they correct
-- are merged, so they are corrected by this new file, not edited. Runs after 20261207000006
-- (nudge_private.caller_with_live_session), 20261209000002 (nudge.apply_queue) and
-- 20261227000001 (nudge.linkedin_link_rests).

-- ---------------------------------------------------------------------------
-- 1. A student could add rows to nudge.apply_queue without end: "unique (user_id, job_id)" does
-- not tell rows with an empty job_id apart, and each row may carry a reading of 30000
-- characters. A row is one job, so a row now needs its job:
--   * a new row has a job_id;
--   * a row's job_id is emptied only when that job is gone from nudge.jobs, which is what
--     "on delete set null" does. Otherwise a student could empty it and add the job again.
-- With that, a student has at most one row per job in nudge.jobs, which students cannot add to.
-- No limit on the number of rows, as on other tables (nudge_private.cap_rows_per_student): the
-- Nudge site adds a row for every job it judges, in one statement for many jobs, and keeps
-- them, so a count would one day stop automatic applying for a student who uses it most.
-- Rows that are already there are not looked at. The rule holds for the worker too.
-- Security definer: it has to see whether the job is there, whoever changes the row.
-- ---------------------------------------------------------------------------
create function nudge_private.apply_queue_needs_job() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.job_id is null and (
    tg_op = 'INSERT'
    or (old.job_id is not null and exists (select 1 from nudge.jobs j where j.id = old.job_id))
  ) then
    raise exception 'A queue row needs its job' using errcode = '23502';
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.apply_queue_needs_job() from public, anon, authenticated;

create trigger needs_job before insert or update of job_id on nudge.apply_queue
  for each row execute function nudge_private.apply_queue_needs_job();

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
