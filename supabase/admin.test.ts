// Tests of what the admin panel reads: the professor visibility log, admin_activity() and
// admin_change_log(). Run against the real migrations in PGlite.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let cse: string;
let ada: string;
let bob: string;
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

const setHidden = (userId: string | null, professor: string, hidden: boolean) =>
  rows(userId, "update public.professors set hidden = $2 where id = $1", [professor, hidden]);

const log = () =>
  db
    .query<Row>("select changed_by, professor_id, hidden from public.professor_visibility_changes order by id")
    .then((r) => r.rows);

beforeEach(async () => {
  db = await createTestDatabase();
  cse = await one("insert into public.courses (code, name, programme_id, year) values ('CSE1', 'Algorithms', 'CSE', 1) returning id");
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  bob = await one("insert into public.professors (name) values ('Bob') returning id");
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [cse, ada]);
  student = await createUser(db, { programme: "CSE", year: 2 });
  other = await createUser(db, { programme: "CSE", year: 2 });
  aeStudent = await createUser(db, { programme: "AE", year: 2 });
  admin = await createUser(db, { programme: "AE", admin: true });
});

afterEach(async () => {
  await db.close();
});

describe("the professor visibility log", () => {
  it("is closed to students and signed-out visitors", async () => {
    await setHidden(admin, ada, true);
    await expect(rows(null, "select * from public.professor_visibility_changes")).rejects.toThrow(/permission denied/);
    expect(await rows(student, "select * from public.professor_visibility_changes")).toEqual([]);
    for (const user of [null, student, admin]) {
      await expect(
        rows(user, "insert into public.professor_visibility_changes (professor_id, hidden) values ($1, true)", [ada]),
      ).rejects.toThrow(/permission denied/);
      await expect(rows(user, "update public.professor_visibility_changes set hidden = false")).rejects.toThrow(
        /permission denied/,
      );
      await expect(rows(user, "delete from public.professor_visibility_changes")).rejects.toThrow(/permission denied/);
    }
  });

  it("is readable by an admin", async () => {
    await setHidden(admin, ada, true);
    expect(await rows(admin, "select hidden from public.professor_visibility_changes")).toEqual([{ hidden: true }]);
  });

  it("logs hiding and showing a professor, with the admin and the new state", async () => {
    await setHidden(admin, ada, true);
    await setHidden(admin, ada, false);
    expect(await log()).toEqual([
      { changed_by: admin, professor_id: ada, hidden: true },
      { changed_by: admin, professor_id: ada, hidden: false },
    ]);
  });

  it("logs nothing for a rename or for saving the same value again", async () => {
    await rows(admin, "update public.professors set name = 'Ada L.' where id = $1", [ada]);
    await setHidden(admin, ada, false);
    expect(await log()).toEqual([]);
    await setHidden(admin, ada, true);
    await setHidden(admin, ada, true);
    expect(await log()).toHaveLength(1);
  });

  it("logs a professor that an admin creates hidden, and shows it in the change log", async () => {
    await rows(admin, "insert into public.professors (name, hidden) values ('Eve', true)");
    await rows(admin, "insert into public.professors (name) values ('Visible')");
    const eve = await one<string>("select id from public.professors where name = 'Eve'");
    expect(await log()).toEqual([{ changed_by: admin, professor_id: eve, hidden: true }]);
    const result = await rows(admin, "select kind, professor_name, hidden from public.admin_change_log()");
    expect(result).toEqual([{ kind: "visibility", professor_name: "Eve", hidden: true }]);
  });

  it("does not log a hidden professor inserted without a signed-in user (seed, import)", async () => {
    await db.query("insert into public.professors (name, hidden) values ('Seeded', true)");
    expect(await log()).toEqual([]);
  });

  it("keeps a line after the professor is removed", async () => {
    await setHidden(admin, bob, true);
    await rows(admin, "delete from public.professors where id = $1", [bob]);
    expect(await log()).toEqual([{ changed_by: admin, professor_id: bob, hidden: true }]);
  });
});

describe("admin_activity() and admin_change_log()", () => {
  it("refuse students and signed-out visitors", async () => {
    await expect(rows(student, "select * from public.admin_activity()")).rejects.toThrow("Only admins can read this.");
    await expect(rows(student, "select * from public.admin_change_log()")).rejects.toThrow(
      "Only admins can read this.",
    );
    await expect(rows(null, "select * from public.admin_activity()")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select * from public.admin_change_log()")).rejects.toThrow(/permission denied/);
  });

  it("count registrations, recent registrations and ratings per programme", async () => {
    await db.query("insert into public.programmes (id, name) values ('EMPTY', 'Nobody Here')");
    await db.query("update public.profiles set created_at = now() - interval '3 days' where id = $1", [other]);
    await db.query("update public.profiles set created_at = now() - interval '20 days' where id = $1", [aeStudent]);
    await db.query("update public.profiles set created_at = now() - interval '40 days' where id = $1", [admin]);

    await rows(student, "select public.submit_rating($1, $2, 5, 5, 5, 5, 5, 5)", [cse, ada]);
    await rows(other, "select public.submit_rating($1, $2, 6, 6, 6, 6, 6, 6)", [cse, ada]);
    // Rating again replaces the rating, so it is still one.
    await rows(other, "select public.submit_rating($1, $2, 7, 7, 7, 7, 7, 7)", [cse, ada]);

    // now() is fixed inside a transaction, so setting the time and reading "today" in one
    // transaction cannot be split by midnight in Amsterdam.
    const result = (
      await db.transaction(async (tx) => {
        await tx.query("update public.profiles set created_at = now() where id = $1", [student]);
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: admin, role: "authenticated" }),
        ]);
        return tx.query<Row>("select * from public.admin_activity()");
      })
    ).rows;
    expect(result).toEqual([
      {
        programme_id: "AE",
        programme_name: "Aerospace Engineering",
        registrations: 2,
        today: 0,
        last_7_days: 0,
        last_30_days: 1,
        ratings: 0,
      },
      {
        programme_id: "CSE",
        programme_name: "Computer Science and Engineering",
        registrations: 2,
        today: 1,
        last_7_days: 2,
        last_30_days: 2,
        ratings: 2,
      },
      {
        programme_id: "EMPTY",
        programme_name: "Nobody Here",
        registrations: 0,
        today: 0,
        last_7_days: 0,
        last_30_days: 0,
        ratings: 0,
      },
    ]);
  });

  describe("change log", () => {
    let bobCourse: string;

    beforeEach(async () => {
      bobCourse = await one(
        "insert into public.courses (code, name, programme_id, year) values ('CSE2', 'Databases', 'CSE', 2) returning id",
      );
      await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [bobCourse, bob]);
      await db.query("update auth.users set email = 'admin@student.tudelft.nl' where id = $1", [admin]);

      // Four lines, oldest first; the times are set so the order does not depend on the clock.
      await rows(admin, "select public.set_manual_votes($1, 'difficulty', 7::smallint, 0::smallint, 3::smallint)", [cse]);
      await setHidden(admin, ada, true);
      await rows(admin, "select public.set_manual_votes($1, 'engagement', 8::smallint, 0::smallint, 2::smallint, $2)", [cse, ada]);
      await setHidden(admin, bob, true);
      await db.query("update public.manual_vote_changes set changed_at = now() - interval '4 hours' where id = 1");
      await db.query("update public.professor_visibility_changes set changed_at = now() - interval '3 hours' where id = 1");
      await db.query("update public.manual_vote_changes set changed_at = now() - interval '2 hours' where id = 2");
      await db.query("update public.professor_visibility_changes set changed_at = now() - interval '1 hour' where id = 2");
    });

    it("returns both kinds, newest first, with e-mail, course code and professor name", async () => {
      const result = await rows(admin, "select * from public.admin_change_log()");
      expect(result.map((r) => r.kind)).toEqual(["visibility", "votes", "visibility", "votes"]);
      expect(result[0]).toMatchObject({
        changed_by_email: "admin@student.tudelft.nl",
        course_id: null,
        course_code: null,
        professor_id: bob,
        professor_name: "Bob",
        criterion: null,
        value: null,
        old_count: null,
        new_count: null,
        hidden: true,
      });
      expect(result[1]).toMatchObject({
        course_id: cse,
        course_code: "CSE1",
        professor_id: ada,
        professor_name: "Ada",
        criterion: "engagement",
        value: 8,
        old_count: 0,
        new_count: 2,
        hidden: null,
      });
      expect(result[3]).toMatchObject({
        course_code: "CSE1",
        professor_id: null,
        professor_name: null,
        criterion: "difficulty",
        value: 7,
        new_count: 3,
      });
    });

    it("limits the list to one course and the professors who teach it", async () => {
      const result = await rows(admin, "select * from public.admin_change_log($1)", [cse]);
      expect(result.map((r) => [r.kind, r.professor_id ?? null])).toEqual([
        ["votes", ada],
        ["visibility", ada],
        ["votes", null],
      ]);
      const other = await rows(admin, "select * from public.admin_change_log($1)", [bobCourse]);
      expect(other.map((r) => r.kind)).toEqual(["visibility"]);
    });

    it("respects the limit and keeps it between 1 and 1000", async () => {
      expect(await rows(admin, "select * from public.admin_change_log(null, 2)")).toHaveLength(2);
      expect(await rows(admin, "select * from public.admin_change_log(null, 0)")).toHaveLength(1);
      expect(await rows(admin, "select * from public.admin_change_log(null, -5)")).toHaveLength(1);
      expect(await rows(admin, "select * from public.admin_change_log(null, 100000)")).toHaveLength(4);
    });

    it("shows nulls for an account, course and professor that are gone", async () => {
      await db.query("delete from auth.users where id = $1", [admin]);
      await db.query("delete from public.professors where id = $1", [bob]);
      await db.query("delete from public.courses where id = $1", [cse]);
      // The admin is gone, so read it as another admin.
      const reader = await createUser(db, { programme: "CSE", admin: true });
      const result = await rows(reader, "select * from public.admin_change_log()");
      // Deleting the course removed its manual votes, which logs two "to zero" lines (newest).
      expect(result).toHaveLength(6);
      expect(result.map((r) => r.kind)).toEqual(["votes", "votes", "visibility", "votes", "visibility", "votes"]);
      // The course is gone: no vote line has a course code any more (an inner join would drop them).
      const voteLines = result.filter((r) => r.kind === "votes");
      expect(voteLines).toHaveLength(4);
      for (const line of voteLines) {
        expect(line.course_code).toBeNull();
        expect(line.course_id).toBe(cse);
        expect(line.changed_by_email).toBeNull();
      }
      expect(result[0]).toMatchObject({ criterion: "engagement", new_count: 0 });
      expect(result[1]).toMatchObject({ criterion: "difficulty", new_count: 0 });
      expect(result[2]).toMatchObject({ kind: "visibility", changed_by_email: null, professor_id: bob, professor_name: null });
    });
  });
});

// ---------------------------------------------------------------------------
// Manual votes and hiding, as an admin and as students experience them.
// ---------------------------------------------------------------------------
// Saves a count the way an up-to-date editor does: with the count that is stored now as the
// expected one. The stale case is tested separately below.
async function setManualVotes(userId: string | null, course: string, professor: string | null, criterion: string, value: number, count: number) {
  return saveVotes(userId, course, professor, criterion, value, await storedCount(course, professor, criterion, value), count);
}

// Saves a count with the expected count the editor showed, which may be out of date.
function saveVotes(
  userId: string | null,
  course: string,
  professor: string | null,
  criterion: string,
  value: number,
  expected: number,
  count: number,
) {
  return rows(
    userId,
    "select public.set_manual_votes(p_course_id => $1, p_professor_id => $2, p_criterion => $3, p_value => $4, p_expected_count => $5, p_count => $6)",
    [course, professor, criterion, value, expected, count],
  );
}

// What is stored, read past the access rules; a missing row is 0.
async function storedCount(course: string, professor: string | null, criterion: string, value: number): Promise<number> {
  const { rows: found } = await db.query<{ count: number }>(
    "select count from public.manual_votes where course_id = $1 and professor_id is not distinct from $2 and criterion = $3 and value = $4",
    [course, professor, criterion, value],
  );
  return found[0]?.count ?? 0;
}

function rate(userId: string | null, course: string, professor: string, values: number[]) {
  return rows(userId, "select public.submit_rating($1, $2, $3, $4, $5, $6, $7, $8)", [course, professor, ...values]);
}

async function subjectStats(userId: string | null, course: string): Promise<Row> {
  return (await rows(userId, "select * from public.course_subject_stats($1)", [course]))[0];
}

async function professorStats(userId: string | null, course: string, professor: string): Promise<Row | undefined> {
  return (
    await rows(userId, "select * from public.course_professor_stats($1) where professor_id = $2", [course, professor])
  )[0];
}

const num = (value: unknown) => Number(value);

describe("manual votes as the admin sees them: the 30 then 20 example", () => {
  it("changes the average and the vote count exactly with the count, and logs every change", async () => {
    // Two student ratings with difficulty 2 and 4 (sum 6, 2 votes, average 3).
    await rate(student, cse, ada, [2, 5, 5, 5, 5, 5]);
    await rate(other, cse, ada, [4, 5, 5, 5, 5, 5]);
    let stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(2);
    expect(num(stats.difficulty)).toBeCloseTo(3, 2);

    // 30 votes of 5: (6 + 150) / 32 = 4.875
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);
    stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(32);
    expect(num(stats.difficulty)).toBeCloseTo(4.875, 2);

    // Down to 20 votes of 5: (6 + 100) / 22 = 4.8181...
    await setManualVotes(admin, cse, null, "difficulty", 5, 20);
    stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(22);
    expect(num(stats.difficulty)).toBeCloseTo(106 / 22, 2);

    // Down to 0: only the two student ratings are left, (2 + 4) / 2 = 3.
    await setManualVotes(admin, cse, null, "difficulty", 5, 0);
    stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(2);
    expect(num(stats.difficulty)).toBeCloseTo(3, 2);

    expect(
      await rows(admin, "select criterion, value, old_count, new_count from public.manual_vote_changes order by id"),
    ).toEqual([
      { criterion: "difficulty", value: 5, old_count: 0, new_count: 30 },
      { criterion: "difficulty", value: 5, old_count: 30, new_count: 20 },
      { criterion: "difficulty", value: 5, old_count: 20, new_count: 0 },
    ]);
  });
});

describe("several manual values for one criterion", () => {
  it("are stored side by side, change independently and are averaged together", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);
    await setManualVotes(admin, cse, null, "difficulty", 8, 10);
    let stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(40);
    // (30 x 5 + 10 x 8) / 40 = 5.75
    expect(num(stats.difficulty)).toBeCloseTo(5.75, 2);

    // Changing the 8s leaves the 5s alone: (30 x 5 + 20 x 8) / 50 = 6.2
    await setManualVotes(admin, cse, null, "difficulty", 8, 20);
    expect(await rows(admin, "select value, count from public.manual_votes order by value")).toEqual([
      { value: 5, count: 30 },
      { value: 8, count: 20 },
    ]);
    stats = await subjectStats(admin, cse);
    expect(stats.difficulty_votes).toBe(50);
    expect(num(stats.difficulty)).toBeCloseTo(6.2, 2);
  });
});

describe("manual votes make a professor visible to students", () => {
  beforeEach(async () => {
    for (const s of [student, other]) await rate(s, cse, ada, [5, 5, 5, 8, 8, 8]);
  });

  const nothingShown = (row: Row | undefined) => {
    expect(row).toBeDefined();
    expect(row?.engagement).toBeNull();
    expect(row?.understanding).toBeNull();
    expect(row?.approachability).toBeNull();
    expect(row?.enough_votes).toBe(false);
    expect(row?.averages_shown).toBe(false);
  };

  it("only once every criterion reaches the minimum, counting students and manual votes together", async () => {
    nothingShown(await professorStats(student, cse, ada));
    expect((await professorStats(student, cse, ada))?.votes).toBe(2);

    // One manual vote in two of the three criteria: the block counts its smallest, still 2.
    await setManualVotes(admin, cse, ada, "engagement", 5, 1);
    await setManualVotes(admin, cse, ada, "understanding", 5, 1);
    nothingShown(await professorStats(student, cse, ada));
    expect((await professorStats(student, cse, ada))?.votes).toBe(2);

    // The third criterion reaches 3 as well: the student sees early averages, rounded to 0.5.
    await setManualVotes(admin, cse, ada, "approachability", 5, 1);
    const early = await professorStats(student, cse, ada);
    expect(early).toMatchObject({ enough_votes: false, averages_shown: true, votes: 3 });
    // (2 x 8 + 1 x 5) / 3 = 7, for every criterion.
    expect(num(early?.engagement)).toBe(7);

    // Three more manual votes of 5 on every criterion: 5 votes, the exact average.
    for (const criterion of ["engagement", "understanding", "approachability"]) {
      await setManualVotes(admin, cse, ada, criterion, 5, 3);
    }
    const seen = await professorStats(student, cse, ada);
    expect(seen?.enough_votes).toBe(true);
    expect(seen?.votes).toBe(5);
    // (2 x 8 + 3 x 5) / 5 = 6.2 for every criterion
    expect(num(seen?.engagement)).toBeCloseTo(6.2, 2);
    expect(num(seen?.understanding)).toBeCloseTo(6.2, 2);
    expect(num(seen?.approachability)).toBeCloseTo(6.2, 2);
  });
});

describe("hiding a professor as a student sees it", () => {
  it("removes them from the course and the list, and showing them again gives back the same numbers", async () => {
    for (let i = 0; i < 5; i++) {
      const s = await createUser(db, { programme: "CSE", year: 2 });
      await rate(s, cse, ada, [5, 5, 5, 7, 6, 9]);
    }
    const before = await professorStats(student, cse, ada);
    expect(before?.enough_votes).toBe(true);
    expect(before?.votes).toBe(5);
    expect(num(before?.engagement)).toBeCloseTo(7, 2);

    await setHidden(admin, ada, true);
    expect(await professorStats(student, cse, ada)).toBeUndefined();
    expect(await rows(student, "select id from public.professors where id = $1", [ada])).toEqual([]);
    // The admin still sees them.
    expect(await rows(admin, "select id from public.professors where id = $1", [ada])).toHaveLength(1);

    await setHidden(admin, ada, false);
    expect(await professorStats(student, cse, ada)).toEqual(before);
    expect(await rows(student, "select id from public.professors where id = $1", [ada])).toHaveLength(1);
  });
});

describe("non-admins cannot change votes or hide professors", () => {
  it("refuses a student and a signed-out visitor", async () => {
    await expect(setManualVotes(student, cse, null, "difficulty", 5, 10)).rejects.toThrow(/Only admins/);
    await expect(setManualVotes(null, cse, null, "difficulty", 5, 10)).rejects.toThrow(/permission denied/);
    expect(await one("select count(*)::int from public.manual_votes")).toBe(0);
    expect(await one("select count(*)::int from public.manual_vote_changes")).toBe(0);

    // A student's update changes no row; a signed-out visitor is refused.
    const result = await as(db, student, (tx) =>
      tx.query("update public.professors set hidden = true where id = $1", [ada]),
    );
    expect(result.affectedRows).toBe(0);
    await expect(setHidden(null, ada, true)).rejects.toThrow(/permission denied/);
    expect(await one("select hidden from public.professors where id = $1", [ada])).toBe(false);
    expect(await log()).toEqual([]);
  });
});

describe("two admins saving the same manual votes", () => {
  let second: string;
  const changes = () =>
    db
      .query<Row>("select changed_by, value, old_count, new_count from public.manual_vote_changes order by id")
      .then((r) => r.rows);
  const codeOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (e: { code?: string }) => e.code,
    );

  beforeEach(async () => {
    second = await createUser(db, { programme: "CSE", admin: true });
  });

  it("writes when the expected count matches what is stored, from 0 and from a count", async () => {
    await saveVotes(admin, cse, null, "difficulty", 7, 0, 12);
    await saveVotes(second, cse, null, "difficulty", 7, 12, 8);
    await saveVotes(admin, cse, ada, "engagement", 4, 0, 3);
    expect(await storedCount(cse, null, "difficulty", 7)).toBe(8);
    expect(await storedCount(cse, ada, "engagement", 4)).toBe(3);
    expect(await changes()).toEqual([
      { changed_by: admin, value: 7, old_count: 0, new_count: 12 },
      { changed_by: second, value: 7, old_count: 12, new_count: 8 },
      { changed_by: admin, value: 4, old_count: 0, new_count: 3 },
    ]);
  });

  it("refuses a stale count with PT409, and writes and logs nothing", async () => {
    // A saves 12 votes of 7. B's editor still shows 0 and saves 8: refused, 12 stays.
    await saveVotes(admin, cse, null, "difficulty", 7, 0, 12);
    expect(await codeOf(saveVotes(second, cse, null, "difficulty", 7, 0, 8))).toBe("PT409");
    // A stale count above 0 is refused too, also when the row is missing (stored 0).
    expect(await codeOf(saveVotes(second, cse, null, "difficulty", 7, 5, 8))).toBe("PT409");
    expect(await codeOf(saveVotes(second, cse, null, "difficulty", 3, 5, 8))).toBe("PT409");
    expect(await codeOf(saveVotes(second, cse, ada, "engagement", 4, 2, 1))).toBe("PT409");
    expect(await storedCount(cse, null, "difficulty", 7)).toBe(12);
    expect(await one("select count(*)::int from public.manual_votes")).toBe(1);
    expect(await changes()).toEqual([{ changed_by: admin, value: 7, old_count: 0, new_count: 12 }]);

    // With the count it now shows, B's save goes through.
    await saveVotes(second, cse, null, "difficulty", 7, 12, 8);
    expect(await storedCount(cse, null, "difficulty", 7)).toBe(8);
  });

  it("treats a row at 0 like a missing one", async () => {
    await saveVotes(admin, cse, null, "difficulty", 7, 0, 5);
    await saveVotes(admin, cse, null, "difficulty", 7, 5, 0);
    await saveVotes(second, cse, null, "difficulty", 7, 0, 2);
    expect(await storedCount(cse, null, "difficulty", 7)).toBe(2);
  });

  it("requires the expected count", async () => {
    await expect(
      rows(admin, "select public.set_manual_votes($1, 'difficulty', 7::smallint, null, 3::smallint)", [cse]),
    ).rejects.toThrow(/count the editor showed/);
  });

  it("still refuses non-admins first, whatever count they send", async () => {
    await saveVotes(admin, cse, null, "difficulty", 7, 0, 12);
    for (const expected of [0, 12, 5]) {
      expect(await codeOf(saveVotes(student, cse, null, "difficulty", 7, expected, 1))).toBe("42501");
      await expect(saveVotes(null, cse, null, "difficulty", 7, expected, 1)).rejects.toThrow(/permission denied/);
    }
    expect(await storedCount(cse, null, "difficulty", 7)).toBe(12);
    expect(await changes()).toHaveLength(1);
  });

  it("has no version left without the expected count", async () => {
    expect(
      await one("select count(*)::int from pg_proc where proname = 'set_manual_votes' and pronamespace = 'public'::regnamespace"),
    ).toBe(1);
    await expect(
      rows(admin, "select public.set_manual_votes($1, 'difficulty', 7::smallint, 3::smallint)", [cse]),
    ).rejects.toThrow(/does not exist/);
    expect(await one("select has_function_privilege('anon', 'public.set_manual_votes(uuid, public.criterion, smallint, smallint, smallint, uuid)', 'execute')")).toBe(false);
    expect(await one("select has_function_privilege('authenticated', 'public.set_manual_votes(uuid, public.criterion, smallint, smallint, smallint, uuid)', 'execute')")).toBe(true);
  });
});
