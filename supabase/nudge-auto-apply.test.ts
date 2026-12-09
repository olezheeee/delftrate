// Tests of automatic applying (20261209000002): the switch is never on without the student's
// agreement and a minimum score, and the queue is the student's own, one row per job.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;
let job: string;

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
  job = await owner<string>("insert into nudge.jobs (title, url) values ('Intern', 'https://jobs.lever.co/acme/1') returning id");
});

afterEach(async () => {
  await db.close();
});

describe("nudge.rules for automatic applying", () => {
  it("cannot be on without the student's agreement and a minimum score", async () => {
    await rows(a, "insert into nudge.rules (auto_apply) values (false)");
    await expect(rows(a, "update nudge.rules set auto_apply = true, min_match_score = 70")).rejects.toThrow(/rules_auto_apply_accepted/);
    await expect(rows(a, "update nudge.rules set auto_apply = true, auto_apply_accepted_at = now()")).rejects.toThrow(/rules_auto_apply_minimum/);
    await rows(a, "update nudge.rules set auto_apply = true, auto_apply_accepted_at = now(), min_match_score = 70, pause_after_rejections = 5");
    expect(await rows(a, "select auto_apply, pause_after_rejections from nudge.rules")).toEqual([{ auto_apply: true, pause_after_rejections: 5 }]);
    await expect(rows(a, "update nudge.rules set min_match_score = null")).rejects.toThrow(/rules_auto_apply_minimum/);
  });

  it("bounds the run of rejections", async () => {
    await expect(rows(a, "insert into nudge.rules (pause_after_rejections) values (0)")).rejects.toThrow(/pause_after_rejections/);
    await expect(rows(a, "insert into nudge.rules (pause_after_rejections) values (21)")).rejects.toThrow(/pause_after_rejections/);
  });
});

describe("nudge.apply_queue", () => {
  it("holds one row per student and job, the student's own", async () => {
    await rows(a, "insert into nudge.apply_queue (job_id, state, score) values ($1, 'queued', 80)", [job]);
    await expect(rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'skipped')", [job])).rejects.toThrow(/apply_queue_user_id_job_id_key/);
    await rows(b, "insert into nudge.apply_queue (job_id, state, reason) values ($1, 'skipped', 'score')", [job]);
    expect(await rows(a, "select state, score, attempts from nudge.apply_queue")).toEqual([{ state: "queued", score: 80, attempts: 0 }]);
    expect((await rows(b, "update nudge.apply_queue set state = 'sent' where state = 'queued' returning id")).length).toBe(0);
    expect((await rows(b, "delete from nudge.apply_queue where state = 'queued' returning id")).length).toBe(0);
    await expect(rows(b, "insert into nudge.apply_queue (user_id, job_id, state) values ($1, $2, 'queued')", [a, job])).rejects.toThrow(/row-level security/);
  });

  it("refuses an unknown state and another student's application", async () => {
    await expect(rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'done')", [job])).rejects.toThrow(/state_check/);
    const theirs = (await rows(b, "insert into nudge.applications (title) values ('Theirs') returning id"))[0].id;
    await expect(rows(a, "insert into nudge.apply_queue (job_id, state, application_id) values ($1, 'queued', $2)", [job, theirs])).rejects.toThrow(/foreign key/);
  });

  it("keeps the row when the tracker entry is removed, and goes with the job", async () => {
    const mine = (await rows(a, "insert into nudge.applications (title, job_id) values ('Mine', $1) returning id", [job]))[0].id;
    await rows(a, "insert into nudge.apply_queue (job_id, state, application_id) values ($1, 'sent', $2)", [job, mine]);
    await rows(a, "delete from nudge.applications where id = $1", [mine]);
    expect(await rows(a, "select state, application_id from nudge.apply_queue")).toEqual([{ state: "sent", application_id: null }]);
    await db.query("delete from nudge.jobs where id = $1", [job]);
    expect(await rows(a, "select 1 from nudge.apply_queue")).toEqual([]);
  });

  it("is closed to visitors", async () => {
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.apply_queue', 'select')")).toBe(false);
  });
});
