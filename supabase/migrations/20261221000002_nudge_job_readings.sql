-- Nudge: each posting is read once, on the worker, and the reading is shared (apogee#111).
-- It needs nudge.jobs as 20261207000004 left it. Nothing here changes a row that exists.
--
-- Until now a posting was read with the AI once per student, on that student's budget, and the
-- result was kept in the student's own queue row (nudge.apply_queue.reading). The requirements
-- of a posting are the same for everyone, so the worker now reads each posting once and every
-- student's score is worked out from that one reading by plain code.
--
-- Two tables and two functions, the functions for the worker only:
--   nudge.job_readings          one row per job: what its posting asks for
--   nudge.postings_to_read      the postings the worker has to read now
--   nudge.worker_ai_days        what the worker spent on AI per day, for its daily limit
--   nudge.add_worker_ai_spend   adds one call to that count
--
-- Design notes:
--   * A reading is shared job data, like nudge.jobs: every signed-in student may read it, and
--     only the worker (service role) writes it. There is no write policy and no write grant for
--     students, so a student can never change what another student's score is worked out from.
--   * text_hash is the SHA-256 of the title and text that were read. It is worked out here, in
--     nudge.postings_to_read, which compares it with the posting as it is now: a changed posting
--     is read again, and the worker never has to fetch every text to find the changed ones.
--     template_version says which version of the reading (prompt and checks) made the row, so
--     all rows can be read again after the reading itself changes.
--   * whole_posting says whether the source gives the whole posting (an employer's own system)
--     or a part of it (an aggregator). A reading of a part gives a score, and never an automatic
--     application: a requirement may stand in the part that is missing.
--   * requirements is empty when the AI could not read the posting. The row then records the
--     attempt (attempts), so a posting that cannot be read is not paid for on every round.
--   * The worker's limit is counted here and not in the worker's memory, so a restart does not
--     reset it. The count is added to by one statement (nudge.add_worker_ai_spend), so two adds
--     at the same moment are both counted.
--   * apply_queue.reading stays as it is: the Nudge site now keeps the student's own role
--     judgement there (with the hash of the reading it belongs to) and no longer the
--     requirements. Its size limit covers both.

-- ---------------------------------------------------------------------------
-- nudge.job_readings
-- ---------------------------------------------------------------------------
create table nudge.job_readings (
  -- Gone with the job: a reading of a job that no longer exists is of no use.
  job_id uuid primary key references nudge.jobs (id) on delete cascade,
  -- What the posting asks for (JobRequirements in apogee lib/fit/types.ts): an object, or empty
  -- when the posting could not be read.
  requirements jsonb check (
    requirements is null
    or (jsonb_typeof(requirements) = 'object' and char_length(requirements::text) <= 30000)
  ),
  text_hash text not null check (text_hash ~ '^[0-9a-f]{64}$'),
  template_version smallint not null check (template_version > 0),
  whole_posting boolean not null,
  -- How often this text was tried with this version. 1 for a posting that was read.
  attempts smallint not null default 1 check (attempts between 1 and 100),
  read_at timestamptz not null default now()
);

-- Access: closed first, then reading for signed-in students.
alter table nudge.job_readings enable row level security;
revoke all on nudge.job_readings from public, anon, authenticated;
grant all on nudge.job_readings to service_role;
grant select on nudge.job_readings to authenticated;

create policy "Students read job readings" on nudge.job_readings
  for select to authenticated using (true);

-- The postings the worker has to read now: open jobs of the given sources with a title and
-- at least p_min_chars of text, that have no reading, whose title or text changed since the
-- reading, that were read by another version of the reading, that could not be read and were
-- tried fewer than p_max_attempts times, or whose reading says "whole posting" where the worker
-- now says "part" (or the other way round): a reading marked whole may lead to an automatic
-- application, so the mark never outlives the rule. Whole postings (p_whole_source_ids) first, then the
-- newest. The worker says which sources give a whole posting and which a part
-- (p_part_source_ids): that rule lives in apogee (lib/pipeline/reading.ts).
--
-- text_hash is the hash of exactly the title and description returned: the worker stores it
-- with the reading. failed_attempts is how often this text was tried with this version
-- without a reading (0 for a posting that is new or changed).
create function nudge.postings_to_read(
  p_whole_source_ids uuid[],
  p_part_source_ids uuid[],
  p_template_version integer,
  p_min_chars integer,
  p_max_attempts integer,
  p_limit integer
)
returns table (
  job_id uuid,
  title text,
  description text,
  text_hash text,
  whole_posting boolean,
  failed_attempts integer
)
language sql stable
set search_path = ''
as $$
  select j.id, j.title, j.description, h.text_hash,
    j.source_id = any (p_whole_source_ids),
    case
      when r.requirements is null and r.text_hash = h.text_hash and r.template_version = p_template_version
        then r.attempts::integer
      else 0
    end
  from nudge.jobs j
  cross join lateral (
    select encode(sha256(convert_to(j.title || E'\n' || j.description, 'UTF8')), 'hex') as text_hash
  ) h
  left join nudge.job_readings r on r.job_id = j.id
  where j.status = 'open'
    and (j.source_id = any (p_whole_source_ids) or j.source_id = any (p_part_source_ids))
    and btrim(j.title) <> ''
    and j.description is not null
    and char_length(btrim(j.description)) >= greatest(p_min_chars, 1)
    and (
      r.job_id is null
      or r.text_hash <> h.text_hash
      or r.template_version <> p_template_version
      or (r.requirements is null and r.attempts < p_max_attempts)
      or r.whole_posting <> (j.source_id = any (p_whole_source_ids))
    )
  order by (j.source_id = any (p_whole_source_ids)) desc, j.posted_at desc nulls last, j.id
  limit least(greatest(p_limit, 0), 1000);
$$;
-- Not security definer: it runs with the caller's rights. For the worker only.
revoke execute on function nudge.postings_to_read(uuid[], uuid[], integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function nudge.postings_to_read(uuid[], uuid[], integer, integer, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- nudge.worker_ai_days
-- ---------------------------------------------------------------------------
create table nudge.worker_ai_days (
  -- The calendar day in Amsterdam, as the worker counts it.
  day date not null,
  -- Which budget of the worker ('worker:pipeline' for reading postings).
  budget_key text not null check (char_length(budget_key) between 1 and 100),
  -- Millionths of a US dollar, like every AI cost on the Nudge site.
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  calls integer not null default 0 check (calls >= 0),
  updated_at timestamptz not null default now(),
  primary key (day, budget_key)
);

-- Access: the worker only. Students get nothing, and no policy exists.
alter table nudge.worker_ai_days enable row level security;
revoke all on nudge.worker_ai_days from public, anon, authenticated;
grant all on nudge.worker_ai_days to service_role;

-- Adds the cost of one AI call to a day's count and returns the day's new total.
--   22023  no key, no day, or a cost below zero
create function nudge.add_worker_ai_spend(p_budget_key text, p_day date, p_micro_usd bigint)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_total bigint;
begin
  if p_budget_key is null or p_day is null or p_micro_usd is null or p_micro_usd < 0 then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  insert into nudge.worker_ai_days as d (day, budget_key, spent_micro_usd, calls)
  values (p_day, p_budget_key, p_micro_usd, 1)
  on conflict (day, budget_key) do update
    set spent_micro_usd = d.spent_micro_usd + excluded.spent_micro_usd,
        calls = d.calls + 1,
        updated_at = now()
  returning d.spent_micro_usd into v_total;
  return v_total;
end;
$$;
-- Not security definer: it runs with the caller's rights, and only the service role has any on
-- the table. Closed to the others all the same.
revoke execute on function nudge.add_worker_ai_spend(text, date, bigint) from public, anon, authenticated;
grant execute on function nudge.add_worker_ai_spend(text, date, bigint) to service_role;
