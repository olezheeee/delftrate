// Tests of a job the student adds to the apply queue themselves (20261222000002): the limits a
// student cannot get past through the API, and that the queue's access rules cover the new
// columns.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

const MIGRATION = "20261222000002_nudge_apply_queue_added.sql";

const NONE = { added_at: null, confirmed: null, moved_up_at: null, maybe_sent_at: null, kept_out_at: null, hidden_at: null };
const AT = "2026-12-22T10:00:00.000Z";
const SOME = { added_at: new Date(AT), confirmed: ["dutch", "work_permit"], moved_up_at: new Date(AT), maybe_sent_at: new Date(AT), kept_out_at: new Date(AT), hidden_at: new Date(AT) };

let db: PGlite;
let a: string;
let b: string;
let job: string;

async function newUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  return rows[0].id;
}

async function newJob(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into nudge.jobs (title, url) values ('Intern', 'https://jobs.lever.co/acme/1') returning id",
  );
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

const read = (userId: string) =>
  rows(userId, "select added_at, confirmed, moved_up_at, maybe_sent_at, kept_out_at, hidden_at from nudge.apply_queue");

const add = (userId: string) =>
  rows(userId, `insert into nudge.apply_queue (job_id, state, added_at, confirmed, moved_up_at, maybe_sent_at, kept_out_at, hidden_at)
    values ($1, 'queued', $2, $3, $4, $4, $4, $4)`, [job, AT, SOME.confirmed, AT]);

const confirm = (userId: string, confirmed: unknown) =>
  rows(userId, "update nudge.apply_queue set confirmed = $1 returning 1", [confirmed]);

afterEach(async () => {
  await db.close();
});

describe("a job the student added to the queue", () => {
  beforeEach(async () => {
    db = await createTestDatabase();
    a = await newUser();
    b = await newUser();
    job = await newJob();
  });

  it("a student sets and clears the columns on their own row", async () => {
    await add(a);
    expect(await read(a)).toEqual([SOME]);
    await rows(a, "update nudge.apply_queue set added_at = null, confirmed = null, moved_up_at = null, maybe_sent_at = null, kept_out_at = null, hidden_at = null");
    expect(await read(a)).toEqual([NONE]);
    await rows(a, "update nudge.apply_queue set added_at = $1, confirmed = $2, moved_up_at = $1, maybe_sent_at = $1, kept_out_at = $1, hidden_at = $1", [AT, SOME.confirmed]);
    expect(await read(a)).toEqual([SOME]);
  });

  it("another student cannot read or change them", async () => {
    await add(a);
    expect(await read(b)).toEqual([]);
    expect(
      await rows(b, "update nudge.apply_queue set added_at = null, confirmed = null, moved_up_at = null, maybe_sent_at = null, kept_out_at = null, hidden_at = null returning 1"),
    ).toEqual([]);
    await expect(
      rows(b, "insert into nudge.apply_queue (user_id, job_id, state, added_at) values ($1, $2, 'queued', now())", [a, job]),
    ).rejects.toThrow(/row-level security/);
    expect(await read(a)).toEqual([SOME]);
  });

  it("gives a signed-out visitor nothing", async () => {
    await add(a);
    await expect(rows(null, "select added_at, confirmed, moved_up_at, maybe_sent_at, kept_out_at, hidden_at from nudge.apply_queue")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "update nudge.apply_queue set confirmed = null")).rejects.toThrow(/permission denied/);
    await expect(
      rows(null, "insert into nudge.apply_queue (user_id, job_id, state, added_at) values ($1, $2, 'queued', now())", [b, job]),
    ).rejects.toThrow(/permission denied/);
  });

  it("takes at most 30 confirmed requirements", async () => {
    await add(a);
    const keys = (count: number) => Array.from({ length: count }, (_, i) => `key${i}`);
    expect(await confirm(a, [])).toHaveLength(1);
    expect(await confirm(a, keys(30))).toHaveLength(1);
    await expect(confirm(a, keys(31))).rejects.toThrow(/apply_queue_confirmed_check/);
  });

  it("takes keys of 1 to 80 characters", async () => {
    await add(a);
    await confirm(a, ["x"]);
    await confirm(a, ["x".repeat(80)]);
    for (const bad of [[""], ["   "], ["x".repeat(81)], ["ok", "x".repeat(81)], [null], ["ok", null], ["a\nb"], ["a\u200Bb"]]) {
      await expect(confirm(a, bad)).rejects.toThrow(/apply_queue_confirmed_check/);
    }
    await expect(
      rows(a, "update nudge.apply_queue set confirmed = array[array['a'], array['b']]"),
    ).rejects.toThrow(/apply_queue_confirmed_check/);
  });
});

describe("a queue row from before the columns", () => {
  beforeEach(async () => {
    db = await createTestDatabase({ before: MIGRATION });
    a = await newUser();
    job = await newJob();
  });

  it("has nulls", async () => {
    await rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'queued')", [job]);
    const file = migrationFiles().find((path) => basename(path) === MIGRATION);
    await db.exec(readFileSync(file!, "utf8"));
    expect(await read(a)).toEqual([NONE]);
  });

  it("is kept out when the student had taken it out, and never added again when its turn had come", async () => {
    const other = await newJob();
    await rows(a, "insert into nudge.apply_queue (job_id, state, reason, attempts) values ($1, 'skipped', 'removed', 0), ($2, 'skipped', 'removed', 1)", [job, other]);
    const file = migrationFiles().find((path) => basename(path) === MIGRATION);
    await db.exec(readFileSync(file!, "utf8"));
    expect(await rows(a, "select attempts, kept_out_at is not null as kept, maybe_sent_at is not null as sent from nudge.apply_queue order by attempts")).toEqual([
      { attempts: 0, kept: true, sent: false },
      { attempts: 1, kept: true, sent: true },
    ]);
  });
});
