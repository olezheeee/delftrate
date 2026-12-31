-- Nudge: when a job starts (apogee#126).
--
-- The listings could not be filtered by when the work begins. Two optional columns on
-- nudge.jobs, starts_from and starts_to: the period in which the posting says the job starts
-- (one day, a month, a season), both ends included. The pipeline reads it from the posting's
-- title and text when it stores the job. Null means the posting does not say; it is never
-- guessed. Both are set or neither is, and the period never ends before it begins.
--
-- A third column, has_start, follows from them: whether the posting says when it starts. With a
-- season chosen, the listings put those jobs first and sort within them as the student asked,
-- and the API can sort by a column only.
--
-- Apply this before the Nudge site and worker that read them are deployed. Existing rows get
-- nulls until apogee's scripts/backfill-starts.ts is run. The access rules do not change: the
-- table's select grant and the "Students read jobs" policy (20261202000001) already cover new
-- columns, and only service_role writes.
alter table nudge.jobs
  add column starts_from date,
  add column starts_to date,
  add constraint jobs_starts_check
    -- A check passes when it comes out null, so the nulls are asked for by name: with only
    -- starts_from <= starts_to, a row with one end set would be let in.
    check ((starts_from is null and starts_to is null)
      or (starts_from is not null and starts_to is not null and starts_from <= starts_to));

alter table nudge.jobs
  add column has_start boolean not null generated always as (starts_from is not null) stored;

-- For the listings filter on when a job starts. Most postings do not say, so they are left out.
create index jobs_starts_idx on nudge.jobs (starts_from, starts_to) where starts_from is not null;
