// Tests of the database itself: the migrations are loaded into a real Postgres (PGlite)
// and every access rule is tried as a signed-out visitor, a student and an admin.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  combinedScore,
  courseScore,
  defaultProfessor,
  load,
  teach,
  VERDICT_LABELS,
  type ProfessorAverages,
  type ProfessorStats,
  type SubjectAverages,
  type SubjectStats,
} from "../lib/score";
import { ranksFromRows, type CourseRankRow } from "../lib/course-insights";
import type { ProfessorStatsRow, SubjectStatsRow } from "../lib/score";
import { ACCEPTED_ACCOUNT_EMAILS, REFUSED_ACCOUNT_EMAILS } from "../lib/auth/account-email-cases";
import { as, createTestDatabase, createUser } from "./testing/database";
import { referenceRanks } from "./testing/reference-ranks";

// Every test builds its own database, which takes a moment on a slow machine.
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

const SUBJECT = ["difficulty", "exam_level", "interest"] as const;
const PROFESSOR = ["engagement", "understanding", "approachability"] as const;

let db: PGlite;
let cse: string; // a Computer Science course
let ae: string; // an Aerospace course
let ada: string; // teaches the CSE course
let bob: string; // also teaches the CSE course
let eve: string; // teaches the AE course
let student: string; // CSE student
let other: string; // another CSE student
let aeStudent: string;
let admin: string;

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

function rate(userId: string | null, course: string, professor: string, values: (number | null)[]) {
  return rows(userId, "select public.submit_rating($1, $2, $3, $4, $5, $6, $7, $8)", [
    course,
    professor,
    ...values,
  ]);
}

// Saves a count the way an up-to-date editor does: with the count that is stored now as the
// expected one. The refusal of a stale count is tested in admin.test.ts.
async function setManualVotes(
  userId: string | null,
  course: string,
  professor: string | null,
  criterion: string,
  value: number,
  count: number,
) {
  const { rows: found } = await db.query<{ count: number }>(
    "select count from public.manual_votes where course_id = $1 and professor_id is not distinct from $2 and criterion = $3 and value = $4",
    [course, professor, criterion, value],
  );
  return rows(
    userId,
    "select public.set_manual_votes(p_course_id => $1, p_professor_id => $2, p_criterion => $3, p_value => $4, p_expected_count => $5, p_count => $6)",
    [course, professor, criterion, value, found[0]?.count ?? 0, count],
  );
}

async function subjectStats(userId: string | null, course: string): Promise<Row> {
  const found = await rows(userId, "select * from public.course_subject_stats($1)", [course]);
  return found[0];
}

async function professorStats(userId: string | null, course: string, professor: string): Promise<Row | undefined> {
  const found = await rows(
    userId,
    "select * from public.course_professor_stats($1) where professor_id = $2",
    [course, professor],
  );
  return found[0];
}

// Fresh database for every test: they change votes and flags, and must not see each other.
beforeEach(async () => {
  db = await createTestDatabase();
  cse = await one("insert into public.courses (code, name, programme_id, year) values ('CSE1', 'Algorithms', 'CSE', 1) returning id");
  ae = await one("insert into public.courses (code, name, programme_id, year) values ('AE1', 'Aerodynamics', 'AE', 1) returning id");
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  bob = await one("insert into public.professors (name) values ('Bob') returning id");
  eve = await one("insert into public.professors (name) values ('Eve') returning id");
  await db.query(
    "insert into public.course_professors (course_id, professor_id) values ($1, $2), ($1, $3), ($4, $5)",
    [cse, ada, bob, ae, eve],
  );
  student = await createUser(db, { programme: "CSE", year: 2 });
  other = await createUser(db, { programme: "CSE", year: 2 });
  aeStudent = await createUser(db, { programme: "AE", year: 2 });
  admin = await createUser(db, { programme: "AE", admin: true });
});

afterEach(async () => {
  await db.close();
});

describe("a signed-out visitor", () => {
  it("reads the programmes and the courses, and nothing else", async () => {
    expect(await rows(null, "select id from public.programmes order by id")).toEqual([{ id: "AE" }, { id: "CSE" }]);
    // The calendar on the home page is public: code, name, programme, year and quarters.
    expect(
      await rows(null, "select code, name, programme_id, year, quarters from public.courses order by code"),
    ).toMatchObject([
      { code: "AE1", programme_id: "AE", quarters: [] },
      { code: "CSE1", programme_id: "CSE", quarters: [] },
    ]);
    // Those five columns and no others: not the internal id, not when the row was made.
    for (const columns of ["id", "created_at", "*"]) {
      await expect(rows(null, `select ${columns} from public.courses`), columns).rejects.toThrow(/permission denied/);
    }
    await expect(rows(null, "update public.courses set name = 'x'")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "delete from public.courses")).rejects.toThrow(/permission denied/);
    await expect(
      rows(null, "insert into public.courses (code, name, programme_id, year) values ('X1', 'x', 'AE', 1)"),
    ).rejects.toThrow(/permission denied/);

    for (const table of [
      "profiles",
      "professors",
      "course_professors",
      "course_parts",
      "course_part_professors",
      "subject_ratings",
      "professor_ratings",
      "manual_votes",
      "manual_vote_changes",
    ]) {
      await expect(rows(null, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
  });

  it("reads no averages and cannot rate", async () => {
    await expect(rows(null, "select * from public.course_subject_stats()")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select * from public.course_professor_stats()")).rejects.toThrow(/permission denied/);
    await expect(rate(null, cse, ada, [5, 5, 5, 5, 5, 5])).rejects.toThrow(/permission denied/);
    await expect(setManualVotes(null, cse, null, "difficulty", 5, 10)).rejects.toThrow(/permission denied/);
  });
});

describe("profiles", () => {
  it("a user reads only their own profile, an admin reads all", async () => {
    expect(await rows(student, "select id from public.profiles")).toEqual([{ id: student }]);
    expect(await rows(admin, "select id from public.profiles")).toHaveLength(4);
  });

  it("a user creates their own profile, but not someone else's and not as admin", async () => {
    const fresh = await one<string>("insert into auth.users default values returning id");
    const stranger = await one<string>("insert into auth.users default values returning id");

    await expect(
      rows(fresh, "insert into public.profiles (id, programme_id, year) values ($1, 'AE', 1)", [stranger]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      rows(fresh, "insert into public.profiles (id, programme_id, year, is_admin) values ($1, 'AE', 1, true)", [fresh]),
    ).rejects.toThrow(/permission denied/);

    await rows(fresh, "insert into public.profiles (id, programme_id, year) values ($1, 'AE', 2)", [fresh]);
    expect(await rows(fresh, "select programme_id, year, is_admin from public.profiles")).toEqual([
      { programme_id: "AE", year: 2, is_admin: false },
    ]);
  });

  it("a user changes neither their year, nor the admin flag, nor the programme", async () => {
    await expect(rows(student, "update public.profiles set year = 3 where id = $1", [student])).rejects.toThrow(
      /permission denied/,
    );
    expect(await one("select year from public.profiles where id = $1", [student])).toBe(2);

    await expect(rows(student, "update public.profiles set is_admin = true where id = $1", [student])).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      rows(student, "update public.profiles set programme_id = 'AE' where id = $1", [student]),
    ).rejects.toThrow(/permission denied/);

    // Someone else's row: no update right on the column at all.
    await expect(rows(student, "update public.profiles set year = 5 where id = $1", [other])).rejects.toThrow(
      /permission denied/,
    );
    expect(await one("select year from public.profiles where id = $1", [other])).toBe(2);
  });
});

describe("cancelling an unfinished registration", () => {
  const cancel = (userId: string | null) =>
    rows(userId, "select public.cancel_unfinished_registration() as removed");
  const accounts = () => one<number>("select count(*)::int from auth.users");

  it("removes the caller's own account while it has no profile, and no other account", async () => {
    const fresh = await one<string>("insert into auth.users default values returning id");
    const stranger = await one<string>("insert into auth.users default values returning id");
    const before = await accounts();

    expect(await cancel(fresh)).toEqual([{ removed: true }]);
    expect(await accounts()).toBe(before - 1);
    expect(await one("select count(*)::int from auth.users where id = $1", [fresh])).toBe(0);
    expect(await one("select count(*)::int from auth.users where id = $1", [stranger])).toBe(1);

    // A second call finds nothing left to remove.
    expect(await cancel(fresh)).toEqual([{ removed: false }]);
  });

  it("never removes an account that has a profile", async () => {
    const before = await accounts();
    expect(await cancel(student)).toEqual([{ removed: false }]);
    expect(await cancel(admin)).toEqual([{ removed: false }]);
    expect(await accounts()).toBe(before);
    expect(await rows(student, "select id from public.profiles")).toEqual([{ id: student }]);
  });

  it("is closed to a signed-out visitor", async () => {
    await expect(cancel(null)).rejects.toThrow(/permission denied/);
  });
});

describe("confirming an email address", () => {
  // Supabase Auth writes to auth.users as the owner of that table, not through the API roles.
  const unconfirmed = () =>
    one<string>("insert into auth.users (encrypted_password) values ('set-by-a-stranger') returning id");
  const password = (id: string) =>
    one<string | null>("select encrypted_password from auth.users where id = $1", [id]);

  it("forgets the password the account had before", async () => {
    const id = await unconfirmed();
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    expect(await password(id)).toBeNull();
  });

  it("keeps a password that is set in the same write", async () => {
    const id = await unconfirmed();
    await db.query(
      "update auth.users set email_confirmed_at = now(), encrypted_password = 'chosen-by-a-lead' where id = $1",
      [id],
    );
    expect(await password(id)).toBe("chosen-by-a-lead");
  });

  // Supabase Auth creates an account for a lead (the admin API with "email_confirm") in
  // one transaction: the account with its password first, other writes, the confirmation last.
  it("keeps the password of an account that is created and confirmed in one transaction", async () => {
    const id = await db.transaction(async (tx) => {
      const made = await tx.query<{ id: string }>(
        "insert into auth.users (encrypted_password) values ('chosen-by-a-lead') returning id",
      );
      const id = made.rows[0].id;
      await tx.query("update auth.users set email = 'lead-made@student.tudelft.nl' where id = $1", [id]);
      await tx.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
      return id;
    });
    expect(await password(id)).toBe("chosen-by-a-lead");
  });

  it("still forgets the password when the confirmation comes in a later transaction", async () => {
    // A stranger signs up for someone else's address: one transaction.
    const id = await db.transaction(async (tx) => {
      const made = await tx.query<{ id: string }>(
        "insert into auth.users (encrypted_password) values ('set-by-a-stranger') returning id",
      );
      return made.rows[0].id;
    });
    // The owner confirms the address: another transaction, on the same connection.
    await db.transaction(async (tx) => {
      await tx.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    });
    expect(await password(id)).toBeNull();
  });

  it("forgets a stranger's password also when the same transaction creates another account", async () => {
    const strangers = await unconfirmed();
    const other = await db.transaction(async (tx) => {
      const made = await tx.query<{ id: string }>(
        "insert into auth.users (encrypted_password) values ('chosen-by-a-lead') returning id",
      );
      await tx.query("update auth.users set email_confirmed_at = now() where id = $1", [strangers]);
      await tx.query("update auth.users set email_confirmed_at = now() where id = $1", [made.rows[0].id]);
      return made.rows[0].id;
    });
    expect(await password(strangers)).toBeNull();
    expect(await password(other)).toBe("chosen-by-a-lead");
  });

  it("keeps nothing from a transaction that was rolled back", async () => {
    const id = await unconfirmed();
    // A transaction notes a new account and fails. Its note must not outlive it.
    await expect(
      db.transaction(async (tx) => {
        await tx.query("insert into auth.users (encrypted_password) values ('x')");
        await tx.query("select set_config('delftrate.new_account', $1, true)", [id]);
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    expect(await password(id)).toBeNull();
  });

  it("leaves the password alone before and after the confirmation", async () => {
    const id = await unconfirmed();
    // Not confirmed yet: other changes to the account do not touch the password.
    await db.query("update auth.users set email = 'someone@student.tudelft.nl' where id = $1", [id]);
    expect(await password(id)).toBe("set-by-a-stranger");

    // Confirmed, then the owner saves a password: it stays through every later change.
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    await db.query("update auth.users set encrypted_password = 'chosen-by-the-owner' where id = $1", [id]);
    await db.query(
      "update auth.users set email_confirmed_at = now() + interval '1 day', email = 'other@student.tudelft.nl' where id = $1",
      [id],
    );
    expect(await password(id)).toBe("chosen-by-the-owner");
  });
});

describe("the quarters of a course", () => {
  const setQuarters = (value: string) =>
    db.query("update public.courses set quarters = $1::smallint[] where id = $2", [value, cse]);

  it("accepts one to four different quarters, and none at all", async () => {
    for (const value of ["{}", "{1}", "{2,3}", "{1,2,3,4}"]) await setQuarters(value);
    expect(await one("select quarters from public.courses where id = $1", [cse])).toEqual([1, 2, 3, 4]);
  });

  it("refuses a quarter that does not exist, a repeated one, an empty one and a nested list", async () => {
    for (const value of ["{0}", "{5}", "{1,1}", "{1,NULL}", "{{1,2},{3,4}}"]) {
      await expect(setQuarters(value), value).rejects.toThrow(/courses_quarters_valid/);
    }
  });
});

describe("courses and professors", () => {
  it("a signed-in user reads them and cannot change them", async () => {
    expect(await rows(student, "select code from public.courses order by code")).toEqual([{ code: "AE1" }, { code: "CSE1" }]);
    expect(await rows(student, "select name from public.professors order by name")).toHaveLength(3);
    expect(await rows(student, "select * from public.course_professors")).toHaveLength(3);

    await expect(
      rows(student, "insert into public.courses (code, name, programme_id, year) values ('X', 'X', 'AE', 1)"),
    ).rejects.toThrow(/row-level security/);
    await expect(rows(student, "insert into public.professors (name) values ('X')")).rejects.toThrow(/row-level security/);

    await rows(student, "update public.professors set hidden = true");
    await rows(student, "update public.courses set name = 'Hacked'");
    await rows(student, "delete from public.course_professors");
    await rows(student, "delete from public.courses");
    expect(await one("select count(*)::int from public.professors where hidden")).toBe(0);
    expect(await one("select count(*)::int from public.courses where name = 'Hacked'")).toBe(0);
    expect(await one("select count(*)::int from public.course_professors")).toBe(3);
  });

  it("an admin adds, changes and removes them", async () => {
    await rows(admin, "insert into public.courses (code, name, programme_id, year) values ('AE2', 'Flight', 'AE', 2)");
    await rows(admin, "insert into public.professors (name) values ('Dan')");
    await rows(admin, "update public.professors set hidden = true where id = $1", [bob]);
    await rows(admin, "delete from public.course_professors where professor_id = $1", [eve]);
    expect(await one("select count(*)::int from public.courses")).toBe(3);
    expect(await one("select count(*)::int from public.professors")).toBe(4);
    expect(await one("select hidden from public.professors where id = $1", [bob])).toBe(true);
    expect(await one("select count(*)::int from public.course_professors")).toBe(2);
  });
});

describe("rating a course", () => {
  it("saves all six values and shows them to their owner only", async () => {
    await rate(student, cse, ada, [7, 7.5, 8, 9, 9.5, 10]);

    expect(await rows(student, "select difficulty, exam_level, interest from public.subject_ratings")).toEqual([
      { difficulty: "7.0", exam_level: "7.5", interest: "8.0" },
    ]);
    expect(
      await rows(student, "select engagement, understanding, approachability from public.professor_ratings"),
    ).toEqual([{ engagement: "9.0", understanding: "9.5", approachability: "10.0" }]);

    // Nobody else reads the individual rating, not even an admin.
    for (const reader of [other, admin]) {
      expect(await rows(reader, "select * from public.subject_ratings")).toEqual([]);
      expect(await rows(reader, "select * from public.professor_ratings")).toEqual([]);
    }
  });

  it("is refused for a course outside the user's programme", async () => {
    await expect(rate(student, ae, eve, [5, 5, 5, 5, 5, 5])).rejects.toThrow(/own programme/);
    await expect(rate(aeStudent, cse, ada, [5, 5, 5, 5, 5, 5])).rejects.toThrow(/own programme/);
    await rate(aeStudent, ae, eve, [5, 5, 5, 5, 5, 5]);
    expect(await one("select count(*)::int from public.subject_ratings")).toBe(1);
  });

  it("is refused with fewer than six values, and then nothing at all is saved", async () => {
    for (let missing = 0; missing < 6; missing++) {
      const values: (number | null)[] = [5, 5, 5, 5, 5, 5];
      values[missing] = null;
      await expect(rate(student, cse, ada, values), `value ${missing}`).rejects.toThrow(/all six values/);
    }
    // Sent with only the three subject values: there is no such function to call.
    await expect(
      rows(student, "select public.submit_rating($1, $2, 5, 5, 5)", [cse, ada]),
    ).rejects.toThrow(/does not exist/);

    expect(await one("select count(*)::int from public.subject_ratings")).toBe(0);
    expect(await one("select count(*)::int from public.professor_ratings")).toBe(0);
  });

  it("is refused for a value outside 0 to 10 or off the 0.5 steps", async () => {
    for (const bad of [-0.5, 10.5, 7.2, 7.24, 7.25]) {
      await expect(rate(student, cse, ada, [bad, 5, 5, 5, 5, 5]), `${bad}`).rejects.toThrow(/steps of 0.5/);
      await expect(rate(student, cse, ada, [5, 5, 5, 5, 5, bad]), `${bad}`).rejects.toThrow(/steps of 0.5/);
    }
    expect(await one("select count(*)::int from public.subject_ratings")).toBe(0);
  });

  it("is refused for a professor who does not teach the course", async () => {
    await expect(rate(student, cse, eve, [5, 5, 5, 5, 5, 5])).rejects.toThrow(/does not teach/);
    expect(await one("select count(*)::int from public.subject_ratings")).toBe(0);
  });

  it("cannot be written around the function, for oneself or for someone else", async () => {
    for (const user of [student, other]) {
      await expect(
        rows(
          student,
          "insert into public.subject_ratings (user_id, course_id, difficulty, exam_level, interest) values ($1, $2, 5, 5, 5)",
          [user, cse],
        ),
      ).rejects.toThrow(/permission denied/);
    }

    await rate(other, cse, ada, [5, 5, 5, 5, 5, 5]);
    await expect(rows(student, "update public.subject_ratings set difficulty = 0")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "delete from public.subject_ratings")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "update public.professor_ratings set engagement = 0")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "delete from public.professor_ratings")).rejects.toThrow(/permission denied/);
    await expect(rows(admin, "delete from public.subject_ratings")).rejects.toThrow(/permission denied/);
  });

  it("replaces the earlier rating instead of adding a second vote", async () => {
    await rate(student, cse, ada, [2, 2, 2, 2, 2, 2]);
    await rate(student, cse, ada, [8, 8, 8, 8, 8, 8]);

    expect(await one("select count(*)::int from public.subject_ratings")).toBe(1);
    expect(await one("select count(*)::int from public.professor_ratings")).toBe(1);
    expect((await subjectStats(admin, cse)).votes).toBe(1);
    expect(Number((await subjectStats(admin, cse)).difficulty)).toBe(8);
  });

  it("keeps one subject rating when the user rates a second professor of the course", async () => {
    await rate(student, cse, ada, [2, 2, 2, 9, 9, 9]);
    await rate(student, cse, bob, [6, 6, 6, 4, 4, 4]);

    expect(await one("select count(*)::int from public.subject_ratings")).toBe(1);
    expect(await one("select count(*)::int from public.professor_ratings")).toBe(2);
    expect(Number((await subjectStats(admin, cse)).difficulty)).toBe(6);
    expect(Number((await professorStats(admin, cse, ada))?.engagement)).toBe(9);
    expect(Number((await professorStats(admin, cse, bob))?.engagement)).toBe(4);
  });
});

describe("manual votes", () => {
  it("cannot be read or changed by a non-admin", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);

    expect(await rows(student, "select * from public.manual_votes")).toEqual([]);
    expect(await rows(student, "select * from public.manual_vote_changes")).toEqual([]);
    await expect(setManualVotes(student, cse, null, "difficulty", 5, 0)).rejects.toThrow(/Only admins/);
    await expect(setManualVotes(student, cse, null, "interest", 5, 10)).rejects.toThrow(/Only admins/);
    await expect(
      rows(student, "insert into public.manual_votes (course_id, criterion, value, count) values ($1, 'interest', 5, 10)", [cse]),
    ).rejects.toThrow(/row-level security/);
    await rows(student, "update public.manual_votes set count = 0");
    await expect(rows(student, "delete from public.manual_votes")).rejects.toThrow(/permission denied/);
    await expect(
      rows(student, "insert into public.manual_vote_changes (course_id, criterion, value, old_count, new_count) values ($1, 'interest', 5, 0, 10)", [cse]),
    ).rejects.toThrow(/permission denied/);

    expect(await one("select count from public.manual_votes")).toBe(30);
  });

  it("are overwritten, not added up, and every change is logged", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);
    await setManualVotes(admin, cse, null, "difficulty", 5, 20);
    await setManualVotes(admin, cse, null, "difficulty", 5, 20); // no change, no log line
    await setManualVotes(admin, cse, null, "difficulty", 8, 10);

    expect(await rows(admin, "select value, count from public.manual_votes order by value")).toEqual([
      { value: 5, count: 20 },
      { value: 8, count: 10 },
    ]);
    expect(
      await rows(admin, "select changed_by, criterion, value, old_count, new_count from public.manual_vote_changes order by id"),
    ).toEqual([
      { changed_by: admin, criterion: "difficulty", value: 5, old_count: 0, new_count: 30 },
      { changed_by: admin, criterion: "difficulty", value: 5, old_count: 30, new_count: 20 },
      { changed_by: admin, criterion: "difficulty", value: 8, old_count: 0, new_count: 10 },
    ]);
    // (20 × 5 + 10 × 8) / 30
    expect(Number((await subjectStats(admin, cse)).difficulty)).toBe(6);
    expect((await subjectStats(admin, cse)).difficulty_votes).toBe(30);
  });

  it("stay within 0 to 50 votes and whole values 0 to 10", async () => {
    await expect(setManualVotes(admin, cse, null, "difficulty", 5, 51)).rejects.toThrow(/check constraint/);
    await expect(setManualVotes(admin, cse, null, "difficulty", 5, -1)).rejects.toThrow(/check constraint/);
    await expect(setManualVotes(admin, cse, null, "difficulty", 11, 5)).rejects.toThrow(/check constraint/);
    await setManualVotes(admin, cse, null, "difficulty", 0, 50);
    await setManualVotes(admin, cse, null, "difficulty", 10, 0);
  });

  it("name a professor for the professor criteria and none for the subject criteria", async () => {
    await expect(setManualVotes(admin, cse, null, "engagement", 5, 5)).rejects.toThrow(/professor_matches_criterion/);
    await expect(setManualVotes(admin, cse, ada, "difficulty", 5, 5)).rejects.toThrow(/professor_matches_criterion/);
    await expect(setManualVotes(admin, cse, eve, "engagement", 5, 5)).rejects.toThrow(/foreign key/);
    await setManualVotes(admin, cse, ada, "engagement", 5, 5);
  });

  it("leave their log behind when the course is removed, with the votes logged as gone", async () => {
    await setManualVotes(admin, cse, ada, "engagement", 5, 30);
    await rows(admin, "delete from public.courses where id = $1", [cse]);

    expect(await one("select count(*)::int from public.manual_votes")).toBe(0);
    expect(
      await rows(admin, "select course_id, professor_id, old_count, new_count from public.manual_vote_changes order by id"),
    ).toEqual([
      { course_id: cse, professor_id: ada, old_count: 0, new_count: 30 },
      { course_id: cse, professor_id: ada, old_count: 30, new_count: 0 },
    ]);
  });

  it("cannot have their log rewritten, and an admin cannot move a count to another course", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);
    await expect(rows(admin, "update public.manual_vote_changes set new_count = 0")).rejects.toThrow(/permission denied/);
    await expect(rows(admin, "delete from public.manual_vote_changes")).rejects.toThrow(/permission denied/);
    await expect(rows(admin, "update public.manual_votes set course_id = $1", [ae])).rejects.toThrow(/permission denied/);
  });
});

describe("averages", () => {
  it("count student ratings and manual votes together", async () => {
    await rate(student, cse, ada, [10, 10, 10, 10, 10, 10]);
    await rate(other, cse, ada, [9, 9, 9, 9, 9, 9]);
    await setManualVotes(admin, cse, null, "difficulty", 4, 8);
    await setManualVotes(admin, cse, ada, "engagement", 6, 3);

    const subject = await subjectStats(admin, cse);
    expect(Number(subject.difficulty)).toBeCloseTo((10 + 9 + 8 * 4) / 10);
    expect(Number(subject.exam_level)).toBe(9.5);
    expect(subject).toMatchObject({ difficulty_votes: 10, exam_level_votes: 2, interest_votes: 2, votes: 2, enough_votes: false });

    const professor = await professorStats(admin, cse, ada);
    expect(Number(professor?.engagement)).toBeCloseTo((10 + 9 + 3 * 6) / 5);
    expect(professor).toMatchObject({ engagement_votes: 5, understanding_votes: 2, votes: 2, enough_votes: false });
  });

  it("return a row with zero votes for a course nobody rated", async () => {
    expect(await subjectStats(student, ae)).toMatchObject({ difficulty: null, votes: 0, enough_votes: false });
    expect(await professorStats(student, ae, eve)).toMatchObject({ engagement: null, votes: 0, enough_votes: false });
  });
});

describe("the minimum of 5 votes", () => {
  it("is 5", async () => {
    expect(await one("select public.min_votes()")).toBe(5);
  });

  it("hides a subject block with 2 votes from a non-admin, rounds it at 4 and shows it exactly with 5", async () => {
    // 1 student vote and 1 manual vote on every subject criterion: 2 each.
    await rate(other, cse, ada, [10, 10, 10, 5, 5, 5]);
    for (const criterion of SUBJECT) await setManualVotes(admin, cse, null, criterion, 1, 1);

    expect(await subjectStats(student, cse)).toMatchObject({
      difficulty: null,
      exam_level: null,
      interest: null,
      difficulty_votes: 2,
      votes: 2,
      enough_votes: false,
      averages_shown: false,
    });
    // An admin sees the averages anyway, with the flags saying students do not.
    const forAdmin = await subjectStats(admin, cse);
    expect(Number(forAdmin.difficulty)).toBeCloseTo(5.5);
    expect(forAdmin).toMatchObject({ enough_votes: false, averages_shown: false });

    // Three manual votes: 4 votes, an early average of 3.25 shown as 3.5 to a student.
    for (const criterion of SUBJECT) await setManualVotes(admin, cse, null, criterion, 1, 3);
    const early = await subjectStats(student, cse);
    expect(early).toMatchObject({ votes: 4, enough_votes: false, averages_shown: true });
    expect(Number(early.difficulty)).toBe(3.5);
    expect(Number((await subjectStats(admin, cse)).difficulty)).toBeCloseTo(3.25);

    // The fifth vote is a student's own rating.
    await rate(student, cse, ada, [10, 10, 10, 5, 5, 5]);
    const shown = await subjectStats(student, cse);
    expect(shown).toMatchObject({ votes: 5, enough_votes: true, averages_shown: true });
    expect(Number(shown.difficulty)).toBeCloseTo(4.6);
    expect(Number(shown.exam_level)).toBeCloseTo(4.6);
    expect(Number(shown.interest)).toBeCloseTo(4.6);
  });

  it("hides a professor block with 2 votes from a non-admin, rounds it at 3 and shows it with 5", async () => {
    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, ada, criterion, 7, 2);

    expect(await professorStats(student, cse, ada)).toMatchObject({
      engagement: null,
      understanding: null,
      approachability: null,
      votes: 2,
      enough_votes: false,
      averages_shown: false,
    });
    expect(Number((await professorStats(admin, cse, ada))?.engagement)).toBe(7);

    // Three manual votes of 7: early, shown rounded.
    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, ada, criterion, 7, 3);
    const early = await professorStats(student, cse, ada);
    expect(early).toMatchObject({ votes: 3, enough_votes: false, averages_shown: true });
    expect(Number(early?.engagement)).toBe(7);

    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, ada, criterion, 7, 5);
    const shown = await professorStats(student, cse, ada);
    expect(shown).toMatchObject({ votes: 5, enough_votes: true, averages_shown: true });
    expect(Number(shown?.engagement)).toBe(7);
  });

  it("has an early minimum of 3, and shows a student averages rounded to 0.5 from there", async () => {
    expect(await one("select public.early_min_votes()")).toBe(3);
    const third = await createUser(db, { programme: "CSE", year: 2 });
    // Difficulty 6, 6, 7.5 gives 6.5; exam level 6, 6.5, 6.5 gives 6.333..., which also shows as 6.5.
    await rate(student, cse, ada, [6, 6, 6, 5, 5, 5]);
    await rate(other, cse, ada, [6, 6.5, 6, 5, 5, 5]);
    await rate(third, cse, ada, [7.5, 6.5, 6, 5, 5, 5]);

    const early = await subjectStats(student, cse);
    expect(early).toMatchObject({ votes: 3, enough_votes: false, averages_shown: true });
    expect(Number(early.difficulty)).toBe(6.5);
    expect(Number(early.exam_level)).toBe(6.5);
    expect(Number(early.interest)).toBe(6);
    // An admin gets the exact average.
    const forAdmin = await subjectStats(admin, cse);
    expect(Number(forAdmin.exam_level)).toBeCloseTo(19 / 3, 9);
    expect(forAdmin).toMatchObject({ enough_votes: false, averages_shown: true });
  });

  it("keeps the whole block empty while one criterion is short", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 50);
    await setManualVotes(admin, cse, null, "exam_level", 5, 50);
    await setManualVotes(admin, cse, null, "interest", 5, 2);

    expect(await subjectStats(student, cse)).toMatchObject({
      difficulty: null,
      exam_level: null,
      interest: null,
      difficulty_votes: 50,
      interest_votes: 2,
      votes: 2,
      enough_votes: false,
      averages_shown: false,
    });
  });

  it("is decided per block: one professor of a course can be shown while another is not", async () => {
    for (const criterion of PROFESSOR) {
      await setManualVotes(admin, cse, ada, criterion, 8, 5);
      await setManualVotes(admin, cse, bob, criterion, 8, 2);
    }
    expect((await professorStats(student, cse, ada))?.enough_votes).toBe(true);
    expect(await professorStats(student, cse, bob)).toMatchObject({ engagement: null, enough_votes: false });
    expect(await subjectStats(student, cse)).toMatchObject({ difficulty: null, votes: 0 });
  });
});

describe("a hidden professor", () => {
  beforeEach(async () => {
    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, bob, criterion, 9, 20);
    await rate(student, cse, bob, [5, 5, 5, 9, 9, 9]);
    await rows(admin, "update public.professors set hidden = true where id = $1", [bob]);
  });

  it("cannot be read by a non-admin: not the name, the course link or the ratings", async () => {
    expect(await rows(other, "select * from public.professors where id = $1", [bob])).toEqual([]);
    expect(await rows(other, "select * from public.course_professors where professor_id = $1", [bob])).toEqual([]);
    expect(await professorStats(other, cse, bob)).toBeUndefined();
    // Not even the user's own earlier rating of that professor.
    expect(await rows(student, "select * from public.professor_ratings")).toEqual([]);
    // The visible professor of the same course is unaffected.
    expect(await rows(other, "select name from public.professors where id = $1", [ada])).toEqual([{ name: "Ada" }]);
    expect(await professorStats(other, cse, ada)).toBeDefined();
  });

  it("cannot be rated, with the same answer as a professor who does not teach the course", async () => {
    await expect(rate(other, cse, bob, [5, 5, 5, 5, 5, 5])).rejects.toThrow(/does not teach/);
  });

  it("is still readable by an admin", async () => {
    expect(await rows(admin, "select name, hidden from public.professors where id = $1", [bob])).toEqual([
      { name: "Bob", hidden: true },
    ]);
    expect(await professorStats(admin, cse, bob)).toMatchObject({ hidden: true, votes: 21, enough_votes: true });
  });

  it("comes back with every vote when shown again", async () => {
    await rows(admin, "update public.professors set hidden = false where id = $1", [bob]);

    expect(await rows(other, "select name from public.professors where id = $1", [bob])).toEqual([{ name: "Bob" }]);
    const shown = await professorStats(other, cse, bob);
    expect(shown).toMatchObject({ hidden: false, votes: 21, enough_votes: true });
    expect(Number(shown?.engagement)).toBe(9);
    expect(await rows(student, "select professor_id from public.professor_ratings")).toEqual([{ professor_id: bob }]);
  });
});

describe("the site totals", () => {
  const totals = async (userId: string | null) => (await rows(userId, "select * from public.site_totals()"))[0];

  it("are three numbers that everyone reads, signed in or not", async () => {
    // Four accounts with a profile and two courses come from the setup above.
    const expected = { votes: 0, students: 4, courses: 2 };
    for (const reader of [null, student, admin]) {
      expect(await rows(reader, "select * from public.site_totals()")).toEqual([expected]);
    }
  });

  it("count a rating as one subject vote and one professor vote", async () => {
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    expect((await totals(null)).votes).toBe(2);

    // Rating again replaces the earlier rating: still two.
    await rate(student, cse, ada, [8, 8, 8, 8, 8, 8]);
    expect((await totals(null)).votes).toBe(2);

    // A second professor of the same course: one more professor vote, the same subject vote.
    await rate(student, cse, bob, [8, 8, 8, 6, 6, 6]);
    expect((await totals(null)).votes).toBe(3);

    await rate(aeStudent, ae, eve, [5, 5, 5, 5, 5, 5]);
    expect((await totals(null)).votes).toBe(5);
  });

  it("count manual votes as the course page does: the smallest of a block's three criteria", async () => {
    await setManualVotes(admin, cse, null, "difficulty", 5, 30);
    // Two criteria of the subject have no votes yet, so the block has none.
    expect((await totals(null)).votes).toBe(0);

    await setManualVotes(admin, cse, null, "exam_level", 5, 12);
    await setManualVotes(admin, cse, null, "interest", 5, 20);
    expect((await totals(null)).votes).toBe(12);
    expect((await subjectStats(student, cse)).votes).toBe(12);

    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, ada, criterion, 7, 10);
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    // 12 + 1 for the subject, 10 + 1 for Ada.
    expect((await totals(null)).votes).toBe(24);
  });

  it("leave out the votes of a hidden professor, and count them again when shown", async () => {
    for (const criterion of PROFESSOR) await setManualVotes(admin, cse, bob, criterion, 9, 20);
    await rate(student, cse, bob, [5, 5, 5, 9, 9, 9]);
    expect((await totals(null)).votes).toBe(22);

    await rows(admin, "update public.professors set hidden = true where id = $1", [bob]);
    // The subject vote stays. An admin gets the same number: it is what the site shows.
    expect((await totals(null)).votes).toBe(1);
    expect((await totals(admin)).votes).toBe(1);

    await rows(admin, "update public.professors set hidden = false where id = $1", [bob]);
    expect((await totals(null)).votes).toBe(22);
  });

  it("count a student once they have a profile, and every course", async () => {
    // An account that has not finished registering.
    await db.query("insert into auth.users default values");
    expect((await totals(null)).students).toBe(4);

    await createUser(db, { programme: "CSE", year: 2 });
    await db.query("insert into public.courses (code, name, programme_id, year) values ('CSE2', 'Logic', 'CSE', 1)");
    expect(await totals(null)).toEqual({ votes: 0, students: 5, courses: 3 });
  });

  it("open nothing else to a signed-out visitor", async () => {
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    for (const hidden of ["private.subject_stats", "private.professor_stats", "public.profiles", "public.subject_ratings"]) {
      await expect(rows(null, `select * from ${hidden}`), hidden).rejects.toThrow(/permission denied/);
    }
  });
});

// A full block on the calendar: none of the three numbers comes from an early block.
const NOT_EARLY = { score_early: false, load_early: false, teach_early: false };

describe("the calendar scores", () => {
  const scores = (userId: string | null) => rows(userId, "select * from public.calendar_scores() order by code");

  // Votes on each criterion of a block, at the given values: enough for the minimum unless a smaller count is given.
  async function subjectVotes(course: string, values: number[], count = 10) {
    for (const [i, criterion] of SUBJECT.entries()) await setManualVotes(admin, course, null, criterion, values[i], count);
  }
  async function professorVotes(course: string, professor: string, values: number[], count = 10) {
    for (const [i, criterion] of PROFESSOR.entries()) {
      await setManualVotes(admin, course, professor, criterion, values[i], count);
    }
  }

  // What the score module makes of the stats a student receives: the numbers of the
  // course's own page. calendar_scores() has to give exactly these.
  async function pageNumbers(course: string) {
    const number = (v: unknown) => (v === null ? null : Number(v));
    const s = await subjectStats(student, course);
    const subject: SubjectStats = {
      difficulty: number(s.difficulty),
      exam_level: number(s.exam_level),
      interest: number(s.interest),
      enough_votes: s.enough_votes as boolean,
    };
    const blocks = await rows(student, "select * from public.course_professor_stats($1)", [course]);
    const candidates: ProfessorStats[] = blocks.map((row) => ({
      professor_id: row.professor_id as string,
      hidden: row.hidden as boolean,
      engagement: number(row.engagement),
      understanding: number(row.understanding),
      approachability: number(row.approachability),
      votes: row.votes as number,
      enough_votes: row.enough_votes as boolean,
    }));
    const best = defaultProfessor(candidates);
    return {
      score: courseScore(subject, candidates)?.score ?? null,
      load: subject.enough_votes ? load(subject as SubjectAverages) : null,
      teach: best ? teach(best as ProfessorAverages) : null,
    };
  }

  it("are three numbers per course that everyone reads, signed in or not", async () => {
    await subjectVotes(cse, [7, 8, 6]);
    await professorVotes(cse, ada, [9, 9, 9]);

    const expected = [{ code: "CSE1", ...NOT_EARLY, score: 0.65 * 7.5 + 0.23 * (10 - 9) + 0.12 * (10 - 6), load: 7.5, teach: 9 }];
    // An admin gets no more than anyone else: these are the numbers the site shows.
    for (const reader of [null, student, aeStudent, admin]) {
      expect(await scores(reader)).toEqual(expected);
    }
  });

  it("leave out a course nobody rated", async () => {
    expect(await scores(null)).toEqual([]);
  });

  it("show nothing of a block that is below the minimum", async () => {
    await subjectVotes(cse, [7, 8, 6], 2);
    await professorVotes(cse, ada, [9, 9, 9], 2);
    expect(await scores(null)).toEqual([]);
    expect(await scores(admin)).toEqual([]);

    // The subject reaches the minimum: its load shows. The score needs the professor too.
    await subjectVotes(cse, [7, 8, 6]);
    expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, score: null, load: 7.5, teach: null }]);

    // One criterion of the professor stays below the minimum.
    await setManualVotes(admin, cse, ada, "engagement", 9, 10);
    await setManualVotes(admin, cse, ada, "understanding", 9, 10);
    expect((await scores(null))[0]).toMatchObject({ score: null, teach: null });

    await setManualVotes(admin, cse, ada, "approachability", 9, 10);
    expect((await scores(null))[0]).toMatchObject({ load: 7.5, teach: 9 });
    expect((await scores(null))[0].score).not.toBeNull();
  });

  it("show the teaching score alone while the subject is below the minimum", async () => {
    await professorVotes(ae, eve, [8, 7, 9]);
    expect(await scores(null)).toEqual([{ code: "AE1", ...NOT_EARLY, score: null, load: null, teach: 8 }]);
  });

  it("use the best rated professor, and never a hidden one", async () => {
    await subjectVotes(cse, [7, 8, 6]);
    await professorVotes(cse, ada, [9, 9, 9]);
    await professorVotes(cse, bob, [6, 6, 6], 40);
    expect((await scores(null))[0].teach).toBe(9);

    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    for (const reader of [null, student, admin]) {
      expect((await scores(reader))[0]).toEqual({ code: "CSE1", ...NOT_EARLY, ...(await pageNumbers(cse)) });
      expect((await scores(reader))[0].teach).toBe(6);
    }

    // With every professor hidden only the load is left.
    await rows(admin, "update public.professors set hidden = true where id = $1", [bob]);
    expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, score: null, load: 7.5, teach: null }]);
  });

  it("pick between equally rated professors as the course page does: more votes, then the lower id", async () => {
    await subjectVotes(cse, [7, 8, 6]);
    // The same teaching score from different votes: 8 three times, and 7, 8 and 9.
    await professorVotes(cse, ada, [8, 8, 8], 12);
    await professorVotes(cse, bob, [7, 8, 9], 30);
    expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, ...(await pageNumbers(cse)) }]);

    await professorVotes(cse, ada, [8, 8, 8], 30);
    expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, ...(await pageNumbers(cse)) }]);
  });

  it("are the numbers of the course's own page, to the last digit", async () => {
    // Votes chosen to be awkward for a computer, as [value, number of votes] per criterion.
    // The first gives a score of exactly 5.25 (load 7, teaching 8, interest 8), which one
    // way of calculating shows as 5.2 and another as 5.3. The others give averages that do
    // not end, such as 7.333...
    const cases: { subject: [number, number][][]; professor: [number, number][][] }[] = [
      {
        subject: [[[7, 5], [8, 5]], [[6, 5], [7, 5]], [[8, 10]]],
        professor: [[[8, 10]], [[8, 10]], [[8, 10]]],
      },
      {
        subject: [[[7, 10], [8, 5]], [[6, 11], [9, 3]], [[5, 7], [8, 6]]],
        professor: [[[9, 10], [7, 4]], [[8, 13]], [[6, 9], [10, 2], [7, 3]]],
      },
      {
        subject: [[[1, 3], [10, 8]], [[0, 10], [9, 1]], [[3, 6], [4, 7]]],
        professor: [[[8, 7], [9, 6]], [[2, 1], [9, 12]], [[7, 11], [8, 2]]],
      },
    ];
    for (const votes of cases) {
      await db.query("delete from public.manual_votes");
      for (const [i, criterion] of SUBJECT.entries()) {
        for (const [value, count] of votes.subject[i]) await setManualVotes(admin, cse, null, criterion, value, count);
      }
      for (const [i, criterion] of PROFESSOR.entries()) {
        for (const [value, count] of votes.professor[i]) await setManualVotes(admin, cse, ada, criterion, value, count);
      }
      const page = await pageNumbers(cse);
      expect(page.score).not.toBeNull();
      expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, ...page }]);
    }
    // The last case was not rounded on the way: its teaching score is a number without end.
    expect(String((await scores(null))[0].teach).length).toBeGreaterThan(12);
  });

  it("count student ratings together with manual votes", async () => {
    await subjectVotes(cse, [7, 8, 6], 4);
    await professorVotes(cse, ada, [9, 9, 9], 4);
    await rate(student, cse, ada, [2, 3, 10, 4, 5, 6]);
    expect(await scores(null)).toEqual([{ code: "CSE1", ...NOT_EARLY, ...(await pageNumbers(cse)) }]);
    // Difficulty (4 * 7 + 2) / 5 = 6 and exam level (4 * 8 + 3) / 5 = 7.
    expect((await scores(null))[0].load).toBe(6.5);
  });

  it("leave the criteria, the vote counts and the professors closed to a signed-out visitor", async () => {
    await subjectVotes(cse, [7, 8, 6]);
    await professorVotes(cse, ada, [9, 9, 9]);
    for (const hidden of [
      "public.course_subject_stats()",
      "public.course_professor_stats()",
      "private.subject_stats",
      "private.professor_stats",
      "public.manual_votes",
      "public.professors",
    ]) {
      await expect(rows(null, `select * from ${hidden}`), hidden).rejects.toThrow(/permission denied/);
    }
  });
});

// What the course page used to work out itself from the averages of every course, read as
// this user (referenceRanks). course_ranks() has to give exactly the same.
async function ranksTheOldWay(database: PGlite, userId: string, course: string) {
  const number = (v: unknown) => (v === null ? null : Number(v));
  const read = (sql: string) => as(database, userId, (tx) => tx.query<Row>(sql)).then((r) => r.rows);
  const subjects = (await read("select * from public.course_subject_stats()")).map(
    (row) =>
      ({
        ...row,
        difficulty: number(row.difficulty),
        exam_level: number(row.exam_level),
        interest: number(row.interest),
      }) as SubjectStatsRow,
  );
  const professors = (await read("select * from public.course_professor_stats()")).map(
    (row) =>
      ({
        ...row,
        engagement: number(row.engagement),
        understanding: number(row.understanding),
        approachability: number(row.approachability),
      }) as ProfessorStatsRow,
  );
  return referenceRanks(course, subjects, professors);
}

async function ranksFromTheDatabase(database: PGlite, userId: string | null, course: string) {
  const found = await as(database, userId, (tx) =>
    tx.query<CourseRankRow>("select * from public.course_ranks($1)", [course]),
  );
  return ranksFromRows(found.rows);
}

describe("the course ranks", () => {
  const ranks = (userId: string | null, course: string) =>
    rows(userId, "select * from public.course_ranks($1) order by professor_id", [course]) as unknown as Promise<
      CourseRankRow[]
    >;
  const of = async (userId: string | null, course: string) => ranksFromRows(await ranks(userId, course));

  // Votes on each criterion of a block, at the given values: enough for the minimum unless a smaller count is given.
  async function subjectVotes(course: string, values: number[], count = 10) {
    for (const [i, criterion] of SUBJECT.entries()) await setManualVotes(admin, course, null, criterion, values[i], count);
  }
  async function professorVotes(course: string, professor: string, values: number[], count = 10) {
    for (const [i, criterion] of PROFESSOR.entries()) {
      await setManualVotes(admin, course, professor, criterion, values[i], count);
    }
  }
  const newCourse = (code: string) =>
    one<string>("insert into public.courses (code, name, programme_id, year) values ($1, $1, 'CSE', 2) returning id", [code]);
  const newProfessor = (name: string) =>
    one<string>("insert into public.professors (name) values ($1) returning id", [name]);
  const link = (course: string, professor: string) =>
    db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [course, professor]);
  // A course with one professor: the subject at these values, the professor at one value.
  async function rated(code: string, subject: number[], teaching: number) {
    const course = await newCourse(code);
    const professor = await newProfessor(`Professor of ${code}`);
    await link(course, professor);
    await subjectVotes(course, subject);
    await professorVotes(course, professor, [teaching, teaching, teaching]);
    return { course, professor };
  }

  it("are closed to a signed-out visitor", async () => {
    await expect(ranks(null, cse)).rejects.toThrow(/permission denied/);
  });

  // With the subject at 5, 5, 5 and a professor at v the difficulty is 6.15 - 0.23 v: a
  // better professor makes the course easier.
  it("put the hardest course first, and courses that are equally hard on the same rank", async () => {
    const a = await rated("A", [5, 5, 5], 8);
    const b = await rated("B", [5, 5, 5], 9);
    const c = await rated("C", [5, 5, 5], 8);
    const d = await rated("D", [5, 5, 5], 6);

    expect((await of(student, a.course)).score).toEqual({ [a.professor]: { rank: 2, of: 4 } });
    expect((await of(student, c.course)).score).toEqual({ [c.professor]: { rank: 2, of: 4 } });
    expect((await of(student, b.course)).score).toEqual({ [b.professor]: { rank: 4, of: 4 } });
    expect((await of(student, d.course)).score).toEqual({ [d.professor]: { rank: 1, of: 4 } });
  });

  it("rank a course once with each of its own professors, and the others with their best one", async () => {
    await subjectVotes(cse, [5, 5, 5]);
    await professorVotes(cse, ada, [6, 6, 6]); // 4.77
    await professorVotes(cse, bob, [9, 9, 9]); // 4.08
    // The other course is 4.31 with Eve, its best professor, and would be 5.46 with Zed.
    const zed = await newProfessor("Zed");
    await link(ae, zed);
    await subjectVotes(ae, [5, 5, 5]);
    await professorVotes(ae, eve, [8, 8, 8]);
    await professorVotes(ae, zed, [3, 3, 3]);

    expect((await of(student, cse)).score).toEqual({
      [ada]: { rank: 1, of: 2 },
      [bob]: { rank: 2, of: 2 },
    });
    // Seen from the other course, this one counts with Bob, its best professor.
    expect((await of(student, ae)).score).toEqual({
      [eve]: { rank: 1, of: 2 },
      [zed]: { rank: 1, of: 2 },
    });
  });

  it("rank the teaching of a professor on a course among all professors of all courses", async () => {
    await professorVotes(cse, ada, [8, 8, 8]);
    await professorVotes(cse, bob, [8, 8, 8]);
    await professorVotes(ae, eve, [5, 5, 5]);
    // Ada teaches the other course too, better: that is a row of its own.
    await link(ae, ada);
    await professorVotes(ae, ada, [9, 9, 9]);
    // No subject votes anywhere: the teaching ranks do not need them.
    const found = await of(student, cse);
    expect(found.professor).toEqual({ [ada]: { rank: 2, of: 4 }, [bob]: { rank: 2, of: 4 } });
    expect(found.score).toEqual({});
    expect((await of(student, ae)).professor).toEqual({ [ada]: { rank: 1, of: 4 }, [eve]: { rank: 4, of: 4 } });
  });

  it("do not let float noise break a tie", async () => {
    // Ada's three averages are 7.9, 8 and 8.1; their mean is not exactly 8 in floating point.
    await setManualVotes(admin, cse, ada, "engagement", 7, 1);
    await setManualVotes(admin, cse, ada, "engagement", 8, 9);
    await setManualVotes(admin, cse, ada, "understanding", 8, 10);
    await setManualVotes(admin, cse, ada, "approachability", 8, 9);
    await setManualVotes(admin, cse, ada, "approachability", 9, 1);
    await professorVotes(cse, bob, [8, 8, 8]);

    expect((await of(student, cse)).professor).toEqual({ [ada]: { rank: 1, of: 2 }, [bob]: { rank: 1, of: 2 } });
  });

  it("never count a hidden professor", async () => {
    await subjectVotes(cse, [5, 5, 5]);
    await professorVotes(cse, ada, [7, 7, 7]);
    await professorVotes(cse, bob, [10, 10, 10]);
    await db.query("update public.professors set hidden = true where id = $1", [bob]);
    // On the other course the hidden professor would be the best one.
    const hid = await newProfessor("Hid");
    await link(ae, hid);
    await db.query("update public.professors set hidden = true where id = $1", [hid]);
    await subjectVotes(ae, [5, 5, 5]);
    await professorVotes(ae, eve, [9, 9, 9]);
    await professorVotes(ae, hid, [10, 10, 10]);

    for (const reader of [student, admin]) {
      const found = await ranks(reader, cse);
      // No row for Bob, and the other course counts with Eve.
      expect(found.map((row) => row.professor_id)).toEqual([ada]);
      expect(ranksFromRows(found)).toEqual({
        available: true,
        score: { [ada]: { rank: 1, of: 2 } },
        professor: { [ada]: { rank: 2, of: 2 } },
        lighterLoad: 0,
      });
    }
  });

  it("leave a rank empty below the minimum number of votes", async () => {
    await subjectVotes(cse, [5, 5, 5]);
    await professorVotes(cse, ada, [8, 8, 8]);
    await professorVotes(cse, bob, [9, 9, 9], 4); // below the minimum
    await subjectVotes(ae, [7, 7, 7], 4); // below the minimum
    await professorVotes(ae, eve, [6, 6, 6]);

    // Bob has a row but no ranks. The other course has no difficulty, so this one is alone.
    expect(await ranks(student, cse)).toEqual(
      [
        { professor_id: ada, score_rank: 1, score_of: 1, teach_rank: 1, teach_of: 2, lighter_load: null },
        { professor_id: bob, score_rank: null, score_of: null, teach_rank: null, teach_of: null, lighter_load: null },
      ].sort((x, y) => (x.professor_id < y.professor_id ? -1 : 1)),
    );
    // The course whose subject is short: a teaching rank only.
    expect(await ranks(student, ae)).toEqual([
      { professor_id: eve, score_rank: null, score_of: null, teach_rank: 2, teach_of: 2, lighter_load: null },
    ]);
    // An admin sees averages below the minimum elsewhere, but the ranks are the same for all.
    expect(await ranks(admin, cse)).toEqual(await ranks(student, cse));
  });

  it("say how many of the other rated courses have a lighter load", async () => {
    const a = await rated("A", [6, 6, 5], 8);
    const b = await rated("B", [2, 2, 5], 8);
    const c = await rated("C", [9, 9, 5], 8);
    await rated("D", [5, 7, 5], 8); // the same load as A
    await subjectVotes(cse, [1, 1, 1], 4); // too few votes: does not count

    // For A: B is lighter, C heavier, D equal. One of three.
    expect((await of(student, a.course)).lighterLoad).toBe(33);
    expect((await of(student, c.course)).lighterLoad).toBe(100);
    expect((await of(student, b.course)).lighterLoad).toBe(0);
    expect((await of(student, cse)).lighterLoad).toBeNull();
  });

  it("have no share of lighter courses while no other course is rated", async () => {
    await subjectVotes(cse, [6, 6, 5]);
    expect((await of(student, cse)).lighterLoad).toBeNull();
  });

  it("return one row without a professor for a course that has none, and nothing for an unknown course", async () => {
    const lone = await newCourse("LONE");
    await subjectVotes(lone, [6, 6, 5]);
    await subjectVotes(cse, [2, 2, 5]);

    expect(await ranks(student, lone)).toEqual([
      { professor_id: null, score_rank: null, score_of: null, teach_rank: null, teach_of: null, lighter_load: 100 },
    ]);
    expect(await ranks(student, "00000000-0000-4000-8000-000000000000")).toEqual([]);
  });

  it("are the ranks the page worked out itself, also with more than 1000 professors of courses", async () => {
    // A catalogue larger than the API hands out in one request (1000 rows): 280 courses with
    // four professors each. The votes come from a fixed sequence, so every run is the same.
    let state = 20261128;
    const next = (n: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 4294967296) * n);
    };
    const courseIds = Array.from({ length: 280 }, (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const professorIds = Array.from({ length: 300 }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const quote = (v: string | null) => (v === null ? "null" : `'${v}'`);
    await db.exec(
      `insert into public.courses (id, code, name, programme_id, year) values ${courseIds
        .map((id, i) => `('${id}', 'BIG${i}', 'Big ${i}', 'CSE', 3)`)
        .join(", ")};
       insert into public.professors (id, name, hidden) values ${professorIds
         .map((id, i) => `('${id}', 'Big professor ${i}', ${next(12) === 0})`)
         .join(", ")};`,
    );
    const links: string[] = [];
    const votes: string[] = [];
    // One block: two different values with their counts. One block in eight stays below the
    // minimum; few values and small counts make equal averages, so ranks are shared, common.
    const block = (course: string, professor: string | null, criteria: readonly string[]) => {
      const short = next(8) === 0;
      for (const criterion of criteria) {
        const first = 3 + next(7);
        const second = first === 10 ? 9 : first + 1;
        votes.push(`('${course}', ${quote(professor)}, '${criterion}', ${first}, ${short ? 2 : 5 + next(4)})`);
        votes.push(`('${course}', ${quote(professor)}, '${criterion}', ${second}, ${short ? next(3) : 5 + next(4)})`);
      }
    };
    for (const [i, course] of courseIds.entries()) {
      block(course, null, SUBJECT);
      for (let k = 0; k < 4; k += 1) {
        const professor = professorIds[(i * 7 + k * 31) % professorIds.length];
        links.push(`('${course}', '${professor}')`);
        block(course, professor, PROFESSOR);
      }
    }
    await db.exec(
      `insert into public.course_professors (course_id, professor_id) values ${links.join(", ")};
       insert into public.manual_votes (course_id, professor_id, criterion, value, count) values ${votes.join(", ")};`,
    );
    expect(await one<number>("select count(*)::int from public.course_professors")).toBeGreaterThan(1000);

    let withScore = 0;
    let shared = 0;
    for (const course of [cse, ...courseIds.filter((_, i) => i % 9 === 0)]) {
      const fromDatabase = await ranksFromTheDatabase(db, student, course);
      expect(fromDatabase, course).toEqual(await ranksTheOldWay(db, student, course));
      const found = Object.values(fromDatabase.score);
      withScore += found.length;
      if (new Set(found.map((rank) => rank.rank)).size < found.length) shared += 1;
    }
    // The comparison is worth something only if it met real ranks, and shared ones.
    expect(withScore).toBeGreaterThan(50);
    expect(shared).toBeGreaterThan(0);
  });
});

// Votes on every criterion of the subject of CSE1 and of Ada, as a set of manual votes.
async function fillBlocks(count: number, value: number) {
  for (const criterion of SUBJECT) await setManualVotes(admin, cse, null, criterion, value, count);
  for (const criterion of PROFESSOR) await setManualVotes(admin, cse, ada, criterion, value, count);
}

describe("the vote distribution of a course", () => {
  const distribution = (userId: string | null, course = cse) =>
    rows(userId, "select * from public.course_vote_distribution($1)", [course]);
  const of = async (userId: string | null, professor: string | null, criterion: string) =>
    (await distribution(userId)).filter((r) => r.professor_id === professor && r.criterion === criterion);

  it("is closed to a signed-out visitor", async () => {
    await expect(distribution(null)).rejects.toThrow(/permission denied/);
  });

  it("gives eleven rows per criterion, with zeros, and the votes add up to the vote count", async () => {
    await fillBlocks(10, 5);
    await setManualVotes(admin, cse, null, "difficulty", 8, 3);
    const all = await distribution(student);
    // The subject and Ada, three criteria each.
    expect(all).toHaveLength(2 * 3 * 11);
    const found = await of(student, null, "difficulty");
    expect(found.map((r) => r.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(found.map((r) => r.votes)).toEqual([0, 0, 0, 0, 0, 10, 0, 0, 3, 0, 0]);
    const stats = await subjectStats(student, cse);
    for (const criterion of SUBJECT) {
      const total = (await of(student, null, criterion)).reduce((sum, r) => sum + (r.votes as number), 0);
      expect(total, criterion).toBe(stats[`${criterion}_votes`]);
    }
  });

  it("counts a student rating of 6.5 towards 7, and adds student and manual votes up", async () => {
    await fillBlocks(10, 7);
    await rate(student, cse, ada, [6.5, 7, 7, 6, 7, 7]);
    const difficulty = await of(student, null, "difficulty");
    expect(difficulty.find((r) => r.value === 7)?.votes).toBe(11);
    expect(difficulty.find((r) => r.value === 6)?.votes).toBe(0);
    const engagement = await of(student, ada, "engagement");
    expect(engagement.find((r) => r.value === 6)?.votes).toBe(1);
    expect(engagement.find((r) => r.value === 7)?.votes).toBe(10);
  });

  it("leaves out a block below the minimum", async () => {
    await fillBlocks(10, 5);
    await setManualVotes(admin, cse, ada, "understanding", 5, 4);
    const all = await distribution(student);
    expect(all.filter((r) => r.professor_id === ada)).toEqual([]);
    expect(all).toHaveLength(3 * 11);
    expect(await distribution(student, ae)).toEqual([]);
  });

  it("never returns a hidden professor, also not to an admin, and gives admin and student the same", async () => {
    await fillBlocks(10, 5);
    expect(await distribution(student)).toEqual(await distribution(admin));
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    for (const user of [student, admin]) {
      const all = await distribution(user);
      expect(all.filter((r) => r.professor_id === ada)).toEqual([]);
      expect(all).toHaveLength(3 * 11);
    }
    expect(await distribution(student)).toEqual(await distribution(admin));
  });
});

describe("the counts of student vote changes", () => {
  // The counts as one sorted list of [professor, criterion, value, in, out], for this course.
  const counts = () =>
    db
      .query<Row>(
        `select professor_id, criterion::text as criterion, value::float as value, votes_in, votes_out
         from private.rating_counts order by professor_id nulls first, criterion, value`,
      )
      .then((r) => r.rows);
  const sorted = (list: Row[]) =>
    [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  // Per course, professor, criterion and value: votes in minus votes out, against the ratings
  // that exist now.
  async function expectCountsMatchRatings() {
    const counted = await db.query<Row>(
      `select course_id, professor_id, criterion::text as criterion, value::float as value,
         sum(votes_in - votes_out)::int as n
       from private.rating_counts group by 1, 2, 3, 4 having sum(votes_in - votes_out) <> 0`,
    );
    const current = await db.query<Row>(
      `select course_id, null::uuid as professor_id, c.criterion::text as criterion, c.value::float as value, count(*)::int as n
       from public.subject_ratings r
       cross join lateral (values
         ('difficulty'::public.criterion, r.difficulty),
         ('exam_level'::public.criterion, r.exam_level),
         ('interest'::public.criterion, r.interest)) as c(criterion, value)
       group by 1, 2, 3, 4
       union all
       select course_id, professor_id, c.criterion::text, c.value::float, count(*)::int
       from public.professor_ratings r
       cross join lateral (values
         ('engagement'::public.criterion, r.engagement),
         ('understanding'::public.criterion, r.understanding),
         ('approachability'::public.criterion, r.approachability)) as c(criterion, value)
       group by 1, 2, 3, 4`,
    );
    expect(sorted(counted.rows)).toEqual(sorted(current.rows));
  }

  it("counts each value of a new rating as come in", async () => {
    await rate(student, cse, ada, [7, 7.5, 8, 9, 9.5, 10]);
    expect(sorted(await counts())).toEqual(
      sorted([
        { professor_id: ada, criterion: "engagement", value: 9, votes_in: 1, votes_out: 0 },
        { professor_id: ada, criterion: "understanding", value: 9.5, votes_in: 1, votes_out: 0 },
        { professor_id: ada, criterion: "approachability", value: 10, votes_in: 1, votes_out: 0 },
        { professor_id: null, criterion: "difficulty", value: 7, votes_in: 1, votes_out: 0 },
        { professor_id: null, criterion: "exam_level", value: 7.5, votes_in: 1, votes_out: 0 },
        { professor_id: null, criterion: "interest", value: 8, votes_in: 1, votes_out: 0 },
      ]),
    );
    await expectCountsMatchRatings();
  });

  it("counts the old value as gone and the new one as come in, for a changed value only", async () => {
    await rate(student, cse, ada, [7, 7, 7, 7, 7, 7]);
    await rate(student, cse, ada, [7, 7, 3, 7, 7, 7]);
    const interest = (await counts()).filter((c) => c.criterion === "interest");
    expect(interest).toEqual([
      { professor_id: null, criterion: "interest", value: 3, votes_in: 1, votes_out: 0 },
      { professor_id: null, criterion: "interest", value: 7, votes_in: 1, votes_out: 1 },
    ]);
    expect((await counts()).filter((c) => c.criterion !== "interest").every((c) => c.votes_out === 0)).toBe(true);
    await expectCountsMatchRatings();

    // The same values again change nothing.
    const before = await counts();
    await rate(student, cse, ada, [7, 7, 3, 7, 7, 7]);
    expect(await counts()).toEqual(before);
  });

  it("adds two students' votes of the same value into one count", async () => {
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    await rate(other, cse, ada, [5, 5, 5, 5, 5, 5]);
    const found = await counts();
    expect(found).toHaveLength(6);
    expect(found.every((c) => c.votes_in === 2 && c.votes_out === 0)).toBe(true);
  });

  it("counts every value as gone when the account is deleted", async () => {
    await rate(student, cse, ada, [7, 7.5, 8, 9, 9.5, 10]);
    await rate(other, cse, bob, [1, 2, 3, 4, 5, 6]);
    await db.query("delete from auth.users where id = $1", [student]);
    expect(await one("select count(*)::int from public.subject_ratings")).toBe(1);
    expect(await one("select sum(votes_out)::int from private.rating_counts")).toBe(6);
    await expectCountsMatchRatings();
  });

  it("keeps adding up while ratings come, change and go, also when courses and professors go", async () => {
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    await rate(other, cse, ada, [5, 6, 5, 5, 6, 5]);
    await expectCountsMatchRatings();
    await rate(student, cse, ada, [1, 5, 5, 5, 5, 0]);
    await rate(student, cse, bob, [1, 5, 5, 2, 2, 2]);
    await rate(other, cse, bob, [4, 4, 4, 8, 8, 8]);
    await expectCountsMatchRatings();
    await db.query("delete from public.course_professors where course_id = $1 and professor_id = $2", [cse, bob]);
    await expectCountsMatchRatings();
    await db.query("delete from public.professors where id = $1", [ada]);
    expect(await one("select count(*)::int from public.professor_ratings")).toBe(0);
    await expectCountsMatchRatings();
    await db.query("delete from public.courses where id = $1", [cse]);
    await expectCountsMatchRatings();
  });

  it("moves the votes of a rating that is moved to another professor", async () => {
    // For example two copies of one professor that an admin merges by hand.
    await rate(student, cse, ada, [5, 5, 5, 7, 8, 9]);
    await db.query("update public.professor_ratings set professor_id = $1 where professor_id = $2", [bob, ada]);
    await expectCountsMatchRatings();
  });

  it("counts in the month of the change, in Amsterdam time", async () => {
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    // Compared with the rating's own time, which is the time of the same transaction.
    const months = await db.query<{ month: string; rated: string }>(
      `select distinct c.month::text as month,
         date_trunc('month', r.created_at at time zone 'Europe/Amsterdam')::date::text as rated
       from private.rating_counts c, public.subject_ratings r`,
    );
    expect(months.rows).toHaveLength(1);
    expect(months.rows[0].month).toBe(months.rows[0].rated);
  });

  it("backfills the ratings that exist when the migration runs, in the month they were given", async () => {
    // Ratings from before the counts: written with the triggers off, given at half past midnight
    // on 1 April 2026 in Amsterdam, which is still 31 March in UTC. So they count in April only if
    // the backfill takes the month in Amsterdam time.
    await db.exec(`
      alter table public.subject_ratings disable trigger subject_ratings_log_change;
      alter table public.professor_ratings disable trigger professor_ratings_log_change;
    `);
    await rate(student, cse, ada, [5, 6, 7, 8, 9, 10]);
    await rate(other, cse, ada, [5, 2, 3, 8, 5, 6]);
    await db.exec(`
      update public.subject_ratings set created_at = '2026-03-31 22:30:00+00';
      update public.professor_ratings set created_at = '2026-03-31 22:30:00+00';
      alter table public.subject_ratings enable trigger subject_ratings_log_change;
      alter table public.professor_ratings enable trigger professor_ratings_log_change;
    `);
    expect(await counts()).toEqual([]);
    // The backfill is the last statement of the migration.
    const migration = readFileSync(join(import.meta.dirname, "migrations", "20261128000006_rating_counts.sql"), "utf8");
    await db.exec(migration.slice(migration.lastIndexOf("insert into private.rating_counts")));
    await expectCountsMatchRatings();
    expect(await one("select string_agg(distinct month::text, ',') from private.rating_counts")).toBe("2026-04-01");
    // Both students gave difficulty 5: one count of two.
    const difficulty = (await counts()).filter((c) => c.criterion === "difficulty");
    expect(difficulty).toEqual([{ professor_id: null, criterion: "difficulty", value: 5, votes_in: 2, votes_out: 0 }]);
  });

  it("holds no user, no time and nothing to group by, and is closed to everyone through the API", async () => {
    const columns = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'private' and table_name = 'rating_counts'",
    );
    expect(columns.rows.map((c) => c.column_name).sort()).toEqual(
      ["course_id", "criterion", "month", "professor_id", "value", "votes_in", "votes_out"],
    );
    await rate(student, cse, ada, [5, 5, 5, 5, 5, 5]);
    for (const user of [null, student, admin]) {
      await expect(rows(user, "select * from private.rating_counts")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("the parts of a course", () => {
  let partA: string;
  let partB: string;

  beforeEach(async () => {
    partA = await one(
      "insert into public.course_parts (course_id, name, position, quarter) values ($1, 'Part A', 1, 1) returning id",
      [cse],
    );
    partB = await one(
      "insert into public.course_parts (course_id, name, position, quarter) values ($1, 'Part B', 2, 2) returning id",
      [cse],
    );
    await db.query(
      "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $3, $4), ($2, $3, $5)",
      [partA, partB, cse, ada, bob],
    );
  });

  const partCount = () => one<number>("select count(*)::int from public.course_parts");
  const linkCount = () => one<number>("select count(*)::int from public.course_part_professors");

  it("is closed to a signed-out visitor", async () => {
    for (const table of ["course_parts", "course_part_professors"]) {
      await expect(rows(null, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
  });

  it("has one part name per course whatever its capitals, and a key from each lecturer to professors", async () => {
    const add = (course: string, name: string, position: number) =>
      rows(admin, "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1)", [course, name, position]);
    await expect(add(cse, "part a", 3)).rejects.toThrow(/unique|duplicate/);
    await add(ae, "part a", 1); // another course may reuse the name
    expect(
      await one<number>(
        `select count(*)::int from pg_constraint where conrelid = 'public.course_part_professors'::regclass
           and confrelid = 'public.professors'::regclass and contype = 'f'`,
      ),
    ).toBe(1);
  });

  it("is drawn on the public calendar through calendar_course_parts()", async () => {
    await rows(admin, "insert into public.course_parts (course_id, name, position, quarter) values ($1, 'Part X', 1, 3)", [ae]);
    const expected = [
      { code: "AE1", name: "Part X", position: 1, quarter: 3 },
      { code: "CSE1", name: "Part A", position: 1, quarter: 1 },
      { code: "CSE1", name: "Part B", position: 2, quarter: 2 },
    ];
    for (const user of [null, student]) {
      expect(await rows(user, "select * from public.calendar_course_parts()")).toEqual(expected);
    }
  });

  it("is added by an admin and read by a student", async () => {
    const part = await rows(
      admin,
      "insert into public.course_parts (course_id, name, position, quarter) values ($1, 'Part C', 3, 3) returning id",
      [ae],
    );
    await rows(admin, "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3)", [
      part[0].id,
      ae,
      eve,
    ]);
    expect(await rows(student, "select name from public.course_parts where course_id = $1 order by position", [cse])).toEqual([
      { name: "Part A" },
      { name: "Part B" },
    ]);
    expect(
      await rows(student, "select part_id, professor_id from public.course_part_professors where course_id = $1 order by professor_id", [cse]),
    ).toHaveLength(2);
    expect(await partCount()).toBe(3);
    expect(await linkCount()).toBe(3);
  });

  it("cannot be written by a student", async () => {
    await expect(
      rows(student, "insert into public.course_parts (course_id, name, position, quarter) values ($1, 'X', 5, 1)", [cse]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      rows(student, "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3)", [partA, cse, bob]),
    ).rejects.toThrow(/row-level security/);
    await rows(student, "update public.course_parts set name = 'Changed'");
    await rows(student, "delete from public.course_parts");
    await rows(student, "delete from public.course_part_professors");
    expect(await partCount()).toBe(2);
    expect(await linkCount()).toBe(2);
    expect(await one("select count(*)::int from public.course_parts where name = 'Changed'")).toBe(0);
  });

  it("refuses a part lecturer who does not teach the course, and a part with the wrong course", async () => {
    await expect(
      rows(admin, "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3)", [partA, cse, eve]),
    ).rejects.toThrow(/foreign key/);
    // eve teaches ae, but partA does not belong to ae.
    await expect(
      rows(admin, "insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3)", [partA, ae, eve]),
    ).rejects.toThrow(/foreign key/);
    expect(await linkCount()).toBe(2);
  });

  it("refuses bad values", async () => {
    const add = (course: string, name: string, position: number, quarter: number) =>
      rows(admin, "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, $4)", [
        course,
        name,
        position,
        quarter,
      ]);
    await expect(add(cse, "Part A", 3, 1)).rejects.toThrow(/unique|duplicate/);
    await add(ae, "Part A", 1, 1); // the same name in another course
    for (const quarter of [0, 5]) await expect(add(cse, "Q", 3, quarter)).rejects.toThrow(/check/);
    await expect(add(cse, "  ", 3, 1)).rejects.toThrow(/check/);
    await expect(add(cse, "Zero", 0, 1)).rejects.toThrow(/check/);
    await expect(add(cse, "Same position", 1, 1)).rejects.toThrow(/unique|duplicate/);
  });

  it("hides the links of a hidden professor from a student, not from an admin", async () => {
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    expect(await rows(student, "select professor_id from public.course_part_professors")).toEqual([{ professor_id: bob }]);
    expect(await rows(admin, "select professor_id from public.course_part_professors")).toHaveLength(2);
  });

  it("loses a lecturer when the course link is removed, and its parts with the course", async () => {
    await db.query("delete from public.course_professors where course_id = $1 and professor_id = $2", [cse, ada]);
    expect(await rows(admin, "select professor_id from public.course_part_professors")).toEqual([{ professor_id: bob }]);
    await db.query("delete from public.courses where id = $1", [cse]);
    expect(await partCount()).toBe(0);
    expect(await linkCount()).toBe(0);
  });

  it("swaps the positions of two parts in one transaction", async () => {
    await rows(admin, "update public.course_parts set position = 3 - position where course_id = $1", [cse]);
    expect(await rows(admin, "select name from public.course_parts where course_id = $1 order by position", [cse])).toEqual([
      { name: "Part B" },
      { name: "Part A" },
    ]);
  });
});

describe("something a later migration adds", () => {
  it("is closed to the API roles until that migration grants access", async () => {
    await db.exec(`
      create table public.later_table (id int);
      create function public.later_function() returns int language sql security definer return 1;
    `);
    for (const user of [null, student]) {
      await expect(rows(user, "select * from public.later_table")).rejects.toThrow(/permission denied/);
      await expect(rows(user, "select public.later_function()")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("the seed data", () => {
  let seeded: PGlite;
  let seedStudent: string;
  let seedAdmin: string;

  beforeAll(async () => {
    seeded = await createTestDatabase({ seed: true });
    seedStudent = await createUser(seeded, { programme: "CSE", year: 2 });
    seedAdmin = await createUser(seeded, { programme: "AE", admin: true });
  });

  afterAll(async () => {
    await seeded.close();
  });

  // Reads the stats as the given user and runs them through the score module, the way a
  // page does. Returns what each course card would show, by course code.
  async function cards(userId: string) {
    const read = (sql: string) => as(seeded, userId, (tx) => tx.query<Row>(sql)).then((r) => r.rows);
    const number = (v: unknown) => (v === null ? null : Number(v));
    // Only the example courses: the curriculum courses in the seed have no votes.
    const courses = await read("select id, code from public.courses where id::text like '00000000-0000-4000-a000-%'");
    const professors = await read("select id, name from public.professors");
    const subjects = await read("select * from public.course_subject_stats()");
    const blocks = await read("select * from public.course_professor_stats()");

    return Object.fromEntries(
      courses.map((course) => {
        const s = subjects.find((row) => row.course_id === course.id)!;
        const subject: SubjectStats = {
          difficulty: number(s.difficulty),
          exam_level: number(s.exam_level),
          interest: number(s.interest),
          enough_votes: s.enough_votes as boolean,
        };
        const candidates: ProfessorStats[] = blocks
          .filter((row) => row.course_id === course.id)
          .map((row) => ({
            professor_id: row.professor_id as string,
            hidden: row.hidden as boolean,
            engagement: number(row.engagement),
            understanding: number(row.understanding),
            approachability: number(row.approachability),
            votes: row.votes as number,
            enough_votes: row.enough_votes as boolean,
          }));
        const result = courseScore(subject, candidates);
        return [
          course.code as string,
          result && {
            professor: professors.find((p) => p.id === result.professor_id)?.name,
            load: result.load.toFixed(1),
            teach: result.teach.toFixed(1),
            score: result.score.toFixed(1),
            verdict: VERDICT_LABELS[result.verdict],
          },
        ];
      }),
    );
  }

  const EXPECTED = {
    // Two professors with enough votes: the best rated one is used.
    CSE1001: { professor: "Dr. Marijke van Houten", load: "7.4", teach: "9.2", score: "5.4", verdict: "Smooth ride" },
    CSE1002: { professor: "Prof. Ravi Menon", load: "8.0", teach: "8.8", score: "5.6", verdict: "Hard, but well taught" },
    CSE2001: null, // subject one vote short on interest
    CSE2002: null, // only professor has 4 votes
    AE2001: { professor: "Dr. Anouk Dekkers", load: "8.1", teach: "9.0", score: "5.6", verdict: "Hard, but well taught" },
    // The better rated professor is hidden, so the visible one is used.
    AE3001: { professor: "Prof. Tomasz Wieliczko", load: "9.3", teach: "6.8", score: "6.9", verdict: "Brace yourself" },
    AE1001: null, // no votes
  };

  it("gives a student the demo's numbers through the score module", async () => {
    expect(await cards(seedStudent)).toEqual(EXPECTED);
  });

  it("gives every example course the ranks its page worked out itself before", async () => {
    const courses = await seeded.query<{ id: string; code: string }>(
      "select id, code from public.courses where id::text like '00000000-0000-4000-a000-%'",
    );
    for (const { id, code } of courses.rows) {
      expect(await ranksFromTheDatabase(seeded, seedStudent, id), code).toEqual(
        await ranksTheOldWay(seeded, seedStudent, id),
      );
    }
    // The three tiles of the first example course, as its page shows them.
    const calculus = courses.rows.find((course) => course.code === "CSE1001")!.id;
    const best = await seeded.query<{ id: string }>("select id from public.professors where name = 'Dr. Marijke van Houten'");
    const found = await ranksFromTheDatabase(seeded, seedStudent, calculus);
    expect(found.score[best.rows[0].id]).toEqual({ rank: 4, of: 4 });
    expect(found.professor[best.rows[0].id]).toEqual({ rank: 1, of: 6 });
    expect(found.lighterLoad).toBe(25);
  });

  it("gives a signed-out visitor the same numbers in the calendar", async () => {
    const found = await as(seeded, null, (tx) => tx.query<Row>("select * from public.calendar_scores()"));
    const shown = Object.fromEntries(found.rows.map((row) => [row.code as string, row]));
    for (const [code, card] of Object.entries(EXPECTED)) {
      const row = shown[code];
      if (card) {
        expect(
          { load: (row.load as number).toFixed(1), teach: (row.teach as number).toFixed(1), score: (row.score as number).toFixed(1) },
          code,
        ).toEqual({ load: card.load, teach: card.teach, score: card.score });
        expect(row, code).toMatchObject({ score_early: false, load_early: false, teach_early: false });
      } else if (code === "AE1001") {
        expect(row, code).toBeUndefined();
      }
    }
    // No full combined score on these two, but one block of 4 votes: an early score that says so.
    // CSE2001: the subject is early (8.0, 7.8 and 8.0 shown as 8, 8 and 8), Bellandi is full.
    expect(shown.CSE2001).toMatchObject({ load: 8, load_early: true, teach_early: false, score_early: true });
    expect(shown.CSE2001.teach as number).toBeCloseTo((9.0 + 9.1 + 8.8) / 3, 9);
    expect(shown.CSE2001.score as number).toBeCloseTo(
      combinedScore({ difficulty: 8, exam_level: 8, interest: 8 }, { engagement: 9.0, understanding: 9.1, approachability: 8.8 }),
      9,
    );
    // CSE2002: the subject is full, Haddadi is early (9.5 stays 9.5).
    expect(shown.CSE2002).toMatchObject({ teach: 9.5, load_early: false, teach_early: true, score_early: true });
    expect(shown.CSE2002.score as number).toBeCloseTo(
      combinedScore({ difficulty: 5.8, exam_level: 6.1, interest: 7.2 }, { engagement: 9.5, understanding: 9.5, approachability: 9.5 }),
      9,
    );
    // The curriculum courses in the seed have no votes.
    expect(Object.keys(shown).sort()).toEqual(["AE2001", "AE3001", "CSE1001", "CSE1002", "CSE2001", "CSE2002"]);
  });

  it("holds the curriculum of both programmes, every course with its quarters", async () => {
    const perYear = await as(seeded, null, (tx) =>
      tx.query<Row>(
        `select programme_id, year, count(*)::int as courses from public.courses
         where quarters <> '{}' group by programme_id, year order by programme_id, year`,
      ),
    );
    expect(perYear.rows).toEqual([
      { programme_id: "AE", year: 1, courses: 15 },
      { programme_id: "AE", year: 2, courses: 17 },
      { programme_id: "AE", year: 3, courses: 5 },
      { programme_id: "CSE", year: 1, courses: 12 },
      { programme_id: "CSE", year: 2, courses: 8 },
      { programme_id: "CSE", year: 3, courses: 1 },
    ]);
  });

  it("links the study guide lecturers to their first-year CSE courses", async () => {
    const linked = await as(seeded, seedStudent, (tx) =>
      tx.query<Row>(
        `select c.code, array_agg(p.name order by p.name) as lecturers
         from public.course_professors l
         join public.courses c on c.id = l.course_id
         join public.professors p on p.id = l.professor_id
         where c.code in ('CSE11C', 'CSE12C', 'CSE11B') group by c.code order by c.code`,
      ),
    );
    expect(linked.rows).toEqual([
      { code: "CSE11C", lecturers: ["A. Asadi PhD", "Dr. A.J. Power"] },
      { code: "CSE12C", lecturers: ["Dr. A.J. Power"] },
    ]);
  });

  it("gives an admin the same published scores, although an admin receives more rows", async () => {
    expect(await cards(seedAdmin)).toEqual(EXPECTED);
  });

  it("hides the hidden professor from the student", async () => {
    const names = await as(seeded, seedStudent, (tx) => tx.query<Row>("select name from public.professors"));
    // 7 visible example professors and the 9 lecturers of the first-year CSE courses.
    expect(names.rows).toHaveLength(16);
    expect(names.rows).not.toContainEqual({ name: "Dr. Hiroshi Tanabe" });
  });

  it("skips an example course whose code is already taken, instead of failing", async () => {
    const taken = await createTestDatabase();
    await taken.query("insert into public.courses (code, name, programme_id, year) values ('CSE1001', 'The real one', 'CSE', 1)");
    await taken.exec(readFileSync(join(import.meta.dirname, "seed.sql"), "utf8"));

    const { rows: found } = await taken.query<Row>(
      "select (select count(*) from public.courses)::int as courses, (select name from public.courses where code = 'CSE1001') as name, (select count(*) from public.manual_votes m join public.courses c on c.id = m.course_id where c.code = 'CSE1001')::int as votes",
    );
    // 7 example courses (one of them skipped, the real one counted) and 58 from the curriculum.
    expect(found).toEqual([{ courses: 65, name: "The real one", votes: 0 }]);
    await taken.close();
  });

  it("gives its lecturers to its own courses only, not to a real course with the same code", async () => {
    const taken = await createTestDatabase();
    await taken.query("insert into public.courses (code, name, programme_id, year) values ('CSE11C', 'The real one', 'CSE', 1)");
    await taken.exec(readFileSync(join(import.meta.dirname, "seed.sql"), "utf8"));

    const { rows: found } = await taken.query<Row>(
      `select c.code, c.name, count(l.professor_id)::int as lecturers
       from public.courses c left join public.course_professors l on l.course_id = c.id
       where c.code in ('CSE11C', 'CSE12C') group by c.code, c.name order by c.code`,
    );
    expect(found).toEqual([
      { code: "CSE11C", name: "The real one", lecturers: 0 },
      { code: "CSE12C", name: "Data Management", lecturers: 1 },
    ]);
    await taken.close();
  });

  it("reaches its target averages exactly, with the short examples one vote short", async () => {
    const { rows } = await seeded.query<Row>(
      `select s.difficulty::float8 as difficulty, s.exam_level::float8 as exam_level, s.interest::float8 as interest,
              s.difficulty_votes, s.exam_level_votes, s.interest_votes
       from private.subject_stats s join public.courses c on c.id = s.course_id where c.code = 'CSE2001'`,
    );
    expect(rows).toEqual([
      { difficulty: 8, exam_level: 7.8, interest: 8, difficulty_votes: 5, exam_level_votes: 5, interest_votes: 4 },
    ]);
    const haddadi = await seeded.query<Row>(
      `select p.engagement::float8 as engagement, p.understanding::float8 as understanding,
              p.approachability::float8 as approachability, p.engagement_votes, p.understanding_votes,
              p.approachability_votes
       from private.professor_stats p join public.courses c on c.id = p.course_id where c.code = 'CSE2002'`,
    );
    expect(haddadi.rows).toEqual([
      {
        engagement: 9.5,
        understanding: 9.5,
        approachability: 9.5,
        engagement_votes: 4,
        understanding_votes: 4,
        approachability_votes: 4,
      },
    ]);
  });

  it("sets the example votes back to its own numbers when loaded over an older seed", async () => {
    const older = await createTestDatabase({ seed: true });
    // The counts of the seed from before the minimum dropped to 5 (CSE2001 with 10, 10 and
    // 9 votes, Haddadi with 6), and a value the split no longer uses.
    await older.exec(`
      delete from public.manual_votes
      where course_id = '00000000-0000-4000-a000-000000000203' and professor_id is null;
      delete from public.manual_votes
      where professor_id = '00000000-0000-4000-a000-000000000108';
      insert into public.manual_votes (course_id, professor_id, criterion, value, count) values
        ('00000000-0000-4000-a000-000000000203', null, 'difficulty', 8, 10),
        ('00000000-0000-4000-a000-000000000203', null, 'difficulty', 3, 2),
        ('00000000-0000-4000-a000-000000000203', null, 'exam_level', 7, 3),
        ('00000000-0000-4000-a000-000000000203', null, 'exam_level', 8, 7),
        ('00000000-0000-4000-a000-000000000203', null, 'interest', 8, 9),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'engagement', 9, 3),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'engagement', 10, 3),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'understanding', 9, 3),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'understanding', 10, 3),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'approachability', 9, 3),
        ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000108', 'approachability', 10, 3);
    `);
    const votes = (db: PGlite) =>
      db
        .query<Row>(
          `select c.code, m.criterion, m.value, m.count from public.manual_votes m
           join public.courses c on c.id = m.course_id order by c.code, m.criterion, m.value, m.professor_id`,
        )
        .then((r) => r.rows);

    await older.exec(readFileSync(join(import.meta.dirname, "seed.sql"), "utf8"));
    expect(await votes(older)).toEqual(await votes(seeded));
    const rated = await as(older, null, (tx) =>
      tx.query<Row>("select code from public.calendar_scores() where score is not null and not score_early order by code"),
    );
    expect(rated.rows.map((row) => row.code)).toEqual(["AE2001", "AE3001", "CSE1001", "CSE1002"]);
    await older.close();
  });

  it("can be loaded twice without adding anything", async () => {
    const count = () => seeded.query<Row>("select (select count(*) from public.manual_votes)::int as votes, (select count(*) from public.courses)::int as courses, (select count(*) from public.course_professors)::int as links, (select count(*) from public.manual_vote_changes)::int as logged");
    const before = (await count()).rows;
    await seeded.exec(readFileSync(join(import.meta.dirname, "seed.sql"), "utf8"));
    expect((await count()).rows).toEqual(before);
  });
});

describe("TU Delft addresses only", () => {
  const insert = (email: string) =>
    one<string>("insert into auth.users (email) values ($1) returning id", [email]);

  it.each(ACCEPTED_ACCOUNT_EMAILS)("lets an account with the address %s in", async (email) => {
    await expect(insert(email)).resolves.toBeTypeOf("string");
  });

  it("lets an account without an address in", async () => {
    await expect(
      one<string>("insert into auth.users (encrypted_password) values ('x') returning id"),
    ).resolves.toBeTypeOf("string");
  });

  it.each(REFUSED_ACCOUNT_EMAILS)("refuses the address %s", async (email) => {
    await expect(insert(email), email).rejects.toThrow(/TU Delft addresses/);
  });

  it("refuses a second @", async () => {
    await expect(insert("someone@evil.com@student.tudelft.nl")).rejects.toThrow(/TU Delft addresses/);
  });

  it("refuses changing the address of an account to another one", async () => {
    const id = await insert("change-me@student.tudelft.nl");
    await expect(
      db.query("update auth.users set email = 'change-me@gmail.com' where id = $1", [id]),
    ).rejects.toThrow(/TU Delft addresses/);
    expect(await one<string>("select email from auth.users where id = $1", [id])).toBe("change-me@student.tudelft.nl");
  });

  it("refuses asking for a change to another address, before any email is sent", async () => {
    const id = await insert("moving@student.tudelft.nl");
    await expect(
      db.query("update auth.users set email_change = 'moving@gmail.com' where id = $1", [id]),
    ).rejects.toThrow(/TU Delft addresses/);
    await db.query("update auth.users set email_change = 'moved@student.tudelft.nl' where id = $1", [id]);
    await db.query("update auth.users set email_change = '' where id = $1", [id]);
    expect(await one<string>("select email from auth.users where id = $1", [id])).toBe("moving@student.tudelft.nl");
  });

  it("lets an address change from a student to a staff address", async () => {
    const id = await insert("moving-up@student.tudelft.nl");
    await db.query("update auth.users set email_change = 'x@tudelft.nl' where id = $1", [id]);
    await db.query("update auth.users set email = 'x@tudelft.nl', email_change = '' where id = $1", [id]);
    expect(await one<string>("select email from auth.users where id = $1", [id])).toBe("x@tudelft.nl");
  });

  it("does not look at the address when another column changes", async () => {
    // An account from before the rule, with another address, must keep working.
    const id = await one<string>("insert into auth.users (encrypted_password) values ('x') returning id");
    await db.query("alter table auth.users disable trigger student_addresses_only");
    await db.query("update auth.users set email = 'old@example.com' where id = $1", [id]);
    await db.query("alter table auth.users enable trigger student_addresses_only");
    await db.query("update auth.users set encrypted_password = 'y', email_confirmed_at = now() where id = $1", [id]);
    expect(await one<string>("select email from auth.users where id = $1", [id])).toBe("old@example.com");
  });
});

describe("early averages", () => {
  const scores = (userId: string | null) => rows(userId, "select * from public.calendar_scores() order by code");

  async function subjectVotesOf(course: string, votes: [number, number][][]) {
    for (const [i, criterion] of SUBJECT.entries()) {
      for (const [value, count] of votes[i]) await setManualVotes(admin, course, null, criterion, value, count);
    }
  }
  async function professorVotesOf(course: string, professor: string, value: number, count: number) {
    for (const criterion of PROFESSOR) await setManualVotes(admin, course, professor, criterion, value, count);
  }

  it("put an early subject and a full professor on the calendar, with the early flags only where they belong", async () => {
    // Three subject votes: difficulty 6, 6, 7 (6.33, shown as 6.5), exam level 8, interest 5, 5, 6 (5.33, shown as 5.5).
    await subjectVotesOf(cse, [[[6, 2], [7, 1]], [[8, 3]], [[5, 2], [6, 1]]]);
    await professorVotesOf(cse, ada, 9, 10);

    const expected = combinedScore(
      { difficulty: 6.5, exam_level: 8, interest: 5.5 },
      { engagement: 9, understanding: 9, approachability: 9 },
    );
    for (const reader of [null, student, admin]) {
      const [row] = await scores(reader);
      expect(row).toMatchObject({ code: "CSE1", score_early: true, load_early: true, teach_early: false });
      expect(row.load).toBeCloseTo(7.25, 9);
      expect(row.teach).toBeCloseTo(9, 9);
      expect(row.score as number).toBeCloseTo(expected, 9);
    }
  });

  it("flag an early professor, and leave the score unflagged when it is null", async () => {
    await subjectVotesOf(cse, [[[7, 10]], [[7, 10]], [[7, 10]]]);
    await professorVotesOf(cse, ada, 8, 3);
    expect((await scores(null))[0]).toMatchObject({ load_early: false, teach_early: true, score_early: true });

    // An early subject alone: the load is early, the score does not exist and so is not flagged.
    await db.query("delete from public.manual_votes");
    await subjectVotesOf(cse, [[[7, 4]], [[7, 4]], [[7, 4]]]);
    expect((await scores(null))[0]).toEqual({
      code: "CSE1",
      score: null,
      load: 7,
      teach: null,
      score_early: false,
      load_early: true,
      teach_early: false,
    });
  });

  it("decide a block with unequal counts per criterion on its smallest count, around 3 and around 5", async () => {
    // Difficulty 6, 6, 7 (3 votes, 6.33); exam level 7, 7, 7, 7, 8 (5 votes, 7.2); interest 5, 5 (2 votes).
    await subjectVotesOf(cse, [[[6, 2], [7, 1]], [[7, 4], [8, 1]], [[5, 2]]]);
    // Engagement 3 votes and understanding 5, but approachability 2: the professor is hidden too.
    await setManualVotes(admin, cse, ada, "engagement", 7, 3);
    await setManualVotes(admin, cse, ada, "understanding", 7, 5);
    await setManualVotes(admin, cse, ada, "approachability", 7, 2);

    // Smallest count 2: nothing at all, not even the criterion that has 5 votes of its own.
    expect(await subjectStats(student, cse)).toMatchObject({
      difficulty: null,
      exam_level: null,
      interest: null,
      difficulty_votes: 3,
      exam_level_votes: 5,
      interest_votes: 2,
      votes: 2,
      enough_votes: false,
      averages_shown: false,
    });
    expect(await professorStats(student, cse, ada)).toMatchObject({
      engagement: null,
      understanding: null,
      approachability: null,
      votes: 2,
      averages_shown: false,
    });
    expect(await scores(null)).toEqual([]);

    // A third interest vote: smallest count 3, so every average is early and rounded, also the
    // exam level that has 5 votes of its own (7.2 shows as 7).
    await setManualVotes(admin, cse, null, "interest", 6, 1);
    await setManualVotes(admin, cse, ada, "approachability", 7, 3);
    const early = await subjectStats(student, cse);
    expect(early).toMatchObject({ votes: 3, enough_votes: false, averages_shown: true });
    expect([early.difficulty, early.exam_level, early.interest].map(Number)).toEqual([6.5, 7, 5.5]);
    expect(Number((await subjectStats(admin, cse)).exam_level)).toBeCloseTo(7.2, 9);
    // The calendar uses the same rounded values, never the exact 7.2 or 6.33.
    const [row] = await scores(null);
    expect(row).toMatchObject({ load: (6.5 + 7) / 2, teach: 7, load_early: true, teach_early: true, score_early: true });
    expect(row.score as number).toBeCloseTo(
      combinedScore({ difficulty: 6.5, exam_level: 7, interest: 5.5 }, { engagement: 7, understanding: 7, approachability: 7 }),
      12,
    );

    // Difficulty and interest reach 4, the exam level 6: still early.
    await setManualVotes(admin, cse, null, "difficulty", 6, 3); // 6, 6, 6, 7: 6.25, shown as 6.5
    await setManualVotes(admin, cse, null, "interest", 6, 2); // 5, 5, 6, 6: 5.5
    await setManualVotes(admin, cse, null, "exam_level", 8, 2); // 7, 7, 7, 7, 8, 8: 7.33
    const four = await subjectStats(student, cse);
    expect(four).toMatchObject({ votes: 4, enough_votes: false, averages_shown: true });
    expect([four.difficulty, four.exam_level, four.interest].map(Number)).toEqual([6.5, 7.5, 5.5]);

    // Every criterion at 5 or more: exact, and no longer early on the calendar.
    await setManualVotes(admin, cse, null, "difficulty", 7, 2); // 6, 6, 6, 7, 7: 6.4
    await setManualVotes(admin, cse, null, "interest", 6, 3); // 5, 5, 6, 6, 6: 5.6
    const full = await subjectStats(student, cse);
    expect(full).toMatchObject({ votes: 5, enough_votes: true });
    expect(Number(full.difficulty)).toBeCloseTo(6.4, 9);
    expect(Number(full.interest)).toBeCloseTo(5.6, 9);
    const [after] = await scores(null);
    expect(after).toMatchObject({ load_early: false, teach_early: true, score_early: true });
    expect(after.load as number).toBeCloseTo((6.4 + 44 / 6) / 2, 9);
  });

  it("choose a full professor over an early one with a higher teaching value", async () => {
    await subjectVotesOf(cse, [[[7, 10]], [[7, 10]], [[7, 10]]]);
    await professorVotesOf(cse, ada, 6, 5);
    await professorVotesOf(cse, bob, 9.0, 4);
    const [row] = await scores(null);
    expect(row.teach).toBe(6);
    expect(row).toMatchObject({ teach_early: false, score_early: false, load_early: false });
  });

  it("let the ranks ignore early blocks", async () => {
    const ranks = (course: string) => rows(student, "select * from public.course_ranks($1)", [course]);
    await subjectVotesOf(cse, [[[5, 10]], [[5, 10]], [[5, 10]]]);
    await professorVotesOf(cse, ada, 8, 10);
    await professorVotesOf(cse, bob, 9, 4); // early: no teaching rank
    await subjectVotesOf(ae, [[[1, 4]], [[1, 4]], [[1, 4]]]); // early: not counted for CSE1
    const found = await ranks(cse);
    const byProfessor = (id: string) => found.find((r) => r.professor_id === id);
    // The early AE1 subject is not counted, so CSE1 has no other course to compare with.
    expect(byProfessor(ada)).toMatchObject({ teach_rank: 1, teach_of: 1, lighter_load: null });
    expect(byProfessor(bob)).toMatchObject({ teach_rank: null, teach_of: null, score_rank: null });
    // The early course has no value of its own either.
    expect((await ranks(ae)).every((r) => r.lighter_load === null && r.score_rank === null)).toBe(true);
  });

  it("leave an early block out of the vote distribution", async () => {
    await subjectVotesOf(cse, [[[5, 4]], [[5, 4]], [[5, 4]]]);
    await professorVotesOf(cse, ada, 7, 3);
    expect(await rows(student, "select * from public.course_vote_distribution($1)", [cse])).toEqual([]);
  });

  it("open early_min_votes() and the calendar to a signed-out visitor, and the stats functions only to signed-in users", async () => {
    const can = (role: string, fn: string) =>
      one<boolean>("select has_function_privilege($1, $2, 'execute')", [role, fn]);
    for (const fn of ["public.early_min_votes()", "public.calendar_scores()", "public.calendar_part_scores()"]) {
      expect(await can("anon", fn), fn).toBe(true);
      expect(await can("authenticated", fn), fn).toBe(true);
    }
    for (const fn of [
      "public.course_subject_stats(uuid)",
      "public.course_professor_stats(uuid)",
      "public.course_part_stats(uuid)",
    ]) {
      expect(await can("anon", fn), fn).toBe(false);
      expect(await can("authenticated", fn), fn).toBe(true);
    }
    expect(await one("select public.early_min_votes()")).toBe(3);
    expect(await one("select public.min_votes()")).toBe(5);
  });
});
