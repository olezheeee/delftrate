-- Nudge: the apply links of LinkedIn jobs that the worker scraped (apogee#150).
-- Runs after 20261225000001. It replaces nudge.claim_linkedin_job_page and
-- nudge_private.linkedin_risk_text_version (both last defined in 20261225000001).
--
-- The worker scrapes LinkedIn jobs with their descriptions from the signed-out page, which shows
-- no link to the employer. The student's extension later opens the job's page once and reads the
-- link. Until now a job with a text was never claimed, so that link could never be read.
--
-- Design notes:
--   * link_read_at says when a student's signed-in browser last looked for the link. Null means
--     only the scraper read the page. The rows that exist were all read by students' browsers,
--     so they get their read_at.
--   * A job with a text can be claimed only when it has a page row with no link_read_at and an
--     apply_kind of 'external' or 'unknown'. A job with a text and no page row stays skipped.
--     Every other reason to skip, the daily limit and the locking are as before.
--     nudge.linkedin_pages_to_read does not change: reading in the background stays for jobs
--     without a text.
--   * Such a page is opened by automatic applying, without a click. Version 4 of the risk text
--     said that LinkedIn is read only after a click, so the text gets version 5, and a job with a
--     text is claimed only by a student who accepted it. Everything else keeps its version.
--   * A link from one student's browser is unchecked, so other students only ever get
--     apply_form_url: a form address that the worker rebuilt, on an account at the hiring system
--     that another source already gave for the same company. apply_url stays unreadable in
--     nudge.linkedin_job_pages.
--   * Most links are on an account nobody else gave. own_look then says that the link leads to a
--     form Nudge can fill in, and each student's own browser reads the link again before Nudge
--     applies there for that student: nobody's application goes to an address only another
--     student sent. Such a page is claimed also after others read it, until the student's own
--     rows (kept 7 days) hold an answer.
--   * Looking for a link has its own limits (nudge_private.linkedin_link_looks): one look per
--     student and job in 20 hours and 3 in 7 days, so no student uses up another one's looks. A
--     page that 3 students opened in 7 days without anything to send rests for everyone. Only
--     students whose browser read another page within a day of that look count: a browser that is
--     signed out of LinkedIn, or set to another language, says nothing about the page. With 6
--     students in all it rests too, so that a removed job is not opened by everyone.
--     nudge.linkedin_link_rests tells the site which of a student's jobs rest, by the same rule.
--   * link_checked_at says when the worker last worked out apply_form_url from apply_url.
--     Students do not read it. The rows that exist stay null, so the worker works through them.
--   * A student may now read the kind and the address of their own queued pages: their own
--     browser sent them. The row policy shows no other student's rows.
--   * A page that gives the scraper no text would be paid for again and again, so
--     nudge.linkedin_scrape_tries keeps the count for the worker.

-- ---------------------------------------------------------------------------
-- Version 5 of the risk text names job pages opened by automatic applying.
-- ---------------------------------------------------------------------------
create or replace function nudge_private.linkedin_risk_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 5 $$;

-- ---------------------------------------------------------------------------
-- The shared result gets the checked form address and when the link was looked for and checked.
-- ---------------------------------------------------------------------------
alter table nudge.linkedin_job_pages
  add column apply_form_url text
    check (apply_form_url is null or (char_length(apply_form_url) <= 2000 and apply_form_url ~* '^https://')),
  add column link_read_at timestamptz,
  add column own_look boolean not null default false,
  add column link_checked_at timestamptz;

-- Every row until now was read by a student's browser.
update nudge.linkedin_job_pages set link_read_at = read_at;

-- The worker looks for the addresses it has not worked out yet.
create index linkedin_job_pages_link_unchecked_idx on nudge.linkedin_job_pages (read_at)
  where apply_url is not null and link_checked_at is null;

-- In addition to the columns of 20261225000001. Still not apply_url.
grant select (apply_form_url, link_read_at, own_look) on nudge.linkedin_job_pages to authenticated;

-- The student's own browser sent these. The row policy shows only their own rows.
grant select (apply_kind, apply_url) on nudge.linkedin_page_reads to authenticated;

-- ---------------------------------------------------------------------------
-- How often the worker tried to scrape a job's page. Written and read by the worker only.
-- ---------------------------------------------------------------------------
create table nudge.linkedin_scrape_tries (
  job_id uuid primary key references nudge.jobs (id) on delete cascade,
  tries smallint not null default 0 check (tries >= 0),
  last_try_at timestamptz not null default now(),
  result text check (char_length(result) <= 300)
);
alter table nudge.linkedin_scrape_tries enable row level security;
revoke all on nudge.linkedin_scrape_tries from public, anon, authenticated;
grant all on nudge.linkedin_scrape_tries to service_role;

-- ---------------------------------------------------------------------------
-- Each student's looks for the link of a job. Closed, like nudge_private.linkedin_page_claims.
-- ---------------------------------------------------------------------------
create table nudge_private.linkedin_link_looks (
  job_id uuid not null references nudge.jobs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  tries smallint not null default 1,
  looked_at timestamptz not null default now(),
  primary key (job_id, user_id)
);
create index linkedin_link_looks_user_id_idx on nudge_private.linkedin_link_looks (user_id);
alter table nudge_private.linkedin_link_looks enable row level security;
revoke all on nudge_private.linkedin_link_looks from public, anon, authenticated;
grant all on nudge_private.linkedin_link_looks to service_role;

-- The jobs whose page this student is not to open now for the link; only p_job_id when given.
create function nudge_private.linkedin_link_rests(p_user uuid, p_job_id uuid default null) returns setof uuid
language sql stable
set search_path = ''
as $$
  select l.job_id from nudge_private.linkedin_link_looks l
  where l.user_id = p_user and (p_job_id is null or l.job_id = p_job_id)
    and (l.looked_at > now() - interval '20 hours' or (l.tries >= 3 and l.looked_at > now() - interval '7 days'))
  union
  -- Each student counts once, so nobody makes a job rest for the others alone.
  select l.job_id from nudge_private.linkedin_link_looks l
  where (p_job_id is null or l.job_id = p_job_id)
    and l.looked_at > now() - interval '7 days'
    and not exists (select 1 from nudge.linkedin_page_reads r where r.job_id = l.job_id and r.user_id = l.user_id)
  group by l.job_id
  having count(*) >= 6
    -- Or 3 whose browser could read LinkedIn then, so it was the page.
    or count(*) filter (where exists (
      select 1 from nudge.linkedin_page_reads r
      where r.user_id = l.user_id and r.job_id <> l.job_id
        and r.read_at between l.looked_at - interval '1 day' and l.looked_at + interval '1 day')) >= 3
$$;
revoke all on function nudge_private.linkedin_link_rests(uuid, uuid) from public, anon, authenticated;

-- The same for the signed-in student, of the jobs in their own queue.
create function nudge.linkedin_link_rests() returns uuid[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(r.job_id), '{}')
  from nudge_private.linkedin_link_rests((select auth.uid())) as r (job_id)
  where exists (select 1 from nudge.apply_queue q where q.user_id = (select auth.uid()) and q.job_id = r.job_id)
$$;
revoke all on function nudge.linkedin_link_rests() from public, anon;
grant execute on function nudge.linkedin_link_rests() to authenticated;

-- ---------------------------------------------------------------------------
-- As in 20261225000001, with one change: a job with a text is not skipped while its link was
-- never looked for (a page row with no link_read_at, apply_kind 'external' or 'unknown'), or while
-- it has own_look and this student's own rows hold no answer; both need version 5 of the risk text.
-- Such a look counts against the limits of looks (nudge_private.linkedin_link_rests), not against the job's 3 tries.
-- ---------------------------------------------------------------------------
create or replace function nudge.claim_linkedin_job_page(p_job_id uuid)
returns table (allowed boolean, skipped boolean, linkedin_id text, used integer, daily_limit integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := nudge_private.caller_with_live_session();
  v_limit integer := nudge_private.linkedin_job_page_limit(v_user);
  v_day date := (now() at time zone 'Europe/Amsterdam')::date;
  v_linkedin_id text;
  v_claimed_by uuid;
  v_claimed_at timestamptz;
  v_tries smallint;
  v_skip boolean := true;
  v_text boolean;
  v_own_look boolean := false;
  v_looking boolean := false; -- the job has a text, and this student may look for its link
  v_used integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_job_id is null then
    raise exception 'Invalid arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user) then
    raise exception 'LinkedIn is not connected' using errcode = '55000';
  end if;
  if not exists (
    select 1 from nudge.linkedin_connections c
    where c.user_id = v_user and c.risk_text_version >= 4
  ) then
    raise exception 'The LinkedIn risk text of this version is not accepted' using errcode = '55000';
  end if;

  -- Only a LinkedIn job gets a claim row.
  select j.external_id into v_linkedin_id
  from nudge.jobs j
  join nudge.job_sources s on s.id = j.source_id
  where j.id = p_job_id and s.slug = 'linkedin' and j.status = 'open' and j.external_id ~ '^[0-9]{1,20}$';

  if found then
    -- The insert takes the lock (do update, which changes nothing), so two claims of one job
    -- are serialised. What follows is read after the lock, and so sees what the other did.
    insert into nudge_private.linkedin_page_claims as p (job_id)
    values (p_job_id)
    on conflict (job_id) do update set job_id = excluded.job_id
    returning p.claimed_by, p.claimed_at, p.tries into v_claimed_by, v_claimed_at, v_tries;

    select j.description is not null into v_text from nudge.jobs j where j.id = p_job_id;

    if v_text and exists (select 1 from nudge.linkedin_connections c where c.user_id = v_user and c.risk_text_version >= 5) then
      -- Others read the link, and this student's own browser gave no answer yet.
      v_own_look := exists (select 1 from nudge.linkedin_job_pages g where g.job_id = p_job_id and g.own_look)
        and not exists (
          select 1 from nudge.linkedin_page_reads r
          where r.job_id = p_job_id and r.user_id = v_user
            and (r.processed_at is null or r.apply_url is not null or r.apply_kind in ('easy_apply', 'applied', 'closed')));
      -- The scraper brought the text, and no student's browser has looked for the link yet.
      v_looking := v_own_look or exists (
        select 1 from nudge.linkedin_job_pages g
        where g.job_id = p_job_id and g.link_read_at is null and g.apply_kind in ('external', 'unknown'));
    end if;

    v_skip :=
      -- A text means there is nothing to read, unless this student may look for the link.
      (v_text and not v_looking)
      or (not v_own_look
        and exists (select 1 from nudge.linkedin_page_reads r where r.job_id = p_job_id and r.processed_at is null))
      -- The student's own claim does not hold them back: a read that failed may be tried again.
      or coalesce(v_claimed_by <> v_user and v_claimed_at > now() - interval '15 minutes', false)
      or case
        when v_looking then exists (select 1 from nudge_private.linkedin_link_rests(v_user, p_job_id))
        else coalesce(v_tries >= 3 and v_claimed_at > now() - interval '7 days', false)
      end;
  end if;

  if v_skip then
    return query select false, true, null::text,
      coalesce((select r.reads from nudge_private.linkedin_reads r
                where r.user_id = v_user and r.day = v_day and r.kind = 'job_page'), 0),
      v_limit;
    return;
  end if;

  v_used := nudge_private.count_linkedin_read(v_user, 'job_page');
  if v_used is null then
    return query select false, false, null::text, v_limit, v_limit;
    return;
  end if;

  update nudge_private.linkedin_page_claims p
  set claimed_by = v_user,
      claimed_at = now(),
      tries = case
        when v_looking then 0 -- there is a text: the tries to read one are over
        when p.claimed_at > now() - interval '7 days' then p.tries + 1
        else 1 end
  where p.job_id = p_job_id;
  if v_looking then
    insert into nudge_private.linkedin_link_looks as l (job_id, user_id)
    values (p_job_id, v_user)
    on conflict (job_id, user_id) do update set
      tries = case when l.looked_at > now() - interval '7 days' then l.tries + 1 else 1 end,
      looked_at = now();
  end if;
  return query select true, false, v_linkedin_id, v_used, v_limit;
end;
$$;
