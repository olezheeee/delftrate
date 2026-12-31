// Tests of the Nudge sign-in handoff tokens: issued by a signed-in student, consumed once by
// the server (service_role), and never reachable through the API tables.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

const hex = (c: string) => c.repeat(64);
const T1 = hex("a");
const S1 = hex("b");

// A finished DelftRate account: a confirmed address (unless asked otherwise) and a profile.
async function newUser(confirmed = true, profile = true): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users (email_confirmed_at) values ($1) returning id",
    [confirmed ? new Date().toISOString() : null],
  );
  if (profile) {
    await db.query("insert into public.profiles (id, programme_id, year) values ($1, 'AE', 1)", [
      rows[0].id,
    ]);
  }
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// As a signed-in student whose access token names this session.
async function withSession(userId: string, sessionId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const newSession = (userId: string) => owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [userId]);

// A signed-in student has a live session, as a browser that is logged in on DelftRate has.
const ISSUE = "select nudge.issue_handoff_token($1, $2)";
const issue = async (userId: string | null, token = T1, state = S1) =>
  userId ? withSession(userId, await newSession(userId), ISSUE, [token, state]) : rows(null, ISSUE, [token, state]);

// The Nudge server: the service role, no signed-in student.
async function consume(token = T1, state = S1): Promise<string | null> {
  const result = await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query<{ id: string | null }>("select nudge.consume_handoff_token($1, $2) as id", [
      token,
      state,
    ]);
  });
  return result.rows[0].id;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

describe("issuing and consuming", () => {
  it("returns the student's id for the right hashes, once", async () => {
    await issue(a);
    expect(await consume()).toBe(a);
    expect(await consume()).toBeNull();
  });

  it("returns null for a wrong state hash and keeps the token usable", async () => {
    await issue(a);
    expect(await consume(T1, hex("c"))).toBeNull();
    expect(await consume(hex("d"), S1)).toBeNull();
    expect(await consume()).toBe(a);
  });

  it("returns null for an expired token", async () => {
    await issue(a);
    await db.query("update nudge_private.handoff_tokens set expires_at = now() - interval '1 second'");
    expect(await consume()).toBeNull();
  });

  it("expires after sixty seconds by default", async () => {
    await issue(a);
    const secs = await owner<number>(
      "select extract(epoch from expires_at - created_at)::int from nudge_private.handoff_tokens",
    );
    expect(secs).toBe(60);
  });

  it("returns null when the account was unconfirmed after the token was issued", async () => {
    await issue(a);
    await db.query("update auth.users set email_confirmed_at = null where id = $1", [a]);
    expect(await consume()).toBeNull();
  });

  it("stores only the caller as owner and never takes a user from the student", async () => {
    await issue(a);
    await issue(b, hex("e"), hex("f"));
    expect(await owner("select user_id from nudge_private.handoff_tokens where token_hash = $1", [T1])).toBe(a);
    expect(await owner("select user_id from nudge_private.handoff_tokens where token_hash = $1", [hex("e")])).toBe(b);
    // A third argument for another user does not exist.
    await expect(
      rows(a, "select nudge.issue_handoff_token($1, $2, $3)", [hex("1"), hex("2"), b]),
    ).rejects.toThrow(/does not exist/);
  });
});

describe("refusals", () => {
  it("does not issue to an unconfirmed account", async () => {
    const u = await newUser(false);
    await expect(issue(u)).rejects.toThrow(/not confirmed/);
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
  });

  it("does not issue to an account whose registration is not finished", async () => {
    const u = await newUser(true, false);
    await expect(issue(u)).rejects.toThrow(/Registration not finished/);
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
  });

  it("treats an account deleted elsewhere, with a still-valid token, as signed out", async () => {
    const session = await newSession(a);
    await db.query("delete from auth.users where id = $1", [a]);
    await expect(withSession(a, session, ISSUE, [T1, S1])).rejects.toMatchObject({ code: "28000" });
  });

  it("treats a session that was ended, with a still-valid token, as signed out", async () => {
    const session = await newSession(a);
    const other = await newSession(a);
    await db.query("delete from auth.sessions where id = $1", [session]);
    await expect(withSession(a, session, ISSUE, [T1, S1])).rejects.toMatchObject({ code: "28000" });
    // Past its end, though its row is still there.
    await db.query("update auth.sessions set not_after = now() - interval '1 second' where id = $1", [other]);
    await expect(withSession(a, other, ISSUE, [T1, S1])).rejects.toMatchObject({ code: "28000" });
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
    // A new log-in works again.
    await issue(a);
    expect(await consume()).toBe(a);
  });

  it("does not issue for a token that names no session, or another student's", async () => {
    await expect(rows(a, ISSUE, [T1, S1])).rejects.toMatchObject({ code: "28000" });
    await expect(withSession(a, await newSession(b), ISSUE, [T1, S1])).rejects.toMatchObject({ code: "28000" });
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
  });

  it("does not issue to a signed-out visitor", async () => {
    await expect(issue(null)).rejects.toThrow(/permission denied/);
  });

  it("does not let anon or a student consume", async () => {
    await issue(a);
    await expect(rows(null, "select nudge.consume_handoff_token($1, $2)", [T1, S1])).rejects.toThrow(/permission denied/);
    await expect(rows(a, "select nudge.consume_handoff_token($1, $2)", [T1, S1])).rejects.toThrow(/permission denied/);
    expect(await consume()).toBe(a);
  });

  it("refuses malformed hashes", async () => {
    for (const [t, s] of [
      ["abc", S1],
      [T1, "xyz"],
      [hex("A"), S1],
      [T1, hex("g")],
      [T1 + "0", S1],
    ]) {
      await expect(issue(a, t, s)).rejects.toThrow(/Invalid hash/);
    }
    await expect(withSession(a, await newSession(a), "select nudge.issue_handoff_token(null, $1)", [S1])).rejects.toThrow(/Invalid hash/);
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
  });

  it("refuses the sixth live token and cleans up used and expired rows on the next issue", async () => {
    for (const c of "12345") await issue(a, hex(c), S1);
    await expect(issue(a, hex("6"), S1)).rejects.toThrow(/Too many/);
    // Another student is not affected.
    await issue(b, hex("7"), S1);

    // One used and one expired token make room again, and their rows are deleted.
    expect(await consume(hex("1"), S1)).toBe(a);
    await db.query(
      "update nudge_private.handoff_tokens set expires_at = now() - interval '1 second' where token_hash = $1",
      [hex("2")],
    );
    await issue(a, hex("6"), S1);
    expect(
      await owner("select count(*)::int from nudge_private.handoff_tokens where user_id = $1", [a]),
    ).toBe(4);
    expect(
      await owner("select count(*)::int from nudge_private.handoff_tokens where token_hash in ($1, $2)", [hex("1"), hex("2")]),
    ).toBe(0);
  });
});

describe("blocked accounts", () => {
  const block = (id: string, until: string) =>
    db.query(`update auth.users set banned_until = now() + interval '${until}' where id = $1`, [id]);

  it("does not issue to a blocked account, with its own error code", async () => {
    await block(a, "1 day");
    await expect(issue(a)).rejects.toMatchObject({ code: "NUD03" });
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(0);
  });

  it("issues again once the block has run out", async () => {
    await block(a, "-1 second");
    await issue(a);
    expect(await consume()).toBe(a);
  });

  it("returns null when the account was blocked after the token was issued", async () => {
    await issue(a);
    await block(a, "1 day");
    expect(await consume()).toBeNull();
    // The token stays unused: lifting the block in time lets it through.
    await db.query("update auth.users set banned_until = null where id = $1", [a]);
    expect(await consume()).toBe(a);
  });
});

describe("error codes", () => {
  it("are distinct for each refusal of the function itself", async () => {
    await expect(issue(await newUser(false))).rejects.toMatchObject({ code: "NUD01" });
    await expect(issue(await newUser(true, false))).rejects.toMatchObject({ code: "NUD02" });
    await expect(issue(null)).rejects.toMatchObject({ code: "42501" });
    await expect(issue(a, "abc")).rejects.toMatchObject({ code: "22023" });
  });
});

describe("clean-up", () => {
  it("removes every student's used and expired tokens on the next issue", async () => {
    await issue(a, hex("1"), S1);
    await issue(a, hex("2"), S1);
    await issue(a, hex("3"), S1);
    expect(await consume(hex("1"), S1)).toBe(a);
    await db.query(
      "update nudge_private.handoff_tokens set expires_at = now() - interval '1 second' where token_hash = $1",
      [hex("2")],
    );
    await issue(b, hex("4"), S1);
    expect(
      (await db.query<{ token_hash: string }>("select token_hash from nudge_private.handoff_tokens order by 1")).rows.map(
        (r) => r.token_hash,
      ),
    ).toEqual([hex("3"), hex("4")]);
  });

  it("has an index on expires_at", async () => {
    expect(
      await owner(
        "select count(*)::int from pg_indexes where schemaname = 'nudge_private' and tablename = 'handoff_tokens' and indexdef like '%(expires_at)%'",
      ),
    ).toBe(1);
  });
});

describe("the token table", () => {
  it("cannot be read or written through the API", async () => {
    await issue(a);
    for (const who of [null, a]) {
      for (const sql of [
        "select 1 from nudge_private.handoff_tokens",
        `insert into nudge_private.handoff_tokens (token_hash, state_hash, user_id) values ('${hex("9")}', '${S1}', '${a}')`,
        "update nudge_private.handoff_tokens set used_at = null",
        "delete from nudge_private.handoff_tokens",
      ]) {
        await expect(rows(who, sql)).rejects.toThrow(/permission denied/);
      }
    }
    expect(await owner("select count(*)::int from nudge_private.handoff_tokens")).toBe(1);
  });

  it("has row level security on and no policies", async () => {
    expect(
      await owner("select relrowsecurity from pg_class where oid = 'nudge_private.handoff_tokens'::regclass"),
    ).toBe(true);
    expect(
      await owner("select count(*)::int from pg_policies where schemaname = 'nudge_private'"),
    ).toBe(0);
  });
});
