// Tests of the best lecturer vote on a course taught in parallel: the flag on courses, the
// table best_professor_votes, set_best_professor() and best_professor_counts(). Run against
// the real migrations in PGlite.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let calc: string; // flagged course, no parts
let split: string; // flagged course with two parts
let plain: string; // course that is not taught in parallel
let ae: string; // flagged course of another programme
let ada: string;
let bob: string;
let cy: string;
let partA: string;
let partB: string;
let student: string;
let other: string;
let aeStudent: string;
let admin: string;

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

const rate = (userId: string, professor: string, course = calc) =>
  rows(userId, "select public.submit_rating($1, $2, 5, 5, 5, 5, 5, 5)", [course, professor]);

const ratePart = (userId: string, parts: string[], professor = ada) =>
  rows(
    userId,
    "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $4::numeric[], $4::numeric[], 5, 5, 5)",
    [split, professor, parts, parts.map(() => 5)],
  );

const choose = (userId: string | null, course: string | null, professor: string | null) =>
  rows(userId, "select public.set_best_professor($1, $2)", [course, professor]);

const countRows = (userId: string | null, course: string) =>
  rows(userId, "select * from public.best_professor_counts($1) order by professor_id", [course]);

const voteRows = async () => (await db.query<Row>("select * from public.best_professor_votes")).rows;

// Creates students in year 2 who rated `professor` on the course and chose them.
async function voters(count: number, professor: string): Promise<string[]> {
  const list: string[] = [];
  for (let n = 0; n < count; n++) {
    const id = await createUser(db, { programme: "CSE", year: 2 });
    await rate(id, professor);
    await choose(id, calc, professor);
    list.push(id);
  }
  return list;
}

// The students are in year 2 and the courses in year 1, so every course has finished for
// them whatever today's date is (see 20261130230003_curriculum_cohorts.sql).
beforeEach(async () => {
  db = await createTestDatabase();
  const course = (code: string, programme: string, flagged: boolean) =>
    one<string>(
      "insert into public.courses (code, name, programme_id, year, taught_in_parallel) values ($1, $1, $2, 1, $3) returning id",
      [code, programme, flagged],
    );
  calc = await course("CSE1", "CSE", true);
  split = await course("CSE2", "CSE", true);
  plain = await course("CSE3", "CSE", false);
  ae = await course("AE1", "AE", true);
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  bob = await one("insert into public.professors (name) values ('Bob') returning id");
  cy = await one("insert into public.professors (name) values ('Cy') returning id");
  await db.query(
    `insert into public.course_professors (course_id, professor_id) values
      ($1, $5), ($1, $6), ($2, $5), ($2, $6), ($3, $5), ($3, $6), ($4, $5)`,
    [calc, split, plain, ae, ada, bob],
  );
  const part = (name: string, position: number) =>
    one<string>(
      "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id",
      [split, name, position],
    );
  partA = await part("A", 1);
  partB = await part("B", 2);
  await db.query(
    "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $3, $4), ($2, $3, $5)",
    [partA, partB, split, ada, bob],
  );
  student = await createUser(db, { programme: "CSE", year: 2 });
  other = await createUser(db, { programme: "CSE", year: 2 });
  aeStudent = await createUser(db, { programme: "AE", year: 2 });
  admin = await createUser(db, { programme: "CSE", year: 2, admin: true });
});

afterEach(async () => {
  await db.close();
});

describe("courses.taught_in_parallel", () => {
  it("is false unless the course is flagged", async () => {
    const id = await one<string>(
      "insert into public.courses (code, name, programme_id, year) values ('X', 'X', 'CSE', 1) returning id",
    );
    expect(await one("select taught_in_parallel from public.courses where id = $1", [id])).toBe(false);
  });

  it("can be read by a signed-in user", async () => {
    const found = await rows(student, "select taught_in_parallel from public.courses where id = $1", [calc]);
    expect(found[0].taught_in_parallel).toBe(true);
  });

  it("cannot be read by a signed-out visitor", async () => {
    await expect(rows(null, "select taught_in_parallel from public.courses")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select * from public.courses")).rejects.toThrow(/permission denied/);
    expect(await rows(null, "select code from public.courses")).not.toHaveLength(0);
  });
});

describe("best_professor_votes access", () => {
  beforeEach(async () => {
    await rate(student, ada);
    await rate(other, bob);
    await choose(student, calc, ada);
    await choose(other, calc, bob);
  });

  it("is closed to a signed-out visitor", async () => {
    await expect(rows(null, "select * from public.best_professor_votes")).rejects.toThrow(/permission denied/);
  });

  it("cannot be inserted into, updated or deleted from by a student", async () => {
    await expect(
      rows(student, "insert into public.best_professor_votes (user_id, course_id, professor_id) values ($1, $2, $3)", [
        student,
        split,
        ada,
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(rows(student, "update public.best_professor_votes set professor_id = $1", [bob])).rejects.toThrow(
      /permission denied/,
    );
    await expect(rows(student, "delete from public.best_professor_votes")).rejects.toThrow(/permission denied/);
  });

  it("shows a student only their own vote", async () => {
    const found = await rows(student, "select * from public.best_professor_votes");
    expect(found).toHaveLength(1);
    expect(found[0].user_id).toBe(student);
    expect(found[0].professor_id).toBe(ada);
  });

  it("shows an admin no vote of other students", async () => {
    expect(await rows(admin, "select * from public.best_professor_votes")).toHaveLength(0);
  });

  it("hides the own vote while the lecturer is hidden, and shows it again afterwards", async () => {
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    expect(await rows(student, "select * from public.best_professor_votes")).toHaveLength(0);
    await rows(admin, "update public.professors set hidden = false where id = $1", [ada]);
    expect(await rows(student, "select * from public.best_professor_votes")).toHaveLength(1);
  });
});

describe("set_best_professor refusals", () => {
  beforeEach(async () => {
    await rate(student, ada);
  });

  it("refuses a signed-out visitor", async () => {
    await expect(choose(null, calc, ada)).rejects.toThrow(/permission denied/);
  });

  it("says to sign in when called with no user id", async () => {
    await expect(db.query("select public.set_best_professor($1, $2)", [calc, ada])).rejects.toThrow(
      "Sign in to rate a course.",
    );
  });

  it.each([
    ["no course", () => [null, ada]],
    ["no lecturer", () => [calc, null]],
  ])("refuses %s", async (_name, args) => {
    const [course, professor] = args();
    await expect(choose(student, course, professor)).rejects.toMatchObject({ code: "23502" });
    await expect(choose(student, course, professor)).rejects.toThrow(
      "A best lecturer vote needs a course and a lecturer.",
    );
  });

  it("refuses a course of another programme", async () => {
    await expect(choose(aeStudent, calc, ada)).rejects.toThrow("You can rate only courses of your own programme.");
    await expect(choose(student, ae, ada)).rejects.toThrow("You can rate only courses of your own programme.");
  });

  it("refuses an unknown course like a course of another programme", async () => {
    await expect(choose(student, ada, ada)).rejects.toThrow("You can rate only courses of your own programme.");
  });

  it("refuses a course that was not in the student's curriculum", async () => {
    // A first-year student of the 2026 cohort and a course only cohorts before 2026 took.
    await db.query("update public.courses set first_cohort = 2027 where id = $1", [calc]);
    await expect(choose(student, calc, ada)).rejects.toMatchObject({ code: "42501" });
    await expect(choose(student, calc, ada)).rejects.toThrow("You can rate only courses of your own curriculum.");
  });

  it("refuses a course that has not finished for the student", async () => {
    const first = await createUser(db, { programme: "CSE", year: 1 });
    // A year-1 student has not finished a course of year 2 (this holds on every date).
    const later = await one<string>(
      "insert into public.courses (code, name, programme_id, year, taught_in_parallel) values ('L', 'L', 'CSE', 3, true) returning id",
    );
    await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [later, ada]);
    await expect(choose(first, later, ada)).rejects.toMatchObject({ code: "42501" });
    await expect(choose(first, later, ada)).rejects.toThrow("You can rate this course once it has finished.");
  });

  it("refuses a course that is not taught in parallel", async () => {
    await expect(choose(student, plain, ada)).rejects.toMatchObject({ code: "22023" });
    await expect(choose(student, plain, ada)).rejects.toThrow("This course does not take a best lecturer vote.");
  });

  it("refuses a hidden lecturer and says the same as for one who does not teach the course", async () => {
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    await expect(choose(student, calc, ada)).rejects.toMatchObject({ code: "23503" });
    await expect(choose(student, calc, ada)).rejects.toThrow("This professor does not teach this course.");
  });

  it("refuses a lecturer who does not teach the course", async () => {
    await expect(choose(student, calc, cy)).rejects.toMatchObject({ code: "23503" });
    await expect(choose(student, calc, cy)).rejects.toThrow("This professor does not teach this course.");
  });

  it("refuses a lecturer the student has not rated", async () => {
    await expect(choose(student, calc, bob)).rejects.toMatchObject({ code: "22023" });
    await expect(choose(student, calc, bob)).rejects.toThrow("Rate this lecturer");
    expect(await voteRows()).toHaveLength(0);
  });

  it("cannot be executed by anon", async () => {
    expect(
      await one<boolean>("select has_function_privilege('anon', 'public.set_best_professor(uuid, uuid)', 'execute')"),
    ).toBe(false);
    expect(
      await one<boolean>(
        "select has_function_privilege('authenticated', 'public.set_best_professor(uuid, uuid)', 'execute')",
      ),
    ).toBe(true);
  });
});

describe("set_best_professor", () => {
  it("creates one vote", async () => {
    await rate(student, ada);
    await choose(student, calc, ada);
    const found = await voteRows();
    expect(found).toHaveLength(1);
    expect([found[0].user_id, found[0].course_id, found[0].professor_id]).toEqual([student, calc, ada]);
  });

  it("replaces the vote when another rated lecturer is chosen, and moves updated_at", async () => {
    await rate(student, ada);
    await rate(student, bob);
    await choose(student, calc, ada);
    await db.query("update public.best_professor_votes set updated_at = now() - interval '1 day'");
    const before = (await voteRows())[0].updated_at as Date;

    await choose(student, calc, bob);

    const found = await voteRows();
    expect(found).toHaveLength(1);
    expect(found[0].professor_id).toBe(bob);
    expect((found[0].updated_at as Date).getTime()).toBeGreaterThan(before.getTime());
  });

  it("changes nothing when the same lecturer is chosen again", async () => {
    await rate(student, ada);
    await choose(student, calc, ada);
    await db.query("update public.best_professor_votes set updated_at = now() - interval '1 day'");
    const before = (await voteRows())[0].updated_at as Date;

    await choose(student, calc, ada);

    const found = await voteRows();
    expect(found).toHaveLength(1);
    expect((found[0].updated_at as Date).getTime()).toBe(before.getTime());
  });

  it("works on a course with parts, where the lecturer is rated through the parts", async () => {
    await ratePart(student, [partA]);
    await choose(student, split, ada);
    const found = await voteRows();
    expect(found).toHaveLength(1);
    expect([found[0].course_id, found[0].professor_id]).toEqual([split, ada]);
  });
});

describe("what happens to a vote when its rating goes", () => {
  beforeEach(async () => {
    await rate(student, ada);
    await choose(student, calc, ada);
    expect(await voteRows()).toHaveLength(1);
  });

  it("goes with the account", async () => {
    await rows(student, "select public.delete_own_account()");
    expect(await voteRows()).toHaveLength(0);
  });

  it("goes when the lecturer stops teaching the course", async () => {
    await db.query("delete from public.course_professors where course_id = $1 and professor_id = $2", [calc, ada]);
    expect(await voteRows()).toHaveLength(0);
  });

  it("goes when the course is deleted", async () => {
    await db.query("delete from public.courses where id = $1", [calc]);
    expect(await voteRows()).toHaveLength(0);
  });

  it("goes when the student's only rated part of a course is deleted", async () => {
    await ratePart(student, [partA]);
    await choose(student, split, ada);
    expect(await voteRows()).toHaveLength(2);

    await db.query("delete from public.course_parts where id = $1", [partA]);

    expect(await one("select count(*)::int from public.subject_ratings where course_id = $1", [split])).toBe(0);
    const left = await voteRows();
    expect(left).toHaveLength(1);
    expect(left[0].course_id).toBe(calc);
  });

  it("stays when the lecturer is hidden", async () => {
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    expect(await voteRows()).toHaveLength(1);
  });
});

describe("best_professor_counts", () => {
  it("is refused for a signed-out visitor", async () => {
    await expect(countRows(null, calc)).rejects.toThrow(/permission denied/);
  });

  it("gives every visible lecturer of the course a row, also with no votes", async () => {
    const found = await countRows(student, calc);
    expect(found.map((r) => r.professor_id).sort()).toEqual([ada, bob].sort());
    expect(found.every((r) => r.total === 0)).toBe(true);
  });

  it("hides the numbers below 5 votes in total, and shows the total", async () => {
    await voters(3, ada);
    await voters(1, bob);
    const found = await countRows(student, calc);
    expect(found).toHaveLength(2);
    expect(found.every((r) => r.votes === null && r.total === 4)).toBe(true);
  });

  it("shows the numbers from 5 votes in total", async () => {
    await voters(3, ada);
    await voters(2, bob);
    const found = await countRows(student, calc);
    const byProfessor = Object.fromEntries(found.map((r) => [r.professor_id as string, r]));
    expect(byProfessor[ada].votes).toBe(3);
    expect(byProfessor[bob].votes).toBe(2);
    expect(found.every((r) => r.total === 5)).toBe(true);
  });

  it("counts each student once, and moves a vote when the choice changes", async () => {
    const [first] = await voters(5, ada);
    await choose(first, calc, ada);
    let found = await countRows(student, calc);
    expect(found.find((r) => r.professor_id === ada)?.votes).toBe(5);

    await rate(first, bob);
    await choose(first, calc, bob);
    found = await countRows(student, calc);
    expect(found.find((r) => r.professor_id === ada)?.votes).toBe(4);
    expect(found.find((r) => r.professor_id === bob)?.votes).toBe(1);
    expect(found.every((r) => r.total === 5)).toBe(true);
  });

  it("leaves a hidden lecturer out of the rows and the total", async () => {
    await voters(4, ada);
    await voters(2, bob);
    await rows(admin, "update public.professors set hidden = true where id = $1", [bob]);
    const found = await countRows(student, calc);
    expect(found).toHaveLength(1);
    expect(found[0].professor_id).toBe(ada);
    expect(found[0].total).toBe(4);
    expect(found[0].votes).toBeNull();
  });

  it("gives no rows for a course that is not taught in parallel", async () => {
    expect(await countRows(student, plain)).toHaveLength(0);
  });

  it("gives no rows for an unknown course", async () => {
    expect(await countRows(student, ada)).toHaveLength(0);
  });

  it("cannot be executed by anon", async () => {
    expect(
      await one<boolean>("select has_function_privilege('anon', 'public.best_professor_counts(uuid)', 'execute')"),
    ).toBe(false);
  });
});
