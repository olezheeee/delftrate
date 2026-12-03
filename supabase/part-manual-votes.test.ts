// Tests of the manual votes of course parts and of the in-person voters
// (20261201000001_part_manual_votes.sql, 20261201000002_in_person_voters.sql).
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let cse: string; // course with the parts A and B
let ada: string;
let partA: string;
let partB: string;
let student: string;
let admin: string;

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// Saves a count with the expected count the editor showed.
function save(userId: string | null, part: string, criterion: string, value: number, expected: number | null, count: number) {
  return rows(
    userId,
    "select public.set_part_manual_votes($1, $2::public.criterion, $3::smallint, $4::smallint, $5::smallint)",
    [part, criterion, value, expected, count],
  );
}

// The same number of votes of one value on all three criteria of a part.
async function block(part: string, value: number, count: number) {
  for (const criterion of ["difficulty", "exam_level", "interest"]) await save(admin, part, criterion, value, 0, count);
}

const stats = async (userId: string | null) => rows(userId, "select * from public.course_part_stats($1)", [cse]);

async function ratePart(userId: string, part: string, values: [number, number, number]) {
  return rows(
    userId,
    "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $5::numeric[], $6::numeric[], 8, 8, 8)",
    [cse, ada, [part], [values[0]], [values[1]], [values[2]]],
  );
}

beforeEach(async () => {
  db = await createTestDatabase();
  cse = await one("insert into public.courses (code, name, programme_id, year) values ('CSE1', 'Algorithms', 'CSE', 1) returning id");
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [cse, ada]);
  const part = (name: string, position: number) =>
    one<string>("insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id", [cse, name, position]);
  partA = await part("A", 1);
  partB = await part("B", 2);
  await db.query("insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3)", [partA, cse, ada]);
  // Year 2 students, a year 1 course: it has finished for them and may be rated.
  student = await createUser(db, { programme: "CSE", year: 2 });
  admin = await createUser(db, { programme: "CSE", year: 2, admin: true });
});

describe("set_part_manual_votes", () => {
  it("stores a count for an admin and logs it with the part", async () => {
    await save(admin, partA, "difficulty", 4, 0, 5);
    await save(admin, partA, "difficulty", 4, 5, 3);
    expect(await rows(admin, "select part_id, course_id, criterion, value, count from public.part_manual_votes")).toEqual([
      { part_id: partA, course_id: cse, criterion: "difficulty", value: 4, count: 3 },
    ]);
    expect(
      await rows(admin, "select changed_by, course_id, part_id, professor_id, criterion, value, old_count, new_count from public.manual_vote_changes order by id"),
    ).toEqual([
      { changed_by: admin, course_id: cse, part_id: partA, professor_id: null, criterion: "difficulty", value: 4, old_count: 0, new_count: 5 },
      { changed_by: admin, course_id: cse, part_id: partA, professor_id: null, criterion: "difficulty", value: 4, old_count: 5, new_count: 3 },
    ]);
  });

  it("refuses students and signed-out visitors, and writes nothing", async () => {
    await expect(save(student, partA, "difficulty", 4, 0, 5)).rejects.toThrow(/Only admins/);
    await expect(save(null, partA, "difficulty", 4, 0, 5)).rejects.toThrow(/permission denied/);
    expect(await one("select count(*)::int from public.part_manual_votes")).toBe(0);
    expect(await one("select count(*)::int from public.manual_vote_changes")).toBe(0);
  });

  it("refuses a write when the stored count is not the one the editor showed", async () => {
    await save(admin, partA, "interest", 8, 0, 5);
    // Another editor still shows 0, and one shows a count that never existed.
    await expect(save(admin, partA, "interest", 8, 0, 9)).rejects.toMatchObject({ code: "PT409" });
    await expect(save(admin, partA, "interest", 8, 4, 9)).rejects.toMatchObject({ code: "PT409" });
    // A count above 0 for a row that does not exist.
    await expect(save(admin, partB, "interest", 8, 2, 9)).rejects.toMatchObject({ code: "PT409" });
    await expect(save(admin, partA, "interest", 8, null, 9)).rejects.toMatchObject({ code: "23502" });
    expect(await one("select count from public.part_manual_votes")).toBe(5);
    expect(await one("select count(*)::int from public.manual_vote_changes")).toBe(1);
  });

  it("can be set back to 0 and filled again", async () => {
    await save(admin, partA, "interest", 8, 0, 5);
    await save(admin, partA, "interest", 8, 5, 0);
    await save(admin, partA, "interest", 8, 0, 2);
    expect(await one("select count from public.part_manual_votes")).toBe(2);
  });

  it("refuses a part that does not exist, a professor criterion and numbers out of range", async () => {
    await expect(save(admin, cse, "difficulty", 4, 0, 5)).rejects.toMatchObject({ code: "23503" });
    await expect(save(admin, partA, "engagement", 4, 0, 5)).rejects.toMatchObject({ code: "23514" });
    await expect(save(admin, partA, "difficulty", 11, 0, 5)).rejects.toMatchObject({ code: "23514" });
    await expect(save(admin, partA, "difficulty", 4, 0, 51)).rejects.toMatchObject({ code: "23514" });
    await expect(save(admin, partA, "difficulty", 4, 0, -1)).rejects.toMatchObject({ code: "23514" });
    expect(await one("select count(*)::int from public.part_manual_votes")).toBe(0);
  });

  it("leaves the table closed to everyone but reading admins", async () => {
    await save(admin, partA, "difficulty", 4, 0, 5);
    await expect(rows(null, "select * from public.part_manual_votes")).rejects.toThrow(/permission denied/);
    expect(await rows(student, "select * from public.part_manual_votes")).toEqual([]);
    expect(await rows(admin, "select * from public.part_manual_votes")).toHaveLength(1);
    // No direct writes, also not for an admin: the function is the only way in.
    for (const user of [student, admin]) {
      await expect(
        rows(user, "insert into public.part_manual_votes (part_id, course_id, criterion, value, count) values ($1, $2, 'interest', 5, 10)", [partA, cse]),
      ).rejects.toThrow(/permission denied/);
      await expect(rows(user, "update public.part_manual_votes set count = 50")).rejects.toThrow(/permission denied/);
      await expect(rows(user, "delete from public.part_manual_votes")).rejects.toThrow(/permission denied/);
    }
    expect(await one("select count from public.part_manual_votes")).toBe(5);
  });

  it("is open to signed-in users only, and not to public", async () => {
    const fn = "public.set_part_manual_votes(uuid, public.criterion, smallint, smallint, smallint)";
    expect(await one("select has_function_privilege('anon', $1, 'execute')", [fn])).toBe(false);
    expect(await one("select has_function_privilege('authenticated', $1, 'execute')", [fn])).toBe(true);
    for (const name of [fn, "public.course_part_stats(uuid)", "public.set_in_person_voters(integer, integer)", "public.admin_change_log(uuid, integer)"]) {
      const open = await one<boolean>(
        "select coalesce(bool_or(a.grantee = 0), false) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::regprocedure",
        [name],
      );
      expect(open, name).toBe(false);
      expect(await one("select has_function_privilege('anon', $1, 'execute')", [name]), name).toBe(false);
    }
  });

  it("logs a change to zero when the part is removed", async () => {
    await save(admin, partA, "difficulty", 4, 0, 5);
    await db.query("delete from public.course_parts where id = $1", [partA]);
    expect(await one("select count(*)::int from public.part_manual_votes")).toBe(0);
    expect(await rows(admin, "select part_id, old_count, new_count from public.manual_vote_changes order by id")).toEqual([
      { part_id: partA, old_count: 0, new_count: 5 },
      { part_id: partA, old_count: 5, new_count: 0 },
    ]);
  });
});

describe("part averages with manual votes", () => {
  it("counts manual votes and student ratings together, one vote each", async () => {
    await ratePart(student, partA, [8, 6, 10]);
    await block(partA, 4, 4);
    const [a, b] = await stats(student);
    // Five votes: the minimum is reached, so a student sees the averages.
    expect(a).toMatchObject({ votes: 5, enough_votes: true, difficulty_votes: 5, exam_level_votes: 5, interest_votes: 5 });
    expect(Number(a.difficulty)).toBeCloseTo((4 * 4 + 8) / 5, 9);
    expect(Number(a.exam_level)).toBeCloseTo((4 * 4 + 6) / 5, 9);
    expect(Number(a.interest)).toBeCloseTo((4 * 4 + 10) / 5, 9);
    // The other part has none of them.
    expect(b).toMatchObject({ votes: 0, enough_votes: false, difficulty: null, difficulty_votes: 0 });
  });

  it("takes the smallest of the three counts as the votes of the part", async () => {
    await save(admin, partA, "difficulty", 4, 0, 9);
    await save(admin, partA, "exam_level", 4, 0, 6);
    expect((await stats(admin))[0]).toMatchObject({ votes: 0, enough_votes: false, difficulty_votes: 9, exam_level_votes: 6, interest_votes: 0 });
    await save(admin, partA, "interest", 7, 0, 5);
    const [a] = await stats(student);
    expect(a).toMatchObject({ votes: 5, enough_votes: true });
    expect(Number(a.interest)).toBe(7);
  });

  it("hides the averages below 3 votes from students, not from admins", async () => {
    await block(partA, 6, 2);
    expect((await stats(student))[0]).toMatchObject({ votes: 2, enough_votes: false, averages_shown: false, difficulty: null });
    expect(Number((await stats(admin))[0].difficulty)).toBe(6);
  });

  it("shows early averages, rounded to 0.5, from 3 to 4 votes", async () => {
    // Three manual votes of 6 and one of 7: 4 votes, average 6.25, shown as 6.5.
    await block(partA, 6, 3);
    await block(partA, 7, 1);
    const [a] = await stats(student);
    expect(a).toMatchObject({ votes: 4, enough_votes: false, averages_shown: true });
    expect(Number(a.exam_level)).toBe(6.5);
    expect(Number((await stats(admin))[0].exam_level)).toBe(6.25);
  });

  it("puts a part with enough manual votes on the calendar", async () => {
    await block(partA, 6, 5);
    const scores = await rows(null, "select * from public.calendar_part_scores()");
    expect(scores).toHaveLength(1);
    expect(scores[0]).toMatchObject({ code: "CSE1", part: "A", load: 6 });
  });

  it("does not change the rating of the course as a whole or the site totals", async () => {
    await block(partA, 6, 5);
    const [course] = await rows(admin, "select * from public.course_subject_stats($1)", [cse]);
    expect(course).toMatchObject({ votes: 0, difficulty: null });
    expect((await rows(null, "select votes from public.site_totals()"))[0].votes).toBe(0);
  });
});

describe("in-person voters", () => {
  const set = (userId: string | null, expected: number | null, count: number | null) =>
    rows(userId, "select public.set_in_person_voters($1, $2)", [expected, count]);
  const students = async () => (await rows(null, "select students from public.site_totals()"))[0].students;

  it("starts at 0 and adds to the students of the site totals", async () => {
    // Two accounts with a profile come from the setup above.
    expect(await students()).toBe(2);
    await set(admin, 0, 40);
    expect(await students()).toBe(42);
    await set(admin, 40, 0);
    expect(await students()).toBe(2);
  });

  it("is changed by admins only, and logs who changed it", async () => {
    await expect(set(student, 0, 40)).rejects.toThrow(/Only admins/);
    await expect(set(null, 0, 40)).rejects.toThrow(/permission denied/);
    await set(admin, 0, 40);
    // Saving the same number again writes no line.
    await set(admin, 40, 40);
    expect(await rows(admin, "select changed_by, old_count, new_count from public.in_person_voter_changes")).toEqual([
      { changed_by: admin, old_count: 0, new_count: 40 },
    ]);
  });

  it("refuses a stale number, a missing one and one out of range", async () => {
    await set(admin, 0, 40);
    await expect(set(admin, 0, 10)).rejects.toMatchObject({ code: "PT409" });
    await expect(set(admin, null, 10)).rejects.toMatchObject({ code: "23502" });
    await expect(set(admin, 40, null)).rejects.toMatchObject({ code: "23502" });
    await expect(set(admin, 40, 1001)).rejects.toMatchObject({ code: "23514" });
    await expect(set(admin, 40, -1)).rejects.toMatchObject({ code: "23514" });
    expect(await one("select count from public.in_person_voters")).toBe(40);
  });

  it("keeps both tables closed: admins read, nobody writes directly", async () => {
    for (const table of ["in_person_voters", "in_person_voter_changes"]) {
      await expect(rows(null, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
    expect(await rows(student, "select * from public.in_person_voters")).toEqual([]);
    expect(await rows(admin, "select count from public.in_person_voters")).toEqual([{ count: 0 }]);
    for (const user of [student, admin]) {
      await expect(rows(user, "update public.in_person_voters set count = 500")).rejects.toThrow(/permission denied/);
      await expect(rows(user, "insert into public.in_person_voters (id, count) values (false, 5)")).rejects.toThrow(/permission denied/);
      await expect(rows(user, "delete from public.in_person_voters")).rejects.toThrow(/permission denied/);
      await expect(rows(user, "insert into public.in_person_voter_changes (old_count, new_count) values (0, 5)")).rejects.toThrow(/permission denied/);
    }
    // A second row is impossible even for the owner of the database.
    await expect(db.query("insert into public.in_person_voters (id, count) values (false, 5)")).rejects.toThrow();
  });
});

describe("the change log", () => {
  it("names the part of a vote change and lists the in-person voters, except for one course", async () => {
    await save(admin, partA, "difficulty", 4, 0, 5);
    await rows(admin, "select public.set_manual_votes($1, 'interest', 7::smallint, 0::smallint, 3::smallint)", [cse]);
    await rows(admin, "select public.set_in_person_voters(0, 12)");
    await db.query("update public.manual_vote_changes set changed_at = now() - interval '3 hours' where part_id is not null");
    await db.query("update public.manual_vote_changes set changed_at = now() - interval '2 hours' where part_id is null");
    await db.query("update public.in_person_voter_changes set changed_at = now() - interval '1 hour'");

    const all = await rows(admin, "select * from public.admin_change_log()");
    expect(all.map((r) => r.kind)).toEqual(["in_person", "votes", "votes"]);
    expect(all[0]).toMatchObject({ course_id: null, criterion: null, value: null, old_count: 0, new_count: 12, part_id: null, part_name: null });
    expect(all[1]).toMatchObject({ course_code: "CSE1", criterion: "interest", part_id: null, part_name: null });
    expect(all[2]).toMatchObject({ course_code: "CSE1", criterion: "difficulty", value: 4, new_count: 5, part_id: partA, part_name: "A" });

    const course = await rows(admin, "select * from public.admin_change_log($1)", [cse]);
    expect(course.map((r) => r.kind)).toEqual(["votes", "votes"]);

    // A removed part keeps its lines, without a name (plus the line of its votes going to zero).
    await db.query("delete from public.course_parts where id = $1", [partA]);
    const after = await rows(admin, "select * from public.admin_change_log($1)", [cse]);
    expect(after.filter((r) => r.part_id === partA).map((r) => r.part_name)).toEqual([null, null]);
  });

  it("stays closed to students", async () => {
    await expect(rows(student, "select * from public.admin_change_log()")).rejects.toThrow(/Only admins/);
  });
});
