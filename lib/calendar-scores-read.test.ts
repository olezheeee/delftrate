// The numbers of the calendar: the courses' and the parts' are read at once and cached
// apart, and a failed read of the parts leaves the courses' numbers in place.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

type Answer = { data: unknown[] | null; error: { message: string } | null; count: number | null };
const answers: Record<string, Answer> = {};
// Each read waits until both have started, so a test fails if they run one after the other.
let started = 0;
let bothStarted: () => void = () => {};
const both = new Promise<void>((resolve) => (bothStarted = resolve));
vi.mock("./supabase/public", () => ({
  createPublicClient: () => ({
    rpc: async (name: string) => {
      if (++started === 2) bothStarted();
      await both;
      return answers[name];
    },
  }),
}));

const { getCalendarScores, withPartScores } = await import("./calendar-scores");

const ok = (data: unknown[]): Answer => ({ data, error: null, count: data.length });

describe("getCalendarScores", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the courses and the parts at once, and keys the parts by course and name", async () => {
    answers.calendar_scores = ok([{ code: "AE1241", score: 5, load: 6, teach: 7 }]);
    answers.calendar_part_scores = ok([{ code: "AE1241", part: "Q3", score: null, load: null, teach: 8 }]);
    expect(await getCalendarScores()).toEqual({
      AE1241: { score: 5, load: 6, teach: 7 },
      "AE1241::Q3": { score: null, load: null, teach: 8 },
    });
  });

  it("keeps the courses' numbers when the parts cannot be read, and logs it", async () => {
    answers.calendar_scores = ok([{ code: "AE1241", score: 5, load: 6, teach: 7 }]);
    answers.calendar_part_scores = { data: null, error: { message: "no such function" }, count: null };
    expect(await getCalendarScores()).toEqual({ AE1241: { score: 5, load: 6, teach: 7 } });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("treats a cut-off list of parts as a failure of the parts only", async () => {
    answers.calendar_scores = ok([]);
    answers.calendar_part_scores = { data: [{ code: "A", part: "B", score: 1, load: 1, teach: 1 }], error: null, count: 3 };
    expect(await getCalendarScores()).toEqual({});
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("fails when the courses' numbers cannot be read", async () => {
    answers.calendar_scores = { data: null, error: { message: "down" }, count: null };
    answers.calendar_part_scores = ok([]);
    await expect(getCalendarScores()).rejects.toThrow("The ratings could not be read: down");
  });
});

describe("withPartScores", () => {
  it("does not change the numbers it is given", () => {
    const courses = { A: { score: 1, load: 2, teach: 3 } };
    withPartScores(courses, [{ code: "A", part: "P", score: 4, load: 5, teach: 6 }]);
    expect(courses).toEqual({ A: { score: 1, load: 2, teach: 3 } });
  });
});
