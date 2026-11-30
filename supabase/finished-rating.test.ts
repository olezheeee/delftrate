// A course can be rated only once it has finished for the student. private.course_rateable_for
// takes the day as an argument, so these tests pick it; the end-to-end calls of submit_rating
// use cases that do not depend on the real date.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { courseFinished } from "../lib/academic-year";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

let db: PGlite;
let professor: string;
let student: string; // a year-2 CSE student
const courses: Record<string, string> = {};

type Previous = { code: string; year: number; quarters: number[] };

async function addCourse(
  code: string,
  year: number,
  quarters: number[],
  firstCohort: number | null = null,
  previous: Previous | null = null,
  elective = false,
): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.courses
       (code, name, programme_id, year, quarters, first_cohort, previous_code, previous_year, previous_quarters, is_elective)
     values ($1, $1, 'CSE', $2, $3, $4, $5, $6, $7, $8) returning id`,
    [code, year, quarters, firstCohort, previous?.code ?? null, previous?.year ?? null, previous?.quarters ?? null, elective],
  );
  courses[code] = rows[0].id;
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [
    rows[0].id,
    professor,
  ]);
}

// Two parts (separate exams) for a course, both in its first quarter. Returns their ids.
const parts: Record<string, string[]> = {};
async function addParts(code: string): Promise<void> {
  parts[code] = [];
  for (const [position, name] of ["A", "B"].entries()) {
    const { rows } = await db.query<{ id: string }>(
      "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id",
      [courses[code], name, position + 1],
    );
    parts[code].push(rows[0].id);
  }
}

// What submit_rating checks after the programme: one call, null when rateable.
async function reason(code: string, today: string, user: string = student): Promise<string | null> {
  const { rows } = await db.query<{ r: string | null }>(
    "select private.course_rateable_for($1, $2, $3::date) as r",
    [courses[code], user, today],
  );
  return rows[0].r;
}

async function finished(code: string, today: string, user: string = student): Promise<boolean> {
  return (await reason(code, today, user)) === null;
}

function rate(code: string) {
  return as(db, student, (tx) =>
    tx.query("select public.submit_rating($1, $2, 5, 5, 5, 5, 5, 5)", [courses[code], professor]),
  );
}

beforeAll(async () => {
  db = await createTestDatabase();
  const { rows } = await db.query<{ id: string }>("insert into public.professors (name) values ('Ada') returning id");
  professor = rows[0].id;
  student = await createUser(db, { programme: "CSE", year: 2 });
  await addCourse("Y1", 1, [4]);
  await addCourse("Y3", 3, [1]);
  await addCourse("Q1", 2, [1]);
  await addCourse("Q2", 2, [2]);
  await addCourse("Q3", 2, [3]);
  await addCourse("Q4", 2, [4]);
  await addCourse("Q12", 2, [1, 2]);
  await addCourse("NONE", 2, []);
  await addCourse("NEW1", 1, [2], 2026);
  await addCourse("NEW2", 2, [1], 2026);
  // Algorithm Design: new in 2026 (year 2, Q1), was CSE2310 (year 2, Q2).
  await addCourse("CSE21B", 2, [1], 2026, { code: "CSE2310", year: 2, quarters: [2] });
  await addCourse("ELEC", 3, [], null, null, true);
  // Courses with parts: of an earlier year, of a later year, and new in the 2026 curriculum.
  await addCourse("P1", 1, [1]);
  await addCourse("P3", 3, [1]);
  await addCourse("PNEW", 1, [1], 2026);
  for (const code of ["P1", "P3", "PNEW"]) await addParts(code);
});

afterAll(async () => {
  await db.close();
});

describe("private.quarter_finished_on", () => {
  it("is the day after each exam week, and null for anything else", async () => {
    const { rows } = await db.query<{ q: number | null; d: string | null }>(
      "select q, private.quarter_finished_on(q::smallint)::text as d from unnest(array[0, 1, 2, 3, 4, 5]) as q order by q",
    );
    expect(rows.map((r) => r.d)).toEqual([null, "2026-11-07", "2027-01-30", "2027-04-17", "2027-06-26", null]);
  });
});

describe("private.course_rateable_for", () => {
  it("lets a student rate a course of an earlier year, on any day", async () => {
    expect(await finished("Y1", "2026-09-01")).toBe(true);
    expect(await finished("Y1", "2030-01-01")).toBe(true);
  });
  it("refuses a course of a later year, on any day", async () => {
    expect(await finished("Y3", "2026-09-01")).toBe(false);
    expect(await finished("Y3", "2027-07-01")).toBe(false);
  });
  it("opens a same-year Q1 course the day after its exam week", async () => {
    expect(await finished("Q1", "2026-11-06")).toBe(false);
    expect(await finished("Q1", "2026-11-07")).toBe(true);
    expect(await finished("Q1", "2026-11-30")).toBe(true);
  });
  it("refuses a Q2 course on 2026-11-30", async () => {
    expect(await finished("Q2", "2026-11-30")).toBe(false);
    expect(await finished("Q2", "2027-01-29")).toBe(false);
    expect(await finished("Q2", "2027-01-30")).toBe(true);
  });
  it("opens Q3 and Q4 courses on their days", async () => {
    expect(await finished("Q3", "2027-04-16")).toBe(false);
    expect(await finished("Q3", "2027-04-17")).toBe(true);
    expect(await finished("Q4", "2027-06-25")).toBe(false);
    expect(await finished("Q4", "2027-06-26")).toBe(true);
  });
  it("waits for the last quarter of a course that runs in several", async () => {
    expect(await finished("Q12", "2026-11-30")).toBe(false);
    expect(await finished("Q12", "2027-01-29")).toBe(false);
    expect(await finished("Q12", "2027-01-30")).toBe(true);
  });
  it("refuses a same-year course with no quarters", async () => {
    expect(await finished("NONE", "2027-03-01")).toBe(false);
  });
  it("refuses a same-year course outside the 2026-2027 calendar", async () => {
    expect(await finished("Q1", "2026-08-30")).toBe(false);
    expect(await finished("Q1", "2026-08-31")).toBe(false); // inside, but Q1 has not finished
    expect(await finished("Q4", "2027-08-29")).toBe(true);
    expect(await finished("Q4", "2027-08-30")).toBe(false);
    expect(await finished("Q1", "2028-01-01")).toBe(false);
  });
  it("refuses a year-2 student a course new in the 2026 curriculum, on any day", async () => {
    expect(await finished("NEW1", "2026-09-01")).toBe(false);
    expect(await finished("NEW1", "2027-03-01")).toBe(false);
    expect(await finished("NEW2", "2027-03-01")).toBe(false);
    // The same course without first_cohort is open to this student.
    expect(await finished("Y1", "2027-03-01")).toBe(true);
  });
  it("lets a year-1 student rate a 2026 course after its exam week", async () => {
    const first = await createUser(db, { programme: "CSE", year: 1 });
    const on = (day: string) => finished("NEW1", day, first);
    expect(await on("2027-01-29")).toBe(false);
    expect(await on("2027-01-30")).toBe(true);
  });
  it("judges an older cohort by the predecessor of a new course", async () => {
    const third = await createUser(db, { programme: "CSE", year: 3 });
    // Year 3 took the old course in year 2: rateable at any time.
    expect(await finished("CSE21B", "2026-09-01", third)).toBe(true);
    // Year 2 takes the old course in Q2 this year, not the new Q1 course.
    expect(await finished("CSE21B", "2026-11-30")).toBe(false);
    expect(await finished("CSE21B", "2027-01-29")).toBe(false);
    expect(await finished("CSE21B", "2027-01-30")).toBe(true);
    // Year 1 follows the new course and has not reached year 2.
    const first = await createUser(db, { programme: "CSE", year: 1 });
    expect(await reason("CSE21B", "2027-07-01", first)).toBe("finished");
  });
  it("says why: curriculum for an older cohort without a predecessor, finished otherwise", async () => {
    expect(await reason("NEW1", "2027-03-01")).toBe("curriculum");
    expect(await reason("Y3", "2027-03-01")).toBe("finished");
    expect(await reason("Q4", "2027-03-01")).toBe("finished");
    expect(await reason("Y1", "2027-03-01")).toBeNull();
  });
  it("gives finished for a missing course or student", async () => {
    const { rows } = await db.query<{ a: string | null; b: string | null }>(
      `select private.course_rateable_for(gen_random_uuid(), $1, '2027-03-01') as a,
              private.course_rateable_for($2, gen_random_uuid(), '2027-03-01') as b`,
      [student, courses.Y1],
    );
    expect(rows[0]).toEqual({ a: "finished", b: "finished" });
  });
  it("keeps the previous_* columns all set or all empty, and only with first_cohort", async () => {
    const insert = (cols: string, vals: string) =>
      db.query(`insert into public.courses (code, name, programme_id, year, ${cols}) values ('BAD', 'x', 'CSE', 1, ${vals})`);
    await expect(insert("previous_code", "'X1'")).rejects.toThrow(/courses_previous_complete/);
    await expect(
      insert("previous_code, previous_year, previous_quarters", "'X1', 2, '{2}'"),
    ).rejects.toThrow(/courses_previous_complete/);
    await expect(
      insert("first_cohort, previous_code, previous_year, previous_quarters", "2026, 'X1', 2, '{2,2}'"),
    ).rejects.toThrow(/courses_previous_quarters_valid/);
  });
  it("lets anon read is_elective", async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      "select has_column_privilege('anon', 'public.courses', 'is_elective', 'select') as ok",
    );
    expect(rows[0].ok).toBe(true);
  });
  it("agrees with courseFinished in lib/academic-year.ts on every day of the year, for every student year", async () => {
    const { rows } = await db.query<{ day: string }>(
      "select d::date::text as day from generate_series('2026-08-25'::date, '2027-09-05'::date, interval '1 day') as d",
    );
    const students: Record<number, string> = {
      1: await createUser(db, { programme: "CSE", year: 1 }),
      2: student,
      3: await createUser(db, { programme: "CSE", year: 3 }),
    };
    for (const code of ["Q1", "Q2", "Q4", "Q12", "NONE", "Y1", "Y3", "NEW1", "NEW2", "CSE21B", "ELEC"]) {
      const { rows: c } = await db.query<{
        year: number;
        quarters: number[];
        first_cohort: number | null;
        previous_year: number | null;
        previous_quarters: number[] | null;
      }>("select year, quarters, first_cohort, previous_year, previous_quarters from public.courses where id = $1", [courses[code]]);
      const previously =
        c[0].previous_year !== null && c[0].previous_quarters !== null
          ? { year: c[0].previous_year, quarters: c[0].previous_quarters }
          : null;
      for (const studentYear of [1, 2, 3]) {
        for (const { day } of rows) {
          expect(await finished(code, day, students[studentYear]), `${code} year ${studentYear} on ${day}`).toBe(
            courseFinished({
              courseYear: c[0].year,
              quarters: c[0].quarters,
              studentYear,
              firstCohort: c[0].first_cohort,
              previously,
              today: day,
            }),
          );
        }
      }
    }
  }, 120_000);
});

describe("profiles", () => {
  it("refuses a year that is not a bachelor year, also for the user's own insert", async () => {
    const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
    const id = rows[0].id;
    await expect(
      as(db, id, (tx) =>
        tx.query("insert into public.profiles (id, programme_id, year) values ($1, 'CSE', 4)", [id]),
      ),
    ).rejects.toThrow(/profiles_year_bachelor/);
  });
  it("lets a student make their profile, but not change the year afterwards", async () => {
    const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
    const id = rows[0].id;
    await as(db, id, (tx) =>
      tx.query("insert into public.profiles (id, programme_id, year) values ($1, 'CSE', 1)", [id]),
    );
    await expect(
      as(db, id, (tx) => tx.query("update public.profiles set year = 5 where id = $1", [id])),
    ).rejects.toThrow(/permission denied/);
    expect((await db.query<{ year: number }>("select year from public.profiles where id = $1", [id])).rows[0].year).toBe(1);
  });
});

describe("submit_rating", () => {
  it("saves a rating for a course of an earlier year", async () => {
    await rate("Y1");
    const { rows } = await db.query("select 1 from public.subject_ratings where user_id = $1", [student]);
    expect(rows).toHaveLength(1);
  });
  it("refuses a course of a later year", async () => {
    await expect(rate("Y3")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/once it has finished/),
    });
  });
  it("refuses a course new in the 2026 curriculum to a year-2 student, with the curriculum message", async () => {
    await expect(rate("NEW1")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/own curriculum/),
    });
  });
  it("lets a year-3 student rate a new course through its predecessor", async () => {
    const third = await createUser(db, { programme: "CSE", year: 3 });
    await as(db, third, (tx) =>
      tx.query("select public.submit_rating($1, $2, 5, 5, 5, 5, 5, 5)", [courses.CSE21B, professor]),
    );
    const { rows } = await db.query("select 1 from public.subject_ratings where user_id = $1", [third]);
    expect(rows).toHaveLength(1);
  });
  it("refuses a same-year course with no quarters", async () => {
    await expect(rate("NONE")).rejects.toMatchObject({ code: "42501" });
  });
});

describe("submit_part_rating", () => {
  const rateParts = (code: string, user: string = student) =>
    as(db, user, (tx) =>
      tx.query(
        "select public.submit_part_rating($1, $2, $3::uuid[], '{5,5}'::numeric[], '{5,5}'::numeric[], '{5,5}'::numeric[], 5, 5, 5)",
        [courses[code], professor, parts[code]],
      ),
    );

  it("saves the parts of a course of an earlier year", async () => {
    await rateParts("P1");
    const { rows } = await db.query("select 1 from public.part_ratings where user_id = $1 and course_id = $2", [
      student,
      courses.P1,
    ]);
    expect(rows).toHaveLength(2);
  });
  it("refuses the parts of a course that has not finished", async () => {
    await expect(rateParts("P3")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/once it has finished/),
    });
  });
  it("refuses the parts of a course of another curriculum, with the curriculum message", async () => {
    await expect(rateParts("PNEW")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/own curriculum/),
    });
  });
  it("still refuses another programme first", async () => {
    const ae = await createUser(db, { programme: "AE", year: 3 });
    await expect(rateParts("P1", ae)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/own programme/),
    });
  });
});

describe("submit_rating on a course with parts", () => {
  it("still says the course is rated per part", async () => {
    await expect(rate("P1")).rejects.toMatchObject({
      code: "22023",
      message: expect.stringMatching(/rated per part/),
    });
  });
  it("gives the rateable reason first when the course has not finished", async () => {
    await expect(rate("P3")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/once it has finished/),
    });
  });
});
