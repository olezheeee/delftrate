// Tests of the events for the Opportunities tab (20261228000001): the worker writes them, one row
// per source and id, and students read only those that are open.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let student: string;

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// As the Nudge worker: service_role, which skips row level security.
async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

// What the worker's upsert sends, without id and first_seen_at.
const EVENT = {
  source: "luma",
  source_id: "evt-1",
  feed: "luma-a",
  source_name: "Luma · A",
  title: "AI evening",
  organiser: "A",
  category: "Networking events",
  place: "Delft",
  area: "nl",
  time_zone: null as string | null,
  starts_at: "2027-01-21T17:00:00Z",
  ends_at: null as string | null,
  all_day: false,
  url: "https://example.org/1",
  summary: "",
  tags: ["AI"],
  deadline: null as string | null,
  deadline_label: null as string | null,
  last_seen_at: "2027-01-01T12:00:00Z",
  closed_at: null as string | null,
};

function store(over: Partial<typeof EVENT> = {}): Promise<Row[]> {
  const event = { ...EVENT, ...over };
  const names = Object.keys(event);
  return worker(
    `insert into nudge.opportunities (${names.join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")})
     on conflict (source, source_id) do update set ${names.map((n) => `${n} = excluded.${n}`).join(", ")} returning *`,
    Object.values(event),
  );
}

beforeEach(async () => {
  db = await createTestDatabase();
  student = (await db.query<{ id: string }>("insert into auth.users default values returning id")).rows[0].id;
});
afterEach(() => db.close());

describe("nudge.opportunities", () => {
  it("keeps one row per source and id, with its id and first sighting", async () => {
    const [first] = await store();
    const [again] = await store({ title: "AI evening (moved)", last_seen_at: "2027-01-02T12:00:00Z" });
    expect(again).toMatchObject({ id: first.id, first_seen_at: first.first_seen_at, title: "AI evening (moved)" });
    await store({ source: "vsv" });
    expect(await worker("select id from nudge.opportunities")).toHaveLength(2);
  });

  it("shows students the open events only, and nothing to visitors", async () => {
    await store();
    await store({ source_id: "evt-2", closed_at: "2027-01-02T12:00:00Z" });
    expect(await rows(student, "select source_id from nudge.opportunities")).toEqual([{ source_id: "evt-1" }]);
    await expect(rows(null, "select source_id from nudge.opportunities")).rejects.toThrow(/permission denied/);
    // It returns: visible again.
    await store({ source_id: "evt-2" });
    expect(await rows(student, "select source_id from nudge.opportunities")).toHaveLength(2);
  });

  it("refuses every way for a student to change it", async () => {
    await store();
    for (const sql of [
      "insert into nudge.opportunities (source) values ('x')",
      "update nudge.opportunities set title = 'x'",
      "delete from nudge.opportunities",
      "truncate nudge.opportunities",
    ]) {
      await expect(rows(student, sql), sql).rejects.toThrow(/permission denied/);
    }
  });

  it("takes every category of the worker, and refuses wrong values", async () => {
    for (const category of ["Hackathons", "Networking events", "Student societies", "Competitions", "Research positions", "Scholarships", "Summer schools"]) {
      expect(await store({ category })).toHaveLength(1);
    }
    for (const over of [{ category: "Parties" }, { area: "moon" }, { url: "javascript:alert(1)" }, { title: "" }, { title: "x".repeat(201) }]) {
      await expect(store(over), JSON.stringify(over).slice(0, 40)).rejects.toThrow(/violates check constraint/);
    }
  });
});
