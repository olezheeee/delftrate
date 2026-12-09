-- Nudge: automatic applying (build plan Day 6, steps 6.1, 6.2, 6.6 and 6.7; apogee#25).
-- Runs after 20261207000004 (nudge.jobs as the pipeline left it). It does not need
-- 20261209000001.
--
-- Two things:
--   * nudge.rules gets what switching automatic applying on needs: when the student agreed
--     to what is sent in their name (never on without that), after how many rejections in a
--     row Nudge pauses itself, and when it last did.
--   * nudge.apply_queue: one row per student and job that Nudge looked at for automatic
--     applying. It says whether the job waits to be applied to, was sent, needs the student,
--     or was left out and why, with the match score and what was read from the posting, so a
--     job is read once per student and can be judged again when their rules change.
--
-- Access. Both are the student's own rows, like the tracker (nudge.applications): the Nudge
-- site writes them with the student's own session, also when the browser extension asks.
-- Nothing here lets a student do what they could not already do by hand in the tracker.

-- ---------------------------------------------------------------------------
-- nudge.rules
-- ---------------------------------------------------------------------------
alter table nudge.rules
  add column auto_apply_accepted_at timestamptz,
  add column pause_after_rejections smallint check (pause_after_rejections between 1 and 20),
  add column auto_paused_at timestamptz;

-- The switch was only stored until now and nobody was shown what it sends: it starts off.
update nudge.rules set auto_apply = false where auto_apply;

alter table nudge.rules
  add constraint rules_auto_apply_accepted check (not auto_apply or auto_apply_accepted_at is not null),
  -- Automatic applying needs a minimum match score: without one every eligible job goes out.
  add constraint rules_auto_apply_minimum check (not auto_apply or min_match_score is not null);

-- ---------------------------------------------------------------------------
-- nudge.apply_queue
-- ---------------------------------------------------------------------------
create table nudge.apply_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  job_id uuid not null references nudge.jobs (id) on delete cascade,
  -- The tracker entry, made when the job's turn comes. Removing that entry from the tracker
  -- only clears the link: the row stays, so the job is not queued a second time.
  application_id uuid,
  --   queued       waits for its turn
  --   needs_you    stopped: the student has to do something (see reason)
  --   sent         sent, and the site confirmed it
  --   unconfirmed  send was pressed but no confirmation was seen
  --   failed       tried, and the page could not be worked with
  --   skipped      left out (see reason)
  state text not null check (state in ('queued', 'needs_you', 'sent', 'unconfirmed', 'failed', 'skipped')),
  reason text check (char_length(reason) between 1 and 50),
  score smallint check (score between 0 and 100),
  -- What was read from the posting (requirements and the role judgement), kept so the job
  -- can be judged again without reading it again.
  reading jsonb check (char_length(reading::text) <= 30000),
  -- How often its turn came.
  attempts smallint not null default 0 check (attempts between 0 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id),
  foreign key (application_id, user_id) references nudge.applications (id, user_id)
    on delete set null (application_id)
);
create index apply_queue_user_state_idx on nudge.apply_queue (user_id, state);
create index apply_queue_job_idx on nudge.apply_queue (job_id);
create index apply_queue_application_idx on nudge.apply_queue (application_id);

create trigger set_updated_at before update on nudge.apply_queue
  for each row execute function nudge_private.set_updated_at();

-- Access: closed first, then the student's own rows only.
alter table nudge.apply_queue enable row level security;
revoke all on nudge.apply_queue from public, anon, authenticated;
grant all on nudge.apply_queue to service_role;
grant select, insert, update, delete on nudge.apply_queue to authenticated;

create policy "Students read their own rows" on nudge.apply_queue
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students create their own rows" on nudge.apply_queue
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students update their own rows" on nudge.apply_queue
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.apply_queue
  for delete to authenticated using (user_id = (select auth.uid()));
