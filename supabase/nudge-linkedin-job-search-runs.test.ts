// Tests of the shared pool of LinkedIn job searches (20261221000003): a search that anyone ran
// recently is skipped without counting a claim, a claim whose read never arrived is free again
// after 15 minutes, only the student who claimed a search marks it as stored (under the same
// words), and students cannot read the run table.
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

type Claim = { allowed: boolean; skipped: boolean; used: number; daily_limit: number; last_run_at: Date | null };

const CARDS = JSON.stringify([{ jobId: "123", title: "Data Intern", company: "Acme", location: "Delft", postedAt: null, easyApply: false }]);

const claim = async (userId: string, keywords = "software", country = "NL") =>
  (await signedIn(userId, "select * from nudge.claim_linkedin_job_search($1, $2)", [keywords, country]))[0] as Claim;
const add = async (userId: string, keywords = "software", country = "NL") =>
  (await signedIn(userId, "select nudge.add_linkedin_job_read($1, $2, $3::jsonb) as id", [keywords, country, CARDS]))[0].id as string;
const lastRuns = (userId: string, keywords: string[], countries: string[]) =>
  signedIn(userId, "select * from nudge.linkedin_job_search_last_runs($1::text[], $2::text[])", [keywords, countries]);
const usedToday = async (userId: string) =>
  owner<number>(
    "select coalesce(sum(reads), 0)::int from nudge_private.linkedin_reads where user_id = $1 and kind = 'jobs' and day = (now() at time zone 'Europe/Amsterdam')::date",
    [userId],
  );
const accept = async (userId: string, version = 3) => signedIn(userId, "select nudge.accept_linkedin_risk($1)", [version]);
const run = (key = "software", country = "NL") =>
  db.query<Row>("select * from nudge_private.linkedin_job_search_runs where keywords_key = $1 and country = $2", [key, country]).then((r) => r.rows[0]);

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
  await accept(a);
  await accept(b);
});

afterEach(async () => {
  await db.close();
});

describe("claim_linkedin_read and 'jobs'", () => {
  it("refuses 'jobs' and still works for the other kinds", async () => {
    await expect(signedIn(a, "select * from nudge.claim_linkedin_read('jobs')")).rejects.toMatchObject({ code: "22023" });
    expect((await signedIn(a, "select * from nudge.claim_linkedin_read('profile')"))[0]).toEqual({ allowed: true, used: 1, daily_limit: 5 });
    await expect(signedIn(a, "select * from nudge.claim_linkedin_read('nonsense')")).rejects.toMatchObject({ code: "22023" });
  });
});

describe("claim_linkedin_job_search", () => {
  it("checks who asks and what", async () => {
    await expect(db.query("select * from nudge.claim_linkedin_job_search('x', 'NL')")).rejects.toMatchObject({ code: "28000" });
    await expect(claim(a, "x", "US")).rejects.toMatchObject({ code: "22023" });
    await expect(claim(a, "x", "nl")).rejects.toMatchObject({ code: "22023" });
    await expect(claim(a, "x".repeat(101))).rejects.toMatchObject({ code: "22023" });
    await expect(claim(a, "a\u0007b")).rejects.toMatchObject({ code: "22023" });
    await expect(signedIn(a, "select * from nudge.claim_linkedin_job_search(null, 'NL')")).rejects.toMatchObject({ code: "22023" });
    const c = await owner<string>("insert into auth.users default values returning id");
    await expect(claim(c)).rejects.toMatchObject({ code: "55000", message: "LinkedIn is not connected" });
    await accept(c, 2);
    await expect(claim(c)).rejects.toMatchObject({ code: "55000", message: "The LinkedIn risk text of this version is not accepted" });
    // The failed calls counted and marked nothing.
    expect(await usedToday(a)).toBe(0);
    expect(await owner<number>("select count(*)::int from nudge_private.linkedin_job_search_runs")).toBe(0);
  });

  it("allows a first claim, and skips the same search of another student once it is stored", async () => {
    expect(await claim(a)).toEqual({ allowed: true, skipped: false, used: 1, daily_limit: 10, last_run_at: null });
    await add(a);
    // Other case and extra spaces are the same search.
    const second = await claim(b, "  SOFTWARE   ");
    expect(second).toMatchObject({ allowed: false, skipped: true, used: 0, daily_limit: 10 });
    expect(second.last_run_at).toBeInstanceOf(Date);
    expect(await usedToday(b)).toBe(0);
    // Another country or other words are other searches.
    expect(await claim(b, "software", "BE")).toMatchObject({ allowed: true, skipped: false, used: 1 });
    expect(await claim(b, "hardware")).toMatchObject({ allowed: true, skipped: false, used: 2 });
  });

  it("reports the student's own count when it skips", async () => {
    await claim(b, "hardware");
    await claim(a);
    expect(await claim(b)).toMatchObject({ allowed: false, skipped: true, used: 1 });
  });

  it("skips a claimed search for 15 minutes, then frees it", async () => {
    await claim(a);
    expect(await claim(b)).toMatchObject({ allowed: false, skipped: true, last_run_at: null });
    await db.query("update nudge_private.linkedin_job_search_runs set last_claimed_at = now() - interval '16 minutes'");
    expect(await claim(b)).toMatchObject({ allowed: true, skipped: false, used: 1 });
    expect((await run())?.last_claimed_by).toBe(b);
  });

  it("lets the student who claimed a search try it again, for one more claim", async () => {
    expect(await claim(a)).toMatchObject({ allowed: true, used: 1 });
    // The read failed: their own claim does not hold them back, the others still wait.
    expect(await claim(a)).toMatchObject({ allowed: true, skipped: false, used: 2 });
    expect(await claim(b)).toMatchObject({ allowed: false, skipped: true });
    expect((await lastRuns(a, ["software"], ["NL"]))[0].recent).toBe(false);
    expect((await lastRuns(b, ["software"], ["NL"]))[0].recent).toBe(true);
    // Once it is stored, it is recent for them too.
    await add(a);
    expect(await claim(a)).toMatchObject({ allowed: false, skipped: true, used: 2 });
    expect((await lastRuns(a, ["software"], ["NL"]))[0].recent).toBe(true);
  });

  it("forgets who claimed a search once it is stored", async () => {
    await claim(a);
    expect((await run())?.last_claimed_by).toBe(a);
    await add(a);
    const stored = await run();
    expect(stored?.last_claimed_by).toBeNull();
    expect(stored?.last_stored_at).not.toBeNull();
    // More cards under the same words (with another claim) do not move the time on.
    await db.query("update nudge_private.linkedin_job_search_runs set last_stored_at = now() - interval '5 hours' where keywords_key = 'software'");
    await claim(a, "spare");
    await add(a);
    expect(await owner<boolean>("select last_stored_at < now() - interval '4 hours' from nudge_private.linkedin_job_search_runs where keywords_key = 'software'")).toBe(true);
  });

  it("claims a search whose row is there but was never claimed", async () => {
    await db.query("insert into nudge_private.linkedin_job_search_runs (country, keywords_key) values ('NL', 'software')");
    expect(await claim(a)).toMatchObject({ allowed: true, skipped: false, used: 1, last_run_at: null });
    expect(await owner<number>("select count(*)::int from nudge_private.linkedin_job_search_runs where keywords_key = 'software'")).toBe(1);
  });

  it("treats a search stored 13 hours ago as no longer recent", async () => {
    await claim(a);
    await add(a);
    expect(await claim(b)).toMatchObject({ skipped: true });
    await db.query(
      "update nudge_private.linkedin_job_search_runs set last_stored_at = now() - interval '13 hours', last_claimed_at = now() - interval '13 hours'",
    );
    const again = await claim(b);
    expect(again).toMatchObject({ allowed: true, skipped: false });
    // The time of the earlier storing comes back, from before this claim.
    expect(again.last_run_at).toBeInstanceOf(Date);
    await db.query("update nudge_private.linkedin_job_search_runs set last_stored_at = now() - interval '11 hours', last_claimed_at = now() - interval '11 hours'");
    expect(await claim(a)).toMatchObject({ skipped: true });
  });

  it("is marked stored only by the student who claimed it, under the same words", async () => {
    await claim(a, "software");
    // Cards under other words mark neither search.
    await add(a, "hardware");
    expect((await run())?.last_stored_at).toBeNull();
    expect(await run("hardware")).toBeUndefined();
    // A student who did not claim it does not mark it.
    await claim(b, "other");
    await add(b, "software");
    expect((await run())?.last_stored_at).toBeNull();
    // The one who claimed it does, with other case or spaces too (adding uses one more claim).
    await claim(a, "spare");
    await add(a, " Software ");
    expect((await run())?.last_stored_at).not.toBeNull();
  });

  it("does not mark a claim older than an hour", async () => {
    await claim(a);
    await db.query("update nudge_private.linkedin_job_search_runs set last_claimed_at = now() - interval '2 hours'");
    await add(a);
    expect((await run())?.last_stored_at).toBeNull();
  });

  it("still allows 10 a day", async () => {
    for (let i = 1; i <= 10; i += 1) expect(await claim(a, `search ${i}`)).toMatchObject({ allowed: true, used: i });
    expect(await claim(a, "search 11")).toMatchObject({ allowed: false, skipped: false, used: 10, daily_limit: 10 });
    // A search that was not claimed is not marked as claimed.
    expect((await run("search 11"))?.last_claimed_at).toBeNull();
  });

  it("deletes searches that have not been used for 30 days", async () => {
    await db.query(
      "insert into nudge_private.linkedin_job_search_runs (country, keywords_key, last_claimed_at) values ('NL', 'old', now() - interval '31 days')",
    );
    await claim(a);
    expect(await run("old")).toBeUndefined();
    expect(await run()).toBeDefined();
  });

  it("deletes searches that were never claimed, but not the one being claimed", async () => {
    await db.query("insert into nudge_private.linkedin_job_search_runs (country, keywords_key) values ('NL', 'never')");
    await claim(a, "fresh");
    expect(await run("never")).toBeUndefined();
    expect((await run("fresh"))?.last_claimed_at).not.toBeNull();
  });
});

describe("linkedin_job_search_last_runs", () => {
  it("returns one row per pair in the given order", async () => {
    await claim(a, "software", "NL");
    await add(a, "software", "NL");
    await claim(a, "hardware", "DE");
    const rows = await lastRuns(b, ["Zebra", "SOFTWARE ", "hardware"], ["NL", "NL", "DE"]);
    expect(rows.map((r) => [r.keywords, r.country, r.recent])).toEqual([
      ["Zebra", "NL", false],
      ["SOFTWARE ", "NL", true],
      ["hardware", "DE", true],
    ]);
    expect(rows[0].last_run_at).toBeNull();
    expect(rows[1].last_run_at).toBeInstanceOf(Date);
    // Claimed but not stored: recent, no stored time.
    expect(rows[2].last_run_at).toBeNull();
    expect(Object.keys(rows[0]).sort()).toEqual(["country", "keywords", "last_run_at", "recent"]);
  });

  it("checks who asks and what", async () => {
    await expect(db.query("select * from nudge.linkedin_job_search_last_runs(array['x'], array['NL'])")).rejects.toMatchObject({ code: "28000" });
    await expect(lastRuns(a, ["x", "y"], ["NL"])).rejects.toMatchObject({ code: "22023" });
    const many = Array.from({ length: 1001 }, (_, i) => `k${i}`);
    await expect(lastRuns(a, many, many.map(() => "NL"))).rejects.toMatchObject({ code: "22023" });
    expect(await lastRuns(a, many.slice(0, 1000), many.slice(0, 1000).map(() => "NL"))).toHaveLength(1000);
    await expect(signedIn(a, "select * from nudge.linkedin_job_search_last_runs(null, array['NL'])")).rejects.toMatchObject({ code: "22023" });
    expect(await lastRuns(a, [], [])).toEqual([]);
    // Not for a student who has not connected LinkedIn.
    const c = await owner<string>("insert into auth.users default values returning id");
    await expect(lastRuns(c, ["x"], ["NL"])).rejects.toMatchObject({ code: "55000" });
  });
});

describe("access", () => {
  it("keeps the run table and its helpers closed to students", async () => {
    await claim(a);
    await expect(signedIn(a, "select * from nudge_private.linkedin_job_search_runs")).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "select nudge_private.linkedin_search_key('x')")).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "select nudge_private.count_linkedin_read(gen_random_uuid(), 'jobs')")).rejects.toThrow(/permission denied/);
    expect(
      await owner<boolean>("select has_table_privilege('anon', 'nudge_private.linkedin_job_search_runs', 'select, insert, update, delete')"),
    ).toBe(false);
    expect(await owner<string>("select nudge_private.linkedin_search_key('  Data   SCIENCE ')")).toBe("data science");
  });
});
