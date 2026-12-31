// Tests of the Nudge mail connections (20261208000005): refresh tokens live in Vault and
// nowhere else, only the server reads them back, every way a connection disappears removes
// the secret, and the history per contact is the student's own.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

async function newUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  return rows[0].id;
}

async function owner(sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await db.query<Row>(sql, params)).rows;
}

// The Nudge server: the service role, no signed-in student.
async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  const result = await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query<Row>(sql, params);
  });
  return result.rows;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// The session each student calls with (their access token names it), made on first use.
const sessions = new Map<string, string>();
async function signedIn(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  if (!sessions.has(userId)) {
    const [row] = await owner("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
    sessions.set(userId, row.id as string);
  }
  const sessionId = sessions.get(userId)!;
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const save = (userId: string, token = "rt-1", email = "a@gmail.com", provider = "google", scopes = ["mail.read"]) =>
  worker("select nudge.save_mail_token($1, $2, $3, $4, $5)", [userId, provider, email, scopes, token]);
const read = (userId: string, provider = "google") =>
  worker("select * from nudge.read_mail_token($1, $2)", [userId, provider]);
const vaultCount = async () => (await owner("select count(*)::int as n from vault.secrets"))[0].n;
const logLines = (userId: string, action: string) =>
  owner("select actor, details from nudge.activity_log where user_id = $1 and action = $2 order by id", [userId, action]);
const SAFE = "id, user_id, provider, email, scopes, created_at, updated_at, last_used_at";

beforeEach(async () => {
  sessions.clear();
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

describe("saving a token", () => {
  it("creates the row and the Vault secret, and logs it", async () => {
    await save(a);
    const [conn] = await owner("select provider, email, scopes, secret_id from nudge.mail_connections where user_id = $1", [a]);
    expect(conn).toMatchObject({ provider: "google", email: "a@gmail.com", scopes: ["mail.read"] });
    expect(await owner("select secret from vault.secrets where id = $1", [conn.secret_id])).toEqual([{ secret: "rt-1" }]);
    expect(await logLines(a, "mail_connected")).toEqual([{ actor: "system", details: { provider: "google", email: "a@gmail.com" } }]);
  });

  it("replaces the secret on a new token without a new log line, and logs a new address once", async () => {
    await save(a, "rt-1");
    await save(a, "rt-2");
    expect(await vaultCount()).toBe(1);
    expect((await read(a))[0].refresh_token).toBe("rt-2");
    expect(await logLines(a, "mail_connected")).toHaveLength(1);
    await save(a, "rt-3", "other@gmail.com");
    expect(await logLines(a, "mail_connected")).toHaveLength(2);
    expect(await vaultCount()).toBe(1);
  });

  it("keeps one connection per provider", async () => {
    await save(a, "rt-g", "a@gmail.com", "google");
    await save(a, "rt-m", "a@outlook.com", "microsoft");
    expect(await vaultCount()).toBe(2);
    expect((await read(a, "microsoft"))[0].refresh_token).toBe("rt-m");
  });

  it("refuses bad arguments with 22023", async () => {
    await expect(save(a, "")).rejects.toMatchObject({ code: "22023" });
    await expect(save(a, "x".repeat(8001))).rejects.toMatchObject({ code: "22023" });
    await expect(save(a, "rt", "  ")).rejects.toMatchObject({ code: "22023" });
    await expect(save(a, "rt", "a@b.c", "yahoo")).rejects.toMatchObject({ code: "22023" });
    await expect(worker("select nudge.save_mail_token($1, 'google', 'a@b.c', null, 'rt')", [a])).rejects.toMatchObject({ code: "22023" });
    await expect(save("00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "22023" });
    expect(await vaultCount()).toBe(0);
  });

  it("refuses a blocked account with 42501", async () => {
    await owner("update auth.users set banned_until = now() + interval '1 day' where id = $1", [a]);
    await expect(save(a)).rejects.toMatchObject({ code: "42501" });
    expect(await vaultCount()).toBe(0);
  });

  it("checks the scopes and the address on the table", async () => {
    const insert = (email: string, scopes: string[]) =>
      owner("insert into nudge.mail_connections (user_id, provider, email, scopes, secret_id) values ($1, 'google', $2, $3, gen_random_uuid())", [a, email, scopes]);
    await expect(insert("no-at-sign", [])).rejects.toThrow();
    await expect(insert("a@b.c", Array.from({ length: 21 }, (_, i) => `s${i}`))).rejects.toThrow();
    await expect(insert("a@b.c", ["x".repeat(201)])).rejects.toThrow();
    await expect(insert("a@b.c", [""])).rejects.toThrow();
    await insert("a@b.c", ["x".repeat(200)]);
  });
});

describe("reading a token", () => {
  it("returns the token and sets last_used_at", async () => {
    await save(a);
    expect((await owner("select last_used_at from nudge.mail_connections"))[0].last_used_at).toBeNull();
    expect(await read(a)).toEqual([{ email: "a@gmail.com", scopes: ["mail.read"], refresh_token: "rt-1" }]);
    expect((await owner("select last_used_at from nudge.mail_connections"))[0].last_used_at).not.toBeNull();
  });

  it("returns nothing when there is no connection, and refuses a blocked account", async () => {
    expect(await read(a)).toEqual([]);
    await save(a);
    await owner("update auth.users set banned_until = now() + interval '1 day' where id = $1", [a]);
    await expect(read(a)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("who may do what", () => {
  it("lets a student read their own row but not secret_id, and others' rows not at all", async () => {
    await save(a);
    expect(await rows(a, `select ${SAFE} from nudge.mail_connections`)).toHaveLength(1);
    await expect(rows(a, "select secret_id from nudge.mail_connections")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "select * from nudge.mail_connections")).rejects.toThrow(/permission denied/);
    expect(await rows(b, `select ${SAFE} from nudge.mail_connections`)).toEqual([]);
  });

  it("lets a student change nothing directly", async () => {
    await save(a);
    await expect(rows(a, "insert into nudge.mail_connections (provider, email, secret_id) values ('microsoft', 'a@b.c', gen_random_uuid())")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.mail_connections set email = 'x@y.z'")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.mail_connections")).rejects.toThrow(/permission denied/);
    expect(await vaultCount()).toBe(1);
  });

  it("gives a signed-out visitor nothing", async () => {
    await save(a);
    await expect(rows(null, "select id from nudge.mail_connections")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select * from nudge.disconnect_mail('google')")).rejects.toThrow(/permission denied/);
  });

  it("keeps save, read and drop for the server", async () => {
    for (const who of [a, null]) {
      await expect(rows(who, "select nudge.save_mail_token($1, 'google', 'a@b.c', '{}', 'rt')", [a])).rejects.toThrow(/permission denied/);
      await expect(rows(who, "select * from nudge.read_mail_token($1, 'google')", [a])).rejects.toThrow(/permission denied/);
      await expect(rows(who, "select nudge.drop_mail_connection($1, 'google', 'x')", [a])).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps Vault closed to students and visitors", async () => {
    await save(a);
    for (const who of [a, null]) {
      await expect(rows(who, "select * from vault.secrets")).rejects.toThrow(/permission denied/);
      await expect(rows(who, "select decrypted_secret from vault.decrypted_secrets")).rejects.toThrow(/permission denied/);
      await expect(rows(who, "select vault.create_secret('x')")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("a connection going away removes its secret", () => {
  it("when the student disconnects", async () => {
    await save(a);
    expect(await signedIn(a, "select nudge.disconnect_mail('google') as was")).toEqual([{ was: true }]);
    expect(await vaultCount()).toBe(0);
    expect(await owner("select 1 from nudge.mail_connections")).toEqual([]);
    expect(await logLines(a, "mail_disconnected")).toEqual([{ actor: "student", details: { provider: "google" } }]);
    expect(await signedIn(a, "select nudge.disconnect_mail('google') as was")).toEqual([{ was: false }]);
    expect(await logLines(a, "mail_disconnected")).toHaveLength(1);
  });

  it("only removes the caller's own", async () => {
    await save(a);
    await save(b, "rt-b", "b@gmail.com");
    await signedIn(a, "select nudge.disconnect_mail('google')");
    expect(await vaultCount()).toBe(1);
    expect((await read(b))[0].refresh_token).toBe("rt-b");
  });

  it("refuses a caller without a live session", async () => {
    await save(a);
    await expect(rows(a, "select nudge.disconnect_mail('google')")).rejects.toMatchObject({ code: "28000" });
    expect(await vaultCount()).toBe(1);
  });

  it("when the server drops it because access was revoked", async () => {
    await save(a);
    expect(await worker("select nudge.drop_mail_connection($1, 'google', 'invalid_grant') as was", [a])).toEqual([{ was: true }]);
    expect(await vaultCount()).toBe(0);
    expect(await logLines(a, "mail_disconnected")).toEqual([{ actor: "system", details: { provider: "google", reason: "invalid_grant" } }]);
    expect(await worker("select nudge.drop_mail_connection($1, 'google', 'invalid_grant') as was", [a])).toEqual([{ was: false }]);
    await expect(worker("select nudge.drop_mail_connection($1, 'google', $2)", [a, "x".repeat(201)])).rejects.toMatchObject({ code: "22023" });
  });

  it("when the account is deleted", async () => {
    await save(a);
    await save(b, "rt-b", "b@gmail.com");
    await owner("delete from auth.users where id = $1", [a]);
    expect(await owner("select secret from vault.secrets")).toEqual([{ secret: "rt-b" }]);
  });
});

describe("contact events", () => {
  async function contactOf(userId: string): Promise<string> {
    return (await rows(userId, "insert into nudge.contacts (full_name) values ('Sam') returning id"))[0].id as string;
  }
  const add = (userId: string, contact: string, kind = "note", extra = "") =>
    rows(userId, `insert into nudge.contact_events (contact_id, kind${extra ? ", " + extra.split("=")[0] : ""}) values ($1, $2${extra ? ", " + extra.split("=")[1] : ""}) returning id`, [contact, kind]);

  it("are the student's own", async () => {
    const c = await contactOf(a);
    await add(a, c, "email_sent");
    expect(await rows(a, "select kind from nudge.contact_events")).toEqual([{ kind: "email_sent" }]);
    expect(await rows(b, "select kind from nudge.contact_events")).toEqual([]);
    expect(await rows(b, "delete from nudge.contact_events returning id")).toEqual([]);
    await expect(rows(null, "select id from nudge.contact_events")).rejects.toThrow(/permission denied/);
    await rows(a, "update nudge.contact_events set summary = 'Met at the fair'");
    expect(await rows(a, "select summary from nudge.contact_events")).toEqual([{ summary: "Met at the fair" }]);
  });

  it("cannot be attached to another student's contact", async () => {
    const c = await contactOf(a);
    await expect(add(b, c)).rejects.toThrow(/foreign key|violates/);
    expect(await owner("select 1 from nudge.contact_events")).toEqual([]);
  });

  it("go when their contact goes", async () => {
    const c = await contactOf(a);
    await add(a, c);
    await add(a, c, "call");
    await rows(a, "delete from nudge.contacts where id = $1", [c]);
    expect(await owner("select 1 from nudge.contact_events")).toEqual([]);
  });

  it("have a known kind and bounded text", async () => {
    const c = await contactOf(a);
    await expect(add(a, c, "fax")).rejects.toThrow();
    await expect(add(a, c, "note", "subject='" + "x".repeat(301) + "'")).rejects.toThrow();
    await expect(add(a, c, "note", "summary='" + "x".repeat(4001) + "'")).rejects.toThrow();
    await add(a, c, "meeting", "subject='" + "x".repeat(300) + "'");
  });
});
