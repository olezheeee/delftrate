// Tests of LinkedIn job searches (20261210000001): a 'jobs' claim needs the risk text of version
// 3, every queued search uses one claim (deleting a row does not free it), the queue is the
// student's own to read and delete but not to write, and it goes when LinkedIn is switched off.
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

const CARDS = JSON.stringify([{ jobId: "123", title: "Data Intern", company: "Acme", location: "Delft", postedAt: null, easyApply: false }]);

// Another search of the pool is claimed with other words: a search just claimed is skipped.
const claim = async (userId: string, keywords = "software", country = "NL") =>
  (await signedIn(userId, "select allowed, skipped, used, daily_limit from nudge.claim_linkedin_job_search($1, $2)", [keywords, country]))[0] as {
    allowed: boolean;
    skipped: boolean;
    used: number;
    daily_limit: number;
  };
const add = async (userId: string, country = "NL", cards = CARDS) =>
  (await signedIn(userId, "select nudge.add_linkedin_job_read('software', $1, $2::jsonb) as id", [country, cards]))[0].id as string;
const today = () => owner<string>("select ((now() at time zone 'Europe/Amsterdam')::date)::text");

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("LinkedIn job searches", () => {
  it("needs the risk text of version 3 for a claim and for adding a search", async () => {
    await expect(claim(a)).rejects.toMatchObject({ code: "55000", message: "LinkedIn is not connected" });
    await signedIn(a, "select nudge.accept_linkedin_risk(2)");
    await expect(claim(a)).rejects.toMatchObject({ code: "55000", message: "The LinkedIn risk text of this version is not accepted" });
    await expect(add(a)).rejects.toMatchObject({ code: "55000" });
    // The other kinds still work under version 2.
    expect((await signedIn(a, "select * from nudge.claim_linkedin_read('profile')"))[0]).toMatchObject({ allowed: true });
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    expect(await claim(a)).toEqual({ allowed: true, skipped: false, used: 1, daily_limit: 10 });
  });

  it("allows 10 job searches a day", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    for (let i = 1; i <= 10; i += 1) expect(await claim(a, `search ${i}`)).toEqual({ allowed: true, skipped: false, used: i, daily_limit: 10 });
    expect(await claim(a, "search 11")).toEqual({ allowed: false, skipped: false, used: 10, daily_limit: 10 });
  });

  it("adds one search per claim, and deleting a row does not free its claim", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
    await claim(a);
    const id = await add(a);
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
    await signedIn(a, "delete from nudge.linkedin_job_reads where id = $1", [id]);
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
    await claim(a, "hardware");
    await add(a);
    expect(await owner<number>("select count(*)::int from nudge.linkedin_job_reads")).toBe(1);
  });

  // The clock: whether it is the first 15 minutes after midnight in Amsterdam.
  const setMidnight = (on: boolean) =>
    db.exec(`create or replace function nudge_private.linkedin_just_after_midnight() returns boolean language sql stable set search_path = '' as $$ select ${on} $$`);
  const added = (day: string) =>
    owner<number>("select coalesce(sum(reads), 0)::int from nudge_private.linkedin_reads where user_id = $1 and day = $2::date and kind = 'jobs_added'", [a, day]);

  it("does not let yesterday's unused claims add to today's limit later in the day", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    const day = await today();
    await db.query("insert into nudge_private.linkedin_reads (user_id, day, kind, reads) values ($1, $2::date - 1, 'jobs', 10)", [a, day]);
    await setMidnight(false);
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
  });

  it("uses yesterday's unused claim first just after midnight, charged to yesterday", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    const day = await today();
    const yesterday = await owner<string>("select ($1::date - 1)::text", [day]);
    await db.query("insert into nudge_private.linkedin_reads (user_id, day, kind, reads) values ($1, $2::date, 'jobs', 1)", [a, yesterday]);
    await setMidnight(true);
    await claim(a);
    await add(a);
    expect(await added(yesterday)).toBe(1);
    expect(await added(day)).toBe(0);
    // Yesterday's claim is used now; today's claim is next, and then nothing.
    await add(a);
    expect(await added(day)).toBe(1);
    await expect(add(a)).rejects.toMatchObject({ code: "54000" });
  });

  it("says when the queue is full, apart from a used-up claim", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await db.query(
      "insert into nudge.linkedin_job_reads (user_id, keywords, country, cards) select $1, 'x', 'NL', '[]'::jsonb from generate_series(1, 2000)",
      [a],
    );
    await claim(a);
    await expect(add(a)).rejects.toMatchObject({ code: "53400" });
    // Nothing was used: once there is room, the same claim works.
    await db.query("delete from nudge.linkedin_job_reads where ctid in (select ctid from nudge.linkedin_job_reads limit 1)");
    await add(a);
  });

  it("refuses control and direction characters in the keywords", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await claim(a);
    for (const bad of ["a\u0007b", "x\u202ey"]) {
      await expect(signedIn(a, "select nudge.add_linkedin_job_read($1, 'NL', '[]'::jsonb)", [bad])).rejects.toMatchObject({ code: "22023" });
    }
    await signedIn(a, "select nudge.add_linkedin_job_read('', 'NL', '[]'::jsonb)");
  });

  it("checks the search it adds", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await claim(a);
    await expect(add(a, "US")).rejects.toMatchObject({ code: "22023" });
    await expect(add(a, "NL", '{"not": "an array"}')).rejects.toMatchObject({ code: "22023" });
    await expect(add(a, "NL", JSON.stringify(Array.from({ length: 61 }, () => ({}))))).rejects.toMatchObject({ code: "22023" });
    await expect(
      signedIn(a, "select nudge.add_linkedin_job_read($1, 'NL', '[]'::jsonb)", ["x".repeat(101)]),
    ).rejects.toMatchObject({ code: "22023" });
    // The failed calls used nothing.
    await add(a, "NL", "[]");
  });

  it("is the student's own to read and delete, but not to write, and hides the cards and the result", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await claim(a);
    const id = await add(a);
    await db.query("update nudge.linkedin_job_reads set result = 'ingest failed: internal' where id = $1", [id]);
    expect(await signedIn(a, "select id, keywords, country from nudge.linkedin_job_reads")).toEqual([{ id, keywords: "software", country: "NL" }]);
    await expect(signedIn(a, "select cards from nudge.linkedin_job_reads")).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "select result from nudge.linkedin_job_reads")).rejects.toThrow(/permission denied/);
    expect(await signedIn(b, "select id from nudge.linkedin_job_reads")).toEqual([]);
    await expect(
      signedIn(a, "insert into nudge.linkedin_job_reads (keywords, country, cards) values ('x', 'NL', '[]')"),
    ).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "update nudge.linkedin_job_reads set keywords = 'x'")).rejects.toThrow(/permission denied/);
    expect(await signedIn(b, "delete from nudge.linkedin_job_reads returning id")).toEqual([]);
    expect(await signedIn(a, "delete from nudge.linkedin_job_reads returning id")).toEqual([{ id }]);
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.linkedin_job_reads', 'select, insert, update, delete')")).toBe(false);
  });

  it("goes when LinkedIn is switched off", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(3)");
    await claim(a);
    await add(a);
    await signedIn(a, "select nudge.switch_off_linkedin()");
    expect(await owner<number>("select count(*)::int from nudge.linkedin_job_reads")).toBe(0);
  });
});
