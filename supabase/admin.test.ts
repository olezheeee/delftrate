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
  student = await createUser(db, { programme: "CSE" });
  other = await createUser(db, { programme: "CSE" });
  aeStudent = await createUser(db, { programme: "AE" });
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

    const result = await rows(admin, "select * from public.admin_activity()");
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
      await db.query("update auth.users set email = 'admin@tudelft.nl' where id = $1", [admin]);

      // Four lines, oldest first; the times are set so the order does not depend on the clock.
      await rows(admin, "select public.set_manual_votes($1, 'difficulty', 7::smallint, 3::smallint)", [cse]);
      await setHidden(admin, ada, true);
      await rows(admin, "select public.set_manual_votes($1, 'engagement', 8::smallint, 2::smallint, $2)", [cse, ada]);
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
        changed_by_email: "admin@tudelft.nl",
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
      // The admin is gone, so read it as another admin.
      const reader = await createUser(db, { programme: "CSE", admin: true });
      const result = await rows(reader, "select * from public.admin_change_log()");
      expect(result).toHaveLength(4);
      expect(result[0]).toMatchObject({ kind: "visibility", changed_by_email: null, professor_id: bob, professor_name: null });
    });
  });
});
