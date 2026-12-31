// Tests of the fixes from the release review of 31 December (20261231000001).
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// Runs a query as a signed-in student with the access token of the given session.
async function withSession(userId: string, sessionId: string, sql: string): Promise<Row[]> {
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql)).rows;
  });
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("the apply queue", () => {
  let linkedin: string;
  let next = 0;
  const job = () => {
    next += 1;
    return owner<string>("insert into nudge.jobs (source_id, external_id, title) values ($1, $2, 'Job') returning id", [linkedin, String(4100000000 + next)]);
  };
  const count = (userId: string) => owner<number>("select count(*)::integer from nudge.apply_queue where user_id = $1", [userId]);

  beforeEach(async () => {
    linkedin = await owner<string>("insert into nudge.job_sources (slug, name, kind) values ('linkedin', 'linkedin', 'scraper') returning id");
  });

  it("takes no row without a job, from a student or the worker", async () => {
    await expect(rows(a, "insert into nudge.apply_queue (state) values ('queued')")).rejects.toMatchObject({ code: "23502" });
    await expect(db.query("insert into nudge.apply_queue (user_id, state) values ($1, 'queued')", [a])).rejects.toMatchObject({ code: "23502" });
    // One statement for many jobs, as the Nudge site adds them: none goes in when one has no job.
    const id = await job();
    await expect(rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'queued'), (null, 'queued')", [id])).rejects.toMatchObject({ code: "23502" });
    expect(await count(a)).toBe(0);
  });

  it("takes a job once per student, again and again without a new row", async () => {
    const id = await job();
    const add = (userId: string) =>
      rows(userId, "insert into nudge.apply_queue (job_id, state) values ($1, 'queued') on conflict (user_id, job_id) do nothing", [id]);
    await add(a);
    await add(a);
    await add(b);
    expect(await count(a)).toBe(1);
    expect(await count(b)).toBe(1);
  });

  it("lets nobody empty the job of a row while the job is there", async () => {
    const id = await job();
    const other = await job();
    await rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'queued')", [id]);
    await expect(rows(a, "update nudge.apply_queue set job_id = null")).rejects.toMatchObject({ code: "23502" });
    await expect(db.query("update nudge.apply_queue set job_id = null where user_id = $1", [a])).rejects.toMatchObject({ code: "23502" });
    // Everything else about the row can change, its job too.
    await rows(a, "update nudge.apply_queue set state = 'skipped', reason = 'removed'");
    await rows(a, "update nudge.apply_queue set job_id = $1", [other]);
    expect(await count(a)).toBe(1);
  });

  it("keeps the row of a job that is deleted, without its job", async () => {
    const id = await job();
    await rows(a, "insert into nudge.apply_queue (job_id, state) values ($1, 'sent')", [id]);
    await db.query("delete from nudge.jobs where id = $1", [id]);
    expect(await rows(a, "select job_id, state from nudge.apply_queue")).toEqual([{ job_id: null, state: "sent" }]);
    // Such a row can still change and go.
    await rows(a, "update nudge.apply_queue set state = 'skipped', reason = 'removed'");
    await rows(a, "delete from nudge.apply_queue");
    expect(await count(a)).toBe(0);
  });
});

describe("linkedin_link_rests", () => {
  it("answers a live session only", async () => {
    const linkedin = await owner<string>("insert into nudge.job_sources (slug, name, kind) values ('linkedin', 'linkedin', 'scraper') returning id");
    const job = await owner<string>("insert into nudge.jobs (source_id, external_id, title) values ($1, '4000000001', 'Job') returning id", [linkedin]);
    await db.query("insert into nudge.apply_queue (user_id, job_id, state) values ($1, $2, 'queued')", [a, job]);
    await db.query("insert into nudge_private.linkedin_link_looks (job_id, user_id) values ($1, $2)", [job, a]);
    const session = await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [a]);
    const rests = async (userId: string, sessionId: string) => (await withSession(userId, sessionId, "select nudge.linkedin_link_rests() as list"))[0].list;

    expect(await rests(a, session)).toEqual([job]);
    // Another student's session, and a token that names no session of this student.
    expect(await rests(b, await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [b]))).toEqual([]);
    expect(await rests(b, session)).toEqual([]);
    expect((await rows(a, "select nudge.linkedin_link_rests() as list"))[0].list).toEqual([]);
    // Ended: the session is gone, the access token is still good for a while.
    await db.query("delete from auth.sessions where id = $1", [session]);
    expect(await rests(a, session)).toEqual([]);
  });
});
