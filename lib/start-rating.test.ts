import { describe, expect, it } from "vitest";
import cseFile from "@/data/courses/CSE.json";
import { electiveFor, hasStartTarget, openTargets, pickStartRating, type StartStudent } from "./start-rating";
import type { CalendarCourse } from "./calendar";
import {
  oldCurriculumOf,
  oldRateState,
  oldYearView,
  type FileCourse,
  type FileOldCourse,
  type OldCurricula,
} from "./old-curriculum";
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
// The old curriculum of CSE from its real course file.
const cse = cseFile as unknown as { courses: FileCourse[]; oldCourses: FileOldCourse[] };
const oldCurricula: OldCurricula = { CSE: oldCurriculumOf(cse)! };
const student = (year: number): StartStudent => ({ year, oldCurricula });
const firstYear = student(1);

function pick(
  courses: RateStateCourse[],
  states: RateStates,
  extra: Partial<Omit<Parameters<typeof pickStartRating>[0], "student">> & { studentYear?: number } = {},
) {
  const { studentYear = 1, ...rest } = extra;
  return pickStartRating({ courses, states, courseVotes: none, partVotes: none, student: student(studentYear), ...rest });
}

// CSE rows as the database has them, from data/courses/CSE.json (the new curriculum started
// with the cohort of 2026; `previous` is the old course an older cohort took).
const cseRow = (code: string, over: Partial<RateStateCourse>) =>
  course(code, { programme: "CSE", firstCohort: 2026, ...over });
// Computer Graphics: an elective now, compulsory in the old curriculum (a normal tile).
const graphics = () => cseRow("CSE2215", { year: 2, quarters: [2], elective: true, previous: { year: 2, quarters: [2] } });
// Computer Security: compulsory now, but it replaced the old elective CSE3220.
const security = () => cseRow("CSE23A", { year: 2, quarters: [3], previous: { year: 3, quarters: [3] } });
// An elective in both curricula.
const bothElective = () => cseRow("CSE3100", { year: 2, quarters: [], elective: true, previous: { year: 3, quarters: [3] } });
// Compulsory in both: the old CSE2310 in year 2, quarter 2.
const compulsory = () => cseRow("CSE21B", { year: 2, quarters: [1], previous: { year: 2, quarters: [2] } });
// New only: an older cohort never takes it.
const newOnly = () => cseRow("CSE12B", { year: 1, quarters: [2] });

describe("openTargets", () => {
  it("takes a course without parts", () => {
    const a = course("AE1111");
    expect(openTargets([a], { AE1111: "open" }, firstYear)).toEqual([{ course: a, part: null }]);
  });

  it("takes a one-part course as the course", () => {
    const a = course("AE1111", { parts: [part("p1", "Only")] });
    expect(openTargets([a], { AE1111: "open" }, firstYear)).toEqual([{ course: a, part: null }]);
  });

  it("collapses parts rated together into one course target", () => {
    const a = course("AE1241", { parts: [part("p1", "A", 3), part("p2", "B", 4)] });
    const targets = openTargets([a], { "AE1241::A": "open", "AE1241::B": "open" }, firstYear);
    expect(targets).toEqual([{ course: a, part: null }]);
  });

  it("makes each open part with an own page a target", () => {
    const a = course("AE1110", { parts: [part("p1", "I"), part("p2", "II"), part("p3", "III")] });
    const targets = openTargets([a], { "AE1110::I": "done", "AE1110::II": "open", "AE1110::III": "open" }, firstYear);
    expect(targets.map((t) => t.part?.name)).toEqual(["II", "III"]);
  });

  it("skips a part whose page address does not open, and keeps the others", () => {
    // "–" has no letter or digit, so its slug is empty; "A b" and "A-b" share "a-b".
    const a = course("AE1110", { parts: [part("p1", "–"), part("p2", "A b"), part("p3", "A-b"), part("p4", "IV")] });
    const states: RateStates = { "AE1110::–": "open", "AE1110::A b": "open", "AE1110::A-b": "open", "AE1110::IV": "open" };
    expect(openTargets([a], states, firstYear).map((t) => t.part?.name)).toEqual(["IV"]);
    expect(hasStartTarget([a], { "AE1110::–": "open" }, firstYear)).toBe(false);
    // With fewer votes the broken parts would have come first; the route never leads to them.
    expect(pick([a], states, { partVotes: new Map([["p4", 9]]) })).toBe("/courses/AE1110/part/iv");
  });

  it("skips electives and done states", () => {
    const e = course("AE9999", { elective: true });
    const d = course("AE1111");
    expect(openTargets([e, d], { AE9999: "open", AE1111: "done" }, firstYear)).toEqual([]);
  });
});

describe("electiveFor", () => {
  it("uses the database flag for a course that is the same in both curricula", () => {
    expect(electiveFor(course("AE9999", { elective: true }), student(3))).toBe(true);
    expect(electiveFor(course("AE1111"), student(3))).toBe(false);
  });

  it("uses the database flag for a student of the new curriculum", () => {
    expect(electiveFor(graphics(), firstYear)).toBe(true);
    expect(electiveFor(security(), firstYear)).toBe(false);
  });

  it("uses the old curriculum for an older cohort", () => {
    // Cohorts 2025 and 2024 are older than 2026.
    for (const year of [2, 3]) {
      expect(electiveFor(graphics(), student(year))).toBe(false);
      expect(electiveFor(security(), student(year))).toBe(true);
      expect(electiveFor(bothElective(), student(year))).toBe(true);
      expect(electiveFor(compulsory(), student(year))).toBe(false);
    }
  });

  it("leaves out a course with no old course behind it in the files, for an older cohort", () => {
    expect(electiveFor(newOnly(), student(2))).toBe(true);
    expect(electiveFor(compulsory(), { year: 2, oldCurricula: {} })).toBe(true);
    // A student of the new curriculum still goes by the database flag.
    expect(electiveFor(newOnly(), firstYear)).toBe(false);
  });

  it("does not send an older cohort to a course the database opens before the course file knows it", () => {
    // The import gave CSE12B a previous year and quarters, but the course file deployed has no
    // old course behind it: rateStates opens it, the route must not lead there.
    const row = cseRow("CSE12B", { year: 1, quarters: [2], previous: { year: 1, quarters: [2] } });
    const states = rateStates({
      courses: [row],
      ratedCourseIds: new Set(),
      ratedPartIds: new Set(),
      student: { programme: "CSE", year: 2 },
      today: "2027-05-01",
    });
    expect(states).toEqual({ CSE12B: "open" });
    expect(hasStartTarget([row], states, student(2))).toBe(false);
    expect(pick([row], states, { studentYear: 2 })).toBeNull();
  });

  it("takes a course that some old compulsory course moved into as compulsory", () => {
    const curricula: OldCurricula = {
      CSE: {
        firstCohort: 2026,
        courses: [
          { code: "OLD1", name: "a", year: 2, quarters: [1], elective: true, now: "CSE13B" },
          { code: "OLD2", name: "b", year: 2, quarters: [2], elective: false, now: "CSE13B" },
        ],
      },
    };
    const row = cseRow("CSE13B", { year: 1, quarters: [3], elective: true, previous: { year: 2, quarters: [1] } });
    expect(electiveFor(row, { year: 2, oldCurricula: curricula })).toBe(false);
  });
});

describe("hasStartTarget", () => {
  it("is false for nothing open", () => {
    expect(hasStartTarget([], {}, firstYear)).toBe(false);
    expect(hasStartTarget([course("AE1111")], { AE1111: "done" }, firstYear)).toBe(false);
  });
  it("is true when something is open", () => {
    expect(hasStartTarget([course("AE1111")], { AE1111: "open" }, firstYear)).toBe(true);
  });
  it("judges electives by the student's own curriculum", () => {
    expect(hasStartTarget([graphics()], { CSE2215: "open" }, student(2))).toBe(true);
    expect(hasStartTarget([graphics()], { CSE2215: "open" }, firstYear)).toBe(false);
    expect(hasStartTarget([security()], { CSE23A: "open" }, student(3))).toBe(false);
    expect(hasStartTarget([security()], { CSE23A: "open" }, firstYear)).toBe(true);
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

  it("breaks a tie by the year of the old course for an older cohort", () => {
    // For a second-year student of the old curriculum, CSE23A is the old CSE3220 of year 3
    // and CSE21B the old CSE2310 of year 2. Both made compulsory here so both are targets.
    const curricula: OldCurricula = {
      CSE: {
        firstCohort: 2026,
        courses: [
          { code: "CSE3220", name: "a", year: 3, quarters: [3], elective: false, now: "CSE23A" },
          { code: "CSE2310", name: "b", year: 2, quarters: [2], elective: false, now: "CSE21B" },
        ],
      },
    };
    const states: RateStates = { CSE23A: "open", CSE21B: "open" };
    const input = { states, courseVotes: none, partVotes: none, student: { year: 2, oldCurricula: curricula } };
    // A second-year student takes CSE21B first: its old year is theirs. A third-year student
    // takes CSE23A first, as the old CSE3220 of their year; by the new years (both 2) the
    // code would have decided for CSE21B.
    expect(pickStartRating({ ...input, courses: [security(), compulsory()] })).toBe("/courses/CSE21B");
    expect(
      pickStartRating({ ...input, courses: [security(), compulsory()], student: { year: 3, oldCurricula: curricula } }),
    ).toBe("/courses/CSE23A");
    // A first-year student of the new curriculum: both year 2, the code decides.
    expect(
      pickStartRating({ ...input, courses: [security(), compulsory()], student: { year: 1, oldCurricula: curricula } }),
    ).toBe("/courses/CSE21B");
  });

  describe("a course whose parts are rated together", () => {
    // Physics-like: part A in quarter 1, part B in quarter 2, rated on the course page.
    const together = () => course("AE1241", { parts: [part("t1", "A", 1), part("t2", "B", 2)] });

    it("goes by the fewest votes among its open parts, not by the course count", () => {
      const a = together();
      const b = course("AE1111");
      // Everyone who rated part A is in the course count (40); part B has just opened with none.
      const states: RateStates = { "AE1241::A": "done", "AE1241::B": "open", AE1111: "open" };
      const courseVotes = new Map([[a.id, 40], [b.id, 5]]);
      const partVotes = new Map([["t1", 40], ["t2", 0]]);
      expect(pick([a, b], states, { courseVotes, partVotes })).toBe("/courses/AE1241");
    });

    it("leaves out the parts this student rated or may not rate yet", () => {
      const a = together();
      const b = course("AE1111");
      const courseVotes = new Map([[b.id, 5]]);
      const partVotes = new Map([["t1", 0], ["t2", 30]]);
      // Part A, with no votes, is done for this student: part B's 30 count.
      expect(pick([a, b], { "AE1241::A": "done", "AE1241::B": "open", AE1111: "open" }, { courseVotes, partVotes })).toBe(
        "/courses/AE1111",
      );
      // Part A is open too: its 0 counts.
      expect(pick([a, b], { "AE1241::A": "open", "AE1241::B": "open", AE1111: "open" }, { courseVotes, partVotes })).toBe(
        "/courses/AE1241",
      );
      // Part B not open yet (no state): only part A, done, so the course is no target at all.
      expect(pick([a, b], { "AE1241::A": "done", AE1111: "open" }, { courseVotes, partVotes })).toBe("/courses/AE1111");
    });

    it("counts a missing part count as 0", () => {
      const a = together();
      const b = course("AE1111");
      const states: RateStates = { "AE1241::B": "open", AE1111: "open" };
      expect(pick([a, b], states, { courseVotes: new Map([[a.id, 40], [b.id, 1]]) })).toBe("/courses/AE1241");
    });

    it("keeps the course count for a course of one part", () => {
      const one = course("AE1003", { parts: [part("q1", "Only")] });
      const b = course("AE1111");
      const states: RateStates = { AE1003: "open", AE1111: "open" };
      // The part count is not used: rating the only part is rating the course.
      const input = { courseVotes: new Map([[one.id, 9], [b.id, 3]]), partVotes: new Map([["q1", 0]]) };
      expect(pick([one, b], states, input)).toBe("/courses/AE1111");
    });
  });

  it("puts fewer votes before every tie-break", () => {
    const own = course("AE1111", { year: 1 });
    const other = course("AE3111", { year: 3 });
    const states: RateStates = { AE1111: "open", AE3111: "open" };
    expect(pick([own, other], states, { courseVotes: new Map([[own.id, 3]]) })).toBe("/courses/AE3111");
  });
});

// The button (hasStartTarget, worked out on the server for the home page) and the route
// (pickStartRating) must agree: a button that shows and then leads back to "/" is a bug, and
// so is a green tile on the calendar the button never leads to while it is the last one open.
describe("the button and the route agree", () => {
  // The calendar has the same courses without ids and lecturers, and no parts list when there are none.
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
  const cseShapes: Record<string, RateStateCourse> = {
    graphics: graphics(),
    security: security(),
    bothElective: bothElective(),
    compulsory: compulsory(),
    newOnly: newOnly(),
  };

  const statesFor = (courses: RateStateCourse[], who: { programme: string; year: number }, today: string, rated: boolean) =>
    rateStates({
      courses,
      ratedCourseIds: new Set(rated ? courses.map((c) => c.id) : []),
      ratedPartIds: new Set(rated ? courses.flatMap((c) => c.parts.map((p) => p.id)) : []),
      student: who,
      today,
    });

  for (const [name, shape] of Object.entries(shapes)) {
    for (const rated of [false, true]) {
      it(`for ${name}${rated ? ", rated" : ""}`, () => {
        const states = statesFor([shape], { programme: "AE", year: 1 }, "2026-11-30", rated);
        expect(hasStartTarget([shape], states, firstYear)).toBe(pick([shape], states) !== null);
      });
    }
  }

  // After quarter 3, so the old CSE3220 (year 3, quarter 3) is over for a third-year student.
  const late = "2027-05-01";
  for (const [name, shape] of Object.entries(cseShapes)) {
    for (const year of [1, 2, 3]) {
      for (const rated of [false, true]) {
        it(`for CSE ${name}, Bachelor ${year}${rated ? ", rated" : ""}`, () => {
          const states = statesFor([shape], { programme: "CSE", year }, late, rated);
          const button = hasStartTarget([shape], states, student(year));
          expect(button).toBe(pick([shape], states, { studentYear: year }) !== null);

          // On the old calendar a normal tile glows when its course is open; when that is the
          // only course, the button shows exactly then.
          if (year === 1) return;
          const calendar = [calendarOf(shape)];
          const glowing = [1, 2, 3].some((shown) =>
            [...oldYearView(oldCurricula.CSE!, calendar, "CSE", shown).tiles.values()].some(
              (tile) => !tile.elective && tile.target !== null && oldRateState(states, tile.target) === "open",
            ),
          );
          expect(button).toBe(glowing);
        });
      }
    }
  }

  it("has shapes that are open and shapes that are not", () => {
    const states = statesFor(Object.values(shapes), { programme: "AE", year: 1 }, "2026-11-30", false);
    // Open: the whole course, the one-part course, part A of the course rated together and
    // both parts with pages. Not: the elective, the other programme, the course not over yet.
    expect(openTargets(Object.values(shapes), states, firstYear).map((t) => t.part?.name ?? t.course.code)).toEqual([
      "AE1001",
      "AE1003",
      "AE1004",
      "I",
      "II",
    ]);
  });

  it("has CSE shapes that are open for one cohort and not another", () => {
    const codes = (year: number) => {
      const courses = Object.values(cseShapes);
      const states = statesFor(courses, { programme: "CSE", year }, late, false);
      return openTargets(courses, states, student(year)).map((t) => t.course.code);
    };
    // New curriculum, first year: their own CSE12B; nothing of year 2 is open to them yet.
    expect(codes(1)).toEqual(["CSE12B"]);
    // Second year, old curriculum: Computer Graphics (compulsory then) and CSE21B; CSE23A is
    // the old elective CSE3220, which is left out.
    expect(codes(2)).toEqual(["CSE2215", "CSE21B"]);
    // Third year, old curriculum: the same; CSE3220 is over now but still an elective.
    expect(codes(3)).toEqual(["CSE2215", "CSE21B"]);
  });

  it("leads a second-year student of the old curriculum to Computer Graphics when it is all that is left", () => {
    const rows = [graphics(), compulsory()];
    const states = statesFor(rows, { programme: "CSE", year: 2 }, late, false);
    states.CSE21B = "done";
    expect(hasStartTarget(rows, states, student(2))).toBe(true);
    expect(pick(rows, states, { studentYear: 2 })).toBe("/courses/CSE2215");
  });
});
