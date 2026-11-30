-- DelftRate schema, part 16: the parts of a course.
--
-- Some courses are graded from separate exams, each with its own lecturer: AE1110-I has the
-- parts General, Aerodynamics and Flight mechanics, and AE1241 has one exam in quarter 3 and
-- one in quarter 4 with the same lecturer. This stores those parts and who teaches each.
-- Ratings per part come in a later migration; nothing about ratings changes here.

-- One part of a course. "position" is the order on the course page, 1 first.
create table public.course_parts (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  position smallint not null check (position >= 1),
  -- Not checked against courses.quarters on purpose: the course import validates that, and a
  -- check across tables would block changing the quarters of a course that has parts.
  quarter smallint not null check (quarter between 1 and 4),
  -- Deferred, so one statement can swap the positions of two parts.
  unique (course_id, position) deferrable initially deferred,
  -- The target of the composite key below: a part belongs to exactly one course.
  unique (id, course_id)
);

-- Names are unique per course whatever their capitals, as the course data validator and
-- data/courses/README.md say. The import's "on conflict (course_id, lower(name))" relies on
-- this index.
create unique index course_parts_name_key on public.course_parts (course_id, lower(name));

-- Which lecturers teach a part. A part's lecturer must teach the course too; removing the
-- lecturer from the course removes them from its parts. course_id is repeated here so both
-- keys can be checked by the database.
create table public.course_part_professors (
  part_id uuid not null,
  course_id uuid not null,
  professor_id uuid not null,
  primary key (part_id, professor_id),
  foreign key (part_id, course_id)
    references public.course_parts (id, course_id) on delete cascade,
  foreign key (course_id, professor_id)
    references public.course_professors (course_id, professor_id) on delete cascade,
  -- Repeats what the key to course_professors already implies, but lets the API embed the
  -- lecturer.
  foreign key (professor_id) references public.professors (id) on delete cascade
);

create index course_part_professors_course_professor_idx
  on public.course_part_professors (course_id, professor_id);

-- Access rules. Signed-in users read, admins write. The tables stay closed to
-- signed-out visitors; the public calendar reads parts through calendar_course_parts() below.
alter table public.course_parts enable row level security;
alter table public.course_part_professors enable row level security;

grant select, insert, update, delete on public.course_parts to authenticated;
grant select, insert, delete on public.course_part_professors to authenticated;

create policy "Signed-in users read course parts"
  on public.course_parts for select
  to authenticated
  using (true);

-- Like course_professors: a hidden professor disappears from the parts too.
create policy "Signed-in users read part links to visible professors"
  on public.course_part_professors for select
  to authenticated
  using (exists (select 1 from public.professors p where p.id = professor_id));

create policy "Admins add course parts" on public.course_parts for insert
  to authenticated with check ((select public.is_admin()));
create policy "Admins change course parts" on public.course_parts for update
  to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Admins remove course parts" on public.course_parts for delete
  to authenticated using ((select public.is_admin()));

create policy "Admins add part links" on public.course_part_professors for insert
  to authenticated with check ((select public.is_admin()));
create policy "Admins remove part links" on public.course_part_professors for delete
  to authenticated using ((select public.is_admin()));

-- The calendar on the home page is public and cached, and draws each part in its quarter. This
-- hands out only what the study guide publishes (course code, part name, order, quarter), never
-- ids or lecturers. Security definer, because signed-out visitors cannot read the tables.
create function public.calendar_course_parts()
returns table (code text, name text, "position" smallint, quarter smallint)
language sql stable security definer
set search_path = ''
as $$
  select c.code, p.name, p.position, p.quarter
  from public.course_parts p
  join public.courses c on c.id = p.course_id
  order by c.code, p.position;
$$;
grant execute on function public.calendar_course_parts() to anon, authenticated;
