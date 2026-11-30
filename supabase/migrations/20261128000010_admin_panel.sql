-- DelftRate schema, part 15: what the admin panel needs to read.
--
--   1. A log of who hid or showed a professor. Votes already have one (manual_vote_changes);
--      hiding a professor changes what every student sees, so it gets one too.
--   2. admin_activity(): per programme, how many students registered (in total, today, in
--      the last 7 and 30 days) and how many ratings they submitted.
--   3. admin_change_log(): the vote log and the visibility log read as one list, newest
--      first, with the e-mail address of the admin, the course code and the professor name
--      filled in. The e-mail addresses live in auth.users, which the API cannot read, so this
--      is a function.
--   4. set_manual_votes() takes the count the admin's editor showed and refuses the write when
--      the stored count has changed since, so two admins cannot overwrite each other unseen.
--
-- Everything here is for admins only. The tables and functions check it themselves, so the
-- admin pages are not the only line of defence.

-- ---------------------------------------------------------------------------
-- Professor visibility log. Written by a trigger only.
-- The professor is a plain id on purpose, as in manual_vote_changes: the log outlives a
-- professor who is removed later.
-- ---------------------------------------------------------------------------
create table public.professor_visibility_changes (
  id bigint generated always as identity primary key,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now(),
  professor_id uuid not null,
  -- The state after the change: true when the professor was hidden, false when shown again.
  hidden boolean not null
);
create index professor_visibility_changes_changed_at_idx
  on public.professor_visibility_changes (changed_at desc);
create index professor_visibility_changes_professor_id_idx
  on public.professor_visibility_changes (professor_id);

create function private.log_professor_visibility_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.professor_visibility_changes (changed_by, professor_id, hidden)
  values ((select auth.uid()), new.id, new.hidden);
  return null;
end;
$$;

-- A professor created hidden by an admin through the API is logged as hidden by that admin.
-- One created visible is the normal case and writes nothing, and so do inserts without a
-- signed-in user (the example data in seed.sql, the course import), which no admin made.
create trigger professors_log_hidden_insert
  after insert on public.professors
  for each row
  when (new.hidden and auth.uid() is not null)
  execute function private.log_professor_visibility_change();

-- Only a real change of the flag is logged: a rename, or saving the same value again,
-- writes nothing.
create trigger professors_log_visibility_change
  after update of hidden on public.professors
  for each row
  when (old.hidden is distinct from new.hidden)
  execute function private.log_professor_visibility_change();

alter table public.professor_visibility_changes enable row level security;

-- The log is read-only for everyone, admins included.
grant select on public.professor_visibility_changes to authenticated;

create policy "Admins read the professor visibility log"
  on public.professor_visibility_changes for select
  to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Activity per programme.
-- An account counts once it finished registering, which means it has a profile (the same
-- definition as site_totals). "Today" starts at midnight in Amsterdam, where the students
-- are; the 7 and 30 days are plain spans back from now. A rating is one row in
-- subject_ratings, one per student and course, however often it was changed.
-- Security definer: it counts profiles and ratings that an admin may not read one by one.
-- ---------------------------------------------------------------------------
create function public.admin_activity()
returns table (
  programme_id text,
  programme_name text,
  registrations integer,
  today integer,
  last_7_days integer,
  last_30_days integer,
  ratings integer
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_today timestamptz :=
    date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam';
begin
  if not public.is_admin() then
    raise exception 'Only admins can read this.' using errcode = '42501';
  end if;

  return query
  select
    g.id,
    g.name,
    (select count(*) from public.profiles p where p.programme_id = g.id)::integer,
    (select count(*) from public.profiles p
       where p.programme_id = g.id and p.created_at >= v_today)::integer,
    (select count(*) from public.profiles p
       where p.programme_id = g.id and p.created_at >= now() - interval '7 days')::integer,
    (select count(*) from public.profiles p
       where p.programme_id = g.id and p.created_at >= now() - interval '30 days')::integer,
    (select count(*) from public.subject_ratings r
       join public.profiles p on p.id = r.user_id
       where p.programme_id = g.id)::integer
  from public.programmes g
  order by g.id;
end;
$$;
grant execute on function public.admin_activity() to authenticated;

-- ---------------------------------------------------------------------------
-- The change log: manual vote changes ('votes') and professor visibility changes
-- ('visibility') in one list, newest first. Columns that do not apply to a kind are null.
-- The e-mail address, course code and professor name are null when the account, the course
-- or the professor no longer exists. With a course id, the list holds the vote changes of
-- that course and the visibility changes of the professors who teach it now. The limit is
-- kept between 1 and 1000.
-- ---------------------------------------------------------------------------
create function public.admin_change_log(
  p_course_id uuid default null,
  p_limit integer default 200
)
returns table (
  kind text,
  changed_at timestamptz,
  changed_by_email text,
  course_id uuid,
  course_code text,
  professor_id uuid,
  professor_name text,
  criterion public.criterion,
  value smallint,
  old_count smallint,
  new_count smallint,
  hidden boolean
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read this.' using errcode = '42501';
  end if;

  return query
  select
    l.kind, l.changed_at, u.email::text, l.course_id, c.code, l.professor_id, pr.name,
    l.criterion, l.value, l.old_count, l.new_count, l.hidden
  from (
    select
      'votes'::text as kind, v.changed_at, v.changed_by, v.id as sort_id,
      v.course_id, v.professor_id, v.criterion, v.value, v.old_count, v.new_count,
      null::boolean as hidden
    from public.manual_vote_changes v
    where p_course_id is null or v.course_id = p_course_id
    union all
    select
      'visibility'::text, h.changed_at, h.changed_by, h.id,
      null::uuid, h.professor_id, null::public.criterion, null::smallint, null::smallint,
      null::smallint, h.hidden
    from public.professor_visibility_changes h
    where p_course_id is null
      or exists (
        select 1 from public.course_professors cp
        where cp.course_id = p_course_id and cp.professor_id = h.professor_id
      )
  ) l
  left join auth.users u on u.id = l.changed_by
  left join public.courses c on c.id = l.course_id
  left join public.professors pr on pr.id = l.professor_id
  order by l.changed_at desc, l.sort_id desc
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
end;
$$;
grant execute on function public.admin_change_log(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Manual votes without lost updates.
-- The old version overwrote the stored count with whatever the editor sent. An editor that
-- was opened before another admin saved still showed the old count, and its Save silently
-- replaced the other admin's votes. Now the editor also sends the count it showed
-- (p_expected_count), and the write only happens when that is still the stored count. A
-- missing row counts as 0. Otherwise nothing is written or logged and the error is PT409,
-- so the admin panel can show the current count and let the admin decide again.
-- The compare and the write are one statement on a locked row, so two saves at the same
-- moment cannot both pass the check. The old signature is dropped, so no write without the
-- check is left.
-- Still runs with the caller's rights: the policies on manual_votes decide as before, and
-- the trigger logs the change under the admin who made it.
-- ---------------------------------------------------------------------------
drop function public.set_manual_votes(uuid, public.criterion, smallint, smallint, uuid);

create function public.set_manual_votes(
  p_course_id uuid,
  p_criterion public.criterion,
  p_value smallint,
  p_expected_count smallint,
  p_count smallint,
  p_professor_id uuid default null
) returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Checked first, so a student always gets "not allowed", never "someone else changed it".
  if not public.is_admin() then
    raise exception 'Only admins can change manual votes.' using errcode = '42501';
  end if;
  if p_expected_count is null then
    raise exception 'The count the editor showed is required.' using errcode = '23502';
  end if;

  if p_expected_count = 0 then
    -- No row yet, or a row at 0. If another admin adds the row at the same moment, this
    -- insert waits for them and then finds the conflict, and the condition sees their count.
    insert into public.manual_votes as m (course_id, professor_id, criterion, value, count)
    values (p_course_id, p_professor_id, p_criterion, p_value, p_count)
    on conflict on constraint manual_votes_one_count_per_value
    do update set count = excluded.count
    where m.count = 0;
  else
    -- A count above 0 means the row must exist with exactly that count.
    update public.manual_votes m
    set count = p_count
    where m.course_id = p_course_id
      and m.professor_id is not distinct from p_professor_id
      and m.criterion = p_criterion
      and m.value = p_value
      and m.count = p_expected_count;
  end if;

  if not found then
    raise exception 'Someone else changed these votes in the meantime.' using errcode = 'PT409';
  end if;
end;
$$;
grant execute on function public.set_manual_votes(uuid, public.criterion, smallint, smallint, smallint, uuid)
  to authenticated;
