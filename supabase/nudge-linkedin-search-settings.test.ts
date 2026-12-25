// Tests of the LinkedIn search settings and unlimited mode (20261224000001): a student saves
// roles and countries (null = follow the profile) and accepts the warning of unlimited mode only
// through the functions, reads only their own row, has 1000 job searches a day instead of 10
// while unlimited mode is on, and loses the row when LinkedIn is switched off.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// Runs a query as a signed-in student whose access token belongs to a live session.
async function signedIn(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  const sessionId = await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const newStudent = () => owner<string>("insert into auth.users default values returning id");
const accept = (userId: string, version = 3) => signedIn(userId, "select nudge.accept_linkedin_risk($1)", [version]);
const save = (userId: string, roles: (string | null)[] | null, countries: (string | null)[] | null) =>
  signedIn(userId, "select nudge.save_linkedin_search_settings($1::text[], $2::text[])", [roles, countries]);
const unlimited = (userId: string, on: boolean | null, version: number | null = 2) =>
  signedIn(userId, "select nudge.set_linkedin_unlimited($1, $2)", [on, version]);
const settings = async (userId: string) =>
  (await signedIn(userId, "select roles, countries, unlimited_accepted_at, unlimited_text_version from nudge.linkedin_search_settings"))[0];
const claim = async (userId: string, keywords: string) =>
  (await signedIn(userId, "select allowed, used, daily_limit from nudge.claim_linkedin_job_search($1, 'NL')", [keywords]))[0];
const jobsToday = async (userId: string) =>
  (await signedIn(userId, "select used, daily_limit from nudge.linkedin_reads_today() where kind = 'jobs'"))[0];
const setUsed = (userId: string, reads: number) =>
  db.query(
    "insert into nudge_private.linkedin_reads (user_id, day, kind, reads) values ($1, (now() at time zone 'Europe/Amsterdam')::date, 'jobs', $2) " +
      "on conflict (user_id, day, kind) do update set reads = excluded.reads",
    [userId, reads],
  );
const log = async () =>
  (await db.query<Row>("select user_id, actor, action, subject_type, details from nudge.activity_log where action like 'linkedin_unlimited%' order by id")).rows;

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newStudent();
  b = await newStudent();
  await accept(a);
  await accept(b);
});

afterEach(async () => {
  await db.close();
});

describe("save_linkedin_search_settings", () => {
  it("saves and reads back, and null follows the profile again", async () => {
    expect(await settings(a)).toBeUndefined();
    await save(a, ["Data Science", "C++ developer"], ["DE", "NL"]);
    expect(await settings(a)).toEqual({
      roles: ["Data Science", "C++ developer"],
      countries: ["DE", "NL"],
      unlimited_accepted_at: null,
      unlimited_text_version: null,
    });
    await save(a, null, ["BE"]);
    expect(await settings(a)).toMatchObject({ roles: null, countries: ["BE"] });
    await save(a, null, null);
    expect(await settings(a)).toMatchObject({ roles: null, countries: null });
  });

  it("accepts the largest lists and does not touch unlimited mode", async () => {
    await unlimited(a, true);
    const roles = Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(100, "x"));
    const countries = ["NL", "BE", "DE", "AT", "CH", "FR", "ES", "IT", "PL", "GB"];
    await save(a, roles, countries);
    const row = await settings(a);
    expect(row).toMatchObject({ roles, countries, unlimited_text_version: 2 });
    expect(row.unlimited_accepted_at).toBeInstanceOf(Date);
  });

  it("refuses invalid roles and countries and stores nothing", async () => {
    const badRoles: (string | null)[][] = [
      [],
      Array.from({ length: 21 }, (_, i) => `r${i}`),
      [""],
      [null],
      ["x".repeat(101)],
      [" data"],
      ["data "],
      ["data\n"],
      ["a\u0007b"],
      ["x\u202ey"],
      ["Data  Science", "data science"],
    ];
    for (const roles of badRoles) await expect(save(a, roles, null), JSON.stringify(roles)).rejects.toMatchObject({ code: "22023" });
    for (const countries of [[], ["US"], ["nl"], [null], ["NL", "NL"]]) {
      await expect(save(a, null, countries), JSON.stringify(countries)).rejects.toMatchObject({ code: "22023" });
    }
    await expect(signedIn(a, "select nudge.save_linkedin_search_settings('{{a},{b}}'::text[], null)")).rejects.toMatchObject({ code: "22023" });
    expect(await settings(a)).toBeUndefined();
  });

  it("needs a signed-in student who connected LinkedIn under version 3", async () => {
    for (const call of ["save_linkedin_search_settings(null, null)", "set_linkedin_unlimited(true, 1)", "set_linkedin_unlimited(false, 1)"]) {
      await expect(db.query(`select nudge.${call}`)).rejects.toMatchObject({ code: "28000" });
    }
    const c = await newStudent();
    await expect(save(c, null, null)).rejects.toMatchObject({ code: "55000" });
    await expect(unlimited(c, true)).rejects.toMatchObject({ code: "55000" });
    await accept(c, 2);
    await expect(save(c, null, null)).rejects.toMatchObject({ code: "55000" });
    await expect(unlimited(c, true)).rejects.toMatchObject({ code: "55000" });
  });
});

describe("access", () => {
  it("lets a student read only their own row and write none", async () => {
    await save(a, ["data"], null);
    expect(await settings(b)).toBeUndefined();
    await save(b, ["hardware"], null);
    expect(await settings(a)).toMatchObject({ roles: ["data"] });
    for (const sql of [
      "insert into nudge.linkedin_search_settings (user_id) values (auth.uid())",
      "update nudge.linkedin_search_settings set unlimited_accepted_at = now(), unlimited_text_version = 1",
      "delete from nudge.linkedin_search_settings",
      "select nudge_private.linkedin_jobs_limit(auth.uid())",
      "select nudge_private.linkedin_unlimited_text_version()",
    ]) {
      await expect(signedIn(a, sql), sql).rejects.toThrow(/permission denied/);
    }
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.linkedin_search_settings', 'select, insert, update, delete')")).toBe(false);
    for (const fn of ["nudge.save_linkedin_search_settings(text[], text[])", "nudge.set_linkedin_unlimited(boolean, integer)"]) {
      expect(await owner<boolean>("select has_function_privilege('anon', $1, 'execute')", [fn])).toBe(false);
    }
  });
});

describe("set_linkedin_unlimited", () => {
  it("needs the current version to switch on", async () => {
    for (const version of [null, 0, 1, 3]) await expect(unlimited(a, true, version)).rejects.toMatchObject({ code: "22023" });
    await expect(unlimited(a, null)).rejects.toMatchObject({ code: "22023" });
    expect(await settings(a)).toBeUndefined();
    expect(await log()).toEqual([]);
  });

  it("records the acceptance and switching off once each, and keeps the other settings", async () => {
    await unlimited(a, false, null);
    expect(await log()).toEqual([]);
    await save(a, ["data"], ["NL"]);
    await unlimited(a, true);
    const first = await settings(a);
    expect(first.unlimited_accepted_at).toBeInstanceOf(Date);
    await unlimited(a, true);
    expect(await settings(a)).toEqual(first);
    await unlimited(a, false, null);
    await unlimited(a, false);
    expect(await settings(a)).toEqual({ roles: ["data"], countries: ["NL"], unlimited_accepted_at: null, unlimited_text_version: null });
    expect(await log()).toEqual([
      { user_id: a, actor: "student", action: "linkedin_unlimited_accepted", subject_type: "linkedin", details: { version: 2 } },
      { user_id: a, actor: "student", action: "linkedin_unlimited_switched_off", subject_type: "linkedin", details: null },
    ]);
  });

  it("raises the limit of job searches to 1000, for that student only", async () => {
    await unlimited(a, true);
    expect(await jobsToday(a)).toEqual({ used: 0, daily_limit: 1000 });
    expect(await jobsToday(b)).toEqual({ used: 0, daily_limit: 10 });
    expect(await claim(b, "other")).toEqual({ allowed: true, used: 1, daily_limit: 10 });
    await setUsed(a, 999);
    expect(await claim(a, "last")).toEqual({ allowed: true, used: 1000, daily_limit: 1000 });
    expect(await claim(a, "one more")).toEqual({ allowed: false, used: 1000, daily_limit: 1000 });
    // The other kinds keep their limits.
    expect(await signedIn(a, "select daily_limit from nudge.linkedin_reads_today() where kind = 'profile'")).toEqual([{ daily_limit: 5 }]);
  });

  it("is back to 10 after switching off, also for a student who already used more", async () => {
    await unlimited(a, true);
    await setUsed(a, 39);
    expect(await claim(a, "forty")).toEqual({ allowed: true, used: 40, daily_limit: 1000 });
    await unlimited(a, false);
    expect(await claim(a, "forty one")).toEqual({ allowed: false, used: 10, daily_limit: 10 });
    expect(await jobsToday(a)).toEqual({ used: 40, daily_limit: 10 });
  });

  it("does not count an acceptance of another version of the warning", async () => {
    await unlimited(a, true);
    await db.exec("create or replace function nudge_private.linkedin_unlimited_text_version() returns integer language sql immutable set search_path = '' as $$ select 3 $$");
    expect(await jobsToday(a)).toEqual({ used: 0, daily_limit: 10 });
    await unlimited(a, true, 3);
    expect(await jobsToday(a)).toEqual({ used: 0, daily_limit: 1000 });
  });
});

describe("switching LinkedIn off", () => {
  it("removes the settings and the acceptance", async () => {
    await save(a, ["data"], ["NL"]);
    await unlimited(a, true);
    await save(b, ["hardware"], null);
    await signedIn(a, "select nudge.switch_off_linkedin()");
    expect(await owner<number>("select count(*)::int from nudge.linkedin_search_settings where user_id = $1", [a])).toBe(0);
    expect(await settings(b)).toMatchObject({ roles: ["hardware"] });
    await accept(a);
    expect(await settings(a)).toBeUndefined();
    expect(await jobsToday(a)).toEqual({ used: 0, daily_limit: 10 });
  });
});

describe("the queue", () => {
  it("holds 2000 rows per student, whoever inserts them", async () => {
    const insert = (n: number) =>
      db.query("insert into nudge.linkedin_job_reads (user_id, keywords, country, cards) select $1, 'x', 'NL', '[]'::jsonb from generate_series(1, $2::int)", [a, n]);
    await insert(1999);
    await claim(a, "software");
    await claim(a, "hardware");
    const add = () => signedIn(a, "select nudge.add_linkedin_job_read('software', 'NL', '[]'::jsonb)");
    await add();
    await expect(add()).rejects.toMatchObject({ code: "53400" });
    await expect(insert(1)).rejects.toMatchObject({ code: "54000" });
  });
});
