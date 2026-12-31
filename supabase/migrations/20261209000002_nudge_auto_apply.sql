-- Nudge: automatic applying (build plan Day 6, steps 6.1, 6.2, 6.6 and 6.7; apogee#25).
-- Runs after 20261209000001 (apply it first: it has the earlier number). It needs
-- nudge.jobs as 20261207000004 left it.
--
-- Two things:
--   * nudge.rules gets what switching automatic applying on needs: the record that the
--     student agreed to what is sent in their name (which text, and when), after how many
--     rejections in a row Nudge pauses itself, and when it last did.
--   * nudge.apply_queue: one row per student and job that Nudge looked at for automatic
--     applying. It says whether the job waits to be applied to, was sent, needs the student,
--     or was left out and why, with the match score and what was read from the posting, so a
--     job is read once per student and can be judged again when their rules change.
--
-- Nothing here changes a row that exists or refuses what the Nudge site saves today: the
-- switch (nudge.rules.auto_apply) may be on in a row whose student never agreed. It then does
-- nothing: the Nudge site applies automatically only for a student whose agreement is on
-- record for the text of today (lib/auto/store.ts in apogee).
--
-- Access. The rules and the queue are the student's own rows, like the tracker
-- (nudge.applications): the Nudge site writes them with the student's own session, also when
-- the browser extension asks. The agreement is the exception: it is written only by
-- nudge.accept_auto_apply, with the database's clock and a version of the text it knows.

-- ---------------------------------------------------------------------------
-- nudge.rules
-- ---------------------------------------------------------------------------
alter table nudge.rules
  add column auto_apply_accepted_at timestamptz,
  add column auto_apply_text_version smallint check (auto_apply_text_version > 0),
  add column pause_after_rejections smallint check (pause_after_rejections between 1 and 20),
  add column auto_paused_at timestamptz,
  add constraint rules_auto_apply_agreement
    check ((auto_apply_accepted_at is null) = (auto_apply_text_version is null));

-- Students write every column but the two of the agreement. (A grant on the whole table
-- would cover them, so the table's grant is replaced by one per column.)
revoke insert, update on nudge.rules from authenticated;
grant insert (user_id, auto_apply, paused, min_match_score, daily_cap, excluded_company_ids,
    excluded_company_names, pause_after_rejections, auto_paused_at),
  update (user_id, auto_apply, paused, min_match_score, daily_cap, excluded_company_ids,
    excluded_company_names, pause_after_rejections, auto_paused_at)
  on nudge.rules to authenticated;

-- The version of the text "what automatic applying sends in your name" that can be accepted
-- now. Raise it here, in a new migration, before AUTO_APPLY_TEXT_VERSION is raised on the
-- Nudge site: a version the database does not know is refused.
create function nudge_private.auto_apply_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 1 $$;
revoke execute on function nudge_private.auto_apply_text_version() from public, anon, authenticated;

-- The signed-in student agrees to the text of the given version. Agreeing again to the same
-- or an older text changes nothing; a newer one is recorded with a new time. Every agreement
-- also goes into the activity log, which students cannot change.
--   28000  not signed in (or the session has ended)
--   22023  no such version
create function nudge.accept_auto_apply(p_version integer) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_changed integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_version is null or p_version < 1 or p_version > nudge_private.auto_apply_text_version() then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;

  insert into nudge.rules as r (user_id, auto_apply_accepted_at, auto_apply_text_version)
  values (v_user, now(), p_version)
  on conflict (user_id) do update
    set auto_apply_accepted_at = now(), auto_apply_text_version = excluded.auto_apply_text_version
    where coalesce(r.auto_apply_text_version, 0) < excluded.auto_apply_text_version;
  get diagnostics v_changed = row_count;

  if v_changed > 0 then
    insert into nudge.activity_log (user_id, actor, action, subject_type, details)
    values (v_user, 'student', 'auto_apply_accepted', 'rules',
      jsonb_build_object('version', p_version));
  end if;
end;
$$;
revoke execute on function nudge.accept_auto_apply(integer) from public, anon;
grant execute on function nudge.accept_auto_apply(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- nudge.apply_queue
-- ---------------------------------------------------------------------------
create table nudge.apply_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Empty once the job's row is gone from nudge.jobs: what was sent stays on record.
  job_id uuid references nudge.jobs (id) on delete set null,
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
  -- One per student and job, a few thousand characters each: when the table grows, rows of
  -- jobs closed long ago can be emptied of it (nothing reads it once a job is closed).
  reading jsonb check (char_length(reading::text) <= 30000),
  -- How often its turn came. The Nudge site gives up after a few; no upper bound here, so
  -- counting a turn can never be what refuses a change of state.
  attempts smallint not null default 0 check (attempts >= 0),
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
