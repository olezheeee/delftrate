// Tests of the Nudge password vault: a student saves, replaces and removes their own logins
// and cannot read the sealed text back; the worker (service_role) gets a sealed login only
// through nudge.vault_open, which logs the use; the log cannot be written through the API.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

const SEALED = "A".repeat(252);
const SEALED_2 = "B".repeat(252);
const KEY = "0123456789abcdef";
const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";
const METADATA = "id, user_id, site, username_hint, key_id, created_at, updated_at, last_used_at";

async function newUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// The Nudge worker: the service role, no signed-in student.
async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  const result = await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query<Row>(sql, params);
  });
  return result.rows;
}

async function owner(sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await db.query<Row>(sql, params)).rows;
}

const save = (userId: string | null, id = ID_1, site = "jobs.example.com", sealed = SEALED) =>
  rows(
    userId,
    "insert into nudge.vault_credentials (id, site, username_hint, sealed, key_id) values ($1, $2, 'o•••', $3, $4)",
    [id, site, sealed, KEY],
  );

// What the worker sends: the login, the student it works for, why, and the keys it holds.
type Use = {
  id?: string;
  user?: string | null;
  purpose?: string | null;
  keys?: string[] | null;
  application?: string | null;
};
const open = (use: Use = {}) =>
  worker("select * from nudge.vault_open($1, $2, $3, $4, $5)", [
    use.id ?? ID_1,
    use.user === undefined ? a : use.user,
    use.purpose === undefined ? "check_login" : use.purpose,
    use.keys === undefined ? [KEY] : use.keys,
    use.application ?? null,
  ]);

const log = () => owner("select user_id, credential_id, site, event, purpose, application_id from nudge.vault_log order by id");

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

describe("a student's own logins", () => {
  it("saves a login as the signed-in student and lists it without the sealed text", async () => {
    await save(a);
    const list = await rows(a, `select ${METADATA} from nudge.vault_credentials`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: ID_1, user_id: a, site: "jobs.example.com", last_used_at: null });
  });

  it("never gives the sealed text back to the student", async () => {
    await save(a);
    await expect(rows(a, "select sealed from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "select * from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(
      rows(a, "update nudge.vault_credentials set key_id = key_id returning sealed"),
    ).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.vault_credentials returning sealed")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("does not let a student save a login for someone else", async () => {
    await expect(
      rows(a, "insert into nudge.vault_credentials (id, user_id, site, username_hint, sealed, key_id) values ($1, $2, 'jobs.example.com', 'o', $3, $4)", [ID_1, b, SEALED, KEY]),
    ).rejects.toThrow(/permission denied/);
  });

  it("hides one student's logins from another, who can neither replace nor remove them", async () => {
    await save(a);
    expect(await rows(b, "select id from nudge.vault_credentials")).toEqual([]);
    expect(
      await rows(b, "update nudge.vault_credentials set sealed = $1 where id = $2 returning id", [SEALED_2, ID_1]),
    ).toEqual([]);
    expect(await rows(b, "delete from nudge.vault_credentials where id = $1 returning id", [ID_1])).toEqual([]);
    expect(await owner("select sealed from nudge.vault_credentials")).toEqual([{ sealed: SEALED }]);
    expect(await rows(b, "select id from nudge.vault_log")).toEqual([]);
  });

  it("replaces what is sealed but never moves a login to another site, student or id", async () => {
    await save(a);
    expect(
      await rows(a, "update nudge.vault_credentials set sealed = $1 where id = $2 returning id", [SEALED_2, ID_1]),
    ).toEqual([{ id: ID_1 }]);
    for (const change of ["site = 'evil.example.com'", `user_id = '${b}'`, `id = '${ID_2}'`, "last_used_at = now()"]) {
      await expect(rows(a, `update nudge.vault_credentials set ${change}`)).rejects.toThrow(/permission denied/);
    }
    // Not even the owner of the database moves one.
    await expect(owner("update nudge.vault_credentials set site = 'evil.example.com'")).rejects.toThrow(
      /cannot be moved/,
    );
    await expect(owner("update nudge.vault_credentials set user_id = $1", [b])).rejects.toThrow(/cannot be moved/);
  });

  it("keeps one login per site per student, and the same site for two students", async () => {
    await save(a);
    await expect(save(a, ID_2)).rejects.toThrow(/duplicate key/);
    await save(b, ID_2);
    expect(await owner("select count(*)::int as n from nudge.vault_credentials")).toEqual([{ n: 2 }]);
  });

  it("refuses a site that is not a plain lower-case host name, and sealed text of the wrong shape", async () => {
    const refused = [
      "Jobs.Example.com", "https://jobs.example.com", "jobs.example.com/login", "localhost", "a b.com", "",
      // Addresses and names inside a network: the worker must never be sent there.
      "169.254.169.254", "10.0.0.5", "127.0.0.1", "1.1", "db.internal", "printer.local", "a..b.com",
      "x.localhost", "jobs.test", "jobs.invalid", "jobs.example",
    ];
    for (const site of refused) {
      await expect(save(a, ID_1, site)).rejects.toThrow(/check constraint/);
    }
    await expect(save(a, ID_1, "jobs.example.com", "short")).rejects.toThrow(/check constraint/);
    await expect(save(a, ID_1, "jobs.example.com", `${"A".repeat(251)}+`)).rejects.toThrow(/check constraint/);
  });

  it("stops at 30 saved logins", async () => {
    for (let i = 0; i < 30; i++) {
      await rows(a, "insert into nudge.vault_credentials (site, username_hint, sealed, key_id) values ($1, 'o', $2, $3)", [`site${i}.example.com`, SEALED, KEY]);
    }
    await expect(save(a)).rejects.toThrow(/Too many saved logins/);
    await save(b);
  });

  it("gives a signed-out visitor nothing", async () => {
    await save(a);
    await expect(rows(null, "select id from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "select id from nudge.vault_log")).rejects.toThrow(/permission denied/);
    await expect(save(null)).rejects.toThrow(/permission denied/);
    await expect(
      rows(null, "select * from nudge.vault_open($1, $2, 'check_login', $3)", [ID_1, a, [KEY]]),
    ).rejects.toThrow(/permission denied/);
    // Not only the schema is closed to them: neither table has any right for anon.
    for (const table of ["nudge.vault_credentials", "nudge.vault_log"]) {
      for (const right of ["select", "insert", "update", "delete", "truncate"]) {
        expect(await owner("select has_table_privilege('anon', $1, $2) as has", [table, right])).toEqual([{ has: false }]);
      }
      expect(await owner("select has_any_column_privilege('anon', $1, 'select, insert, update') as has", [table])).toEqual([{ has: false }]);
    }
  });

  it("stops at 100 saves and replacements in 24 hours, but always lets a login be removed", async () => {
    await save(a);
    for (let i = 0; i < 99; i++) {
      await rows(a, "update nudge.vault_credentials set sealed = $1 where id = $2", [i % 2 ? SEALED : SEALED_2, ID_1]);
    }
    await expect(
      rows(a, "update nudge.vault_credentials set sealed = $1 where id = $2", ["C".repeat(252), ID_1]),
    ).rejects.toThrow(/Too many changes/);
    await expect(save(a, ID_2, "other.example.com")).rejects.toThrow(/Too many changes/);
    // Another student is not affected, and a day later it works again.
    await save(b, ID_2);
    expect(await rows(a, "delete from nudge.vault_credentials where id = $1 returning id", [ID_1])).toEqual([{ id: ID_1 }]);
    await owner("update nudge.vault_log set at = at - interval '25 hours' where user_id = $1", [a]);
    await save(a);
  });
});

describe("the log", () => {
  it("gets a line for a save, a replacement and a removal, and none for a change that replaces nothing", async () => {
    await save(a);
    await rows(a, "update nudge.vault_credentials set username_hint = 'x' where id = $1", [ID_1]);
    await rows(a, "update nudge.vault_credentials set sealed = $1 where id = $2", [SEALED_2, ID_1]);
    // A new key id alone is a replacement too: it decides whether the login can be opened.
    await rows(a, "update nudge.vault_credentials set key_id = 'ffffffffffffffff' where id = $1", [ID_1]);
    await rows(a, "delete from nudge.vault_credentials where id = $1", [ID_1]);
    expect((await log()).map((line) => line.event)).toEqual(["saved", "replaced", "replaced", "removed"]);
    expect(await rows(a, "select event, site from nudge.vault_log order by id")).toEqual([
      { event: "saved", site: "jobs.example.com" },
      { event: "replaced", site: "jobs.example.com" },
      { event: "replaced", site: "jobs.example.com" },
      { event: "removed", site: "jobs.example.com" },
    ]);
  });

  it("cannot be written, changed or emptied by a student or by the worker", async () => {
    await save(a);
    const insert = "insert into nudge.vault_log (user_id, credential_id, site, event) values ($1, $2, 'x.example.com', 'saved')";
    await expect(rows(a, insert, [a, ID_1])).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.vault_log set site = 'x.example.com'")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.vault_log")).rejects.toThrow(/permission denied/);
    await expect(worker(insert, [a, ID_1])).rejects.toThrow(/permission denied/);
    await expect(worker("update nudge.vault_log set site = 'x.example.com'")).rejects.toThrow(/permission denied/);
    await expect(worker("delete from nudge.vault_log")).rejects.toThrow(/permission denied/);
    await expect(worker("truncate nudge.vault_log")).rejects.toThrow(/permission denied/);
    expect(await log()).toHaveLength(1);
  });

  it("goes with the account when the account is deleted, without an error", async () => {
    await save(a);
    await open();
    await save(b, ID_2);
    await owner("delete from auth.users where id = $1", [a]);
    expect(await owner("select id from nudge.vault_credentials")).toEqual([{ id: ID_2 }]);
    expect((await log()).map((line) => line.user_id)).toEqual([b]);
  });
});

describe("use by the worker", () => {
  it("cannot read the sealed text from the table, nor write to it", async () => {
    await save(a);
    await expect(worker("select sealed from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(worker("select * from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(worker("update nudge.vault_credentials set sealed = $1", [SEALED_2])).rejects.toThrow(
      /permission denied/,
    );
    await expect(worker("delete from nudge.vault_credentials")).rejects.toThrow(/permission denied/);
    await expect(
      worker("insert into nudge.vault_credentials (id, user_id, site, username_hint, sealed, key_id) values ($1, $2, 'other.example.com', 'o', $3, $4)", [ID_2, a, SEALED, KEY]),
    ).rejects.toThrow(/permission denied/);
    // What it may see: which student has a login for which site.
    expect(await worker("select id, user_id, site from nudge.vault_credentials")).toEqual([
      { id: ID_1, user_id: a, site: "jobs.example.com" },
    ]);
  });

  it("gets the sealed login from vault_open, which logs the use and stamps the login", async () => {
    await save(a);
    const before = await owner("select updated_at from nudge.vault_credentials");
    expect(await open()).toEqual([
      { id: ID_1, user_id: a, site: "jobs.example.com", sealed: SEALED, key_id: KEY },
    ]);
    expect((await log()).at(-1)).toEqual({
      user_id: a,
      credential_id: ID_1,
      site: "jobs.example.com",
      event: "used",
      purpose: "check_login",
      application_id: null,
    });
    const after = await owner("select updated_at, last_used_at from nudge.vault_credentials");
    expect(after[0].last_used_at).not.toBeNull();
    expect(after[0].updated_at).toEqual(before[0].updated_at);
    // The student sees the use.
    expect(await rows(a, "select event, purpose from nudge.vault_log where event = 'used'")).toEqual([
      { event: "used", purpose: "check_login" },
    ]);
  });

  it("logs every single use", async () => {
    await save(a);
    await open();
    await open();
    await open({ purpose: "create_account" });
    expect((await log()).filter((line) => line.event === "used").map((line) => line.purpose)).toEqual([
      "check_login",
      "check_login",
      "create_account",
    ]);
  });

  it("gives nothing, and logs nothing, for a login that does not exist or a purpose it does not know", async () => {
    await save(a);
    expect(await open({ id: ID_2 })).toEqual([]);
    await expect(open({ purpose: "curiosity" })).rejects.toThrow(/Invalid purpose/);
    await expect(open({ purpose: null })).rejects.toThrow(/Invalid purpose/);
    await expect(open({ user: null })).rejects.toThrow(/required/);
    await expect(open({ keys: null })).rejects.toThrow(/required/);
    expect((await log()).map((line) => line.event)).toEqual(["saved"]);
  });

  it("gives a login only to a job for the student it belongs to", async () => {
    await save(a);
    expect(await open({ user: b })).toEqual([]);
    expect(await open({ user: "33333333-3333-4333-8333-333333333333" })).toEqual([]);
    expect((await log()).map((line) => line.event)).toEqual(["saved"]);
    expect(await owner("select last_used_at from nudge.vault_credentials")).toEqual([{ last_used_at: null }]);
  });

  it("refuses a login sealed with a key the worker does not hold, without logging a use", async () => {
    await save(a);
    await expect(open({ keys: ["ffffffffffffffff"] })).rejects.toThrow(/does not hold/);
    await expect(open({ keys: [] })).rejects.toThrow(/does not hold/);
    expect((await log()).map((line) => line.event)).toEqual(["saved"]);
    expect(await owner("select last_used_at from nudge.vault_credentials")).toEqual([{ last_used_at: null }]);
    expect(await open({ keys: ["ffffffffffffffff", KEY] })).toHaveLength(1);
  });

  it("does nothing in the name of a blocked account", async () => {
    await save(a);
    await owner("update auth.users set banned_until = now() + interval '1 year' where id = $1", [a]);
    await expect(open()).rejects.toThrow(/blocked/);
    expect((await log()).map((line) => line.event)).toEqual(["saved"]);
    // A block that has ended no longer counts.
    await owner("update auth.users set banned_until = now() - interval '1 day' where id = $1", [a]);
    expect(await open()).toHaveLength(1);
  });

  it("ties a use to an application of the same student only", async () => {
    await save(a);
    const mine = (await owner("insert into nudge.applications (user_id, title) values ($1, 'Intern') returning id", [a]))[0].id as string;
    const theirs = (await owner("insert into nudge.applications (user_id, title) values ($1, 'Intern') returning id", [b]))[0].id as string;
    await expect(open({ purpose: "apply", application: theirs })).rejects.toThrow(/not this student/);
    // A use to apply always names its application.
    await expect(open({ purpose: "apply" })).rejects.toThrow(/needs its application/);
    expect((await log()).map((line) => line.event)).toEqual(["saved"]);
    await open({ purpose: "apply", application: mine });
    expect((await log()).at(-1)).toMatchObject({ event: "used", application_id: mine });
    // The line stays when the application is deleted.
    await owner("delete from nudge.applications where id = $1", [mine]);
    expect((await log()).at(-1)).toMatchObject({ event: "used", application_id: null });
  });

  it("cannot be called by a student", async () => {
    await save(a);
    await expect(
      rows(a, "select * from nudge.vault_open($1, $2, 'check_login', $3)", [ID_1, a, [KEY]]),
    ).rejects.toThrow(/permission denied/);
  });
});
