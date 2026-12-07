// Tests of the Nudge job pipeline schema (20261207000004): who reads and writes the two new
// tables, the checks on jobs, and what the migration does to jobs that were already there.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

const MIGRATION = "20261207000004_nudge_job_pipeline.sql";

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// As the Nudge worker: service_role, which skips row level security.
async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

async function newJob(): Promise<{ job: string; source: string }> {
  const source = await owner<string>(
    "insert into nudge.job_sources (slug, name, kind) values ('greenhouse', 'Greenhouse', 'ats') on conflict (slug) do update set name = excluded.name returning id",
  );
  const job = await owner<string>("insert into nudge.jobs (source_id, external_id, title) values ($1, gen_random_uuid()::text, 'Intern') returning id", [source]);
  return { job, source };
}

afterEach(async () => {
  await db.close();
});

describe("after the migration", () => {
  beforeEach(async () => {
    db = await createTestDatabase();
    a = await owner<string>("insert into auth.users default values returning id");
  });

  it("lets the worker write listings and feeds", async () => {
    const { job, source } = await newJob();
    await worker("insert into nudge.job_listings (job_id, source_id, external_id, url) values ($1, $2, 'acme:1', 'https://boards.example/acme/1')", [job, source]);
    await worker("update nudge.job_listings set gone_at = now()");
    await worker("insert into nudge.employer_feeds (kind, board) values ('greenhouse', 'acme')");
    await worker("update nudge.employer_feeds set last_error = 'timeout'");
    expect(await worker("select 1 from nudge.job_listings")).toHaveLength(1);
    expect(await worker("select 1 from nudge.employer_feeds")).toHaveLength(1);
  });

  it("shows a student the sites a job is on, and nothing else of a listing", async () => {
    const { job, source } = await newJob();
    await worker("insert into nudge.job_listings (job_id, source_id, external_id, url) values ($1, $2, 'acme:1', 'https://boards.example/acme/1')", [job, source]);
    // What the job's page asks for: the listings of a job with their site.
    expect(
      await rows(a, `select l.url, l.gone_at, s.slug, s.name from nudge.jobs j
        join nudge.job_listings l on l.job_id = j.id join nudge.job_sources s on s.id = l.source_id where j.id = $1`, [job]),
    ).toEqual([{ url: "https://boards.example/acme/1", gone_at: null, slug: "greenhouse", name: "Greenhouse" }]);
    for (const column of ["id", "external_id", "first_seen_at", "last_seen_at", "created_at", "updated_at"]) {
      await expect(rows(a, `select ${column} from nudge.job_listings`)).rejects.toThrow(/permission denied/);
    }
    await expect(rows(a, "select * from nudge.job_listings")).rejects.toThrow(/permission denied/);
  });

  it("lets a student change no listing", async () => {
    const { job, source } = await newJob();
    await worker("insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, 'acme:1')", [job, source]);
    await expect(rows(a, "insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, 'acme:2')", [job, source])).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.job_listings set gone_at = now()")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.job_listings set url = null")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.job_listings")).rejects.toThrow(/permission denied/);
  });

  it("gives a student nothing on employer feeds, and a signed-out visitor nothing at all", async () => {
    await worker("insert into nudge.employer_feeds (kind, board) values ('greenhouse', 'acme')");
    await expect(rows(a, "select 1 from nudge.employer_feeds")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "insert into nudge.employer_feeds (kind, board) values ('lever', 'x')")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select 1 from nudge.employer_feeds")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select url from nudge.job_listings")).rejects.toThrow(/permission denied/);
  });

  it("keeps a posting once per site", async () => {
    const { job, source } = await newJob();
    await worker("insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, 'acme:1')", [job, source]);
    await expect(worker("insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, 'acme:1')", [job, source])).rejects.toThrow(/duplicate/);
    await expect(worker("insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, $3)", [job, source, "x".repeat(501)])).rejects.toThrow(/check constraint/);
    await expect(worker("insert into nudge.job_listings (job_id, source_id, external_id, url) values ($1, $2, 'acme:2', 'ftp://x')", [job, source])).rejects.toThrow(/check constraint/);
  });

  it("removes a job's listings with the job, and keeps a site that still has listings", async () => {
    const { job, source } = await newJob();
    await worker("insert into nudge.job_listings (job_id, source_id, external_id) values ($1, $2, 'acme:1')", [job, source]);
    await expect(worker("delete from nudge.job_sources")).rejects.toThrow(/foreign key/);
    await worker("delete from nudge.jobs");
    expect(await owner("select count(*)::int from nudge.job_listings")).toBe(0);
    await worker("delete from nudge.job_sources");
  });

  it("keeps one feed per board, whatever its capitals", async () => {
    await worker("insert into nudge.employer_feeds (kind, board) values ('greenhouse', 'Acme')");
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('greenhouse', 'acme')")).rejects.toThrow(/duplicate/);
    await worker("insert into nudge.employer_feeds (kind, board) values ('lever', 'acme')");
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('workday', 'acme')")).rejects.toThrow(/check constraint/);
    expect(await worker("select board from nudge.employer_feeds where kind = 'greenhouse'")).toEqual([{ board: "Acme" }]);
  });

  it("checks what the worker writes on a job", async () => {
    const add = (cols: string, vals: string, params: unknown[] = []) => worker(`insert into nudge.jobs (${cols}) values (${vals})`, params);
    await add("title, employment_type, remote, city, description, url", "'Thesis', 'thesis', true, 'Delft', 'About the job', 'https://acme.example/1'");
    await expect(add("title", "''")).rejects.toThrow(/check constraint/);
    await expect(add("title", "$1", ["x".repeat(301)])).rejects.toThrow(/check constraint/);
    await expect(add("title, url", "'x', 'www.acme.example'")).rejects.toThrow(/check constraint/);
    await expect(add("title, employment_type", "'x', 'full_time'")).rejects.toThrow(/check constraint/);
    await expect(add("title, city", "'x', $1", ["x".repeat(201)])).rejects.toThrow(/check constraint/);
    // Closed exactly when it has a closing time.
    await expect(add("title, status", "'x', 'closed'")).rejects.toThrow(/check constraint/);
    await expect(add("title, closed_at", "'x', now()")).rejects.toThrow(/check constraint/);
    await add("title, status, closed_at", "'x', 'closed', now()");
    await worker("insert into nudge.job_sources (slug, name, kind) values ('cp', 'Career pages', 'career_page')");
  });

  it("still shows a student the jobs, with the new columns", async () => {
    await newJob();
    expect(await rows(a, "select employment_type, remote, closed_at, reposted_at from nudge.jobs")).toEqual([
      { employment_type: "other", remote: null, closed_at: null, reposted_at: null },
    ]);
    await expect(rows(a, "update nudge.jobs set description = 'x'")).rejects.toThrow(/permission denied/);
  });
});

describe("on a database that already has jobs", () => {
  it("gives a closed job its closing time without touching updated_at, and every job its listing", async () => {
    db = await createTestDatabase({ before: MIGRATION });
    const source = await owner<string>("insert into nudge.job_sources (slug, name) values ('manual', 'By hand') returning id");
    await db.query(
      `insert into nudge.jobs (source_id, external_id, title, url, status, updated_at, first_seen_at, last_seen_at) values
        ($1, 'open-1', 'Open', 'https://acme.example/1', 'open', '2026-12-01T10:00:00Z', '2026-11-20T00:00:00Z', '2026-12-01T00:00:00Z'),
        ($1, 'closed-1', 'Closed', null, 'closed', '2026-12-02T10:00:00Z', '2026-11-21T00:00:00Z', '2026-12-02T00:00:00Z'),
        (null, null, 'No site', null, 'open', '2026-12-03T10:00:00Z', now(), now())`,
      [source],
    );
    const file = migrationFiles().find((f) => basename(f) === MIGRATION);
    await db.exec(readFileSync(file!, "utf8"));

    const jobs = (await db.query<Row>("select title, closed_at = updated_at as closed_then, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD') as updated from nudge.jobs order by title")).rows;
    expect(jobs).toEqual([
      { title: "Closed", closed_then: true, updated: "2026-12-02" },
      { title: "No site", closed_then: null, updated: "2026-12-03" },
      { title: "Open", closed_then: null, updated: "2026-12-01" },
    ]);
    const listings = (await db.query<Row>(
      `select j.title, l.external_id, l.url, l.gone_at is not null as gone, l.first_seen_at = j.first_seen_at as same_first
       from nudge.job_listings l join nudge.jobs j on j.id = l.job_id order by j.title`,
    )).rows;
    expect(listings).toEqual([
      { title: "Closed", external_id: "closed-1", url: null, gone: true, same_first: true },
      { title: "Open", external_id: "open-1", url: "https://acme.example/1", gone: false, same_first: true },
    ]);
    // The trigger is back on.
    await db.query("update nudge.jobs set title = 'Open again' where title = 'Open'");
    expect(await owner("select updated_at > '2026-12-06' from nudge.jobs where title = 'Open again'")).toBe(true);
  });
});
