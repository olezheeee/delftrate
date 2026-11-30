// Builds the SQL that writes the validated course data into the database.
// This file is also run directly by Node's type stripping, so it uses only erasable
// TypeScript, and the import below is type-only (it is erased).
import type { Course } from "./schema";

// The first dollar-quote tag, starting from `base`, that does not occur in the text, also
// not across its end (text ending in "$base" followed by the closing tag would end early).
function freeTag(text: string, base: string): string {
  let tag = base;
  for (let n = 1; `${text}$`.includes(`$${tag}$`); n++) tag = `${base}_${n}`;
  return tag;
}

// Wraps text in a dollar-quoted literal. Nothing inside a dollar-quoted literal is an
// escape, so the text arrives exactly as written whatever the server's string settings.
export function dollarQuote(text: string): string {
  const tag = freeTag(text, "import_json");
  return `$${tag}$${text}$${tag}$`;
}

// Every (course code, professor name) pair in the data.
const LINKS = `select c.code, p.name
    from jsonb_to_recordset(v_doc) as c(code text, professors jsonb),
         jsonb_array_elements_text(c.professors) as p(name)`;

// Every (course code, part name, professor name) in the data.
const PART_LECTURERS = `select c.code, pt.name as part, p.name
    from jsonb_to_recordset(v_doc) as c(code text, parts jsonb),
         jsonb_to_recordset(c.parts) as pt(name text, professors jsonb),
         jsonb_array_elements_text(pt.professors) as p(name)`;

// The rows sent to the database: exactly the fields the import writes. Quarters are sorted
// here (not only by the validator), because the "unchanged course" check below compares
// the stored list in order: [2, 1] and [1, 2] would otherwise count as a change every run.
export function importRows(courses: Course[]) {
  return courses.map((c) => ({
    code: c.code,
    name: c.name,
    programme: c.programme,
    year: c.year,
    professors: c.professors,
    quarters: [...c.quarters].sort((a, b) => a - b),
    first_cohort: c.firstCohort ?? null,
    previous_code: c.previously?.code ?? null,
    previous_year: c.previously?.year ?? null,
    previous_quarters: c.previously ? [...c.previously.quarters].sort((a, b) => a - b) : null,
    is_elective: c.elective === true,
    taught_in_parallel: c.taughtInParallel === true,
    // position is the 1-based place in the file; [] for a course without parts
    parts: c.parts.map((part, i) => ({
      name: part.name,
      position: i + 1,
      quarter: part.quarter,
      professors: part.professors,
    })),
  }));
}

// The import is ONE statement: a do block. `supabase db query --file` sends a file as a
// single prepared statement, which may hold only one command, and a single statement is
// all or nothing by itself, so no begin/commit is needed.
// It never deletes or hides anything. It adds and updates only.
// Parts (exam parts of a course) are added and updated in place too: matched on course and
// name, so their ids and ratings stay. A part that is missing from the files is never removed.
// It needs the quarters column (migration 20261126000002_course_quarters.sql), the
// course_parts tables (migration 20261130220001_course_parts.sql) and the first_cohort,
// previous_* and is_elective columns (migration 20261130230003_curriculum_cohorts.sql) and the
// taught_in_parallel column (migration 20261130260001_best_lecturer.sql) on the target.
export function importSql(courses: Course[]): string {
  const literal = dollarQuote(JSON.stringify(importRows(courses)));

  const body = `
declare
  v_doc jsonb := ${literal}::jsonb;
  clash text;
  near text;
  stray text;
begin
  -- PL/pgSQL plans each statement when it first runs, so the lock on course_parts below
  -- would never see a missing table. Check it here, with a message that says what to do.
  if to_regclass('public.course_parts') is null then
    raise exception 'Import stopped, nothing was changed. The database has no course_parts table yet: apply the migrations first (npm run db:push), then import.';
  end if;

  -- Nobody else may add or rename professors until this import is done, so the guard
  -- below stays true while the rows are written.
  -- Courses first, in the same order an admin's delete of a course takes them (the course
  -- row, then its parts through the cascade), so the two wait for each other instead of
  -- deadlocking.
  lock table public.courses in share row exclusive mode;
  lock table public.professors in share row exclusive mode;
  -- An admin removing a course_professors row cascades into course_part_professors, and step 4
  -- inserts into course_professors. Without this lock the two can deadlock.
  lock table public.course_professors in share row exclusive mode;
  -- The same for parts and their lecturers, so the checks for parts missing from the files
  -- stay true as well.
  lock table public.course_parts, public.course_part_professors in share row exclusive mode;

  -- 1. Guard: stop, and change nothing, if a name in the files matches more than one
  -- professor, or matches a professor whose name differs only in capitals or spaces (that
  -- would quietly create a second row for the same person).
  select string_agg(format('%L (%s rows)', n.name, n.total), ', ' order by n.name)
    into clash
  from (
    select p.name, count(*) as total
    from public.professors p
    where p.name in (select l.name from (${LINKS}) l)
    group by p.name
    having count(*) > 1
  ) n;
  if clash is not null then
    raise exception 'Import stopped, nothing was changed. These professor names match more than one existing professor: %. Merge or rename the duplicates first.', clash;
  end if;

  select string_agg(distinct format('%L in the files, %L in the database', l.name, p.name), ', ')
    into near
  from (${LINKS}) l
  join public.professors p
    on lower(regexp_replace(btrim(p.name), '[[:space:]]+', ' ', 'g')) = lower(l.name)
   and p.name <> l.name;
  if near is not null then
    raise exception 'Import stopped, nothing was changed. These professor names differ only in capitals or spaces from a professor in the database: %. Write them the same way.', near;
  end if;

  -- Also stop if the database has a part of a course in the files that the files no longer
  -- list (a course with "parts": [] counts too). The import never deletes, and the leftover
  -- part would clash with the positions of the new list. Removing a part is an admin's decision.
  select string_agg(format('%s: %L', c.code, cp.name), ', ' order by c.code, cp.name)
    into stray
  from public.course_parts cp
  join public.courses c on c.id = cp.course_id
  join jsonb_to_recordset(v_doc) as d(code text, parts jsonb) on d.code = c.code
  where not exists (
    select 1 from jsonb_to_recordset(d.parts) as pt(name text) where lower(pt.name) = lower(cp.name)
  );
  if stray is not null then
    raise exception 'Import stopped, nothing was changed. The database has parts that are missing from the files (course: part): %. The import never deletes; an admin has to remove them first, or add them back to the files.', stray;
  end if;

  -- The same for the lecturers of a part: a lecturer the files moved to another part, or
  -- took off a part, would otherwise stay on it, and their part ratings with them.
  select string_agg(format('%s: %L, %L', c.code, cp.name, p.name), ', ' order by c.code, cp.name, p.name)
    into stray
  from public.course_part_professors l
  join public.course_parts cp on cp.id = l.part_id
  join public.courses c on c.id = cp.course_id
  join public.professors p on p.id = l.professor_id
  where c.code in (select d.code from jsonb_to_recordset(v_doc) as d(code text))
    and not exists (
      select 1 from (${PART_LECTURERS}) f
      where f.code = c.code and lower(f.part) = lower(cp.name) and f.name = p.name
    );
  if stray is not null then
    raise exception 'Import stopped, nothing was changed. The database has part lecturers that are missing from the files (course: part, lecturer): %. The import never deletes; an admin has to remove them first, or add them back to the files.', stray;
  end if;

  -- 2. Courses: matched on code, updated in place so the id and its ratings stay. A course
  -- whose data did not change is not touched.
  -- jsonb_to_recordset reads the JSON array of quarters straight into smallint[].
  insert into public.courses as c (code, name, programme_id, year, quarters, first_cohort,
    previous_code, previous_year, previous_quarters, is_elective, taught_in_parallel)
  select d.code, d.name, d.programme, d.year, d.quarters, d.first_cohort,
    d.previous_code, d.previous_year, d.previous_quarters, d.is_elective, d.taught_in_parallel
  from jsonb_to_recordset(v_doc)
    as d(code text, name text, programme text, year smallint, quarters smallint[], first_cohort smallint,
       previous_code text, previous_year smallint, previous_quarters smallint[], is_elective boolean,
       taught_in_parallel boolean)
  on conflict (code) do update
    set name = excluded.name,
        programme_id = excluded.programme_id,
        year = excluded.year,
        quarters = excluded.quarters,
        first_cohort = excluded.first_cohort,
        previous_code = excluded.previous_code,
        previous_year = excluded.previous_year,
        previous_quarters = excluded.previous_quarters,
        is_elective = excluded.is_elective,
        taught_in_parallel = excluded.taught_in_parallel
    where (c.name, c.programme_id, c.year, c.quarters, c.first_cohort,
           c.previous_code, c.previous_year, c.previous_quarters, c.is_elective,
           c.taught_in_parallel)
      is distinct from (excluded.name, excluded.programme_id, excluded.year, excluded.quarters, excluded.first_cohort,
           excluded.previous_code, excluded.previous_year, excluded.previous_quarters, excluded.is_elective,
           excluded.taught_in_parallel);

  -- 3. Professors: matched on exact name, created once when missing.
  insert into public.professors (name)
  select distinct l.name from (${LINKS}) l
  where not exists (select 1 from public.professors p where p.name = l.name);

  -- 4. Links: existing ones are left alone.
  insert into public.course_professors (course_id, professor_id)
  select distinct c.id, p.id
  from (${LINKS}) l
  join public.courses c on c.code = l.code
  join public.professors p on p.name = l.name
  on conflict do nothing;

  -- 5. Parts: matched on course and name (capitals ignored), updated in place so the id stays.
  -- A name whose capitals changed in the file is renamed in place, keeping its id and ratings. Positions are
  -- unique per course, but that is checked when the transaction commits (the import is one
  -- statement, so at its end), so a reorder is fine.
  insert into public.course_parts as cp (course_id, name, position, quarter)
  select c.id, pt.name, pt.position, pt.quarter
  from jsonb_to_recordset(v_doc) as d(code text, parts jsonb)
  join public.courses c on c.code = d.code,
       jsonb_to_recordset(d.parts) as pt(name text, position smallint, quarter smallint)
  on conflict (course_id, lower(name)) do update
    set name = excluded.name,
        position = excluded.position,
        quarter = excluded.quarter
    where (cp.name, cp.position, cp.quarter)
      is distinct from (excluded.name, excluded.position, excluded.quarter);

  -- 6. Part lecturers: existing links are left alone.
  insert into public.course_part_professors (part_id, course_id, professor_id)
  select distinct cp.id, cp.course_id, p.id
  from (${PART_LECTURERS}) l
  join public.courses c on c.code = l.code
  join public.course_parts cp on cp.course_id = c.id and lower(cp.name) = lower(l.part)
  join public.professors p on p.name = l.name
  on conflict do nothing;
end
`;
  const tag = freeTag(body, "import");
  return `do $${tag}$${body}$${tag}$;\n`;
}

// Run after the import, as its own statement: the totals in the database now.
export const TOTALS_SQL = `select
  (select count(*) from public.courses) as courses,
  (select count(*) from public.professors) as professors,
  (select count(*) from public.course_professors) as course_professors,
  (select count(*) from public.course_parts) as course_parts,
  (select count(*) from public.course_part_professors) as course_part_professors,
  (select count(*) from public.courses where taught_in_parallel) as taught_in_parallel;
`;
