// Tests of the Workday hiring system in nudge.employer_feeds (20261216000002).
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "./testing/database";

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

describe("nudge.employer_feeds workday kind", () => {
  it("accepts a workday feed", async () => {
    await worker("insert into nudge.employer_feeds (kind, board) values ('workday', 'airbus')");
    expect(await worker("select count(*)::int as n from nudge.employer_feeds where kind = 'workday'")).toEqual([{ n: 1 }]);
  });

  it("still refuses a kind it does not know", async () => {
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('taleo', 'acme')")).rejects.toThrow(/employer_feeds_kind_check/);
  });

  it("still accepts all the earlier kinds", async () => {
    const kinds = ["greenhouse", "lever", "ashby", "smartrecruiters", "career_page", "recruitee", "personio", "teamtailor", "workable"];
    for (const kind of kinds) {
      await worker(`insert into nudge.employer_feeds (kind, board) values ('${kind}', '${kind === "career_page" ? "https://acme.example/jobs" : "acme"}')`);
    }
    expect(await worker("select count(*)::int as n from nudge.employer_feeds")).toEqual([{ n: kinds.length }]);
  });
});
