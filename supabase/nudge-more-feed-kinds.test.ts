// Tests of the four extra hiring systems in nudge.employer_feeds (20261208000002).
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;

async function worker(sql: string): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql)).rows;
  });
}

beforeEach(async () => {
  db = await createTestDatabase();
});

afterEach(async () => {
  await db.close();
});

describe("nudge.employer_feeds kinds", () => {
  it("accepts the old and the new hiring systems", async () => {
    for (const kind of ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "personio", "teamtailor", "workable"]) {
      await worker(`insert into nudge.employer_feeds (kind, board) values ('${kind}', 'acme')`);
    }
    expect(await worker("select count(*)::int as n from nudge.employer_feeds")).toEqual([{ n: 8 }]);
  });

  it("still refuses a kind it does not know", async () => {
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('workday', 'acme')")).rejects.toThrow(/employer_feeds_kind_check/);
  });

  it("keeps one row per board of a new kind, whatever the capitals", async () => {
    await worker("insert into nudge.employer_feeds (kind, board) values ('personio', 'Acme')");
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('personio', 'acme')")).rejects.toThrow(/duplicate/);
  });

  it("stays closed to students", async () => {
    const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
    await expect(
      as(db, rows[0].id, (tx) => tx.query("insert into nudge.employer_feeds (kind, board) values ('recruitee', 'x')")),
    ).rejects.toThrow(/permission denied/);
  });
});
