// Tests of automatic applying (20261209000002, and 20261221000001, 20261221000005 and 20261222000002 for the text's versions 2, 3 and 4): the switch is never on without the student's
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

describe("nudge.rules for automatic applying", () => {
  it("records the agreement only through the function, with the database's clock", async () => {
    await signedIn(a, "select nudge.accept_auto_apply(1)");
    expect(await rows(a, "select auto_apply, auto_apply_text_version, auto_apply_accepted_at > now() - interval '1 minute' as fresh from nudge.rules")).toEqual([
      { auto_apply: false, auto_apply_text_version: 1, fresh: true },
    ]);
    expect(await owner<number>("select count(*)::int from nudge.activity_log where user_id = $1 and action = 'auto_apply_accepted'", [a])).toBe(1);
    // Again changes nothing, and writes no second line.
    await db.query("update nudge.rules set auto_apply_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await signedIn(a, "select nudge.accept_auto_apply(1)");
    expect(await owner<boolean>("select auto_apply_accepted_at < now() - interval '1 hour' from nudge.rules where user_id = $1", [a])).toBe(true);
    expect(await owner<number>("select count(*)::int from nudge.activity_log where user_id = $1 and action = 'auto_apply_accepted'", [a])).toBe(1);
  });

  it("keeps the student's rules when they agree later", async () => {
    await rows(a, "insert into nudge.rules (auto_apply, min_match_score, daily_cap) values (true, 70, 3)");
    await signedIn(a, "select nudge.accept_auto_apply(1)");
    expect(await rows(a, "select auto_apply, min_match_score, daily_cap, auto_apply_text_version from nudge.rules")).toEqual([
      { auto_apply: true, min_match_score: 70, daily_cap: 3, auto_apply_text_version: 1 },
    ]);
  });

  it("records a newer text with a new time, and never goes back to the older one", async () => {
    await signedIn(a, "select nudge.accept_auto_apply(1)");
    await db.query("update nudge.rules set auto_apply_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await signedIn(a, "select nudge.accept_auto_apply(2)");
    expect(await rows(a, "select auto_apply_text_version from nudge.rules")).toEqual([{ auto_apply_text_version: 2 }]);
    await db.query("update nudge.rules set auto_apply_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await signedIn(a, "select nudge.accept_auto_apply(3)");
    expect(await rows(a, "select auto_apply_text_version from nudge.rules")).toEqual([{ auto_apply_text_version: 3 }]);
    await db.query("update nudge.rules set auto_apply_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await signedIn(a, "select nudge.accept_auto_apply(4)");
    const fresh = [{ auto_apply_text_version: 4, fresh: true }];
    const read = "select auto_apply_text_version, auto_apply_accepted_at > now() - interval '1 minute' as fresh from nudge.rules";
    expect(await rows(a, read)).toEqual(fresh);
    await signedIn(a, "select nudge.accept_auto_apply(1)");
    await signedIn(a, "select nudge.accept_auto_apply(2)");
    await signedIn(a, "select nudge.accept_auto_apply(3)");
    expect(await rows(a, read)).toEqual(fresh);
    expect(await owner<number>("select count(*)::int from nudge.activity_log where user_id = $1 and action = 'auto_apply_accepted'", [a])).toBe(4);
  });

  it("refuses a text the database does not know, and a caller without a live session", async () => {
    await expect(signedIn(a, "select nudge.accept_auto_apply(5)")).rejects.toMatchObject({ code: "22023" });
    await expect(signedIn(a, "select nudge.accept_auto_apply(0)")).rejects.toMatchObject({ code: "22023" });
    await expect(as(db, a, (tx) => tx.query("select nudge.accept_auto_apply(1)"))).rejects.toMatchObject({ code: "28000" });
    expect(await owner<number>("select count(*)::int from nudge.rules")).toBe(0);
  });

  it("does not let a student write the agreement themselves", async () => {
    await expect(rows(a, "insert into nudge.rules (auto_apply_accepted_at, auto_apply_text_version) values (now(), 1)")).rejects.toThrow(/permission denied/);
    await rows(a, "insert into nudge.rules (auto_apply) values (true)");
    await expect(rows(a, "update nudge.rules set auto_apply_accepted_at = now(), auto_apply_text_version = 1")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.rules set auto_apply_text_version = 9")).rejects.toThrow(/permission denied/);
  });

  it("still takes what the rules screen saves, also from before this change", async () => {
    await rows(a, "insert into nudge.rules (user_id, auto_apply, paused, min_match_score, daily_cap, excluded_company_ids, excluded_company_names) values ($1, true, false, null, 5, '{}', '{}')", [a]);
    await rows(
      a,
      "insert into nudge.rules (user_id, auto_apply, paused, daily_cap, pause_after_rejections) values ($1, false, true, 9, 5) on conflict (user_id) do update set user_id = excluded.user_id, auto_apply = excluded.auto_apply, paused = excluded.paused, daily_cap = excluded.daily_cap, pause_after_rejections = excluded.pause_after_rejections",
      [a],
    );
    await rows(a, "update nudge.rules set paused = true, auto_paused_at = now()");
    expect(await rows(a, "select auto_apply, paused, daily_cap, pause_after_rejections from nudge.rules")).toEqual([{ auto_apply: false, paused: true, daily_cap: 9, pause_after_rejections: 5 }]);
    expect(await rows(b, "select 1 from nudge.rules")).toEqual([]);
  });

  it("has the rule for a CV written per job, off until the student switches it on (20261209000003)", async () => {
    await rows(a, "insert into nudge.rules (auto_apply) values (false)");
    expect(await rows(a, "select tailored_cv from nudge.rules")).toEqual([{ tailored_cv: false }]);
    await rows(a, "update nudge.rules set tailored_cv = true");
    await rows(b, "insert into nudge.rules (user_id, tailored_cv) values ($1, true) on conflict (user_id) do update set tailored_cv = excluded.tailored_cv", [b]);
    expect(await rows(a, "select tailored_cv from nudge.rules")).toEqual([{ tailored_cv: true }]);
    // Still not the agreement, and still only their own row.
    await expect(rows(a, "update nudge.rules set tailored_cv = true, auto_apply_text_version = 1")).rejects.toThrow(/permission denied/);
    expect((await rows(b, "update nudge.rules set tailored_cv = false where user_id = $1 returning user_id", [a])).length).toBe(0);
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

  it("keeps what was sent when the tracker entry or the job's row is removed", async () => {
    const mine = (await rows(a, "insert into nudge.applications (title, job_id) values ('Mine', $1) returning id", [job]))[0].id;
    await rows(a, "insert into nudge.apply_queue (job_id, state, application_id, attempts) values ($1, 'sent', $2, 25)", [job, mine]);
    await rows(a, "delete from nudge.applications where id = $1", [mine]);
    expect(await rows(a, "select state, application_id from nudge.apply_queue")).toEqual([{ state: "sent", application_id: null }]);
    await db.query("delete from nudge.jobs where id = $1", [job]);
    expect(await rows(a, "select state, job_id from nudge.apply_queue")).toEqual([{ state: "sent", job_id: null }]);
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner<number>("select count(*)::int from nudge.apply_queue")).toBe(0);
  });

  it("is closed to visitors", async () => {
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.apply_queue', 'select')")).toBe(false);
  });
});
