// The course list of the calendar: the courses and their parts are read and cached apart,
// and a failed read of the parts leaves the courses whole instead of failing the calendar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

type Answer = { data: unknown[] | null; error: { message: string } | null; count: number | null };
const answers: { courses: Answer; parts: Answer } = {
  courses: { data: [], error: null, count: 0 },
  parts: { data: [], error: null, count: 0 },
};
vi.mock("./supabase/public", () => ({
  createPublicClient: () => ({
    from: () => ({ select: () => ({ order: async () => answers.courses }) }),
    rpc: async () => answers.parts,
  }),
}));

const { getCalendarCourses, withParts } = await import("./courses");

const course = (code: string) => ({ code, name: code, programme_id: "AE", year: 1, quarters: [1, 2] });
const ok = (data: unknown[]): Answer => ({ data, error: null, count: data.length });

describe("getCalendarCourses", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hangs the parts under their course, in order", async () => {
    answers.courses = ok([course("AE1110-I"), course("AE1222")]);
    answers.parts = ok([
      { code: "AE1110-I", name: "General", position: 1, quarter: 1 },
      { code: "AE1110-I", name: "Aerodynamics", position: 2, quarter: 2 },
    ]);
    const found = await getCalendarCourses();
    expect(found[0].parts).toEqual([
      { name: "General", quarter: 1 },
      { name: "Aerodynamics", quarter: 2 },
    ]);
    expect(found[1]).not.toHaveProperty("parts");
  });

  it("draws the courses whole when the parts cannot be read, and logs it", async () => {
    answers.courses = ok([course("AE1110-I")]);
    answers.parts = { data: null, error: { message: "no such function" }, count: null };
    const found = await getCalendarCourses();
    expect(found).toEqual([{ code: "AE1110-I", name: "AE1110-I", programme: "AE", year: 1, quarters: [1, 2] }]);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("treats a cut-off list of parts as a failure of the parts only", async () => {
    answers.courses = ok([course("AE1110-I")]);
    answers.parts = { data: [{ code: "AE1110-I", name: "General", position: 1, quarter: 1 }], error: null, count: 2 };
    const found = await getCalendarCourses();
    expect(found[0]).not.toHaveProperty("parts");
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("fails when the courses cannot be read", async () => {
    answers.courses = { data: null, error: { message: "down" }, count: null };
    answers.parts = ok([]);
    await expect(getCalendarCourses()).rejects.toThrow("The courses could not be read: down");
  });
});

describe("withParts", () => {
  it("leaves a course without parts as it is", () => {
    const plain = { code: "X", name: "X", programme: "AE", year: 1, quarters: [1] };
    expect(withParts([plain], [])).toEqual([plain]);
  });
});
