import { describe, expect, it } from "vitest";
import { hasStartTarget, openTargets, pickStartRating } from "./start-rating";
import type { CalendarCourse } from "./calendar";
import { rateStates, type RateStateCourse, type RateStates } from "./rating-states";

let n = 0;
function course(code: string, over: Partial<RateStateCourse> = {}): RateStateCourse {
  n += 1;
  return {
    id: `id-${code}-${n}`,
    code,
    programme: "AE",
    year: 1,
    quarters: [1],
    firstCohort: null,
    previous: null,
    elective: false,
    professorCount: 1,
    parts: [],
    ...over,
  };
}
const part = (id: string, name: string, quarter = 1) => ({ id, name, quarter, lecturerIds: [] });
const none = new Map<string, number>();

function pick(courses: RateStateCourse[], states: RateStates, extra: Partial<Parameters<typeof pickStartRating>[0]> = {}) {
  return pickStartRating({ courses, states, courseVotes: none, partVotes: none, studentYear: 1, ...extra });
}

describe("openTargets", () => {
  it("takes a course without parts", () => {
    const a = course("AE1111");
    expect(openTargets([a], { AE1111: "open" })).toEqual([{ course: a, part: null }]);
  });

  it("takes a one-part course as the course", () => {
    const a = course("AE1111", { parts: [part("p1", "Only")] });
    expect(openTargets([a], { AE1111: "open" })).toEqual([{ course: a, part: null }]);
  });

  it("collapses parts rated together into one course target", () => {
    const a = course("AE1241", { parts: [part("p1", "A", 3), part("p2", "B", 4)] });
    const targets = openTargets([a], { "AE1241::A": "open", "AE1241::B": "open" });
    expect(targets).toEqual([{ course: a, part: null }]);
  });

  it("makes each open part with an own page a target", () => {
    const a = course("AE1110", { parts: [part("p1", "I"), part("p2", "II"), part("p3", "III")] });
    const targets = openTargets([a], { "AE1110::I": "done", "AE1110::II": "open", "AE1110::III": "open" });
    expect(targets.map((t) => t.part?.name)).toEqual(["II", "III"]);
  });

  it("skips electives and done states", () => {
    const e = course("AE9999", { elective: true });
    const d = course("AE1111");
    expect(openTargets([e, d], { AE9999: "open", AE1111: "done" })).toEqual([]);
  });
});

describe("hasStartTarget", () => {
  const calendar = [{ code: "AE1111", name: "x", programme: "AE", year: 1, quarters: [1] }];
  it("is false for null input and for nothing open", () => {
    expect(hasStartTarget(null, { AE1111: "open" })).toBe(false);
    expect(hasStartTarget(calendar, null)).toBe(false);
    expect(hasStartTarget([], {})).toBe(false);
    expect(hasStartTarget(calendar, { AE1111: "done" })).toBe(false);
  });
  it("is true when something is open", () => {
    expect(hasStartTarget(calendar, { AE1111: "open" })).toBe(true);
  });
});

describe("pickStartRating", () => {
  it("is null for nothing open or no courses", () => {
    expect(pick([], {})).toBeNull();
    expect(pick([course("AE1111")], { AE1111: "done" })).toBeNull();
  });

  it("leads to a course page, with the code escaped", () => {
    expect(pick([course("AE 11/1")], { "AE 11/1": "open" })).toBe("/courses/AE%2011%2F1");
  });

  it("leads to the page of a part with its own page", () => {
    const a = course("AE1110", { parts: [part("p1", "Flight mechanics"), part("p2", "Other")] });
    expect(pick([a], { "AE1110::Flight mechanics": "open" })).toBe("/courses/AE1110/part/flight-mechanics");
  });

  it("takes the fewest votes, a missing count being 0", () => {
    const a = course("AE1111");
    const b = course("AE1112");
    const c = course("AE1113");
    const states: RateStates = { AE1111: "open", AE1112: "open", AE1113: "open" };
    const courseVotes = new Map([[a.id, 5], [b.id, 2]]);
    expect(pick([a, b, c], states, { courseVotes })).toBe("/courses/AE1113");
  });

  it("uses part votes for a part target", () => {
    const a = course("AE1110", { parts: [part("p1", "I"), part("p2", "II")] });
    const states: RateStates = { "AE1110::I": "open", "AE1110::II": "open" };
    expect(pick([a], states, { partVotes: new Map([["p1", 4], ["p2", 1]]) })).toBe("/courses/AE1110/part/ii");
  });

  it("breaks a tie by the student's own year first, then later years down", () => {
    const y1 = course("AE1111", { year: 1 });
    const y2 = course("AE2111", { year: 2 });
    const y3 = course("AE3111", { year: 3 });
    const states: RateStates = { AE1111: "open", AE2111: "open", AE3111: "open" };
    expect(pick([y1, y2, y3], states, { studentYear: 2 })).toBe("/courses/AE2111");
    expect(pick([y1, y3], states, { studentYear: 2 })).toBe("/courses/AE3111");
    expect(pick([y1, y2], states, { studentYear: 3 })).toBe("/courses/AE2111");
  });

  it("orders two courses of the student's own year by code", () => {
    const b = course("AE2222", { year: 2 });
    const a = course("AE2111", { year: 2 });
    const other = course("AE3111", { year: 3 });
    const states: RateStates = { AE2222: "open", AE2111: "open", AE3111: "open" };
    expect(pick([b, other, a], states, { studentYear: 2 })).toBe("/courses/AE2111");
    expect(pick([a, other, b], states, { studentYear: 2 })).toBe("/courses/AE2111");
  });

  it("takes the other years from the latest down, after the own year", () => {
    const years = [1, 2, 3].map((year) => course(`AE${year}000`, { year }));
    const states: RateStates = { AE1000: "open", AE2000: "open", AE3000: "open" };
    // A student in year 4 has no course of their own year open: 3, then 2, then 1.
    expect(pick(years, states, { studentYear: 4 })).toBe("/courses/AE3000");
    expect(pick(years.slice(0, 2), states, { studentYear: 4 })).toBe("/courses/AE2000");
    // Own year first, even when it is the earliest.
    expect(pick(years, states, { studentYear: 1 })).toBe("/courses/AE1000");
  });

  it("then by course code, as a plain string compare", () => {
    const upper = course("AE1B");
    const lower = course("AE1a");
    const states: RateStates = { AE1B: "open", AE1a: "open" };
    // "B" sorts before "a" in code order, unlike in a locale compare.
    expect(pick([lower, upper], states)).toBe("/courses/AE1B");
  });

  it("then by the position of the part", () => {
    const a = course("AE1110", { parts: [part("p1", "I"), part("p2", "II")] });
    const states: RateStates = { "AE1110::I": "open", "AE1110::II": "open" };
    expect(pick([a], states)).toBe("/courses/AE1110/part/i");
  });

  it("puts fewer votes before every tie-break", () => {
    const own = course("AE1111", { year: 1 });
    const other = course("AE3111", { year: 3 });
    const states: RateStates = { AE1111: "open", AE3111: "open" };
    expect(pick([own, other], states, { courseVotes: new Map([[own.id, 3]]) })).toBe("/courses/AE3111");
  });
});

// The button (hasStartTarget, over the calendar's courses) and the route (pickStartRating, over
// the database rows) must agree: a button that shows and then leads back to "/" is a bug. The
// calendar has the same courses without ids and lecturers, and no parts list when there are none.
describe("the button and the route agree", () => {
  const calendarOf = (c: RateStateCourse): CalendarCourse => ({
    code: c.code,
    name: c.code,
    programme: c.programme,
    year: c.year,
    quarters: c.quarters,
    elective: c.elective,
    ...(c.parts.length > 0 ? { parts: c.parts.map(({ name, quarter }) => ({ name, quarter })) } : {}),
  });
  // A part with a visible lecturer, so it can open.
  const taughtPart = (id: string, name: string, quarter: number) => ({ id, name, quarter, lecturerIds: ["l1"] });
  const shapes: Record<string, RateStateCourse> = {
    whole: course("AE1001", { quarters: [1] }),
    elective: course("AE1002", { quarters: [1], elective: true }),
    otherProgramme: course("CSE1001", { programme: "CSE", quarters: [1] }),
    onePart: course("AE1003", { quarters: [1], parts: [taughtPart("q1", "Only", 1)] }),
    // Parts in different quarters, rated together on the course page; only the first is over.
    together: course("AE1004", { quarters: [1, 2], parts: [taughtPart("t1", "A", 1), taughtPart("t2", "B", 2)] }),
    // Parts in the same quarter, each with a page of its own.
    ownPages: course("AE1005", { quarters: [1], parts: [taughtPart("o1", "I", 1), taughtPart("o2", "II", 1)] }),
    notYet: course("AE1006", { quarters: [3] }),
  };

  for (const [name, shape] of Object.entries(shapes)) {
    for (const rated of [false, true]) {
      it(`for ${name}${rated ? ", rated" : ""}`, () => {
        const courses = [shape];
        const ids = rated ? [shape.id] : [];
        const partIds = rated ? shape.parts.map((p) => p.id) : [];
        const states = rateStates({
          courses,
          ratedCourseIds: new Set(ids),
          ratedPartIds: new Set(partIds),
          student: { programme: "AE", year: 1 },
          today: "2026-11-30",
        });
        const routeFinds = pick(courses, states) !== null;
        expect(hasStartTarget(courses.map(calendarOf), states)).toBe(routeFinds);
      });
    }
  }

  it("has shapes that are open and shapes that are not", () => {
    const states = rateStates({
      courses: Object.values(shapes),
      ratedCourseIds: new Set(),
      ratedPartIds: new Set(),
      student: { programme: "AE", year: 1 },
      today: "2026-11-30",
    });
    // Open: the whole course, the one-part course, part A of the course rated together and
    // both parts with pages. Not: the elective, the other programme, the course not over yet.
    expect(openTargets(Object.values(shapes), states).map((t) => t.part?.name ?? t.course.code)).toEqual([
      "AE1001",
      "AE1003",
      "AE1004",
      "I",
      "II",
    ]);
  });
});
