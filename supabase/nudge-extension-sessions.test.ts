// Tests of the record of Nudge extension sessions (20261207000006): recorded by the server,
// listed and ended by the student, capped per student, and holding no token.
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

// The Nudge server: the service role, no signed-in student.
async function server(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

// A session as Supabase Auth makes one, with a refresh token.
async function mint(userId: string): Promise<string> {
  const id = await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
  await db.query("insert into auth.refresh_tokens (session_id, token) values ($1, 'secret')", [id]);
  return id;
}

const record = (userId: string, sessionId: string) =>
  server("select nudge.record_extension_session($1, $2)", [userId, sessionId]);

// Mints a session and records it, as /extension/connect does.
async function connect(userId: string): Promise<string> {
  const id = await mint(userId);
  await record(userId, id);
  return id;
}

const alive = async (sessionId: string) =>
  (await owner<number>("select count(*)::int from auth.sessions where id = $1", [sessionId])) === 1;
const list = async (userId: string) =>
  (await rows(userId, "select session_id from nudge.list_extension_sessions()")).map((r) => r.session_id);
const end = async (userId: string | null, sessionId?: string) =>
  (await rows(userId, "select nudge.end_extension_sessions($1) as ended", [sessionId ?? null]))[0].ended;
// Makes every record of a student this much older.
const age = (userId: string, interval: string) =>
  db.query(`update nudge_private.extension_sessions set created_at = created_at - interval '${interval}' where user_id = $1`, [userId]);

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("the table", () => {
  it("holds session ids only, never a token", async () => {
    const columns = (await db.query<Row>(
      "select column_name, data_type from information_schema.columns where table_schema = 'nudge_private' and table_name = 'extension_sessions' order by ordinal_position",
    )).rows;
    expect(columns).toEqual([
      { column_name: "session_id", data_type: "uuid" },
      { column_name: "user_id", data_type: "uuid" },
      { column_name: "created_at", data_type: "timestamp with time zone" },
      { column_name: "recorded", data_type: "bigint" },
    ]);
  });

  it("is reached by no role of the API, the server's included", async () => {
    await connect(a);
    await expect(rows(a, "select 1 from nudge_private.extension_sessions")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge_private.extension_sessions")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select 1 from nudge_private.extension_sessions")).rejects.toThrow(/permission denied/);
    await expect(server("select 1 from nudge_private.extension_sessions")).rejects.toThrow(/permission denied/);
    await expect(server("insert into nudge_private.extension_sessions (session_id, user_id) values (gen_random_uuid(), $1)", [a])).rejects.toThrow(/permission denied/);
  });

  it("forgets a student's records with the account", async () => {
    await connect(a);
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner("select count(*)::int from nudge_private.extension_sessions")).toBe(0);
  });
});

describe("recording", () => {
  it("is for the server only", async () => {
    const id = await mint(a);
    await expect(rows(a, "select nudge.record_extension_session($1, $2)", [a, id])).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select nudge.record_extension_session($1, $2)", [a, id])).rejects.toThrow(/permission denied/);
    await record(a, id);
    expect(await list(a)).toEqual([id]);
  });

  it("refuses a session that does not exist or is someone else's", async () => {
    const beas = await mint(b);
    await expect(record(a, "00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ code: "22023" });
    await expect(record(a, beas)).rejects.toMatchObject({ code: "22023" });
    await expect(server("select nudge.record_extension_session(null, $1)", [beas])).rejects.toMatchObject({ code: "22023" });
    await expect(server("select nudge.record_extension_session($1, null)", [a])).rejects.toMatchObject({ code: "22023" });
    expect(await owner("select count(*)::int from nudge_private.extension_sessions")).toBe(0);
    expect(await alive(beas)).toBe(true);
  });

  it("can be repeated for the same session without counting twice", async () => {
    const id = await connect(a);
    await record(a, id);
    await record(a, id);
    expect(await owner("select count(*)::int from nudge_private.extension_sessions")).toBe(1);
  });

  it("keeps the newest three live sessions and ends the older ones with their refresh tokens", async () => {
    const website = await mint(a);
    const beas = await connect(b);
    const ids = [];
    for (let i = 0; i < 5; i += 1) ids.push(await connect(a));
    expect(await Promise.all(ids.map(alive))).toEqual([false, false, true, true, true]);
    expect(await list(a)).toEqual([ids[4], ids[3], ids[2]]);
    expect(await owner("select count(*)::int from auth.refresh_tokens where session_id = any($1)", [ids.slice(0, 2)])).toBe(0);
    // Not the website's own session, and nothing of another student.
    expect(await alive(website)).toBe(true);
    expect(await alive(beas)).toBe(true);
  });

  it("counts only live sessions toward the three", async () => {
    const old = await connect(a);
    const gone = [await connect(a), await connect(a)];
    for (const id of gone) await end(a, id);
    // Three records are newer than `old`, but two of their sessions are over.
    const fresh = [await connect(a), await connect(a)];
    expect(await alive(old)).toBe(true);
    expect(await list(a)).toEqual([fresh[1], fresh[0], old]);
  });

  it("allows ten connects an hour, and ending sessions does not win any back", async () => {
    for (let i = 0; i < 10; i += 1) await connect(a);
    const eleventh = await mint(a);
    await expect(record(a, eleventh)).rejects.toMatchObject({ code: "54000" });
    expect(await end(a)).toBe(3);
    await expect(record(a, eleventh)).rejects.toMatchObject({ code: "54000" });
    // The refused one is not recorded: the server ends it itself.
    expect(await list(a)).toEqual([]);
    expect(await alive(eleventh)).toBe(true);
    // Another student is not held back.
    await connect(b);
    // An hour later there is room again, and the records of ended sessions are forgotten.
    await age(a, "61 minutes");
    await record(a, eleventh);
    expect(await list(a)).toEqual([eleventh]);
    expect(await owner("select count(*)::int from nudge_private.extension_sessions where user_id = $1", [a])).toBe(1);
  });
});

describe("listing", () => {
  it("shows a student their own live extension sessions, newest first, with when each was used", async () => {
    const website = await mint(a);
    const first = await connect(a);
    const second = await connect(a);
    await connect(b);
    await db.query("update auth.sessions set created_at = '2026-12-07T08:00:00Z' where id = any($1)", [[first, second]]);
    await db.query("update auth.sessions set refreshed_at = '2026-12-07 09:30:00' where id = $1", [second]);
    const listed = await rows(a, "select session_id, connected_at is not null as connected, to_char(last_used_at at time zone 'UTC', 'HH24:MI') as used from nudge.list_extension_sessions()");
    expect(listed).toEqual([
      { session_id: second, connected: true, used: "09:30" },
      { session_id: first, connected: true, used: "08:00" },
    ]);
    expect(listed.map((r) => r.session_id)).not.toContain(website);
  });

  it("leaves out a session that is over", async () => {
    const signedOut = await connect(a);
    const expired = await connect(a);
    const live = await connect(a);
    await db.query("delete from auth.sessions where id = $1", [signedOut]);
    await db.query("update auth.sessions set not_after = now() - interval '1 minute' where id = $1", [expired]);
    expect(await list(a)).toEqual([live]);
  });

  it("is not for signed-out visitors", async () => {
    await expect(rows(null, "select * from nudge.list_extension_sessions()")).rejects.toThrow(/permission denied/);
  });
});

describe("ending", () => {
  it("ends one session, or all of them, and says how many", async () => {
    const ids = [await connect(a), await connect(a), await connect(a)];
    expect(await end(a, ids[1])).toBe(1);
    expect(await Promise.all(ids.map(alive))).toEqual([true, false, true]);
    expect(await owner("select count(*)::int from auth.refresh_tokens where session_id = $1", [ids[1]])).toBe(0);
    expect(await end(a, ids[1])).toBe(0);
    expect(await end(a)).toBe(2);
    expect(await end(a)).toBe(0);
    expect(await list(a)).toEqual([]);
  });

  it("never ends the website session, or anything of another student", async () => {
    const website = await mint(a);
    const mine = await connect(a);
    const beasWebsite = await mint(b);
    const beas = await connect(b);
    for (const id of [website, beasWebsite, beas]) expect(await end(a, id)).toBe(0);
    expect(await end(a)).toBe(1);
    expect(await Promise.all([website, mine, beasWebsite, beas].map(alive))).toEqual([true, false, true, true]);
    expect(await list(b)).toEqual([beas]);
  });

  it("is refused for a signed-out visitor, and is not the server's to call for a student", async () => {
    await connect(a);
    await expect(end(null)).rejects.toThrow(/permission denied/);
    await expect(server("select nudge.end_extension_sessions()")).rejects.toThrow(/permission denied/);
    await expect(server("select * from nudge.list_extension_sessions()")).rejects.toThrow(/permission denied/);
    // A signed-in token whose user is gone has no id: refused, not "ended 0".
    await expect(
      as(db, a, async (tx) => {
        await tx.query("select set_config('request.jwt.claims', '{}', true)");
        return tx.query("select nudge.end_extension_sessions()");
      }),
    ).rejects.toMatchObject({ code: "28000" });
  });
});
