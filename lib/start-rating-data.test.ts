// The read behind "Start rating", with a fake database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Answer = { data: unknown[] | null; error: { message: string; code?: string } | null; count: number | null };
const answers: Record<string, Answer> = {};
const rpcs: Record<string, (args?: Record<string, unknown>) => Answer> = {};
const rpcCalls: { fn: string; args?: Record<string, unknown>; in?: [string, unknown[]] }[] = [];

function query(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    then: (resolve: (answer: Answer) => unknown) => resolve(answers[table]),
  };
  return chain;
}
// A stats call can be narrowed with .in(column, values), as PostgREST allows on a function.
const rpc = (fn: string, args?: Record<string, unknown>) => {
  const call: (typeof rpcCalls)[number] = { fn, args };
  rpcCalls.push(call);
  const chain = {
    in: (column: string, values: unknown[]) => {
      call.in = [column, values];
      return chain;
    },
    then: (resolve: (answer: Answer) => unknown) => resolve(rpcs[fn](args)),
  };
  return chain;
};
vi.mock("./supabase/server", () => ({ createClient: async () => ({ from: query, rpc }) }));

const { getStartRatingPath } = await import("./start-rating-data");

const ok = (data: unknown[]): Answer => ({ data, error: null, count: data.length });
const base = { programme_id: "AE", year: 1, quarters: [1], first_cohort: null, previous_code: null, previous_year: null, previous_quarters: null, is_elective: false };
const c1 = { ...base, id: "c1", code: "AE1111" };
const c2 = { ...base, id: "c2", code: "AE1112" };
const student = { programme: "AE", year: 1 };
const linksFor = (...ids: string[]) =>
  ok(ids.map((id) => ({ course_id: id, professors: { id: "pr1", hidden: false } })));

describe("getStartRatingPath", () => {
  beforeEach(() => {
    rpcCalls.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.courses = ok([c1, c2]);
    answers.course_professors = linksFor("c1", "c2");
    answers.course_parts = ok([]);
    answers.subject_ratings = ok([]);
    answers.part_ratings = ok([]);
    rpcs.course_subject_stats = () => ok([{ course_id: "c1", votes: 7 }, { course_id: "c2", votes: 3 }]);
    rpcs.course_part_stats = () => ok([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("picks the open course with the fewest votes", async () => {
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1112");
    expect(rpcCalls).toEqual([
      { fn: "course_subject_stats", args: undefined, in: ["course_id", ["c1", "c2"]] },
    ]);
  });

  it("reads course votes only for the open courses", async () => {
    answers.subject_ratings = ok([{ course_id: "c1" }]);
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1112");
    expect(rpcCalls).toEqual([
      { fn: "course_subject_stats", args: undefined, in: ["course_id", ["c2"]] },
    ]);
  });

  it("uses part votes for a course whose parts have pages", async () => {
    answers.courses = ok([c1]);
    answers.course_professors = linksFor("c1");
    answers.course_parts = ok([
      { id: "p1", course_id: "c1", name: "I", position: 0, quarter: 1, course_part_professors: [{ professor_id: "pr1" }] },
      { id: "p2", course_id: "c1", name: "II", position: 1, quarter: 1, course_part_professors: [{ professor_id: "pr1" }] },
    ]);
    rpcs.course_part_stats = () => ok([{ part_id: "p1", votes: 5 }, { part_id: "p2", votes: 1 }]);
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111/part/ii");
    // Only parts are open, so no course votes are needed.
    expect(rpcCalls).toEqual([{ fn: "course_part_stats", args: { p_course_id: "c1" } }]);
  });

  it("counts 0 votes everywhere when the stats read fails, and the tie order decides", async () => {
    rpcs.course_subject_stats = () => ({ data: null, error: { message: "boom" }, count: null });
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111");
    expect(console.error).toHaveBeenCalled();
  });

  it("treats a cut-off stats read as empty", async () => {
    rpcs.course_subject_stats = () => ({ data: [{ course_id: "c2", votes: 0 }], error: null, count: 9 });
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111");
    expect(console.error).toHaveBeenCalled();
  });

  it("is null when nothing is open, without reading any votes", async () => {
    answers.subject_ratings = ok([{ course_id: "c1" }, { course_id: "c2" }]);
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBeNull();
    expect(rpcCalls).toEqual([]);
  });

  it("is null for a programme without courses", async () => {
    answers.courses = ok([]);
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBeNull();
  });

  it("throws when a rate-state read fails", async () => {
    answers.subject_ratings = { data: null, error: { message: "boom" }, count: null };
    await expect(getStartRatingPath("u", student, "2026-11-30")).rejects.toThrow("boom");
  });
});
