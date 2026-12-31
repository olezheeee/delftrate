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
  // Filled without the trigger, which counts the student's rows at every insert.
  async function fill(userId: string, count: number): Promise<void> {
    await db.exec("alter table nudge.apply_queue disable trigger cap_rows_per_student");
    await db.query("insert into nudge.apply_queue (user_id, state) select $1, 'skipped' from generate_series(1, $2::integer)", [userId, count]);
    await db.exec("alter table nudge.apply_queue enable trigger cap_rows_per_student");
  }
  const add = (userId: string) => rows(userId, "insert into nudge.apply_queue (state) values ('queued') returning id");

  it("takes a student's 10000th row and refuses the next, also from the worker", async () => {
    await fill(a, 9999);
    const [{ id }] = await add(a);
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
    await expect(db.query("insert into nudge.apply_queue (user_id, state) values ($1, 'queued')", [a])).rejects.toMatchObject({ code: "54000" });
    // Another student is not held back, and a row that is there can still change or go.
    await add(b);
    await rows(a, "update nudge.apply_queue set state = 'skipped', reason = 'removed' where id = $1", [id]);
    await rows(a, "delete from nudge.apply_queue where id = $1", [id]);
    await add(a);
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
