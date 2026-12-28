// Tests of the apply links of scraped LinkedIn jobs (20261227000001): a job with a text can be
// claimed while its link was never looked for, students read the checked form address but never
// another student's link, and the worker's record of scrape tries is closed to them.
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;
type Claim = { allowed: boolean; skipped: boolean; linkedin_id: string | null; used: number; daily_limit: number };

const MIGRATION = "20261227000001_nudge_linkedin_apply_links.sql";
const TEXT = "We look for an intern. ".repeat(20);
const URL = "https://example.com/apply";

let db: PGlite;
let a: string;
let b: string;
let linkedin: string;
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

const claim = async (userId: string, jobId: string) =>
  (await signedIn(userId, "select * from nudge.claim_linkedin_job_page($1)", [jobId]))[0] as Claim;
const add = async (userId: string, jobId: string, kind = "external", url: string | null = URL) =>
  (await signedIn(userId, "select nudge.add_linkedin_job_page($1, $2, $3, $4) as id", [jobId, kind, url, TEXT]))[0].id as string;
const ageClaim = (jobId: string, interval: string) =>
  db.query("update nudge_private.linkedin_page_claims set claimed_at = now() - $2::interval where job_id = $1", [jobId, interval]);

const ageLooks = (jobId: string, by: string) =>
  db.query("update nudge_private.linkedin_link_looks set looked_at = looked_at - $2::interval where job_id = $1", [jobId, by]);

async function job(description: string | null = TEXT): Promise<string> {
  next += 1;
  return owner<string>(
    "insert into nudge.jobs (source_id, external_id, title, description) values ($1, $2, 'Job', $3) returning id",
    [linkedin, String(4000000000 + next), description],
  );
}

// The row the worker writes for a page it scraped: no student's browser has looked for the link.
const pageRow = (jobId: string, kind = "external", linkReadAt: string | null = null) =>
  db.query("insert into nudge.linkedin_job_pages (job_id, apply_kind, link_read_at) values ($1, $2, $3)", [jobId, kind, linkReadAt]);

async function scrapedJob(kind = "external"): Promise<string> {
  const id = await job();
  await pageRow(id, kind);
  return id;
}

async function students(): Promise<void> {
  next = 0;
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
  linkedin = await owner<string>(
    "insert into nudge.job_sources (slug, name, kind) values ('linkedin', 'linkedin', 'scraper') on conflict (slug) do update set name = excluded.name returning id",
  );
}

afterEach(async () => {
  await db.close();
});

describe("with the migration", () => {
  beforeEach(async () => {
    db = await createTestDatabase();
    await students();
    await signedIn(a, "select nudge.accept_linkedin_risk(5)");
    await signedIn(b, "select nudge.accept_linkedin_risk(5)");
  });

  describe("claim_linkedin_job_page", () => {
    it("claims a scraped job with a text, takes the read and counts it against the limit", async () => {
      for (const kind of ["external", "unknown"]) {
        const id = await scrapedJob(kind);
        expect(await claim(a, id)).toMatchObject({ allowed: true, skipped: false, linkedin_id: expect.any(String) });
        await add(a, id);
      }
      expect(
        await owner<number>("select sum(reads)::int from nudge_private.linkedin_reads where user_id = $1 and kind = 'job_page'", [a]),
      ).toBe(2);
    });

    it("skips it for a student who accepted version 4 only, who can still read a job without a text", async () => {
      const c = await owner<string>("insert into auth.users default values returning id");
      await signedIn(c, "select nudge.accept_linkedin_risk(4)");
      const id = await scrapedJob();
      expect(await claim(c, id)).toMatchObject({ allowed: false, skipped: true, used: 0 });
      expect(await claim(c, await job(null))).toMatchObject({ allowed: true });
      await signedIn(c, "select nudge.accept_linkedin_risk(5)");
      expect(await claim(c, id)).toMatchObject({ allowed: true });
    });

    it("lets each student look at a page whose link only another student sent, until their own look has an answer", async () => {
      const id = await scrapedJob();
      await db.query("update nudge.linkedin_job_pages set link_read_at = now(), own_look = true where job_id = $1", [id]);
      expect(await claim(a, id)).toMatchObject({ allowed: true });
      await add(a, id, "unknown", null);
      // The worker has yet to deal with a's row; that does not hold b back.
      expect(await claim(a, id)).toMatchObject({ skipped: true });
      expect(await claim(b, id)).toMatchObject({ allowed: true });
      await add(b, id);
      await db.query("update nudge.linkedin_page_reads set processed_at = now() where job_id = $1", [id]);
      expect(await claim(b, id)).toMatchObject({ skipped: true });
      // No answer in a's: a may look again, the next day.
      expect(await claim(a, id)).toMatchObject({ skipped: true });
      await ageLooks(id, "21 hours");
      expect(await claim(a, id)).toMatchObject({ allowed: true });
      const c = await owner<string>("insert into auth.users default values returning id");
      await signedIn(c, "select nudge.accept_linkedin_risk(4)");
      await ageClaim(id, "20 minutes");
      expect(await claim(c, id)).toMatchObject({ skipped: true });
    });

    it.each([true, false])("gives each student 3 looks of their own in 7 days (own_look %s)", async (ownLook) => {
      const id = await scrapedJob();
      if (ownLook) await db.query("update nudge.linkedin_job_pages set link_read_at = now(), own_look = true where job_id = $1", [id]);
      // In turn, so that neither starts the other's count again.
      for (let i = 0; i < 3; i += 1) {
        for (const student of [a, b]) {
          expect(await claim(student, id)).toMatchObject({ allowed: true });
          await ageClaim(id, "20 minutes");
        }
        for (const student of [a, b]) expect(await claim(student, id)).toMatchObject({ skipped: true });
        await ageLooks(id, "21 hours");
      }
      for (const student of [a, b]) expect(await claim(student, id)).toMatchObject({ skipped: true });
      await db.query("update nudge_private.linkedin_link_looks set looked_at = now() - interval '8 days' where user_id = $1", [a]);
      expect(await claim(a, id)).toMatchObject({ allowed: true });
      await expect(signedIn(a, "select * from nudge_private.linkedin_link_looks")).rejects.toThrow(/permission denied/);
    });

    it("rests a page that 3 students opened without anything to send, and tells the site which jobs rest", async () => {
      const id = await scrapedJob();
      const c = await owner<string>("insert into auth.users default values returning id");
      const d = await owner<string>("insert into auth.users default values returning id");
      for (const student of [c, d]) await signedIn(student, "select nudge.accept_linkedin_risk(5)");
      const rests = async (student: string) => (await signedIn(student, "select nudge.linkedin_link_rests() as list"))[0].list;
      for (const student of [a, d]) await db.query("insert into nudge.apply_queue (user_id, job_id, state) values ($1, $2, 'queued')", [student, id]);
      expect(await rests(a)).toEqual([]);
      for (const student of [a, b]) {
        expect(await claim(student, id)).toMatchObject({ allowed: true });
        await ageClaim(id, "20 minutes");
      }
      expect(await rests(a)).toEqual([id]);
      expect(await rests(d)).toEqual([]);
      // Not in b's queue.
      expect(await rests(b)).toEqual([]);
      expect(await claim(c, id)).toMatchObject({ allowed: true });
      await ageClaim(id, "20 minutes");
      // Three signed-out browsers would look the same: it rests once each has read another page.
      expect(await rests(d)).toEqual([]);
      for (const student of [a, b, c]) {
        expect(await rests(d)).toEqual([]);
        const other = await scrapedJob();
        await claim(student, other);
        await add(student, other);
      }
      expect(await rests(d)).toEqual([id]);
      expect(await claim(d, id)).toMatchObject({ skipped: true });
      await ageLooks(id, "8 days");
      expect(await rests(d)).toEqual([]);
      expect(await claim(d, id)).toMatchObject({ allowed: true });
      await db.exec("set role anon");
      await expect(db.query("select nudge.linkedin_link_rests()")).rejects.toThrow(/permission denied/);
      await db.exec("reset role");
    });

    it("rests a page that 6 students opened, whatever else their browsers read", async () => {
      const id = await scrapedJob();
      await db.query("insert into nudge.apply_queue (user_id, job_id, state) values ($1, $2, 'queued')", [a, id]);
      const rests = async () => (await signedIn(a, "select nudge.linkedin_link_rests() as list"))[0].list;
      for (let i = 1; i <= 6; i += 1) {
        await db.query("with u as (insert into auth.users default values returning id) insert into nudge_private.linkedin_link_looks (job_id, user_id) select $1, id from u", [id]);
        expect(await rests()).toEqual(i < 6 ? [] : [id]);
      }
    });

    it("starts the tries to read a text anew when the job has one", async () => {
      const id = await scrapedJob();
      await db.query("insert into nudge_private.linkedin_page_claims (job_id, tries, claimed_at) values ($1, 3, now() - interval '6 days')", [id]);
      expect(await claim(a, id)).toMatchObject({ allowed: true });
      expect(await owner<number>("select tries from nudge_private.linkedin_page_claims where job_id = $1", [id])).toBe(0);
    });

    it("refuses such a job over the daily limit", async () => {
      await db.query(
        "insert into nudge_private.linkedin_reads (user_id, day, kind, reads) values ($1, (now() at time zone 'Europe/Amsterdam')::date, 'job_page', 40)",
        [a],
      );
      expect(await claim(a, await scrapedJob())).toEqual({ allowed: false, skipped: false, linkedin_id: null, used: 40, daily_limit: 40 });
    });

    it("skips it once the link was looked for", async () => {
      const id = await scrapedJob();
      await db.query("update nudge.linkedin_job_pages set link_read_at = now()");
      expect(await claim(a, id)).toMatchObject({ allowed: false, skipped: true, used: 0 });
    });

    it("skips a job with a text whose page shows another way to apply, or has no page row", async () => {
      for (const id of [await scrapedJob("easy_apply"), await scrapedJob("closed"), await scrapedJob("applied"), await job()]) {
        expect(await claim(a, id)).toMatchObject({ allowed: false, skipped: true, used: 0 });
      }
    });

    it("still claims a job without a text, with or without a page row", async () => {
      expect(await claim(a, await job(null))).toMatchObject({ allowed: true });
      const read = await job(null);
      await pageRow(read, "easy_apply", "2026-12-20T00:00:00Z");
      expect(await claim(a, read)).toMatchObject({ allowed: true });
    });

    it("skips a link lookup while a read waits for the worker", async () => {
      const id = await scrapedJob();
      await claim(a, id);
      await add(a, id);
      expect(await claim(b, id)).toMatchObject({ allowed: false, skipped: true });
    });

    it("holds a link lookup for 15 minutes against another student", async () => {
      const id = await scrapedJob();
      await claim(a, id);
      expect(await claim(b, id)).toMatchObject({ allowed: false, skipped: true, used: 0 });
      await ageClaim(id, "16 minutes");
      expect(await claim(b, id)).toMatchObject({ allowed: true });
    });

    it("is not listed for reading in the background", async () => {
      await scrapedJob();
      expect((await signedIn(a, "select nudge.linkedin_pages_to_read(10) as list"))[0].list).toEqual([]);
    });
  });

  describe("access", () => {
    it("lets students read the form address and when the link was read, not the link or the check", async () => {
      const id = await job();
      await db.query(
        "insert into nudge.linkedin_job_pages (job_id, apply_kind, apply_url, apply_form_url, link_read_at, link_checked_at) " +
          "values ($1, 'external', $2, 'https://example.com/form', now(), now())",
        [id, URL],
      );
      expect(await signedIn(b, "select apply_form_url, link_read_at from nudge.linkedin_job_pages")).toEqual([
        { apply_form_url: "https://example.com/form", link_read_at: expect.any(Date) },
      ]);
      for (const column of ["apply_url", "link_checked_at"]) {
        await expect(signedIn(b, `select ${column} from nudge.linkedin_job_pages`)).rejects.toThrow(/permission denied/);
      }
      await expect(signedIn(b, "update nudge.linkedin_job_pages set apply_form_url = null")).rejects.toThrow(/permission denied/);
    });

    it("takes only a short https form address", async () => {
      const id = await scrapedJob();
      for (const url of ["http://example.com", "javascript:alert(1)", `https://example.com/${"a".repeat(1981)}`]) {
        await expect(db.query("update nudge.linkedin_job_pages set apply_form_url = $2 where job_id = $1", [id, url])).rejects.toMatchObject({
          code: "23514",
        });
      }
      await db.query("update nudge.linkedin_job_pages set apply_form_url = $2 where job_id = $1", [id, `https://example.com/${"a".repeat(1980)}`]);
    });

    it("shows a student the kind and link of their own reads only", async () => {
      const id = await scrapedJob();
      await claim(a, id);
      await add(a, id);
      expect(await signedIn(a, "select apply_kind, apply_url from nudge.linkedin_page_reads")).toEqual([{ apply_kind: "external", apply_url: URL }]);
      expect(await signedIn(b, "select apply_kind, apply_url from nudge.linkedin_page_reads")).toEqual([]);
    });

    it("keeps the scrape tries from students, and drops them with the job", async () => {
      const id = await job();
      await db.query("insert into nudge.linkedin_scrape_tries (job_id) values ($1)", [id]);
      expect((await db.query<Row>("select tries, result from nudge.linkedin_scrape_tries")).rows).toEqual([{ tries: 0, result: null }]);
      for (const sql of [
        "select * from nudge.linkedin_scrape_tries",
        "insert into nudge.linkedin_scrape_tries (job_id) values (gen_random_uuid())",
        "update nudge.linkedin_scrape_tries set tries = 0",
        "delete from nudge.linkedin_scrape_tries",
      ]) {
        await expect(signedIn(a, sql)).rejects.toThrow(/permission denied/);
      }
      expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.linkedin_scrape_tries', 'select, insert, update, delete')")).toBe(false);
      expect(await owner<boolean>("select has_table_privilege('service_role', 'nudge.linkedin_scrape_tries', 'select, insert, update, delete')")).toBe(true);
      expect(await owner<boolean>("select relrowsecurity from pg_class where oid = 'nudge.linkedin_scrape_tries'::regclass")).toBe(true);
      await expect(db.query("update nudge.linkedin_scrape_tries set tries = -1")).rejects.toMatchObject({ code: "23514" });
      await db.query("delete from nudge.jobs where id = $1", [id]);
      expect(await owner<number>("select count(*)::int from nudge.linkedin_scrape_tries")).toBe(0);
    });
  });
});

describe("the rows that were there before", () => {
  it("count as read by a student's browser, and their links are still to be checked", async () => {
    db = await createTestDatabase({ before: MIGRATION });
    await students();
    const id = await job();
    await db.query(
      "insert into nudge.linkedin_job_pages (job_id, apply_kind, apply_url, read_at) values ($1, 'external', $2, '2026-12-01T10:00:00Z')",
      [id, URL],
    );
    await db.exec(readFileSync(migrationFiles().find((file) => file.endsWith(MIGRATION))!, "utf8"));
    expect(
      (await db.query<Row>("select link_read_at = read_at as same, link_checked_at, apply_form_url from nudge.linkedin_job_pages")).rows,
    ).toEqual([{ same: true, link_checked_at: null, apply_form_url: null }]);
  });
});
