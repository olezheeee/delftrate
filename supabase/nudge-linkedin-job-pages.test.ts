// Tests of LinkedIn job pages (20261225000001): a page is claimed before it is opened, one claim
// gives one queue row, a page that need not or must not be read is skipped without counting,
// 40 pages a day (1000 in unlimited mode), the risk text of version 4, and students cannot read
// the apply address or the claims.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;
let linkedin: string;
let other: string;
let next = 0;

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

type Claim = { allowed: boolean; skipped: boolean; linkedin_id: string | null; used: number; daily_limit: number };

const TEXT = "We look for an intern. ".repeat(20);

const accept = (userId: string, version = 4) => signedIn(userId, "select nudge.accept_linkedin_risk($1)", [version]);
const claim = async (userId: string, jobId: string | null) =>
  (await signedIn(userId, "select * from nudge.claim_linkedin_job_page($1)", [jobId]))[0] as Claim;
const add = async (userId: string, jobId: string | null, kind = "easy_apply", url: string | null = null, text: string | null = TEXT) =>
  (await signedIn(userId, "select nudge.add_linkedin_job_page($1, $2, $3, $4) as id", [jobId, kind, url, text]))[0].id as string;
const toRead = async (userId: string, limit: number | null = 5000) =>
  (await signedIn(userId, "select nudge.linkedin_pages_to_read($1) as list", [limit]))[0].list as { id: string; title: string; country: string | null }[];
const usedToday = async (userId: string) =>
  owner<number>(
    "select coalesce(sum(reads), 0)::int from nudge_private.linkedin_reads where user_id = $1 and kind = 'job_page' and day = (now() at time zone 'Europe/Amsterdam')::date",
    [userId],
  );
const setUsed = (userId: string, reads: number) =>
  db.query(
    "insert into nudge_private.linkedin_reads (user_id, day, kind, reads) values ($1, (now() at time zone 'Europe/Amsterdam')::date, 'job_page', $2) " +
      "on conflict (user_id, day, kind) do update set reads = excluded.reads",
    [userId, reads],
  );
const claimRow = (jobId: string) =>
  db.query<Row>("select * from nudge_private.linkedin_page_claims where job_id = $1", [jobId]).then((r) => r.rows[0]);
const ageClaim = (jobId: string, interval: string) =>
  db.query("update nudge_private.linkedin_page_claims set claimed_at = now() - $2::interval where job_id = $1", [jobId, interval]);
const unlimited = (userId: string) => signedIn(userId, "select nudge.set_linkedin_unlimited(true, 2)");

type Job = { source?: string; externalId?: string | null; status?: string; description?: string | null; postedAt?: string | null; title?: string; country?: string };

async function job(o: Job = {}): Promise<string> {
  next += 1;
  const status = o.status ?? "open";
  return owner<string>(
    "insert into nudge.jobs (source_id, external_id, title, status, closed_at, description, posted_at, country) " +
      "values ($1, $2, $3, $4, case when $4 = 'closed' then now() end, $5, $6, $7) returning id",
    [o.source ?? linkedin, o.externalId === undefined ? String(4000000000 + next) : o.externalId, o.title ?? `Job ${next}`, status, o.description ?? null, o.postedAt ?? null, o.country ?? "NL"],
  );
}

beforeEach(async () => {
  db = await createTestDatabase();
  next = 0;
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
  const source = (slug: string) =>
    owner<string>(
      "insert into nudge.job_sources (slug, name, kind) values ($1, $1, 'scraper') on conflict (slug) do update set name = excluded.name returning id",
      [slug],
    );
  linkedin = await source("linkedin");
  other = await source("adzuna");
  await accept(a);
  await accept(b);
});

afterEach(async () => {
  await db.close();
});

describe("the daily limit and the risk text", () => {
  it("is version 4, and 5 is refused", async () => {
    expect(await owner<number>("select nudge_private.linkedin_risk_text_version()")).toBe(4);
    await expect(accept(a, 5)).rejects.toMatchObject({ code: "22023" });
  });

  it("does not let claim_linkedin_read count a job page", async () => {
    await expect(signedIn(a, "select * from nudge.claim_linkedin_read('job_page')")).rejects.toMatchObject({ code: "22023" });
    expect(await usedToday(a)).toBe(0);
    expect((await signedIn(a, "select * from nudge.claim_linkedin_read('profile')"))[0]).toEqual({ allowed: true, used: 1, daily_limit: 5 });
  });

  it("shows job pages in today's reads, with the student's own limit", async () => {
    const today = async (userId: string) =>
      (await signedIn(userId, "select used, daily_limit from nudge.linkedin_reads_today() where kind = 'job_page'"))[0];
    expect(await today(a)).toEqual({ used: 0, daily_limit: 40 });
    await claim(a, await job());
    expect(await today(a)).toEqual({ used: 1, daily_limit: 40 });
    await unlimited(a);
    expect(await today(a)).toEqual({ used: 1, daily_limit: 1000 });
    expect(await today(b)).toEqual({ used: 0, daily_limit: 40 });
  });

  it("refuses the new functions with the text of version 3, and leaves job searches working", async () => {
    const c = await owner<string>("insert into auth.users default values returning id");
    const id = await job();
    await expect(claim(c, id)).rejects.toMatchObject({ code: "55000", message: "LinkedIn is not connected" });
    await expect(add(c, id)).rejects.toMatchObject({ code: "55000" });
    await expect(toRead(c)).rejects.toMatchObject({ code: "55000" });
    await accept(c, 3);
    await expect(claim(c, id)).rejects.toMatchObject({ code: "55000" });
    await expect(add(c, id)).rejects.toMatchObject({ code: "55000" });
    await expect(toRead(c)).rejects.toMatchObject({ code: "55000" });
    expect((await signedIn(c, "select allowed from nudge.claim_linkedin_job_search('x', 'NL')"))[0]).toEqual({ allowed: true });
    await signedIn(c, "select nudge.add_linkedin_job_read('x', 'NL', '[]'::jsonb)");
    expect(await usedToday(c)).toBe(0);
    await accept(c, 4);
    expect(await claim(c, id)).toMatchObject({ allowed: true });
  });

  it("allows 40 a day", async () => {
    await setUsed(a, 39);
    expect(await claim(a, await job())).toMatchObject({ allowed: true, used: 40, daily_limit: 40 });
    const id = await job();
    expect(await claim(a, id)).toEqual({ allowed: false, skipped: false, linkedin_id: null, used: 40, daily_limit: 40 });
    // No claim was recorded: another student gets it at once.
    expect((await claimRow(id))?.claimed_at ?? null).toBeNull();
    expect((await claimRow(id))?.tries ?? 0).toBe(0);
    expect(await claim(b, id)).toMatchObject({ allowed: true, used: 1 });
  });

  it("does not count an acceptance of the warning that named only searches", async () => {
    await unlimited(a);
    await db.exec("update nudge.linkedin_search_settings set unlimited_text_version = 1");
    await setUsed(a, 40);
    expect(await claim(a, await job())).toMatchObject({ allowed: false, daily_limit: 40 });
  });

  it("allows 1000 a day in unlimited mode", async () => {
    await unlimited(a);
    await setUsed(a, 999);
    expect(await claim(a, await job())).toMatchObject({ allowed: true, used: 1000, daily_limit: 1000 });
    expect(await claim(a, await job())).toMatchObject({ allowed: false, skipped: false, used: 1000, daily_limit: 1000 });
  });

  it("leaves another student's claim as it was when the limit refuses", async () => {
    const id = await job();
    await claim(b, id);
    await ageClaim(id, "20 minutes");
    const before = await claimRow(id);
    await setUsed(a, 40);
    expect(await claim(a, id)).toMatchObject({ allowed: false, skipped: false });
    expect(await claimRow(id)).toEqual(before);
  });
});

describe("claim_linkedin_job_page", () => {
  it("checks who asks and what", async () => {
    await expect(db.query("select * from nudge.claim_linkedin_job_page(gen_random_uuid())")).rejects.toMatchObject({ code: "28000" });
    await expect(claim(a, null)).rejects.toMatchObject({ code: "22023" });
  });

  it("gives the LinkedIn id and records the claim", async () => {
    const id = await job({ externalId: "12345678901234567890" });
    expect(await claim(a, id)).toEqual({ allowed: true, skipped: false, linkedin_id: "12345678901234567890", used: 1, daily_limit: 40 });
    expect(await claimRow(id)).toMatchObject({ claimed_by: a, tries: 1 });
  });

  it("skips, counting nothing, what need not or must not be read", async () => {
    const skipped = { allowed: false, skipped: true, linkedin_id: null, used: 0, daily_limit: 40 };
    const ids = [
      "00000000-0000-0000-0000-000000000000",
      await job({ status: "closed" }),
      await job({ source: other }),
      await job({ externalId: null }),
      await job({ externalId: "abc123" }),
      await job({ externalId: "123456789012345678901" }),
      await job({ description: "Already there" }),
    ];
    for (const id of ids) expect(await claim(a, id)).toEqual(skipped);
    const waiting = await job();
    await db.query("insert into nudge.linkedin_page_reads (user_id, job_id, apply_kind) values ($1, $2, 'closed')", [b, waiting]);
    expect(await claim(a, waiting)).toEqual(skipped);
    expect(await usedToday(a)).toBe(0);
    expect(await owner<number>("select count(*)::int from nudge_private.linkedin_page_claims where claimed_at is not null or tries > 0")).toBe(0);
    // Once the worker processed it, the job can be claimed again.
    await db.query("update nudge.linkedin_page_reads set processed_at = now()");
    expect(await claim(a, waiting)).toMatchObject({ allowed: true });
  });

  it("holds a job for 15 minutes against another student", async () => {
    const id = await job();
    await claim(a, id);
    const before = await claimRow(id);
    expect(await claim(b, id)).toMatchObject({ allowed: false, skipped: true, used: 0 });
    expect(await claimRow(id)).toEqual(before);
    await ageClaim(id, "16 minutes");
    expect(await claim(b, id)).toMatchObject({ allowed: true, used: 1 });
    expect(await claimRow(id)).toMatchObject({ claimed_by: b, tries: 2 });
  });

  it("does not hold the student back with their own claim", async () => {
    const id = await job();
    await claim(a, id);
    expect(await claim(a, id)).toMatchObject({ allowed: true, used: 2 });
    expect(await claimRow(id)).toMatchObject({ claimed_by: a, tries: 2 });
  });

  it("rests a job after 3 tries until 7 days after the last one", async () => {
    const id = await job();
    for (let i = 0; i < 3; i += 1) expect(await claim(a, id)).toMatchObject({ allowed: true });
    expect(await claim(a, id)).toMatchObject({ allowed: false, skipped: true, used: 3 });
    await ageClaim(id, "6 days");
    expect(await claim(b, id)).toMatchObject({ allowed: false, skipped: true });
    expect(await claimRow(id)).toMatchObject({ claimed_by: a, tries: 3 });
    await ageClaim(id, "8 days");
    expect(await claim(b, id)).toMatchObject({ allowed: true });
    expect(await claimRow(id)).toMatchObject({ claimed_by: b, tries: 1 });
  });

  it("goes with the job, and keeps no id of a deleted account", async () => {
    const id = await job();
    await claim(a, id);
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await claimRow(id)).toMatchObject({ claimed_by: null, tries: 1 });
    await db.query("delete from nudge.jobs where id = $1", [id]);
    expect(await claimRow(id)).toBeUndefined();
  });
});

describe("add_linkedin_job_page", () => {
  it("adds what was read, once per claim", async () => {
    const id = await job();
    await claim(a, id);
    const row = await add(a, id, "external", "https://example.com/apply", TEXT);
    expect(await db.query<Row>("select * from nudge.linkedin_page_reads where id = $1", [row]).then((r) => r.rows[0])).toMatchObject({
      user_id: a,
      job_id: id,
      apply_kind: "external",
      apply_url: "https://example.com/apply",
      description: TEXT,
      processed_at: null,
    });
    expect(await claimRow(id)).toMatchObject({ claimed_by: null, tries: 1 });
    await db.query("update nudge.linkedin_page_reads set processed_at = now()");
    await expect(add(a, id)).rejects.toMatchObject({ code: "54000" });
  });

  it("needs a claim of this student from the last hour", async () => {
    const id = await job();
    await expect(add(a, id)).rejects.toMatchObject({ code: "54000" });
    await claim(a, id);
    await expect(add(b, id)).rejects.toMatchObject({ code: "54000" });
    await ageClaim(id, "61 minutes");
    await expect(add(a, id)).rejects.toMatchObject({ code: "54000" });
    await ageClaim(id, "59 minutes");
    await add(a, id);
    expect(await owner<number>("select count(*)::int from nudge.linkedin_page_reads")).toBe(1);
  });

  it("checks what was read", async () => {
    const id = await job();
    await claim(a, id);
    const bad: [string, string | null, string | null][] = [
      ["other", null, TEXT],
      ["easy_apply", null, null],
      ["external", null, null],
      ["unknown", null, null],
      ["easy_apply", null, "x".repeat(199)],
      ["easy_apply", null, "x".repeat(30_001)],
      ["closed", null, "too short"],
      ["external", "http://example.com", TEXT],
      ["external", "javascript:alert(1)", TEXT],
      ["external", `https://example.com/${"a".repeat(1981)}`, TEXT],
    ];
    for (const [kind, url, text] of bad) await expect(add(a, id, kind, url, text)).rejects.toMatchObject({ code: "22023" });
    await expect(add(a, null)).rejects.toMatchObject({ code: "22023" });
    await expect(signedIn(a, "select nudge.add_linkedin_job_page($1, null, null, null)", [id])).rejects.toMatchObject({ code: "22023" });
    await expect(db.query("select nudge.add_linkedin_job_page(gen_random_uuid(), 'closed', null, null)")).rejects.toMatchObject({ code: "28000" });
    // The refused calls did not use up the claim. The bounds themselves are allowed.
    await add(a, id, "easy_apply", `https://example.com/${"a".repeat(1980)}`, "x".repeat(200));
    const long = await job();
    await claim(a, long);
    await add(a, long, "unknown", null, "x".repeat(30_000));
    const closed = await job();
    await claim(a, closed);
    await add(a, closed, "closed", null, null);
  });

  it("refuses when the queue is full, and keeps the claim", async () => {
    const id = await job();
    await db.query(
      "insert into nudge.linkedin_page_reads (user_id, job_id, apply_kind, processed_at) select $1, $2, 'closed', now() from generate_series(1, 2000)",
      [a, id],
    );
    await claim(a, id);
    await expect(add(a, id)).rejects.toMatchObject({ code: "53400" });
    expect(await claimRow(id)).toMatchObject({ claimed_by: a });
    await expect(
      db.query("insert into nudge.linkedin_page_reads (user_id, job_id, apply_kind) values ($1, $2, 'closed')", [a, id]),
    ).rejects.toMatchObject({ code: "54000" });
  });
});

describe("linkedin_pages_to_read", () => {
  it("returns the jobs to read, newest first, without date last, then by id", async () => {
    const old = await job({ postedAt: "2026-12-01", title: "Old", country: "DE" });
    const tied = [await job({ postedAt: "2026-12-10" }), await job({ postedAt: "2026-12-10" })].sort();
    const undated = await job();
    const newest = await job({ postedAt: "2026-12-20" });
    const list = await toRead(a);
    expect(list.map((j) => j.id)).toEqual([newest, ...tied, old, undated]);
    expect(list[3]).toEqual({ id: old, title: "Old", country: "DE" });
    expect((await toRead(a, 2)).map((j) => j.id)).toEqual([newest, tied[0]]);
    expect(await toRead(a, 0)).toEqual([]);
  });

  it("leaves out what a claim would skip", async () => {
    await job({ status: "closed" });
    await job({ source: other });
    await job({ externalId: "abc" });
    await job({ externalId: null });
    await job({ description: "Text" });
    const waiting = await job();
    await db.query("insert into nudge.linkedin_page_reads (user_id, job_id, apply_kind) values ($1, $2, 'closed')", [b, waiting]);
    const held = await job();
    await claim(b, held);
    const tired = await job();
    for (let i = 0; i < 3; i += 1) await claim(a, tired);
    const free = await job();
    expect((await toRead(a)).map((j) => j.id)).toEqual([free]);
    // The one who holds a claim still sees it.
    expect((await toRead(b)).map((j) => j.id).sort()).toEqual([held, free].sort());
    await ageClaim(held, "16 minutes");
    await ageClaim(tired, "8 days");
    expect((await toRead(a)).map((j) => j.id).sort()).toEqual([held, tired, free].sort());
  });

  it("returns at most 5000", async () => {
    await db.query(
      "insert into nudge.jobs (source_id, external_id, title) select $1, n::text, 'Job' from generate_series(1, 5001) n",
      [linkedin],
    );
    expect(await toRead(a, 100_000)).toHaveLength(5000);
  });

  it("checks who asks and what", async () => {
    await expect(db.query("select nudge.linkedin_pages_to_read(1)")).rejects.toMatchObject({ code: "28000" });
    await expect(toRead(a, -1)).rejects.toMatchObject({ code: "22023" });
    await expect(toRead(a, null)).rejects.toMatchObject({ code: "22023" });
  });
});

describe("access", () => {
  it("lets every student read the shared result, without the apply address", async () => {
    const id = await job();
    await db.query("insert into nudge.linkedin_job_pages (job_id, apply_kind, apply_url) values ($1, 'external', 'https://example.com')", [id]);
    expect(await signedIn(b, "select job_id, apply_kind from nudge.linkedin_job_pages")).toEqual([{ job_id: id, apply_kind: "external" }]);
    expect(await signedIn(b, "select read_at from nudge.linkedin_job_pages")).toHaveLength(1);
    await expect(signedIn(b, "select apply_url from nudge.linkedin_job_pages")).rejects.toThrow(/permission denied/);
    await expect(signedIn(b, "select * from nudge.linkedin_job_pages")).rejects.toThrow(/permission denied/);
    await expect(signedIn(b, "update nudge.linkedin_job_pages set apply_kind = 'closed'")).rejects.toThrow(/permission denied/);
    await expect(signedIn(b, "delete from nudge.linkedin_job_pages")).rejects.toThrow(/permission denied/);
    await expect(signedIn(b, "insert into nudge.linkedin_job_pages (job_id, apply_kind) values ($1, 'closed')", [id])).rejects.toThrow(/permission denied/);
    await db.query("delete from nudge.jobs where id = $1", [id]);
    expect(await owner<number>("select count(*)::int from nudge.linkedin_job_pages")).toBe(0);
  });

  it("shows a student only their own queue rows, without what was read", async () => {
    const id = await job();
    await claim(a, id);
    const row = await add(a, id);
    expect(await signedIn(a, "select id, job_id, processed_at from nudge.linkedin_page_reads")).toEqual([{ id: row, job_id: id, processed_at: null }]);
    for (const column of ["description", "apply_url", "apply_kind", "result", "user_id"]) {
      await expect(signedIn(a, `select ${column} from nudge.linkedin_page_reads`)).rejects.toThrow(/permission denied/);
    }
    expect(await signedIn(b, "select id from nudge.linkedin_page_reads")).toEqual([]);
    await expect(signedIn(a, "insert into nudge.linkedin_page_reads (job_id, apply_kind) values ($1, 'closed')", [id])).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "update nudge.linkedin_page_reads set processed_at = now()")).rejects.toThrow(/permission denied/);
    expect(await signedIn(b, "delete from nudge.linkedin_page_reads returning id")).toEqual([]);
    expect(await signedIn(a, "delete from nudge.linkedin_page_reads returning id")).toEqual([{ id: row }]);
  });

  it("drops the queued pages when LinkedIn is switched off", async () => {
    const id = await job();
    await claim(a, id);
    await add(a, id);
    await signedIn(a, "select nudge.switch_off_linkedin()");
    expect(await owner<number>("select count(*)::int from nudge.linkedin_page_reads")).toBe(0);
  });

  it("keeps the worker's record of reports from students, also after switching LinkedIn off", async () => {
    const id = await job();
    await db.query("insert into nudge.linkedin_page_reports (user_id, job_id, kind) values ($1, $2, 'closed')", [a, id]);
    for (const sql of ["select * from nudge.linkedin_page_reports", "delete from nudge.linkedin_page_reports", "update nudge.linkedin_page_reports set kind = 'changed'"]) {
      await expect(signedIn(a, sql)).rejects.toThrow(/permission denied/);
    }
    await signedIn(a, "select nudge.switch_off_linkedin()");
    expect(await owner<number>("select count(*)::int from nudge.linkedin_page_reports")).toBe(1);
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner<number>("select count(*)::int from nudge.linkedin_page_reports")).toBe(0);
  });

  it("keeps the claims, the helpers and the signed-out visitor out", async () => {
    await expect(signedIn(a, "select * from nudge_private.linkedin_page_claims")).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "select nudge_private.linkedin_job_page_limit(gen_random_uuid())")).rejects.toThrow(/permission denied/);
    await expect(signedIn(a, "select nudge_private.linkedin_is_unlimited(gen_random_uuid())")).rejects.toThrow(/permission denied/);
    for (const table of ["nudge.linkedin_job_pages", "nudge.linkedin_page_reads", "nudge_private.linkedin_page_claims"]) {
      expect(await owner<boolean>("select has_table_privilege('anon', $1, 'select, insert, update, delete')", [table])).toBe(false);
    }
    for (const fn of [
      "nudge.claim_linkedin_job_page(uuid)",
      "nudge.add_linkedin_job_page(uuid, text, text, text)",
      "nudge.linkedin_pages_to_read(integer)",
    ]) {
      expect(await owner<boolean>("select has_function_privilege('anon', $1, 'execute')", [fn])).toBe(false);
      expect(await owner<boolean>("select has_function_privilege('authenticated', $1, 'execute')", [fn])).toBe(true);
    }
  });
});
