-- Nudge: events, hackathons, competitions and programmes for the Opportunities tab (apogee#143).
-- Nothing here changes a table or row that exists.
--
-- The worker reads public event calendars and pages, adds and updates one row per source and id,
-- and closes the rows of events that are over, cancelled, gone from their source, or whose source
-- was taken out of its list.
--
-- Design notes:
--   * Shared data, like nudge.job_readings: only the worker (service role) writes it. There is no
--     write policy and no write grant for students.
--   * Students read open events only. A closed one is kept, so that it keeps its id and first_seen_at
--     when it returns, but it may come from a source that asked not to be shown any more.
--   * The lists of categories and areas are those of lib/pipeline/opportunities/types.ts in Nudge.

create table nudge.opportunities (
  id uuid primary key default gen_random_uuid(),
  source text not null check (char_length(source) between 1 and 50),
  source_id text not null check (char_length(source_id) between 1 and 500),
  -- The feed it was read from: one source can have several.
  feed text not null,
  source_name text not null,
  title text not null check (char_length(title) between 1 and 200),
  organiser text not null,
  category text not null check (category in (
    'Hackathons', 'Networking events', 'Student societies', 'Competitions',
    'Research positions', 'Scholarships', 'Summer schools'
  )),
  place text not null,
  area text not null check (area in ('nl', 'europe', 'world', 'online')),
  -- IANA zone of an event abroad, when known. A rough one ("Etc/GMT+6") gives only the day.
  time_zone text,
  starts_at timestamptz not null,
  -- All-day events: 00:00 Amsterdam time of the day after the last one.
  ends_at timestamptz,
  all_day boolean not null default false,
  url text not null check (url ~ '^https?://'),
  summary text not null,
  tags text[] not null default '{}',
  -- The last day to sign up, when the source gives one, and what it is called.
  deadline date,
  deadline_label text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Empty while the event is open.
  closed_at timestamptz,
  -- The worker's upsert uses this.
  unique (source, source_id)
);

create index opportunities_open_starts_idx on nudge.opportunities (starts_at) where closed_at is null;

-- Access: closed first, then reading for signed-in students.
alter table nudge.opportunities enable row level security;
revoke all on nudge.opportunities from public, anon, authenticated;
grant all on nudge.opportunities to service_role;
grant select on nudge.opportunities to authenticated;

create policy "Students read open opportunities" on nudge.opportunities
  for select to authenticated using (closed_at is null);
