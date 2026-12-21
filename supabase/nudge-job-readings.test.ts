// Tests of the shared readings (20261221000002): students read, only the worker writes, and
// the worker's daily count of AI spend.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

const HASH = "a".repeat(64);
const REQUIREMENTS = JSON.stringify({ languages: [], degreeLevels: null, studyYear: null, mustBeEnrolled: null, skills: [] });

let db: PGlite;
let student: string;
let job: string;

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// As the Nudge worker: service_role, which skips row level security.
async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const read = (more = "") =>
  worker(
    `insert into nudge.job_readings (job_id, requirements, text_hash, template_version, whole_posting) values ($1, $2, $3, 1, true) ${more}`,
    [job, REQUIREMENTS, HASH],
  );

beforeEach(async () => {
  db = await createTestDatabase();
  student = await owner<string>("insert into auth.users default values returning id");
  job = await owner<string>("insert into nudge.jobs (title, url) values ('Intern', 'https://jobs.lever.co/acme/1') returning id");
});

afterEach(async () => {
  await db.close();
});

describe("nudge.job_readings", () => {
  it("is written by the worker and read by every signed-in student", async () => {
    await read();
    expect(await rows(student, "select whole_posting, attempts, requirements from nudge.job_readings")).toEqual([
      { whole_posting: true, attempts: 1, requirements: JSON.parse(REQUIREMENTS) },
    ]);
    // Read with its job, as the Nudge site does.
    expect(await rows(student, "select j.title from nudge.jobs j join nudge.job_readings r on r.job_id = j.id")).toEqual([{ title: "Intern" }]);
  });

  it("cannot be written by a student or read by a visitor", async () => {
    await read();
    const other = await owner<string>("insert into nudge.jobs (title) values ('Other') returning id");
    await expect(
      rows(student, "insert into nudge.job_readings (job_id, text_hash, template_version, whole_posting) values ($1, $2, 1, true)", [other, HASH]),
    ).rejects.toThrow(/permission denied/);
    await expect(rows(student, "update nudge.job_readings set whole_posting = false")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "delete from nudge.job_readings")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select job_id from nudge.job_readings")).rejects.toThrow(/permission denied/);
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.job_readings', 'select, insert, update, delete')")).toBe(false);
    expect(await owner<boolean>("select has_table_privilege('authenticated', 'nudge.job_readings', 'insert, update, delete, truncate')")).toBe(false);
  });

  it("keeps one reading per job, replaced when the posting is read again", async () => {
    await read();
    await expect(read()).rejects.toThrow(/duplicate key/);
    await read("on conflict (job_id) do update set text_hash = repeat('b', 64), read_at = now()");
    expect(await worker("select text_hash from nudge.job_readings")).toEqual([{ text_hash: "b".repeat(64) }]);
  });

  it("records a posting that could not be read, and how often it was tried", async () => {
    await worker("insert into nudge.job_readings (job_id, requirements, text_hash, template_version, whole_posting, attempts) values ($1, null, $2, 1, false, 2)", [job, HASH]);
    expect(await rows(student, "select requirements, attempts from nudge.job_readings")).toEqual([{ requirements: null, attempts: 2 }]);
  });

  it("refuses a hash, a version or requirements of the wrong shape", async () => {
    const add = (requirements: string | null, hash: string, version: number) =>
      worker("insert into nudge.job_readings (job_id, requirements, text_hash, template_version, whole_posting) values ($1, $2, $3, $4, true)", [job, requirements, hash, version]);
    await expect(add(REQUIREMENTS, "abc", 1)).rejects.toThrow(/check/);
    await expect(add(REQUIREMENTS, "A".repeat(64), 1)).rejects.toThrow(/check/);
    await expect(add(REQUIREMENTS, HASH, 0)).rejects.toThrow(/check/);
    await expect(add("[]", HASH, 1)).rejects.toThrow(/check/);
    await expect(add(JSON.stringify({ text: "x".repeat(30000) }), HASH, 1)).rejects.toThrow(/check/);
  });

  it("goes with its job", async () => {
    await read();
    await db.query("delete from nudge.jobs where id = $1", [job]);
    expect(await worker("select job_id from nudge.job_readings")).toEqual([]);
  });
});

describe("nudge.postings_to_read", () => {
  const TEXT = "We are looking for an intern. ".repeat(10);
  let ats: string;
  let jsearch: string;
  let adzuna: string;

  const add = async (source: string, title: string, description: string | null, more = "") => {
    const id = await owner<string>(
      `insert into nudge.jobs (source_id, external_id, title, description, posted_at) values ($1, gen_random_uuid()::text, $2, $3, ${more || "now()"}) returning id`,
      [source, title, description],
    );
    return id;
  };
  const toRead = (limit = 100, version = 1) =>
    worker("select job_id, title, text_hash, whole_posting, failed_attempts from nudge.postings_to_read($1, $2, $3, 200, 3, $4)", [[ats], [jsearch], version, limit]);
  const store = (id: string, hash: string, requirements: string | null = REQUIREMENTS, attempts = 1, version = 1) =>
    worker(
      `insert into nudge.job_readings (job_id, requirements, text_hash, template_version, whole_posting, attempts) values ($1, $2, $3, $4, true, $5)
       on conflict (job_id) do update set requirements = excluded.requirements, text_hash = excluded.text_hash, template_version = excluded.template_version, attempts = excluded.attempts`,
      [id, requirements, hash, version, attempts],
    );

  beforeEach(async () => {
    const source = (slug: string, kind: string) => owner<string>("insert into nudge.job_sources (slug, name, kind) values ($1, $1, $2) returning id", [slug, kind]);
    ats = await source("greenhouse-test", "ats");
    jsearch = await source("jsearch-test", "aggregator");
    adzuna = await source("adzuna-test", "aggregator");
  });

  it("gives the open postings of the asked sources that have enough text, whole postings first", async () => {
    const part = await add(jsearch, "Part", TEXT, "now()");
    const whole = await add(ats, "Whole", TEXT, "now() - interval '5 days'");
    const newer = await add(ats, "Whole and newer", TEXT, "now() - interval '1 day'");
    await add(adzuna, "Snippet", TEXT);
    await add(ats, "Short", "Too short to read.");
    await add(ats, "No text", null);
    await add(ats, "  ", TEXT);
    const closed = await add(ats, "Closed", TEXT);
    await db.query("update nudge.jobs set status = 'closed', closed_at = now() where id = $1", [closed]);
    // The job of the tests above has no source.
    const found = await toRead();
    expect(found.map((r) => [r.job_id, r.whole_posting, r.failed_attempts])).toEqual([
      [newer, true, 0],
      [whole, true, 0],
      [part, false, 0],
    ]);
    expect((await toRead(2)).map((r) => r.job_id)).toEqual([newer, whole]);
  });

  it("hashes the title and the text, the same way as SHA-256 over 'title\\ntext' in UTF-8", async () => {
    const id = await add(ats, "Stagiair é", TEXT);
    const { createHash } = await import("node:crypto");
    expect((await toRead())[0]).toMatchObject({ job_id: id, text_hash: createHash("sha256").update(`Stagiair é\n${TEXT}`, "utf8").digest("hex") });
  });

  it("leaves out a posting that was read, until its title or text changes or the version does", async () => {
    const id = await add(ats, "Intern", TEXT);
    const [first] = await toRead();
    await store(id, first.text_hash as string);
    expect(await toRead()).toEqual([]);

    await db.query("update nudge.jobs set description = description || ' Dutch is required.' where id = $1", [id]);
    const [changed] = await toRead();
    expect(changed.text_hash).not.toBe(first.text_hash);
    await store(id, changed.text_hash as string);
    expect(await toRead()).toEqual([]);

    await db.query("update nudge.jobs set title = 'Graduate intern' where id = $1", [id]);
    expect(await toRead()).toHaveLength(1);
    await store(id, (await toRead())[0].text_hash as string);
    // Only seen again: nothing to read.
    await db.query("update nudge.jobs set last_seen_at = now() where id = $1", [id]);
    expect(await toRead()).toEqual([]);
    expect(await toRead(100, 2)).toHaveLength(1);
  });

  it("tries a posting that could not be read a few times, and again when it changes", async () => {
    const id = await add(ats, "Intern", TEXT);
    const hash = (await toRead())[0].text_hash as string;
    await store(id, hash, null, 2);
    expect(await toRead()).toMatchObject([{ job_id: id, failed_attempts: 2 }]);
    await store(id, hash, null, 3);
    expect(await toRead()).toEqual([]);
    await db.query("update nudge.jobs set description = description || ' More.' where id = $1", [id]);
    expect(await toRead()).toMatchObject([{ job_id: id, failed_attempts: 0 }]);
  });

  it("gives a posting again when its source no longer counts as whole (or now does)", async () => {
    const id = await add(ats, "Intern", TEXT);
    const hash = (await toRead())[0].text_hash as string;
    await store(id, hash);
    expect(await toRead()).toEqual([]);
    // The worker now calls this source a part: the stored "whole posting" is no longer true.
    const asPart = () =>
      worker("select job_id, whole_posting, failed_attempts from nudge.postings_to_read($1, $2, 1, 200, 3, 100)", [[jsearch], [ats]]);
    expect(await asPart()).toEqual([{ job_id: id, whole_posting: false, failed_attempts: 0 }]);
    await worker("update nudge.job_readings set whole_posting = false where job_id = $1", [id]);
    expect(await asPart()).toEqual([]);
    // And back: a reading of a part is read again once the source gives the whole posting.
    expect(await toRead()).toMatchObject([{ job_id: id, whole_posting: true }]);
  });

  it("is the worker's only", async () => {
    await expect(rows(student, "select * from nudge.postings_to_read('{}', '{}', 1, 200, 3, 10)")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select * from nudge.postings_to_read('{}', '{}', 1, 200, 3, 10)")).rejects.toThrow(/permission denied/);
  });
});

describe("nudge.worker_ai_days", () => {
  const add = (microUsd: number, day = "2026-12-21", key = "worker:pipeline") =>
    worker("select nudge.add_worker_ai_spend($1, $2, $3) as total", [key, day, microUsd]);

  it("adds each call to the day's count and returns the new total", async () => {
    expect(await add(700)).toEqual([{ total: 700 }]);
    expect(await add(300)).toEqual([{ total: 1000 }]);
    expect(await add(0)).toEqual([{ total: 1000 }]);
    expect(await add(50, "2026-12-22")).toEqual([{ total: 50 }]);
    expect(await add(5, "2026-12-21", "worker:other")).toEqual([{ total: 5 }]);
    expect(await worker("select day::text, spent_micro_usd, calls from nudge.worker_ai_days where budget_key = 'worker:pipeline' order by day")).toEqual([
      { day: "2026-12-21", spent_micro_usd: 1000, calls: 3 },
      { day: "2026-12-22", spent_micro_usd: 50, calls: 1 },
    ]);
  });

  it("refuses a cost below zero and missing arguments", async () => {
    await expect(add(-1)).rejects.toMatchObject({ code: "22023" });
    await expect(worker("select nudge.add_worker_ai_spend(null, '2026-12-21', 1)")).rejects.toMatchObject({ code: "22023" });
    await expect(worker("select nudge.add_worker_ai_spend('worker:pipeline', null, 1)")).rejects.toMatchObject({ code: "22023" });
  });

  it("is the worker's only", async () => {
    await add(700);
    await expect(rows(student, "select day from nudge.worker_ai_days")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "select nudge.add_worker_ai_spend('worker:pipeline', '2026-12-21', 1)")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select nudge.add_worker_ai_spend('worker:pipeline', '2026-12-21', 1)")).rejects.toThrow(/permission denied/);
    for (const role of ["anon", "authenticated"]) {
      expect(await owner<boolean>("select has_table_privilege($1, 'nudge.worker_ai_days', 'select, insert, update, delete')", [role])).toBe(false);
      expect(await owner<boolean>("select has_function_privilege($1, 'nudge.add_worker_ai_spend(text, date, bigint)', 'execute')", [role])).toBe(false);
    }
  });
});
