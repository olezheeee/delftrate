-- Nudge: how valuable an internship looks, for Adzuna jobs (apogee#130).
-- It needs nudge.jobs and nudge.companies. Nothing here changes a row that exists.
--
-- Adzuna gives the first 500 characters of a posting only, which is too little for a fit score.
-- The worker has the AI rate once per job, for all students, how valuable the internship looks
-- from the title, the employer's name and those characters. It is an estimate for students to
-- read: nothing is applied for or scored with it.
--
--   nudge.job_value_ratings   one row per job: the rating and a one-line reason
--   nudge.postings_to_rate    the jobs of one source the worker has to rate now (worker only)
--
-- Design notes:
--   * A rating is shared job data, like nudge.job_readings: every signed-in student may read it,
--     and only the worker (service role) writes it. There is no write policy and no write grant
--     for students.
--   * text_hash is the SHA-256 of the title, employer name and text that were rated, worked out
--     in nudge.postings_to_rate, so a changed posting is rated again. template_version says which
--     version of the rating made the row.
--   * rating and reason are empty together when the AI could not rate the posting. The row then
--     records the attempt (attempts), so it is not paid for on every round.
--   * The worker's spend for this is counted in nudge.worker_ai_days (20261221000002) under its
--     own key, so nothing is needed for that here.

-- ---------------------------------------------------------------------------
-- nudge.job_value_ratings
-- ---------------------------------------------------------------------------
create table nudge.job_value_ratings (
  -- Gone with the job: a rating of a job that no longer exists is of no use.
  job_id uuid primary key references nudge.jobs (id) on delete cascade,
  rating smallint check (rating between 1 and 5),
  reason text check (char_length(reason) between 1 and 200),
  text_hash text not null check (text_hash ~ '^[0-9a-f]{64}$'),
  template_version smallint not null check (template_version > 0),
  -- How often this text was tried with this version. 1 for a posting that was rated.
  attempts smallint not null default 1 check (attempts between 1 and 100),
  rated_at timestamptz not null default now(),
  check ((rating is null) = (reason is null))
);

-- Access: closed first, then reading for signed-in students.
alter table nudge.job_value_ratings enable row level security;
revoke all on nudge.job_value_ratings from public, anon, authenticated;
grant all on nudge.job_value_ratings to service_role;
grant select on nudge.job_value_ratings to authenticated;

create policy "Students read job value ratings" on nudge.job_value_ratings
  for select to authenticated using (true);

-- The open jobs of one source, newest first: what postings_to_rate walks. The function is called
-- once per batch of a round, and this lets it stop at the batch's size instead of sorting every
-- open job of the source each time.
create index jobs_open_source_posted_idx on nudge.jobs (source_id, posted_at desc nulls last, id)
  where status = 'open';

-- The jobs the worker has to rate now: open jobs of p_source_id with a title and at least
-- p_min_chars of text, that have no rating, whose title, employer name or text changed since
-- the rating, that were rated by another version, or that could not be rated and were tried
-- fewer than p_max_attempts times. Newest first.
--
-- text_hash is the hash of exactly the title, employer name and description returned: the
-- worker stores it with the rating. failed_attempts is how often this text was tried with this
-- version without a rating (0 for a posting that is new or changed).
create function nudge.postings_to_rate(
  p_source_id uuid,
  p_template_version integer,
  p_min_chars integer,
  p_max_attempts integer,
  p_limit integer
)
returns table (
  job_id uuid,
  title text,
  company_name text,
  description text,
  text_hash text,
  failed_attempts integer
)
language sql stable
set search_path = ''
as $$
  select j.id, j.title, c.name, j.description, h.text_hash,
    case
      when r.rating is null and r.text_hash = h.text_hash and r.template_version = p_template_version
        then r.attempts::integer
      else 0
    end
  from nudge.jobs j
  left join nudge.companies c on c.id = j.company_id
  cross join lateral (
    select encode(sha256(convert_to(j.title || E'\n' || coalesce(c.name, '') || E'\n' || j.description, 'UTF8')), 'hex') as text_hash
  ) h
  left join nudge.job_value_ratings r on r.job_id = j.id
  where j.status = 'open'
    and j.source_id = p_source_id
    and btrim(j.title) <> ''
    and j.description is not null
    and char_length(btrim(j.description)) >= greatest(p_min_chars, 1)
    and (
      r.job_id is null
      or r.text_hash <> h.text_hash
      or r.template_version <> p_template_version
      or (r.rating is null and r.attempts < p_max_attempts)
    )
  order by j.posted_at desc nulls last, j.id
  limit least(greatest(p_limit, 0), 1000);
$$;
-- Not security definer: it runs with the caller's rights. For the worker only.
revoke execute on function nudge.postings_to_rate(uuid, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function nudge.postings_to_rate(uuid, integer, integer, integer, integer) to service_role;
