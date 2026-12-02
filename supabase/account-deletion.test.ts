// Tests of public.delete_own_account(). Run against the real migrations in PGlite.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let course: string;
let ada: string;
let leaver: string;
let stayer: string;
let admin: string;
let otherAdmin: string;

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

const rate = (userId: string, value: number) =>
  rows(userId, "select public.submit_rating($1, $2, $3, $3, $3, $3, $3, $3)", [course, ada, value]);

const deleteAccount = (userId: string | null) => rows(userId, "select public.delete_own_account()");

const count = (table: string, userId?: string) =>
  one<number>(
    `select count(*)::int from ${table}` + (userId ? " where " + (table === "auth.users" || table === "public.profiles" ? "id" : "user_id") + " = $1" : ""),
    userId ? [userId] : [],
  );

beforeEach(async () => {
  db = await createTestDatabase();
  course = await one(
    "insert into public.courses (code, name, programme_id, year) values ('CSE1', 'Algorithms', 'CSE', 1) returning id",
  );
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [course, ada]);
  leaver = await createUser(db, { programme: "CSE", year: 2 });
  stayer = await createUser(db, { programme: "CSE", year: 2 });
  admin = await createUser(db, { programme: "CSE", year: 2, admin: true });
  otherAdmin = await createUser(db, { programme: "CSE", year: 2, admin: true });
});

afterEach(async () => {
  await db.close();
});

describe("delete_own_account()", () => {
  it("removes the account, the profile and every rating of that user, and nothing of others", async () => {
    await rate(leaver, 4);
    await rate(stayer, 6);
    expect(await count("public.subject_ratings")).toBe(2);
    expect(await count("public.professor_ratings")).toBe(2);

    await deleteAccount(leaver);

    expect(await count("auth.users", leaver)).toBe(0);
    expect(await count("public.profiles", leaver)).toBe(0);
    expect(await count("public.subject_ratings", leaver)).toBe(0);
    expect(await count("public.professor_ratings", leaver)).toBe(0);
    expect(await count("auth.users", stayer)).toBe(1);
    expect(await count("public.profiles", stayer)).toBe(1);
    expect(await count("public.subject_ratings", stayer)).toBe(1);
    expect(await count("public.professor_ratings", stayer)).toBe(1);
  });

  it("removes the part ratings of the user, and leaves those of others and their course ratings", async () => {
    // A second course, with two parts, rated per part by both students.
    const split = await one<string>(
      "insert into public.courses (code, name, programme_id, year) values ('CSE2', 'Physics', 'CSE', 1) returning id",
    );
    await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2)", [split, ada]);
    const part = (name: string, position: number) =>
      one<string>(
        "insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id",
        [split, name, position],
      );
    const parts = [await part("A", 1), await part("B", 2)];
    const ratePart = (userId: string, value: number) =>
      rows(
        userId,
        "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $4::numeric[], $4::numeric[], 5, 5, 5)",
        [split, ada, parts, [value, value]],
      );
    await ratePart(leaver, 3);
    await ratePart(stayer, 7);
    expect(await count("public.part_ratings")).toBe(4);

    // The delete trigger of part_ratings runs on the cascade and must not stop the delete.
    await deleteAccount(leaver);

    expect(await count("auth.users", leaver)).toBe(0);
    expect(await count("public.part_ratings", leaver)).toBe(0);
    expect(await count("public.subject_ratings", leaver)).toBe(0);
    expect(await count("public.part_ratings", stayer)).toBe(2);
    const kept = (
      await db.query<Row>("select difficulty from public.subject_ratings where user_id = $1 and course_id = $2", [
        stayer,
        split,
      ])
    ).rows;
    expect(kept.map((r) => Number(r.difficulty))).toEqual([7]);
  });

  it("removes the leaver's entries from the Supabase audit log, and only theirs", async () => {
    // The test database has no Supabase audit log, so make a minimal one when it is missing.
    await db.exec(`create table if not exists auth.audit_log_entries (
      id uuid, payload json, created_at timestamptz, ip_address varchar(64) default ''
    )`);
    await db.query(
      `insert into auth.audit_log_entries (id, payload, created_at) values
        (gen_random_uuid(), $1::json, now()),
        (gen_random_uuid(), $2::json, now()),
        (gen_random_uuid(), $3::json, now())`,
      [
        JSON.stringify({ actor_id: leaver, action: "login" }),
        JSON.stringify({ action: "user_signedup", traits: { user_id: leaver, provider: "email" } }),
        JSON.stringify({ actor_id: stayer, action: "login" }),
      ],
    );

    await deleteAccount(leaver);

    const left = await db.query<{ payload: { actor_id: string } }>("select payload from auth.audit_log_entries");
    expect(left.rows).toHaveLength(1);
    expect(left.rows[0].payload.actor_id).toBe(stayer);
  });

  it("lowers the vote counts and averages of the course", async () => {
    await rate(leaver, 2);
    await rate(stayer, 6);
    const before = (await rows(admin, "select * from public.course_subject_stats($1)", [course]))[0];
    expect(before.votes).toBe(2);
    expect(Number(before.difficulty)).toBe(4);

    await deleteAccount(leaver);

    const after = (await rows(admin, "select * from public.course_subject_stats($1)", [course]))[0];
    expect(after.votes).toBe(1);
    expect(Number(after.difficulty)).toBe(6);
    const professor = (
      await rows(admin, "select * from public.course_professor_stats($1) where professor_id = $2", [course, ada])
    )[0];
    expect(professor.engagement_votes).toBe(1);
    // The private vote counts record the deleted values as gone.
    expect(
      await one<number>("select coalesce(sum(votes_out), 0)::int from private.rating_counts where value = 2"),
    ).toBeGreaterThan(0);
  });

  it("keeps an admin's log entries but drops the link to the deleted account", async () => {
    await rows(admin, "update public.professors set hidden = true where id = $1", [ada]);
    expect(await one("select count(*)::int from public.professor_visibility_changes where changed_by = $1", [admin])).toBe(1);

    await deleteAccount(admin);

    expect(await one("select count(*)::int from public.professor_visibility_changes")).toBe(1);
    expect(await one("select count(*)::int from public.professor_visibility_changes where changed_by is null")).toBe(1);
    expect(await count("auth.users", admin)).toBe(0);
  });

  it("is refused for a signed-out visitor", async () => {
    await expect(deleteAccount(null)).rejects.toThrow(/permission denied/);
  });

  it("raises the sign-in message when there is no user id", async () => {
    // Called as the owner with no claims: the function itself refuses.
    await expect(db.query("select public.delete_own_account()")).rejects.toThrow("Sign in to delete your account.");
  });

  it("cannot be executed by anon", async () => {
    expect(
      await one<boolean>("select has_function_privilege('anon', 'public.delete_own_account()', 'execute')"),
    ).toBe(false);
    expect(
      await one<boolean>("select has_function_privilege('authenticated', 'public.delete_own_account()', 'execute')"),
    ).toBe(true);
  });

  it("refuses the last admin, and keeps the account", async () => {
    await db.query("update public.profiles set is_admin = false where id = $1", [otherAdmin]);
    await expect(deleteAccount(admin)).rejects.toThrow(/last admin/);
    expect(await count("auth.users", admin)).toBe(1);
  });

  it("allows an admin when another admin exists", async () => {
    await deleteAccount(admin);
    expect(await count("auth.users", admin)).toBe(0);
    expect(await count("auth.users", otherAdmin)).toBe(1);
  });
});

describe("own_account_deletion_refusal()", () => {
  const refusal = (userId: string | null) =>
    rows(userId, "select public.own_account_deletion_refusal() as r").then((r) => r[0].r);

  it("is null for an account that delete_own_account would delete", async () => {
    expect(await refusal(leaver)).toBeNull();
    expect(await refusal(admin)).toBeNull();
  });

  it("gives the last admin the same message as delete_own_account, and changes nothing", async () => {
    await db.query("update public.profiles set is_admin = false where id = $1", [otherAdmin]);
    const message = await refusal(admin);
    expect(message).toBe(
      "You are the last admin, so your account cannot be deleted. Make another account an admin first.",
    );
    await expect(deleteAccount(admin)).rejects.toThrow(message as string);
    expect(await count("auth.users", admin)).toBe(1);
  });

  it("gives the sign-in message when there is no user id", async () => {
    expect(await one("select public.own_account_deletion_refusal()")).toBe("Sign in to delete your account.");
  });

  it("can be executed by authenticated only, and the shared rule not at all through the API", async () => {
    const can = (role: string, fn: string) =>
      one<boolean>("select has_function_privilege($1, $2, 'execute')", [role, fn]);
    expect(await can("anon", "public.own_account_deletion_refusal()")).toBe(false);
    expect(await can("authenticated", "public.own_account_deletion_refusal()")).toBe(true);
    expect(await can("anon", "private.account_deletion_refusal(uuid)")).toBe(false);
    expect(await can("authenticated", "private.account_deletion_refusal(uuid)")).toBe(false);
  });

  it("keeps the error codes of delete_own_account", async () => {
    await db.query("update public.profiles set is_admin = false where id = $1", [otherAdmin]);
    await expect(deleteAccount(admin)).rejects.toMatchObject({ code: "P0001" });
    await expect(db.query("select public.delete_own_account()")).rejects.toMatchObject({ code: "42501" });
  });
});
