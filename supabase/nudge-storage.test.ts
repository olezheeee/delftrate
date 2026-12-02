// Tests of the Nudge file storage: the private `student-files` bucket and the policies that
// keep every student inside their own folder.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

// A finished DelftRate account, with a profile (unless asked otherwise).
async function newUser(profile = true): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  if (profile) {
    await db.query("insert into public.profiles (id, programme_id, year) values ($1, 'AE', 1)", [rows[0].id]);
  }
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

const put = (userId: string | null, name: string, bucket = "student-files") =>
  rows(userId, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);

const count = () => owner<number>("select count(*)::int from storage.objects");

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

describe("the student-files bucket", () => {
  it("is private, limited to 10 MB and to document types", async () => {
    const [bucket] = (await db.query<Row>("select * from storage.buckets where id = 'student-files'")).rows;
    expect(bucket.public).toBe(false);
    expect(Number(bucket.file_size_limit)).toBe(10485760);
    expect([...(bucket.allowed_mime_types as string[])].sort()).toEqual(
      [
        "application/pdf",
        "application/zip",
        "application/x-zip-compressed",
        "text/plain",
        "text/csv",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/msword",
      ].sort(),
    );
  });
});

describe("a student-files bucket that existed before the Nudge migrations", () => {
  it("is made private, with the size limit and the document types", async () => {
    const first = "20261202000003_nudge_file_storage.sql";
    const old = await createTestDatabase({ before: first });
    try {
      await old.query(
        "insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('student-files', 'student-files', true, null, null)",
      );
      for (const file of migrationFiles().filter((f) => basename(f) >= first)) {
        await old.exec(readFileSync(file, "utf8"));
      }
      const [bucket] = (await old.query<Row>("select * from storage.buckets where id = 'student-files'")).rows;
      expect(bucket.public).toBe(false);
      expect(Number(bucket.file_size_limit)).toBe(10485760);
      expect(bucket.allowed_mime_types as string[]).toContain("application/pdf");
      expect(bucket.allowed_mime_types as string[]).toHaveLength(7);
    } finally {
      await old.close();
    }
  });
});

describe("storage.objects", () => {
  it("lets a student insert, read, update and delete files in their own folder", async () => {
    await put(a, `${a}/cv/x.pdf`);
    expect(await rows(a, "select name from storage.objects")).toEqual([{ name: `${a}/cv/x.pdf` }]);
    expect(
      await rows(a, "update storage.objects set name = $1 returning 1", [`${a}/cv/y.pdf`]),
    ).toHaveLength(1);
    expect(await rows(a, "delete from storage.objects returning 1")).toHaveLength(1);
    expect(await count()).toBe(0);
  });

  it("refuses a file written into another student's folder", async () => {
    await expect(put(a, `${b}/cv/x.pdf`)).rejects.toThrow(/row-level security/);
    expect(await count()).toBe(0);
  });

  it("hides another student's files, which cannot be changed or deleted", async () => {
    await db.query("insert into storage.objects (bucket_id, name) values ('student-files', $1)", [
      `${b}/cv/x.pdf`,
    ]);
    expect(await rows(a, "select 1 from storage.objects")).toHaveLength(0);
    expect(await rows(a, "update storage.objects set owner = $1 returning 1", [a])).toHaveLength(0);
    expect(await rows(a, "delete from storage.objects returning 1")).toHaveLength(0);
    expect(await count()).toBe(1);
    expect(await rows(b, "select 1 from storage.objects")).toHaveLength(1);
  });

  it("refuses moving a file into another student's folder", async () => {
    await put(a, `${a}/cv/x.pdf`);
    await expect(
      rows(a, "update storage.objects set name = $1", [`${b}/cv/x.pdf`]),
    ).rejects.toThrow(/row-level security/);
    expect(await owner("select name from storage.objects")).toBe(`${a}/cv/x.pdf`);
  });

  it("refuses a name with no folder", async () => {
    await expect(put(a, "x.pdf")).rejects.toThrow(/row-level security/);
  });

  it("refuses a first folder that only starts with the student's id", async () => {
    await expect(put(a, `${a}evil/cv/x.pdf`)).rejects.toThrow(/row-level security/);
    await expect(put(a, `${a.slice(0, 8)}/cv/x.pdf`)).rejects.toThrow(/row-level security/);
  });

  it("refuses another bucket, even under the student's own folder", async () => {
    await db.query("insert into storage.buckets (id, name) values ('other', 'other')");
    await expect(put(a, `${a}/cv/x.pdf`, "other")).rejects.toThrow(/row-level security/);
    await db.query("insert into storage.objects (bucket_id, name) values ('other', $1)", [`${a}/cv/x.pdf`]);
    expect(await rows(a, "select 1 from storage.objects")).toHaveLength(0);
    expect(await rows(a, "update storage.objects set owner = $1 returning 1", [a])).toHaveLength(0);
    expect(await rows(a, "delete from storage.objects returning 1")).toHaveLength(0);
  });

  it("gives a signed-out visitor no access at all", async () => {
    await db.query("insert into storage.objects (bucket_id, name) values ('student-files', $1)", [
      `${a}/cv/x.pdf`,
    ]);
    // anon has every grant on storage.objects (as on hosted Supabase): the policies refuse.
    expect(await rows(null, "select 1 from storage.objects")).toHaveLength(0);
    await expect(put(null, `${a}/cv/y.pdf`)).rejects.toThrow(/row-level security/);
    expect(await rows(null, "update storage.objects set owner = $1 returning 1", [a])).toHaveLength(0);
    expect(await rows(null, "delete from storage.objects returning 1")).toHaveLength(0);
    expect(await count()).toBe(1);
  });

  it("refuses a file from a deleted account whose access token is still valid", async () => {
    await put(a, `${a}/cv/x.pdf`);
    await db.query("delete from auth.users where id = $1", [a]);
    // The token still carries the id: the folder matches, but there is no profile any more.
    await expect(put(a, `${a}/cv/y.pdf`)).rejects.toThrow(/row-level security/);
    await db.query("insert into storage.objects (bucket_id, name) values ('student-files', $1)", [
      `${a}/cv/z.pdf`,
    ]);
    expect(
      await rows(a, "update storage.objects set name = $1 where name = $2 returning 1", [
        `${a}/cv/w.pdf`,
        `${a}/cv/z.pdf`,
      ]),
    ).toHaveLength(0);
  });

  it("refuses a file from an account without a profile (registration not finished)", async () => {
    const unfinished = await newUser(false);
    await expect(put(unfinished, `${unfinished}/cv/x.pdf`)).rejects.toThrow(/row-level security/);
    expect(await count()).toBe(0);
  });

  it("still lets an account without a profile read and delete its own files", async () => {
    const unfinished = await newUser(false);
    await db.query("insert into storage.objects (bucket_id, name) values ('student-files', $1)", [
      `${unfinished}/cv/x.pdf`,
    ]);
    expect(await rows(unfinished, "select 1 from storage.objects")).toHaveLength(1);
    expect(await rows(unfinished, "delete from storage.objects returning 1")).toHaveLength(1);
  });

  it("asks for the profile through a helper only a signed-in student can run", async () => {
    const can = (role: string) =>
      owner<boolean>(
        "select has_function_privilege($1, 'nudge_private.caller_has_profile()', 'execute')",
        [role],
      );
    expect(await can("authenticated")).toBe(true);
    expect(await can("anon")).toBe(false);
    // The schema's table stays closed to the student.
    await expect(rows(a, "select 1 from nudge_private.handoff_tokens")).rejects.toThrow(/permission denied/);
  });

  it("adds no policy that opens the buckets to a student", async () => {
    expect(await rows(a, "select 1 from storage.buckets")).toHaveLength(0);
    expect(await rows(a, "update storage.buckets set public = true returning 1")).toHaveLength(0);
    await expect(
      rows(a, "insert into storage.buckets (id, name, public) values ('mine', 'mine', true)"),
    ).rejects.toThrow(/row-level security/);
    expect(await owner("select public from storage.buckets where id = 'student-files'")).toBe(false);
  });
});
