// Tests of the Nudge LinkedIn connection (20261208000003): the risk must be accepted before
// anything is read or stored, reads are capped per day, and switching off removes what was read.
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

// The session each student calls with (their access token names it), made on first use.
const sessions = new Map<string, string>();
async function sessionOf(userId: string): Promise<string> {
  if (!sessions.has(userId)) {
    sessions.set(userId, await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [userId]));
  }
  return sessions.get(userId)!;
}

// Runs a query as a signed-in student whose access token belongs to a live session.
async function signedIn(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  const sessionId = await sessionOf(userId);
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const accept = (userId: string, version = 1) => signedIn(userId, "select nudge.accept_linkedin_risk($1)", [version]);
const claim = async (userId: string, kind: string) =>
  (await signedIn(userId, "select * from nudge.claim_linkedin_read($1)", [kind]))[0];
const switchOff = async (userId: string) =>
  (await signedIn(userId, "select nudge.switch_off_linkedin() as was_on"))[0].was_on;
const addThread = (userId: string, key: string | null, name = "Sam") =>
  signedIn(userId, "insert into nudge.linkedin_threads (thread_key, participant_name) values ($1, $2) returning id", [key, name]);
const logged = (userId: string) =>
  owner<number>("select count(*)::int from nudge.activity_log where user_id = $1 and subject_type = 'linkedin'", [userId]);

beforeEach(async () => {
  sessions.clear();
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("accepting the risk", () => {
  it("creates the student's row with the database's time and logs it", async () => {
    await accept(a, 1);
    const rows = await signedIn(a, "select risk_text_version, risk_accepted_at <= now() as past from nudge.linkedin_connections");
    expect(rows).toEqual([{ risk_text_version: 1, past: true }]);
    expect(await logged(a)).toBe(1);
  });

  it("changes nothing when the same version is accepted again", async () => {
    await accept(a, 1);
    await db.query("update nudge.linkedin_connections set risk_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await accept(a, 1);
    expect(await owner("select risk_accepted_at < now() - interval '1 hour' from nudge.linkedin_connections where user_id = $1", [a])).toBe(true);
    expect(await logged(a)).toBe(1);
  });

  // A later migration raises the version that can be accepted.
  const raiseTextTo = (version: number) =>
    db.exec(`create or replace function nudge_private.linkedin_risk_text_version() returns integer language sql immutable set search_path = '' as $$ select ${version} $$`);

  it("refuses a version of the text the database does not know", async () => {
    await expect(accept(a, 5)).rejects.toMatchObject({ code: "22023" });
    await expect(accept(a, 32767)).rejects.toMatchObject({ code: "22023" });
    expect(await owner("select count(*)::int from nudge.linkedin_connections where user_id = $1", [a])).toBe(0);
    expect(await logged(a)).toBe(0);
  });

  it("keeps a newer acceptance when an older text is accepted afterwards", async () => {
    await raiseTextTo(2);
    await accept(a, 2);
    await db.query("update nudge.linkedin_connections set risk_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await accept(a, 1);
    expect(await owner("select risk_text_version from nudge.linkedin_connections where user_id = $1", [a])).toBe(2);
    expect(await owner("select risk_accepted_at < now() - interval '1 hour' from nudge.linkedin_connections where user_id = $1", [a])).toBe(true);
    expect(await logged(a)).toBe(1);
  });

  it("records a newer text with a new time", async () => {
    await accept(a, 1);
    await db.query("update nudge.linkedin_connections set risk_accepted_at = now() - interval '1 day' where user_id = $1", [a]);
    await raiseTextTo(2);
    await accept(a, 2);
    expect(await owner("select risk_text_version from nudge.linkedin_connections where user_id = $1", [a])).toBe(2);
    expect(await owner("select risk_accepted_at > now() - interval '1 hour' from nudge.linkedin_connections where user_id = $1", [a])).toBe(true);
    expect(await logged(a)).toBe(2);
  });

  it("refuses a caller without a live session, and a bad version", async () => {
    await expect(as(db, a, (tx) => tx.query("select nudge.accept_linkedin_risk(1)"))).rejects.toMatchObject({ code: "28000" });
    await expect(accept(a, 0)).rejects.toMatchObject({ code: "22023" });
    await expect(as(db, null, (tx) => tx.query("select nudge.accept_linkedin_risk(1)"))).rejects.toThrow();
  });

  it("cannot be forged or removed by the student directly", async () => {
    await expect(signedIn(a, "insert into nudge.linkedin_connections (user_id, risk_text_version) values ($1, 1)", [a])).rejects.toMatchObject({ code: "42501" });
    await accept(a, 1);
    await expect(signedIn(a, "update nudge.linkedin_connections set risk_accepted_at = now() - interval '1 year'")).rejects.toMatchObject({ code: "42501" });
    await expect(signedIn(a, "update nudge.linkedin_connections set risk_text_version = 9")).rejects.toMatchObject({ code: "42501" });
    await expect(signedIn(a, "delete from nudge.linkedin_connections")).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the student's row", () => {
  it("lets the student store what was read, and only on their own row", async () => {
    await accept(a, 1);
    await accept(b, 1);
    await signedIn(a, "update nudge.linkedin_connections set headline = 'Student', profile_sections = '{\"about\":\"Hi\"}', profile_read_at = now()");
    expect(await owner("select headline from nudge.linkedin_connections where user_id = $1", [a])).toBe("Student");
    expect(await owner("select headline from nudge.linkedin_connections where user_id = $1", [b])).toBeNull();
    expect(await signedIn(a, "select user_id from nudge.linkedin_connections")).toEqual([{ user_id: a }]);
  });

  it("refuses profile sections that are not an object or are too large", async () => {
    await accept(a, 1);
    await expect(signedIn(a, "update nudge.linkedin_connections set profile_sections = '[]'")).rejects.toMatchObject({ code: "23514" });
    await expect(
      signedIn(a, "update nudge.linkedin_connections set profile_sections = jsonb_build_object('about', repeat('x', 70000))"),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("claiming a read", () => {
  it("is refused before the risk is accepted", async () => {
    await expect(claim(a, "profile")).rejects.toMatchObject({ code: "55000" });
  });

  it("counts up to the daily limit and then says no", async () => {
    await accept(a, 1);
    expect(await claim(a, "connections")).toEqual({ allowed: true, used: 1, daily_limit: 3 });
    expect(await claim(a, "connections")).toEqual({ allowed: true, used: 2, daily_limit: 3 });
    expect(await claim(a, "connections")).toEqual({ allowed: true, used: 3, daily_limit: 3 });
    expect(await claim(a, "connections")).toEqual({ allowed: false, used: 3, daily_limit: 3 });
    expect(await owner("select reads from nudge_private.linkedin_reads where user_id = $1 and kind = 'connections'", [a])).toBe(3);
  });

  it("counts each kind and each student on their own", async () => {
    await accept(a, 1);
    await accept(b, 1);
    for (let i = 0; i < 3; i += 1) await claim(a, "connections");
    expect((await claim(a, "profile")).allowed).toBe(true);
    expect((await claim(b, "connections")).allowed).toBe(true);
  });

  it("starts again the next day and forgets counts older than a month", async () => {
    await accept(a, 1);
    for (let i = 0; i < 4; i += 1) await claim(a, "messages");
    expect((await claim(a, "messages")).allowed).toBe(false);
    await db.query("update nudge_private.linkedin_reads set day = day - 1 where user_id = $1", [a]);
    expect(await claim(a, "messages")).toEqual({ allowed: true, used: 1, daily_limit: 4 });
    await db.query("update nudge_private.linkedin_reads set day = day - 40 where user_id = $1 and reads = 4", [a]);
    await claim(a, "messages");
    expect(await owner("select count(*)::int from nudge_private.linkedin_reads where user_id = $1", [a])).toBe(1);
  });

  it("refuses an unknown kind and a caller without a live session", async () => {
    await accept(a, 1);
    await expect(claim(a, "everything")).rejects.toMatchObject({ code: "22023" });
    await expect(as(db, a, (tx) => tx.query("select * from nudge.claim_linkedin_read('profile')"))).rejects.toMatchObject({ code: "28000" });
  });

  it("lists today's reads per kind for the student", async () => {
    await accept(a, 1);
    await claim(a, "thread");
    await claim(a, "thread");
    const rows = await signedIn(a, "select * from nudge.linkedin_reads_today() order by kind");
    expect(rows).toEqual([
      { kind: "connections", used: 0, daily_limit: 3 },
      { kind: "job_page", used: 0, daily_limit: 40 },
      { kind: "jobs", used: 0, daily_limit: 10 },
      { kind: "messages", used: 0, daily_limit: 4 },
      { kind: "profile", used: 0, daily_limit: 5 },
      { kind: "thread", used: 2, daily_limit: 40 },
    ]);
    expect((await signedIn(b, "select * from nudge.linkedin_reads_today()")).every((r) => r.used === 0)).toBe(true);
  });

  it("keeps the count table closed to every role of the API", async () => {
    expect(await owner("select count(*)::int from pg_policies where schemaname = 'nudge_private' and tablename = 'linkedin_reads'")).toBe(0);
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const right of ["select", "insert", "update", "delete", "truncate"]) {
        expect(await owner("select has_table_privilege($1, 'nudge_private.linkedin_reads', $2)", [role, right])).toBe(false);
      }
    }
  });
});

describe("conversations", () => {
  it("can only be stored while the risk is accepted", async () => {
    await expect(addThread(a, "t1")).rejects.toMatchObject({ code: "42501" });
    await accept(a, 1);
    expect(await addThread(a, "t1")).toHaveLength(1);
  });

  it("are the student's own: another student sees and changes nothing", async () => {
    await accept(a, 1);
    await accept(b, 1);
    await addThread(a, "t1");
    expect(await signedIn(b, "select id from nudge.linkedin_threads")).toEqual([]);
    await signedIn(b, "update nudge.linkedin_threads set participant_name = 'x'");
    await signedIn(b, "delete from nudge.linkedin_threads");
    expect(await owner("select participant_name from nudge.linkedin_threads where user_id = $1", [a])).toBe("Sam");
    await expect(
      signedIn(b, "insert into nudge.linkedin_threads (user_id, thread_key, participant_name) values ($1, 't2', 'Eve')", [a]),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("keep one row per opened conversation, and any number that were only listed", async () => {
    await accept(a, 1);
    await addThread(a, "t1");
    await expect(addThread(a, "t1")).rejects.toMatchObject({ code: "23505" });
    await addThread(a, null, "Kim");
    await addThread(a, null, "Kim");
    expect(await owner("select count(*)::int from nudge.linkedin_threads where user_id = $1", [a])).toBe(3);
  });

  it("bound the messages of one conversation", async () => {
    await accept(a, 1);
    await addThread(a, "t1");
    await expect(signedIn(a, "update nudge.linkedin_threads set messages = '{}'")).rejects.toMatchObject({ code: "23514" });
    await expect(
      signedIn(a, "update nudge.linkedin_threads set messages = (select jsonb_agg(jsonb_build_object('body', 'x')) from generate_series(1, 201))"),
    ).rejects.toMatchObject({ code: "23514" });
    await signedIn(a, "update nudge.linkedin_threads set messages = '[{\"body\":\"Hi\"}]'");
  });

  it("are capped at 300 per student", async () => {
    await accept(a, 1);
    await db.query(
      "insert into nudge.linkedin_threads (user_id, thread_key, participant_name) select $1, 'k' || g, 'P' from generate_series(1, 300) g",
      [a],
    );
    await expect(addThread(a, "one-more")).rejects.toMatchObject({ code: "54000" });
  });
});

describe("switching LinkedIn off", () => {
  it("removes the acceptance, the profile and the conversations, and logs it", async () => {
    await accept(a, 1);
    await addThread(a, "t1");
    expect(await switchOff(a)).toBe(true);
    expect(await owner("select count(*)::int from nudge.linkedin_connections where user_id = $1", [a])).toBe(0);
    expect(await owner("select count(*)::int from nudge.linkedin_threads where user_id = $1", [a])).toBe(0);
    expect(await logged(a)).toBe(2);
    await expect(claim(a, "profile")).rejects.toMatchObject({ code: "55000" });
  });

  it("takes the conversations with the connection row, however the row goes", async () => {
    await accept(a, 1);
    await addThread(a, "t1");
    // As the owner, past switch_off_linkedin: the conversations cannot stay behind.
    await db.query("delete from nudge.linkedin_connections where user_id = $1", [a]);
    expect(await owner("select count(*)::int from nudge.linkedin_threads where user_id = $1", [a])).toBe(0);
    // And none can be stored without the row, not even by the owner.
    await expect(db.query("insert into nudge.linkedin_threads (user_id, thread_key, participant_name) values ($1, 't2', 'Sam')", [a])).rejects.toMatchObject({ code: "23503" });
  });

  it("refuses a conversation over 100,000 bytes", async () => {
    await accept(a, 1);
    const big = JSON.stringify([{ body: "x".repeat(100_000) }]);
    await expect(
      signedIn(a, "insert into nudge.linkedin_threads (thread_key, participant_name, messages) values ('big', 'Sam', $1::jsonb)", [big]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("says so when LinkedIn was not on, and touches nobody else", async () => {
    await accept(b, 1);
    await addThread(b, "t1");
    expect(await switchOff(a)).toBe(false);
    expect(await logged(a)).toBe(0);
    expect(await owner("select count(*)::int from nudge.linkedin_threads where user_id = $1", [b])).toBe(1);
  });

  it("does not win reads back", async () => {
    await accept(a, 1);
    for (let i = 0; i < 3; i += 1) await claim(a, "connections");
    await switchOff(a);
    await accept(a, 1);
    expect((await claim(a, "connections")).allowed).toBe(false);
  });
});

describe("deleting the account", () => {
  it("removes everything about LinkedIn", async () => {
    await accept(a, 1);
    await addThread(a, "t1");
    await claim(a, "profile");
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner("select count(*)::int from nudge.linkedin_connections")).toBe(0);
    expect(await owner("select count(*)::int from nudge.linkedin_threads")).toBe(0);
    expect(await owner("select count(*)::int from nudge_private.linkedin_reads")).toBe(0);
  });
});
