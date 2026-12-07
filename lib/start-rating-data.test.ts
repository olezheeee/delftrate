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

const { getHomeRateStates, getStartRatingPath, RATE_STATES_WAIT_MS } = await import("./start-rating-data");
const { RATINGS_WAIT_MS } = await import("./calendar-scores");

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

  // A course whose parts are rated together (quarters 1 and 2) and a whole course. Part A is
  // over and rated by many; part B is over too and has no votes yet.
  function togetherAndWhole() {
    answers.courses = ok([c1, { ...c2, quarters: [1, 2] }]);
    answers.course_parts = ok([
      { id: "t1", course_id: "c2", name: "A", position: 0, quarter: 1, course_part_professors: [{ professor_id: "pr1" }] },
      { id: "t2", course_id: "c2", name: "B", position: 1, quarter: 2, course_part_professors: [{ professor_id: "pr1" }] },
    ]);
    // The course count of c2 holds everyone who rated part A.
    rpcs.course_subject_stats = () => ok([{ course_id: "c1", votes: 5 }, { course_id: "c2", votes: 40 }]);
    rpcs.course_part_stats = () => ok([{ part_id: "t1", votes: 40 }, { part_id: "t2", votes: 0 }]);
  }

  it("ranks a course whose parts are rated together by its open parts' votes", async () => {
    togetherAndWhole();
    expect(await getStartRatingPath("u", student, "2027-05-01")).toBe("/courses/AE1112");
    expect(rpcCalls).toEqual([
      { fn: "course_subject_stats", args: undefined, in: ["course_id", ["c1"]] },
      { fn: "course_part_stats", args: { p_course_id: "c2" } },
    ]);
  });

  it("drops every count when the part votes of a course rated together fail", async () => {
    togetherAndWhole();
    rpcs.course_part_stats = () => ({ data: null, error: { message: "boom" }, count: null });
    // Part B at 0 would beat c1's 5; without counts the tie order (the course code) picks AE1111.
    expect(await getStartRatingPath("u", student, "2027-05-01")).toBe("/courses/AE1111");
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("throws when the rate states are late, so the route can send the student home", async () => {
    vi.useFakeTimers();
    try {
      const never = new Promise<Answer>(() => {});
      answers.subject_ratings = { then: never.then.bind(never) } as unknown as Answer;
      const path = getStartRatingPath("u", student, "2026-11-30");
      const failed = expect(path).rejects.toThrow(`No answer within ${RATE_STATES_WAIT_MS} ms.`);
      await vi.advanceTimersByTimeAsync(RATE_STATES_WAIT_MS);
      await failed;
    } finally {
      vi.useRealTimers();
    }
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

  // A whole course with many votes, and a course whose parts have pages and whose votes are
  // read on their own. Counting the parts as 0 would send everyone to a part.
  function courseAndParts() {
    answers.courses = ok([c1, c2]);
    answers.course_parts = ok([
      { id: "p1", course_id: "c2", name: "I", position: 0, quarter: 1, course_part_professors: [{ professor_id: "pr1" }] },
      { id: "p2", course_id: "c2", name: "II", position: 1, quarter: 1, course_part_professors: [{ professor_id: "pr1" }] },
    ]);
    rpcs.course_subject_stats = () => ok([{ course_id: "c1", votes: 40 }]);
    rpcs.course_part_stats = () => ok([{ part_id: "p1", votes: 50 }, { part_id: "p2", votes: 60 }]);
  }

  it("ranks a course against parts by their votes when every read answers", async () => {
    courseAndParts();
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111");
  });

  it("drops every count when one stats read fails, and logs once", async () => {
    courseAndParts();
    rpcs.course_subject_stats = () => ok([{ course_id: "c1", votes: 1 }]);
    rpcs.course_part_stats = () => ({ data: null, error: { message: "boom" }, count: null });
    // With the parts at 0 and the course at 1, a part would win; without counts the tie order
    // (the course code) picks AE1111.
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111");
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("drops every count when one stats read is cut off", async () => {
    courseAndParts();
    rpcs.course_subject_stats = () => ({ data: [{ course_id: "c1", votes: 1 }], error: null, count: 2 });
    rpcs.course_part_stats = () => ok([{ part_id: "p1", votes: 50 }, { part_id: "p2", votes: 0 }]);
    // With counts, part II (0 votes) would win; the cut-off course read drops them all.
    expect(await getStartRatingPath("u", student, "2026-11-30")).toBe("/courses/AE1111");
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("falls back to the tie order when the votes are late", async () => {
    vi.useFakeTimers();
    try {
      courseAndParts();
      rpcs.course_part_stats = () => ok([{ part_id: "p1", votes: 0 }, { part_id: "p2", votes: 0 }]);
      // The course votes never answer.
      const never = new Promise<Answer>(() => {});
      rpcs.course_subject_stats = () => ({ then: never.then.bind(never) }) as unknown as Answer;
      const path = getStartRatingPath("u", student, "2026-11-30");
      await vi.advanceTimersByTimeAsync(RATINGS_WAIT_MS);
      expect(await path).toBe("/courses/AE1111");
      expect(console.error).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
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

describe("getHomeRateStates", () => {
  const cse = { ...base, programme_id: "CSE", first_cohort: 2026 };
  // Computer Graphics: an elective now, compulsory for the old curriculum (the old CSE2215).
  const graphics = { ...cse, id: "g", code: "CSE2215", year: 2, quarters: [2], is_elective: true, previous_code: "CSE2215", previous_year: 2, previous_quarters: [2] };
  // Computer Security: compulsory now, but it replaced the old elective CSE3220.
  const security = { ...cse, id: "s", code: "CSE23A", year: 2, quarters: [3], previous_code: "CSE3220", previous_year: 3, previous_quarters: [3] };
  // After quarter 3, so both old courses are over for a third-year student.
  const late = "2027-05-01";

  beforeEach(() => {
    rpcCalls.length = 0;
    answers.course_professors = linksFor("g", "s");
    answers.course_parts = ok([]);
    answers.subject_ratings = ok([]);
    answers.part_ratings = ok([]);
    rpcs.course_subject_stats = () => ok([]);
  });

  it("shows the button for an old-curriculum student whose only open course is an elective now", async () => {
    answers.courses = ok([graphics]);
    const { states, canStart } = await getHomeRateStates("u", { programme: "CSE", year: 3 }, late);
    expect(states).toEqual({ CSE2215: "open" });
    expect(canStart).toBe(true);
    expect(await getStartRatingPath("u", { programme: "CSE", year: 3 }, late)).toBe("/courses/CSE2215");
  });

  it("hides the button when the only open course was an elective in the student's curriculum", async () => {
    answers.courses = ok([security]);
    const { states, canStart } = await getHomeRateStates("u", { programme: "CSE", year: 3 }, late);
    expect(states).toEqual({ CSE23A: "open" });
    expect(canStart).toBe(false);
    expect(await getStartRatingPath("u", { programme: "CSE", year: 3 }, late)).toBeNull();
  });

  it("reads no votes", async () => {
    answers.courses = ok([graphics, security]);
    await getHomeRateStates("u", { programme: "CSE", year: 3 }, late);
    expect(rpcCalls).toEqual([]);
  });

  it("has nothing for a programme without courses", async () => {
    answers.courses = ok([]);
    expect(await getHomeRateStates("u", { programme: "CSE", year: 3 }, late)).toEqual({ states: {}, canStart: false });
  });
});
