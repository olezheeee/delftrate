-- Nudge: the job pipeline (Nudge build plan, Day 3, steps 3.1 to 3.3 and 3.5).
--
--   * nudge.jobs gets what the pipeline and the fit score need: the posting's text, city,
--     kind of job, when it was found closed, and when a closed job came back (reposted).
--   * nudge.job_sources may now be a hiring-system board or a career page.
--   * nudge.job_listings: one row per posting on one site. Several listings of the same job
--     on different sites point at one row of nudge.jobs (duplicates merged).
--   * nudge.employer_feeds: the employers whose public hiring-system boards or career pages
--     the worker reads.
--
-- Access: the two new tables are for the worker only. It writes with service_role, which
-- skips row-level security. Students get no right on them: row-level security is on and
-- there is no policy, and anon and authenticated get no grant. Students keep reading jobs
-- through the existing "Students read jobs" policy, which covers the new columns.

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

-- Rows closed before this change get a closing time, so the check below holds.
update nudge.jobs set closed_at = updated_at where status = 'closed' and closed_at is null;

alter table nudge.jobs
  add constraint jobs_title_length check (char_length(title) between 1 and 300),
  add constraint jobs_url_check check (url is null or (char_length(url) <= 2000 and url ~* '^https?://')),
  add constraint jobs_closed_check check ((status = 'closed') = (closed_at is not null));

create index jobs_open_posted_idx on nudge.jobs (status, posted_at desc);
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
  source_id uuid not null references nudge.job_sources (id) on delete cascade,
  -- The posting's id on that site (or its address when the site has no id).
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
  updated_at timestamptz not null default now(),
  unique (kind, board)
);
create index employer_feeds_company_id_idx on nudge.employer_feeds (company_id);

create trigger set_updated_at before update on nudge.job_listings
  for each row execute function nudge_private.set_updated_at();
create trigger set_updated_at before update on nudge.employer_feeds
  for each row execute function nudge_private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access: the worker only.
-- ---------------------------------------------------------------------------
alter table nudge.job_listings enable row level security;
alter table nudge.employer_feeds enable row level security;

revoke all on nudge.job_listings, nudge.employer_feeds from public, anon, authenticated;
grant all on nudge.job_listings, nudge.employer_feeds to service_role;
