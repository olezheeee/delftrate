-- Nudge: the job pipeline (Nudge build plan, Day 3, steps 3.1 to 3.3 and 3.5).
-- Runs after 20261207000001. It does not need the profile inputs migrations (…2 and …3).
--
--   * nudge.jobs gets what the pipeline and the fit score need: the posting's text, city,
--     kind of job, when it was found closed, and when a closed job came back (reposted).
--   * nudge.job_sources may now be a hiring-system board or a career page.
--   * nudge.job_listings: one row per posting on one site. Several listings of the same job
--     on different sites point at one row of nudge.jobs (duplicates merged).
--   * nudge.employer_feeds: the employers whose public hiring-system boards or career pages
--     the worker reads.
--
-- Access. The worker writes both new tables with service_role, which skips row-level
-- security. Students get nothing on employer_feeds. Of job_listings they read four columns,
-- which a job's page shows (the sites a job is on, each with its address, and whether it is
-- gone); the posting's id on the site and the dates stay with the worker. Students keep
-- reading jobs through the existing "Students read jobs" policy, which covers the new columns.
--
-- The checks on nudge.jobs columns that were already there (title, url) are tested against
-- the rows that exist, so this migration fails on a database where a job breaks one. Count
-- such rows before pushing; the development project had no jobs on 7 December 2026.

-- ---------------------------------------------------------------------------
-- nudge.jobs
-- ---------------------------------------------------------------------------
alter table nudge.jobs
  add column description text check (char_length(description) <= 100000),
  add column city text check (char_length(city) <= 200),
  add column employment_type text not null default 'other'
    check (employment_type in ('internship', 'working_student', 'thesis', 'graduate', 'other')),
  add column remote boolean,
  add column closed_at timestamptz,
  add column reposted_at timestamptz;

-- Rows closed before this change get a closing time, so the check below holds. Their
-- updated_at is that time and must stay it, so the trigger that sets it is off for this
-- one statement.
alter table nudge.jobs disable trigger set_updated_at;
update nudge.jobs set closed_at = updated_at where status = 'closed' and closed_at is null;
alter table nudge.jobs enable trigger set_updated_at;

alter table nudge.jobs
  add constraint jobs_title_length check (char_length(title) between 1 and 300),
  add constraint jobs_url_check check (url is null or (char_length(url) <= 2000 and url ~* '^https?://')),
  add constraint jobs_closed_check check ((status = 'closed') = (closed_at is not null));

-- The listings page asks for open jobs, newest first, jobs without a date last.
create index jobs_open_posted_idx on nudge.jobs (status, posted_at desc nulls last);
create index jobs_country_idx on nudge.jobs (country);

-- ---------------------------------------------------------------------------
-- nudge.job_sources
-- ---------------------------------------------------------------------------
alter table nudge.job_sources drop constraint job_sources_kind_check;
alter table nudge.job_sources add constraint job_sources_kind_check
  check (kind in ('aggregator', 'scraper', 'email_alert', 'manual', 'ats', 'career_page'));

-- ---------------------------------------------------------------------------
-- nudge.job_listings: one posting on one site.
-- ---------------------------------------------------------------------------
create table nudge.job_listings (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references nudge.jobs (id) on delete cascade,
  -- A site that still has listings cannot be removed: its jobs would stay open with no
  -- listing left to close them by. Remove or move the listings first.
  source_id uuid not null references nudge.job_sources (id) on delete restrict,
  -- The posting's id on that site, or its address when the site has no id. At most 500
  -- characters: it is in a unique index, which cannot hold a very long text. A longer
  -- address has to be shortened by the worker in a way that stays the same every round
  -- (for example a hash of it).
  external_id text not null check (char_length(external_id) between 1 and 500),
  url text check (url is null or (char_length(url) <= 2000 and url ~* '^https?://')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Set when the site stops showing the posting; cleared if it shows it again.
  gone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, external_id)
);
create index job_listings_job_id_idx on nudge.job_listings (job_id);
-- For the nightly recheck: live listings no round has seen for a while.
create index job_listings_live_last_seen_idx on nudge.job_listings (last_seen_at)
  where gone_at is null;

-- A job that was there before this table gets its one listing, so the worker recognises
-- the posting when it sees it again instead of adding the job a second time (which
-- nudge.jobs' own unique (source_id, external_id) would refuse).
insert into nudge.job_listings (job_id, source_id, external_id, url, first_seen_at, last_seen_at, gone_at)
select j.id, j.source_id, j.external_id, j.url, j.first_seen_at, j.last_seen_at, j.closed_at
from nudge.jobs j
where j.source_id is not null and char_length(j.external_id) between 1 and 500;

-- ---------------------------------------------------------------------------
-- nudge.employer_feeds: what the worker reads, per employer.
-- ---------------------------------------------------------------------------
create table nudge.employer_feeds (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references nudge.companies (id) on delete cascade,
  kind text not null check (kind in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'career_page')),
  -- The board's name on the hiring system, or the career page's address.
  board text not null check (char_length(board) between 1 and 2000),
  active boolean not null default true,
  last_fetched_at timestamptz,
  -- A short reason for the last failure (no response body), or null after a success.
  last_error text check (char_length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One feed per board, whatever capitals it is written with: "Acme" and "acme" are the same
-- board, and reading it twice would store every posting twice.
create unique index employer_feeds_kind_board_idx on nudge.employer_feeds (kind, lower(board));
create index employer_feeds_company_id_idx on nudge.employer_feeds (company_id);

create trigger set_updated_at before update on nudge.job_listings
  for each row execute function nudge_private.set_updated_at();
create trigger set_updated_at before update on nudge.employer_feeds
  for each row execute function nudge_private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access.
-- ---------------------------------------------------------------------------
alter table nudge.job_listings enable row level security;
alter table nudge.employer_feeds enable row level security;

revoke all on nudge.job_listings, nudge.employer_feeds from public, anon, authenticated;
grant all on nudge.job_listings, nudge.employer_feeds to service_role;

-- What a job's page shows of its listings, and the two columns that join them to the job
-- and to the site. Nothing else, and no writing.
grant select (job_id, source_id, url, gone_at) on nudge.job_listings to authenticated;
create policy "Students read job listings" on nudge.job_listings
  for select to authenticated using (true);
