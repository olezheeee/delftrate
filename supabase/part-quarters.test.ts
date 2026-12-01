// A course with parts can be rated part by part: a part opens the day after the exam week of
// its own quarter (private.part_rateable_for), and submit_part_rating and set_best_professor
// follow that rule. The day is pinned by replacing private.rating_today in the test database.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { partRateableReason } from "../lib/academic-year";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

let db: PGlite;
let ada: string; // teaches both parts of CALC
let bob: string; // teaches only part B of CALC
const courses: Record<string, string> = {};
const parts: Record<string, string[]> = {}; // per course, the part of each quarter in order
const students: Record<number, string> = {};

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Record<string, unknown>>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function setDay(day: string): Promise<void> {
  await db.exec(
    `create or replace function private.rating_today() returns date language sql stable set search_path = '' return date '${day}'`,
  );
}

type Previous = { code: string; year: number; quarters: number[] };

async function addCourse(
  code: string,
  year: number,
  quarters: number[],
  partQuarters: number[],
  firstCohort: number | null = null,
  previous: Previous | null = null,
  parallel = false,
): Promise<void> {
  courses[code] = await one<string>(
    `insert into public.courses
       (code, name, programme_id, year, quarters, first_cohort, previous_code, previous_year, previous_quarters, taught_in_parallel)
     values ($1, $1, 'CSE', $2, $3, $4, $5, $6, $7, $8) returning id`,
    [code, year, quarters, firstCohort, previous?.code ?? null, previous?.year ?? null, previous?.quarters ?? null, parallel],
  );
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [courses[code], ada]);
  parts[code] = [];
  for (const [index, quarter] of partQuarters.entries()) {
    parts[code].push(
      await one<string>(
        "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, $4) returning id",
        [courses[code], `${code} part ${index + 1}`, index + 1, quarter],
      ),
    );
  }
}

async function partReason(part: string, day: string, user: string): Promise<string | null> {
  return one<string | null>("select private.part_rateable_for($1, $2, $3::date)", [part, user, day]);
}

// Rates parts as a student: each part gets the value, given as one number for all three scores.
function rateParts(
  user: string,
  code: string,
  which: number[],
  values: number[],
  professor: string = ada,
) {
  return as(db, user, (tx) =>
    tx.query(
      "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $4::numeric[], $4::numeric[], 8, 8, 8)",
      [courses[code], professor, which.map((n) => parts[code][n]), values],
    ),
  );
}

async function sqlState(promise: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    return error as { code?: string; message: string };
  }
  throw new Error("expected the call to fail");
}

beforeAll(async () => {
  db = await createTestDatabase();
  ada = await one<string>("insert into public.professors (name) values ('Ada') returning id");
  bob = await one<string>("insert into public.professors (name) values ('Bob') returning id");
  for (const year of [1, 2, 3]) students[year] = await createUser(db, { programme: "CSE", year });
  // Calculus: a year-1 course over Q1 and Q2 with a part in each, taught in parallel.
  await addCourse("CALC", 1, [1, 2], [1, 2], null, null, true);
  // Courses of every kind, each with one part per quarter, for the agreement test.
  await addCourse("Y1", 1, [4], [1, 2, 3, 4]);
  await addCourse("Y2", 2, [1, 2], [1, 2, 3, 4]);
  await addCourse("Y3", 3, [2], [1, 2, 3, 4]);
  await addCourse("NONE", 2, [], [1, 2, 3, 4]);
  await addCourse("NEW1", 1, [1, 2], [1, 2, 3, 4], 2026);
  await addCourse("NEW2", 2, [1], [1, 2, 3, 4], 2026);
  await addCourse("CSE21B", 2, [1], [1, 2, 3, 4], 2026, { code: "CSE2310", year: 2, quarters: [2] });
  // Bob teaches only the Q2 part of Calculus.
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [courses.CALC, bob]);
  await db.query(
    "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3), ($4, $2, $3), ($4, $2, $5)",
    [parts.CALC[0], courses.CALC, ada, parts.CALC[1], bob],
  );
  await setDay("2026-11-30");
});

afterAll(async () => {
  await db.close();
});

describe("private.part_rateable_for", () => {
  it("opens the Q1 part and keeps the Q2 part closed for a year-1 student on 2026-11-30", async () => {
    expect(await partReason(parts.CALC[0], "2026-11-30", students[1])).toBeNull();
    expect(await partReason(parts.CALC[1], "2026-11-30", students[1])).toBe("finished");
  });

  it("opens a part the day after the exam week of its quarter", async () => {
    expect(await partReason(parts.CALC[0], "2026-11-06", students[1])).toBe("finished");
    expect(await partReason(parts.CALC[0], "2026-11-07", students[1])).toBeNull();
    expect(await partReason(parts.CALC[1], "2027-01-29", students[1])).toBe("finished");
    expect(await partReason(parts.CALC[1], "2027-01-30", students[1])).toBeNull();
  });

  it("opens every part of a course from an earlier year, and none of a later year", async () => {
    expect(await partReason(parts.CALC[1], "2026-11-30", students[2])).toBeNull();
    expect(await partReason(parts.Y3[0], "2027-06-30", students[1])).toBe("finished");
  });

  it("makes an older cohort with a predecessor wait for the whole course", async () => {
    // CSE21B is year 2, Q1 in the new course but was year 2, Q2: its Q1 part is closed for a
    // year-2 student (cohort 2025) on 2026-11-30, and the whole course opens after Q2.
    expect(await partReason(parts.CSE21B[0], "2026-11-30", students[2])).toBe("finished");
    expect(await partReason(parts.CSE21B[0], "2027-01-30", students[2])).toBeNull();
    expect(await partReason(parts.CSE21B[3], "2027-01-30", students[2])).toBeNull();
  });

  it("refuses an older cohort without a predecessor by curriculum", async () => {
    expect(await partReason(parts.NEW2[0], "2026-11-30", students[2])).toBe("curriculum");
  });

  it("gives 'finished' for a missing part or student", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    expect(await partReason(missing, "2026-11-30", students[1])).toBe("finished");
    expect(await partReason(parts.CALC[0], "2026-11-30", missing)).toBe("finished");
  });

  it("agrees with partRateableReason in lib/academic-year.ts on every day, for every student year", async () => {
    for (const code of ["Y1", "Y2", "Y3", "NONE", "NEW1", "NEW2", "CSE21B"]) {
      const { rows: c } = await db.query<{
        year: number;
        quarters: number[];
        first_cohort: number | null;
        previous_year: number | null;
        previous_quarters: number[] | null;
      }>("select year, quarters, first_cohort, previous_year, previous_quarters from public.courses where id = $1", [
        courses[code],
      ]);
      const previously =
        c[0].previous_year !== null && c[0].previous_quarters !== null
          ? { year: c[0].previous_year, quarters: c[0].previous_quarters }
          : null;
      for (const [index, partId] of parts[code].entries()) {
        for (const studentYear of [1, 2, 3]) {
          const { rows } = await db.query<{ day: string; r: string | null }>(
            `select d::date::text as day, private.part_rateable_for($1, $2, d::date) as r
             from generate_series('2026-08-25'::date, '2027-09-05'::date, interval '1 day') as d`,
            [partId, students[studentYear]],
          );
          for (const { day, r } of rows) {
            expect(r, `${code} part Q${index + 1} year ${studentYear} on ${day}`).toBe(
              partRateableReason({
                courseYear: c[0].year,
                quarters: c[0].quarters,
                studentYear,
                firstCohort: c[0].first_cohort,
                previously,
                partQuarter: index + 1,
                today: day,
              }),
            );
          }
        }
      }
    }
  });

  it("is closed to anon and authenticated, like the other private functions", async () => {
    for (const fn of ["private.rating_today()", "private.part_rateable_for(uuid, uuid, date)"]) {
      for (const role of ["anon", "authenticated"]) {
        expect(await one<boolean>("select has_function_privilege($1, $2, 'execute')", [role, fn]), `${role} ${fn}`).toBe(false);
      }
    }
  });
});

describe("submit_part_rating while only some parts are open", () => {
  it("saves part A, and the course-level row equals it", async () => {
    await setDay("2026-11-30");
    await rateParts(students[1], "CALC", [0], [7]);
    const { rows } = await db.query<Record<string, string>>(
      "select * from public.subject_ratings where user_id = $1 and course_id = $2",
      [students[1], courses.CALC],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].difficulty)).toBe(7);
    expect(Number(rows[0].exam_level)).toBe(7);
    expect(Number(rows[0].interest)).toBe(7);
    expect(await one<number>("select count(*)::int from public.part_ratings where user_id = $1", [students[1]])).toBe(1);
  });

  it("refuses part A and B together with the part message", async () => {
    const failure = await sqlState(rateParts(students[1], "CALC", [0, 1], [5, 5]));
    expect(failure.code).toBe("42501");
    expect(failure.message).toMatch(/rate this part once it has finished/);
  });

  it("refuses part B alone with the part message", async () => {
    const failure = await sqlState(rateParts(students[1], "CALC", [1], [5]));
    expect(failure.code).toBe("42501");
    expect(failure.message).toMatch(/rate this part once it has finished/);
  });

  it("refuses a course with no part open with the course message", async () => {
    const failure = await sqlState(rateParts(students[1], "Y2", [0], [5]));
    expect(failure.code).toBe("42501");
    expect(failure.message).toMatch(/rate this course once it has finished/);
    await setDay("2026-11-06");
    const early = await sqlState(rateParts(students[1], "CALC", [0], [5]));
    expect(early.message).toMatch(/rate this course once it has finished/);
    await setDay("2026-11-30");
  });

  it("refuses a lecturer who teaches only a closed part", async () => {
    const failure = await sqlState(rateParts(students[1], "CALC", [0], [5], bob));
    expect(failure.code).toBe("42501");
    expect(failure.message).toMatch(/rate this lecturer once a part they teach has finished/);
  });

  it("still answers 23503 for a part of another course", async () => {
    const failure = await sqlState(
      as(db, students[1], (tx) =>
        tx.query(
          "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $4::numeric[], $4::numeric[], 8, 8, 8)",
          [courses.CALC, ada, [parts.Y1[0]], [5]],
        ),
      ),
    );
    expect(failure.code).toBe("23503");
    expect(failure.message).toMatch(/does not belong to this course/);
  });

  it("lets a part-A rating choose the best lecturer", async () => {
    await as(db, students[1], (tx) => tx.query("select public.set_best_professor($1, $2)", [courses.CALC, ada]));
    expect(
      await one<string>("select professor_id from public.best_professor_votes where user_id = $1 and course_id = $2", [
        students[1],
        courses.CALC,
      ]),
    ).toBe(ada);
  });

  it("refuses the best lecturer vote for a lecturer who teaches only a closed part", async () => {
    // A rating of Bob from before, written directly: the rating itself would be refused now.
    await db.query(
      `insert into public.professor_ratings (user_id, course_id, professor_id, engagement, understanding, approachability)
       values ($1, $2, $3, 8, 8, 8) on conflict (user_id, course_id, professor_id) do nothing`,
      [students[1], courses.CALC, bob],
    );
    const failure = await sqlState(
      as(db, students[1], (tx) => tx.query("select public.set_best_professor($1, $2)", [courses.CALC, bob])),
    );
    expect(failure.code).toBe("42501");
    expect(failure.message).toMatch(/rate this lecturer once a part they teach has finished/);
    // The earlier vote for Ada stays.
    expect(
      await one<string>("select professor_id from public.best_professor_votes where user_id = $1 and course_id = $2", [
        students[1],
        courses.CALC,
      ]),
    ).toBe(ada);
    // Once the whole course is open, Bob can be chosen.
    await setDay("2027-02-01");
    await as(db, students[1], (tx) => tx.query("select public.set_best_professor($1, $2)", [courses.CALC, bob]));
    expect(
      await one<string>("select professor_id from public.best_professor_votes where user_id = $1 and course_id = $2", [
        students[1],
        courses.CALC,
      ]),
    ).toBe(bob);
    await as(db, students[1], (tx) => tx.query("select public.set_best_professor($1, $2)", [courses.CALC, ada]));
    await setDay("2026-11-30");
  });

  it("refuses the best lecturer vote on a course with no part open", async () => {
    await rateParts(students[1], "CALC", [0], [7], ada);
    const failure = await sqlState(
      as(db, students[1], (tx) => tx.query("select public.set_best_professor($1, $2)", [courses.Y2, ada])),
    );
    expect(failure.message).toMatch(/rate this course once it has finished/);
  });

  it("saves both parts after Q2, and the mean covers both", async () => {
    await setDay("2027-02-01");
    await rateParts(students[1], "CALC", [0, 1], [7, 8]);
    const { rows } = await db.query<Record<string, string>>(
      "select * from public.subject_ratings where user_id = $1 and course_id = $2",
      [students[1], courses.CALC],
    );
    expect(Number(rows[0].difficulty)).toBe(7.5);
    expect(await one<number>("select count(*)::int from public.part_ratings where user_id = $1", [students[1]])).toBe(2);
    // Bob teaches an open part now.
    await rateParts(students[1], "CALC", [1], [8], bob);
    await setDay("2026-11-30");
  });
});

describe("migration 20261130270002_part_names", () => {
  const sql = readFileSync(join(import.meta.dirname, "migrations", "20261130270002_part_names.sql"), "utf8");

  async function names(code: string): Promise<string[]> {
    const { rows } = await db.query<{ name: string }>(
      "select cp.name from public.course_parts cp join public.courses c on c.id = cp.course_id where c.code = $1 order by cp.position",
      [code],
    );
    return rows.map((row) => row.name);
  }

  it("renames the parts with the old names in place, and changes nothing else", async () => {
    const ids: Record<string, string> = {};
    for (const [code, partNames] of [
      ["WI1421LR", ["Part A", "Part B"]],
      ["AE1111-II", ["Common conventions", "3D"]],
      ["OTHER", ["Part A", "Extra"]],
    ] as const) {
      const course = await one<string>(
        "insert into public.courses (code, name, programme_id, year) values ($1, $1, 'CSE', 1) returning id",
        [code],
      );
      for (const [index, name] of partNames.entries()) {
        ids[`${code}/${name}`] = await one<string>(
          "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id",
          [course, name, index + 1],
        );
      }
      if (code === "WI1421LR") {
        await db.query(
          "insert into public.part_ratings (user_id, part_id, course_id, difficulty, exam_level, interest) values ($1, $2, $3, 6, 6, 6)",
          [students[2], ids["WI1421LR/Part A"], course],
        );
      }
    }
    await db.exec(sql);
    expect(await names("WI1421LR")).toEqual(["Calculus 1A", "Calculus 1B"]);
    expect(await names("AE1111-II")).toEqual(["Engineering drawing common conventions", "Engineering drawing 3D"]);
    expect(await names("OTHER")).toEqual(["Part A", "Extra"]);
    expect(await one<string>("select name from public.course_parts where id = $1", [ids["WI1421LR/Part A"]])).toBe("Calculus 1A");
    expect(await one<number>("select count(*)::int from public.part_ratings where part_id = $1", [ids["WI1421LR/Part A"]])).toBe(1);
    // Running it again changes nothing.
    await db.exec(sql);
    expect(await names("WI1421LR")).toEqual(["Calculus 1A", "Calculus 1B"]);
  });
});
