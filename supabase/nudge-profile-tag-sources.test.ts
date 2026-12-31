// Tests of the sources of profile skills and languages (20261231000001): who may see and
// change them, what a row may hold, and the save the site does.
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

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// As the Nudge server: service_role, which skips row level security.
async function server(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const t = "nudge.profile_tag_sources";
const add = (userId: string, tag = "Python", kind = "self_taught", detail: string | null = null, field = "skills") =>
  rows(userId, `insert into ${t} (field, tag, tag_key, kind, detail) values ($1, $2, $3, $4, $5)`, [field, tag, tag.toLowerCase(), kind, detail]);

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

describe("who may touch a source", () => {
  it("lets a student add, read, change and delete their own", async () => {
    await add(a);
    expect(await rows(a, `select tag, tag_key from ${t}`)).toEqual([{ tag: "Python", tag_key: "python" }]);
    expect(await rows(a, `update ${t} set kind = 'diploma' returning 1`)).toHaveLength(1);
    expect(await rows(a, `delete from ${t} returning 1`)).toHaveLength(1);
  });

  it("hides the rows from another student, who cannot change or delete them", async () => {
    await add(a);
    expect(await rows(b, `select 1 from ${t}`)).toHaveLength(0);
    expect(await rows(b, `update ${t} set kind = 'diploma' returning 1`)).toHaveLength(0);
    expect(await rows(b, `delete from ${t} returning 1`)).toHaveLength(0);
    expect(await owner(`select count(*)::int from ${t} where kind = 'self_taught'`)).toBe(1);
  });

  it("refuses a row written for someone else, and a row moved to someone else", async () => {
    await expect(
      rows(b, `insert into ${t} (user_id, field, tag, tag_key, kind) values ($1, 'skills', 'Python', 'python', 'self_taught')`, [a]),
    ).rejects.toThrow(/row-level security/);
    await add(a);
    await expect(rows(a, `update ${t} set user_id = $1`, [b])).rejects.toThrow(/row-level security/);
  });

  it("gives a signed-out visitor nothing", async () => {
    for (const sql of [
      `select 1 from ${t}`,
      `insert into ${t} (field, tag, tag_key, kind) values ('skills', 'Python', 'python', 'self_taught')`,
      `update ${t} set kind = 'diploma'`,
      `delete from ${t}`,
    ]) {
      await expect(rows(null, sql)).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the server write for a student", async () => {
    await server(`insert into ${t} (user_id, field, tag, tag_key, kind) values ($1, 'skills', 'Python', 'python', 'self_taught')`, [a]);
    expect(await rows(a, `select 1 from ${t}`)).toHaveLength(1);
  });

  it("removes the rows with the account", async () => {
    await add(a);
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner(`select count(*)::int from ${t}`)).toBe(0);
  });
});

describe("one source per tag", () => {
  it("ignores capitals within a field, not across fields or students", async () => {
    await add(a);
    await expect(add(a, "python")).rejects.toThrow(/unique constraint/);
    await add(a, "python", "self_taught", null, "languages");
    await add(b);
  });

  it("is changed by the save the site does", async () => {
    const save = (tag: string, kind: string, detail: string | null) =>
      rows(a, `insert into ${t} (user_id, field, tag, tag_key, kind, detail, updated_at)
        values ($1, 'skills', $2, $3, $4, $5, now())
        on conflict (user_id, field, tag_key) do update set user_id = excluded.user_id, field = excluded.field,
          tag = excluded.tag, tag_key = excluded.tag_key, kind = excluded.kind, detail = excluded.detail, updated_at = excluded.updated_at`,
      [a, tag, tag.toLowerCase(), kind, detail]);
    await save("Python", "self_taught", null);
    await save("python", "course", "AE1205");
    expect(await rows(a, `select tag, kind, detail from ${t}`)).toEqual([{ tag: "python", kind: "course", detail: "AE1205" }]);
  });

  // Postgres may give both the key "ingilizce"; the site tells them apart.
  it("keeps tags apart that only JavaScript lowers differently", async () => {
    await add(a, "\u0130ngilizce", "self_taught", null, "languages");
    await add(a, "ingilizce", "self_taught", null, "languages");
    expect(await rows(a, `select 1 from ${t}`)).toHaveLength(2);
  });

  it("needs a tag_key, not blank, at most 160 characters", async () => {
    await expect(rows(a, `insert into ${t} (field, tag, kind) values ('skills', 'Python', 'self_taught')`)).rejects.toThrow(/tag_key/);
    await add(a);
    for (const bad of [" ", "x".repeat(161)]) {
      await expect(rows(a, `update ${t} set tag_key = $1`, [bad])).rejects.toThrow(/check constraint/);
    }
    // The longest key a tag of 80 characters can get.
    await add(a, "\u0130".repeat(80));
  });
});

describe("what a source holds", () => {
  it("has a known field and kind", async () => {
    await expect(add(a, "Python", "self_taught", null, "countries")).rejects.toThrow(/check constraint/);
    await expect(add(a, "Python", "hobby")).rejects.toThrow(/check constraint/);
  });

  it.each(["course", "work_project"])("needs a detail for %s", async (kind) => {
    await expect(add(a, "Python", kind)).rejects.toThrow(/detail_needed/);
    await add(a, "Python", kind, "AE1205");
  });

  it.each(["self_taught", "diploma"])("takes %s with or without a detail", async (kind) => {
    await add(a, "Python", kind);
    await add(a, "Rust", kind, "TU Delft");
  });

  it("takes a detail of one line, at most 200 characters", async () => {
    for (const bad of ["x".repeat(201), "", "  ", "a\nb"]) {
      await expect(add(a, "Python", "course", bad)).rejects.toThrow(/check constraint/);
    }
    await add(a, "Python", "course", "x".repeat(200));
  });

  it("takes a tag of at most 80 characters, not blank", async () => {
    for (const bad of ["x".repeat(81), "", "  "]) {
      await expect(add(a, bad)).rejects.toThrow(/check constraint/);
    }
    await add(a, "x".repeat(80));
  });

  it("stops at 200 rows per student", async () => {
    await rows(a, `insert into ${t} (field, tag, tag_key, kind) select 'skills', 't' || i, 't' || i, 'self_taught' from generate_series(1, 200) i`);
    await expect(add(a, "one more")).rejects.toMatchObject({ code: "54000" });
  });
});
