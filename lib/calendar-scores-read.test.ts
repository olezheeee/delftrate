// The numbers of the calendar: the courses' and the parts' are read at once and cached
// apart, and a failed read of the parts leaves the courses' numbers in place.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

type Answer = { data: unknown[] | null; error: { message: string } | null; count: number | null };
const answers: Record<string, Answer> = {};
// Each read waits until all three have started, so a test fails if they run one after the other.
let started = 0;
let allStarted: () => void = () => {};
const all = new Promise<void>((resolve) => (allStarted = resolve));
vi.mock("./supabase/public", () => ({
  createPublicClient: () => ({
    rpc: async (name: string) => {
      if (++started === 3) allStarted();
      await all;
      return answers[name];
    },
  }),
}));

const { getCalendarScores, withPartScores, withoutProfessor } = await import("./calendar-scores");

const ok = (data: unknown[]): Answer => ({ data, error: null, count: data.length });

describe("getCalendarScores", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.calendar_without_professor = ok([]);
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

  it("marks the courses and parts without a professor, also those without numbers", async () => {
    answers.calendar_scores = ok([{ code: "AE1241", score: null, load: 6, teach: null }]);
    answers.calendar_part_scores = ok([]);
    answers.calendar_without_professor = ok([
      { code: "AE1241", part: null },
      { code: "AE1241", part: "Q3" },
      { code: "AE1110", part: null },
    ]);
    expect(await getCalendarScores()).toEqual({
      AE1241: { score: null, load: 6, teach: null, noProfessor: true },
      "AE1241::Q3": { score: null, load: null, teach: null, noProfessor: true },
      AE1110: { score: null, load: null, teach: null, noProfessor: true },
    });
  });

  it("keeps every number when the courses without a professor cannot be read, and logs it", async () => {
    answers.calendar_scores = ok([{ code: "AE1241", score: 5, load: 6, teach: 7 }]);
    answers.calendar_part_scores = ok([]);
    answers.calendar_without_professor = { data: null, error: { message: "no such function" }, count: null };
    expect(await getCalendarScores()).toEqual({ AE1241: { score: 5, load: 6, teach: 7 } });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("treats a cut-off list of courses without a professor as a failure of that list only", async () => {
    answers.calendar_scores = ok([]);
    answers.calendar_part_scores = ok([]);
    answers.calendar_without_professor = { data: [{ code: "A", part: null }], error: null, count: 2 };
    expect(await getCalendarScores()).toEqual({});
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("fails when the courses' numbers cannot be read", async () => {
    answers.calendar_scores = { data: null, error: { message: "down" }, count: null };
    answers.calendar_part_scores = ok([]);
    await expect(getCalendarScores()).rejects.toThrow("The ratings could not be read: down");
  });
});

describe("early flags", () => {
  beforeEach(() => {
    answers.calendar_without_professor = ok([]);
  });

  it("maps the early flags of courses and parts, and leaves them out when false", async () => {
    const f = { score_early: false, load_early: false, teach_early: false };
    answers.calendar_scores = ok([
      { code: "A", score: 5, load: 6, teach: 7, score_early: true, load_early: true, teach_early: false },
      { code: "B", score: 5, load: 6, teach: 7, ...f },
    ]);
    answers.calendar_part_scores = ok([{ code: "A", part: "Q3", score: 4, load: 5, teach: 6, ...f, teach_early: true }]);
    const scores = await getCalendarScores();
    expect(scores.A).toStrictEqual({ score: 5, load: 6, teach: 7, scoreEarly: true, loadEarly: true });
    expect(scores.B).toStrictEqual({ score: 5, load: 6, teach: 7 });
    expect(scores["A::Q3"]).toStrictEqual({ score: 4, load: 5, teach: 6, teachEarly: true });
  });

  it("keeps the flags when a course is marked as without a professor", () => {
    const marked = withoutProfessor({ A: { score: null, load: 2, teach: null, loadEarly: true } }, [{ code: "A", part: null }]);
    expect(marked.A).toEqual({ score: null, load: 2, teach: null, loadEarly: true, noProfessor: true });
  });
});

describe("withPartScores", () => {
  it("does not change the numbers it is given", () => {
    const courses = { A: { score: 1, load: 2, teach: 3 } };
    withPartScores(courses, [{ code: "A", part: "P", score: 4, load: 5, teach: 6 }]);
    expect(courses).toEqual({ A: { score: 1, load: 2, teach: 3 } });
  });
});

describe("withoutProfessor", () => {
  it("does not change the numbers it is given", () => {
    const scores = { A: { score: null, load: 2, teach: null } };
    withoutProfessor(scores, [{ code: "A", part: null }]);
    expect(scores).toEqual({ A: { score: null, load: 2, teach: null } });
  });
});
