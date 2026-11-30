-- DelftRate schema, part 20: which calendar tiles have no professor to wait for.
--
-- The calendar shows "?" where a number has too few votes so far. A course without a
-- visible professor can never get a teaching value, and so never a difficulty either (the
-- difficulty needs the teaching, see calendar_scores()). The calendar shows a dash there
-- instead, as the course list does, and for that it needs to know which courses and parts
-- have no visible professor. calendar_scores() cannot say so: it leaves out courses without
-- votes, and its null teaching value means both "no professor" and "too few votes".
--
-- One row per course without a visible professor (part is null), and one per part without a
-- visible lecturer (part is the part's name). A hidden professor counts as no professor, so
-- a course whose only professor is hidden looks exactly like one that has none: this says
-- nothing about hidden professors. It hands out no names, ids or numbers of professors,
-- only whether a course or part has at least one visible one, which every signed-in student
-- sees on the course page. Security definer, because signed-out visitors cannot read the
-- tables of professors and their links.
create function public.calendar_without_professor()
returns table (code text, part text)
language sql stable security definer
set search_path = ''
as $$
  select c.code, null::text
  from public.courses c
  where not exists (
    select 1
    from public.course_professors l
    join public.professors p on p.id = l.professor_id
    where l.course_id = c.id and not p.hidden
  )
  union all
  select c.code, cp.name
  from public.course_parts cp
  join public.courses c on c.id = cp.course_id
  where not exists (
    select 1
    from public.course_part_professors l
    join public.professors p on p.id = l.professor_id
    where l.part_id = cp.id and not p.hidden
  )
  order by 1, 2 nulls first;
$$;
grant execute on function public.calendar_without_professor() to anon, authenticated;
