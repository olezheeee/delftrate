// Tests of the assistant's conversations (20261216000001): the student's own rows only, a
// message never edited, messages only in the student's own conversation, and the row limits.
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

async function rows(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function conversation(userId: string, title = "Internships"): Promise<string> {
  return (await rows(userId, "insert into nudge.assistant_conversations (title) values ($1) returning id", [title]))[0].id as string;
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("nudge.assistant_conversations", () => {
  it("is the student's own, and only renamed or touched", async () => {
    const id = await conversation(a);
    expect(await rows(b, "select id from nudge.assistant_conversations")).toEqual([]);
    expect(await rows(b, "delete from nudge.assistant_conversations returning id")).toEqual([]);
    await expect(rows(b, "insert into nudge.assistant_conversations (user_id, title) values ($1, 'x')", [a])).rejects.toThrow(/row-level security/);
    await rows(a, "update nudge.assistant_conversations set title = 'Renamed', updated_at = now() where id = $1", [id]);
    expect(await rows(a, "select title from nudge.assistant_conversations")).toEqual([{ title: "Renamed" }]);
    await expect(rows(a, "update nudge.assistant_conversations set user_id = $1", [b])).rejects.toThrow(/permission denied/);
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.assistant_conversations', 'select, insert, update, delete')")).toBe(false);
  });

  it("holds the title to 1 to 120 characters", async () => {
    for (const title of ["", "   ", "x".repeat(121)]) {
      await expect(rows(a, "insert into nudge.assistant_conversations (title) values ($1)", [title])).rejects.toThrow(/check/);
    }
    await conversation(a, "x".repeat(120));
  });

  it("allows 200 per student", async () => {
    await db.query("insert into nudge.assistant_conversations (user_id, title) select $1, 'c' from generate_series(1, 200)", [a]);
    await expect(rows(a, "insert into nudge.assistant_conversations (title) values ('one more')")).rejects.toMatchObject({ code: "54000" });
    await conversation(b);
  });
});

describe("nudge.assistant_messages", () => {
  it("is the student's own, in the student's own conversation, and never edited", async () => {
    const id = await conversation(a);
    await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, links) values ($1, 'student', 'Hi', '[{\"label\":\"x\"}]')", [id]);
    expect(await rows(b, "select id from nudge.assistant_messages")).toEqual([]);
    await expect(rows(b, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'student', 'x')", [id])).rejects.toThrow();
    await expect(rows(b, "insert into nudge.assistant_messages (conversation_id, user_id, role, text) values ($1, $2, 'student', 'x')", [id, a])).rejects.toThrow(/row-level security/);
    await expect(rows(a, "update nudge.assistant_messages set text = 'edited'")).rejects.toThrow(/permission denied/);
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.assistant_messages', 'select, insert, update, delete')")).toBe(false);
    await rows(a, "delete from nudge.assistant_conversations where id = $1", [id]);
    expect(await owner<number>("select count(*)::int from nudge.assistant_messages")).toBe(0);
  });

  it("holds role, text and links to their bounds", async () => {
    const id = await conversation(a);
    const bad: [string, string, string][] = [
      ["teacher", "x", "[]"],
      ["student", "", "[]"],
      ["student", "x".repeat(8001), "[]"],
      ["student", "x", "{}"],
      ["student", "x", "[1]"],
      ["student", "x", JSON.stringify(Array.from({ length: 11 }, () => ({})))],
      ["student", "x", JSON.stringify([{ a: "x".repeat(4000) }])],
    ];
    for (const [role, text, links] of bad) {
      await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, links) values ($1, $2, $3, $4::jsonb)", [id, role, text, links])).rejects.toThrow(/check/);
    }
    await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'student', $2)", [id, "x".repeat(8000)]);
  });

  it("allows 100 per conversation", async () => {
    const id = await conversation(a);
    const other = await conversation(a, "Other");
    await db.query("insert into nudge.assistant_messages (conversation_id, user_id, role, text) select $1, $2, 'student', 'm' from generate_series(1, 100)", [id, a]);
    await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'student', 'one more')", [id])).rejects.toMatchObject({ code: "54000" });
    await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'student', 'fine')", [other]);
  });

  it("saves a message once per page id and answers it once", async () => {
    const c = await conversation(a);
    const clientId = "11111111-2222-3333-4444-555555555555";
    const q = (await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, client_id) values ($1, 'student', 'hi', $2) returning id", [c, clientId]))[0].id;
    await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, client_id) values ($1, 'student', 'hi', $2)", [c, clientId])).rejects.toMatchObject({ code: "23505" });
    await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, reply_to) values ($1, 'assistant', 'Hello', $2)", [c, q]);
    await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, reply_to) values ($1, 'assistant', 'Again', $2)", [c, q])).rejects.toMatchObject({ code: "23505" });
    // An answer needs the message it answers, in the same conversation; a student message has none.
    await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'assistant', 'x')", [c])).rejects.toThrow(/check/);
    const other = await conversation(a, "Other");
    const q2 = (await rows(a, "insert into nudge.assistant_messages (conversation_id, role, text) values ($1, 'student', 'q') returning id", [other]))[0].id;
    await expect(rows(a, "insert into nudge.assistant_messages (conversation_id, role, text, reply_to) values ($1, 'assistant', 'x', $2)", [c, q2])).rejects.toThrow(/foreign key/);
  });
});
