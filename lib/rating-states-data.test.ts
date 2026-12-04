// The read behind the colours of the calendar tiles (readRateStateInput, through the home
// page's getHomeRateStates), with a fake database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Answer = { data: unknown[] | null; error: { message: string; code?: string } | null; count: number | null };
const answers: Record<string, Answer> = {};
const filters: { table: string; column: string; value: unknown }[] = [];

function query(table: string) {
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      filters.push({ table, column, value });
      return chain;
    },
    in: (column: string, value: unknown) => {
      filters.push({ table, column, value });
      return chain;
    },
    then: (resolve: (answer: Answer) => unknown) => resolve(answers[table]),
  };
  return chain;
}
vi.mock("./supabase/server", () => ({ createClient: async () => ({ from: query }) }));

const { getHomeRateStates } = await import("./start-rating-data");
const getRateStates = async (...args: Parameters<typeof getHomeRateStates>) => (await getHomeRateStates(...args)).states;

const ok = (data: unknown[]): Answer => ({ data, error: null, count: data.length });
const course = { id: "c1", code: "AE1111", programme_id: "AE", year: 1, quarters: [1], first_cohort: null, previous_code: null, previous_year: null, previous_quarters: null, is_elective: false };
const student = { programme: "AE", year: 2 };

describe("readRateStateInput", () => {
  beforeEach(() => {
    filters.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.courses = ok([course]);
    answers.course_professors = ok([{ course_id: "c1", professors: { id: "pr1", hidden: false } }]);
    answers.course_parts = ok([]);
    answers.subject_ratings = ok([]);
    answers.part_ratings = ok([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads only the signed-in student's own ratings", async () => {
    await getRateStates("user-1", student, "2026-11-30");
    expect(filters).toContainEqual({ table: "subject_ratings", column: "user_id", value: "user-1" });
    expect(filters).toContainEqual({ table: "part_ratings", column: "user_id", value: "user-1" });
  });

  it("marks a rated course done and an unrated finished one open", async () => {
    answers.courses = ok([course, { ...course, id: "c2", code: "AE1112" }]);
    answers.course_professors = ok([
      { course_id: "c1", professors: { id: "pr1", hidden: false } },
      { course_id: "c2", professors: { id: "pr1", hidden: false } },
    ]);
    answers.subject_ratings = ok([{ course_id: "c1" }]);
    expect(await getRateStates("u", student, "2026-11-30")).toEqual({ AE1111: "done", AE1112: "open" });
  });

  it("leaves out hidden professors when counting", async () => {
    answers.course_professors = ok([{ course_id: "c1", professors: { id: "pr1", hidden: true } }]);
    expect(await getRateStates("u", student, "2026-11-30")).toEqual({});
  });

  it("treats a missing part table as a course without parts", async () => {
    answers.course_parts = { data: null, error: { message: "gone", code: "PGRST205" }, count: null };
    answers.part_ratings = { data: null, error: { message: "gone", code: "42P01" }, count: null };
    expect(await getRateStates("u", student, "2026-11-30")).toEqual({ AE1111: "open" });
  });

  it("throws when another read fails", async () => {
    answers.subject_ratings = { data: null, error: { message: "boom" }, count: null };
    await expect(getRateStates("u", student, "2026-11-30")).rejects.toThrow("boom");
  });

  it("throws when a list was cut off by the row limit", async () => {
    answers.courses = { data: [course], error: null, count: 5 };
    await expect(getRateStates("u", student, "2026-11-30")).rejects.toThrow("row limit");
  });
});
