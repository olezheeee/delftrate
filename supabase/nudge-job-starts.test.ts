// Tests of when a job starts (20261222000003): the period is whole or absent, and students can
// read it and not write it.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

const MIGRATION = "20261222000003_nudge_job_starts.sql";

const NONE = { starts_from: null, starts_to: null };

let db: PGlite;
let a: string;

async function newUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// As the owner of the database, which skips the access rules like the service role does.
const newJob = (from: string | null = null, to: string | null = null) =>
  db.query("insert into nudge.jobs (title, starts_from, starts_to) values ('Intern', $1, $2)", [from, to]);

// As text, so that no time zone moves a date.
const READ = "select starts_from::text as starts_from, starts_to::text as starts_to from nudge.jobs";

afterEach(async () => {
  await db.close();
});

describe("when a job starts", () => {
  beforeEach(async () => {
    db = await createTestDatabase();
    a = await newUser();
  });

  it("takes nothing, one day or a period", async () => {
    await newJob();
    await newJob("2027-02-01", "2027-02-01");
    await newJob("2027-06-01", "2027-08-31");
    const { rows: stored } = await db.query<Row>(`${READ} order by nudge.jobs.starts_from nulls first`);
    expect(stored).toEqual([
      NONE,
      { starts_from: "2027-02-01", starts_to: "2027-02-01" },
      { starts_from: "2027-06-01", starts_to: "2027-08-31" },
    ]);
  });

  it("knows by itself whether there is a start", async () => {
    await newJob();
    await newJob("2027-06-01", "2027-08-31");
    const known = async () => (await db.query<{ has_start: boolean }>("select has_start from nudge.jobs order by has_start desc")).rows.map((r) => r.has_start);
    expect(await known()).toEqual([true, false]);
    await db.query("update nudge.jobs set starts_from = null, starts_to = null");
    expect(await known()).toEqual([false, false]);
  });

  it("refuses one end without the other", async () => {
    await expect(newJob("2027-02-01", null)).rejects.toThrow(/jobs_starts_check/);
    await expect(newJob(null, "2027-02-01")).rejects.toThrow(/jobs_starts_check/);
    await newJob("2027-02-01", "2027-02-28");
    await expect(db.query("update nudge.jobs set starts_to = null")).rejects.toThrow(/jobs_starts_check/);
    await expect(db.query("update nudge.jobs set starts_from = null")).rejects.toThrow(/jobs_starts_check/);
  });

  it("refuses a period that ends before it begins", async () => {
    await expect(newJob("2027-02-02", "2027-02-01")).rejects.toThrow(/jobs_starts_check/);
  });

  it("a signed-in student reads it", async () => {
    await newJob("2027-06-01", "2027-08-31");
    expect(await rows(a, READ)).toEqual([{ starts_from: "2027-06-01", starts_to: "2027-08-31" }]);
  });

  it("a student cannot write it", async () => {
    await newJob("2027-06-01", "2027-08-31");
    await expect(rows(a, "update nudge.jobs set starts_from = null, starts_to = null")).rejects.toThrow(/permission denied/);
    await expect(
      rows(a, "insert into nudge.jobs (title, starts_from, starts_to) values ('Intern', '2027-01-01', '2027-01-01')"),
    ).rejects.toThrow(/permission denied/);
    expect(await rows(a, READ)).toEqual([{ starts_from: "2027-06-01", starts_to: "2027-08-31" }]);
  });

  it("gives a signed-out visitor nothing", async () => {
    await newJob("2027-06-01", "2027-08-31");
    await expect(rows(null, READ)).rejects.toThrow(/permission denied/);
  });
});

describe("a job from before the columns", () => {
  beforeEach(async () => {
    db = await createTestDatabase({ before: MIGRATION });
    a = await newUser();
  });

  it("has nulls", async () => {
    await db.query("insert into nudge.jobs (title) values ('Intern')");
    const file = migrationFiles().find((path) => basename(path) === MIGRATION);
    await db.exec(readFileSync(file!, "utf8"));
    expect(await rows(a, READ)).toEqual([NONE]);
  });
});
