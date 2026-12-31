// Tests of the company name on a contact (20261208000004).
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

async function rows(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

beforeEach(async () => {
  db = await createTestDatabase();
  const users = await db.query<{ id: string }>("insert into auth.users default values returning id");
  a = users.rows[0].id;
  b = (await db.query<{ id: string }>("insert into auth.users default values returning id")).rows[0].id;
});

afterEach(async () => {
  await db.close();
});

describe("nudge.contacts.company_name", () => {
  it("is stored and read by the student, with or without a known company", async () => {
    await rows(a, "insert into nudge.contacts (full_name, company_name) values ('Sam', 'ASML'), ('Kim', null)");
    expect(await rows(a, "select full_name, company_name, company_id from nudge.contacts order by full_name")).toEqual([
      { full_name: "Kim", company_name: null, company_id: null },
      { full_name: "Sam", company_name: "ASML", company_id: null },
    ]);
    await rows(a, "update nudge.contacts set company_name = 'TU Delft' where full_name = 'Kim'");
    expect(await rows(a, "select company_name from nudge.contacts where full_name = 'Kim'")).toEqual([{ company_name: "TU Delft" }]);
  });

  it("stays the student's own", async () => {
    await rows(a, "insert into nudge.contacts (full_name, company_name) values ('Sam', 'ASML')");
    expect(await rows(b, "select company_name from nudge.contacts")).toEqual([]);
    expect(await rows(b, "update nudge.contacts set company_name = 'x' returning id")).toEqual([]);
  });

  it("is at most 300 characters", async () => {
    await rows(a, "insert into nudge.contacts (full_name, company_name) values ('Sam', $1)", ["x".repeat(300)]);
    await expect(rows(a, "insert into nudge.contacts (full_name, company_name) values ('Kim', $1)", ["x".repeat(301)])).rejects.toThrow(
      /contacts_company_name_length/,
    );
  });
});
