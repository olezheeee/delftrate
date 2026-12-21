// Tests of the SuccessFactors, Oracle Recruiting and Eightfold hiring systems in
// nudge.employer_feeds (20261221000002).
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

describe("nudge.employer_feeds successfactors, oracle and eightfold kinds", () => {
  it("accepts a feed of each new kind", async () => {
    await worker("insert into nudge.employer_feeds (kind, board) values ('successfactors', 'jobs.zf.com')");
    await worker("insert into nudge.employer_feeds (kind, board) values ('oracle', 'hcxg.fa.em2.oraclecloud.com/CX_1')");
    await worker("insert into nudge.employer_feeds (kind, board) values ('eightfold', 'infineon.eightfold.ai/infineon.com')");
    expect(await worker("select kind from nudge.employer_feeds order by kind")).toEqual([{ kind: "eightfold" }, { kind: "oracle" }, { kind: "successfactors" }]);
  });

  it("still refuses a kind it does not know", async () => {
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('taleo', 'acme')")).rejects.toThrow(/employer_feeds_kind_check/);
    await expect(worker("insert into nudge.employer_feeds (kind, board) values ('icims', 'acme')")).rejects.toThrow(/employer_feeds_kind_check/);
  });

  it("still accepts all the earlier kinds, Workday included", async () => {
    const kinds = ["greenhouse", "lever", "ashby", "smartrecruiters", "career_page", "recruitee", "personio", "teamtailor", "workable", "workday"];
    for (const kind of kinds) {
      await worker(`insert into nudge.employer_feeds (kind, board) values ('${kind}', '${kind === "career_page" ? "https://acme.example/jobs" : "acme"}')`);
    }
    expect(await worker("select count(*)::int as n from nudge.employer_feeds")).toEqual([{ n: kinds.length }]);
  });
});
