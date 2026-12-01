import { describe, expect, it } from "vitest";
import { partScoreKey } from "./calendar";
import { rateStates, type RateStateCourse } from "./rating-states";

const course = (over: Partial<RateStateCourse> = {}): RateStateCourse => ({
  id: "c1",
  code: "AE1111",
  programme: "AE",
  year: 1,
  quarters: [1],
  firstCohort: null,
  previous: null,
  elective: false,
  professorCount: 1,
  parts: [],
  ...over,
});

const run = (
  courses: RateStateCourse[],
  over: { ratedCourses?: string[]; ratedParts?: string[]; year?: number; programme?: string; today?: string } = {},
) =>
  rateStates({
    courses,
    ratedCourseIds: new Set(over.ratedCourses ?? []),
    ratedPartIds: new Set(over.ratedParts ?? []),
    student: { programme: over.programme ?? "AE", year: over.year ?? 2 },
    today: over.today ?? "2026-11-30",
  });

const twoParts = (extra: Partial<RateStateCourse> = {}) =>
  course({
    quarters: [1, 2],
    parts: [
      { id: "p1", name: "Part A", quarter: 1, lecturerIds: ["l1"] },
      { id: "p2", name: "Part B", quarter: 2, lecturerIds: ["l2"] },
    ],
    ...extra,
  });

describe("rateStates", () => {
  it("shows a finished year-1 course as open to a year-2 student", () => {
    expect(run([course({ quarters: [2] })])).toEqual({ AE1111: "open" });
  });

  it("shows a rated course as done even when it is locked", () => {
    expect(run([course({ year: 3, quarters: [4] })], { ratedCourses: ["c1"], year: 1 })).toEqual({ AE1111: "done" });
  });

  it("shows a year-1 Q1 course as open after its exam week", () => {
    expect(run([course()], { year: 1 })).toEqual({ AE1111: "open" });
  });

  it("does not show a year-1 course ending in Q2 as open on 30 November", () => {
    expect(run([course({ quarters: [2] })], { year: 1 })).toEqual({});
  });

  it("gives no states for another programme", () => {
    expect(run([course({ programme: "CSE" })])).toEqual({});
  });

  it("gives states for electives too", () => {
    expect(run([course({ elective: true })], { ratedCourses: ["c1"] })).toEqual({ AE1111: "done" });
    expect(run([course({ elective: true })])).toEqual({ AE1111: "open" });
  });

  it("does not show a course without professors as open", () => {
    expect(run([course({ professorCount: 0 })])).toEqual({});
  });

  it("keys a course with a single part by its code", () => {
    const one = course({ parts: [{ id: "p1", name: "Only", quarter: 1, lecturerIds: ["l1"] }] });
    expect(run([one])).toEqual({ AE1111: "open" });
  });

  it("shows only the part whose own quarter has finished for a year-1 student", () => {
    const key = partScoreKey("AE1111", "Part A");
    expect(run([twoParts()], { year: 1 })).toEqual({ [key]: "open" });
  });

  it("shows no part as open before the first exam week is over", () => {
    expect(run([twoParts()], { year: 1, today: "2026-11-06" })).toEqual({});
  });

  it("shows a rated part as done while the later part has no state yet", () => {
    const a = partScoreKey("AE1111", "Part A");
    const b = partScoreKey("AE1111", "Part B");
    expect(run([twoParts()], { year: 1, ratedParts: ["p2"] })).toEqual({ [a]: "open", [b]: "done" });
    expect(run([twoParts()], { year: 1 })[b]).toBeUndefined();
  });

  it("counts only the lecturers of the part while the course has not finished", () => {
    const part = (lecturerIds: string[]) =>
      twoParts({
        professorCount: 2,
        parts: [
          { id: "p1", name: "Part A", quarter: 1, lecturerIds },
          { id: "p2", name: "Part B", quarter: 2, lecturerIds: ["l2"] },
        ],
      });
    expect(run([part([])], { year: 1 })).toEqual({});
  });

  it("counts a lecturer of any open part for each open part while the course has not finished", () => {
    // A course over Q1 to Q3 with parts in Q1 and Q2: after Q2 both parts are open but the course is not.
    const three = course({
      quarters: [1, 2, 3],
      professorCount: 3,
      parts: [
        { id: "p1", name: "Part A", quarter: 1, lecturerIds: [] },
        { id: "p2", name: "Part B", quarter: 2, lecturerIds: ["l2"] },
      ],
    });
    // Part A has no lecturer of its own, but the dialog offers the lecturer of Part B for it.
    expect(run([three], { year: 1, today: "2027-02-01" })).toEqual({
      [partScoreKey("AE1111", "Part A")]: "open",
      [partScoreKey("AE1111", "Part B")]: "open",
    });
    // A lecturer of the course without a link to an open part is not counted.
    const unlinked = { ...three, parts: three.parts.map((part) => ({ ...part, lecturerIds: [] })) };
    expect(run([unlinked], { year: 1, today: "2027-02-01" })).toEqual({});
  });

  it("judges a course with one part by the part's own quarter", () => {
    const one = course({ quarters: [1, 2], parts: [{ id: "p1", name: "Only", quarter: 1, lecturerIds: ["l1"] }] });
    expect(run([one], { year: 1 })).toEqual({ AE1111: "open" });
    expect(run([{ ...one, parts: [{ ...one.parts[0], lecturerIds: [] }] }], { year: 1 })).toEqual({});
    expect(run([{ ...one, parts: [{ ...one.parts[0], quarter: 2 }] }], { year: 1 })).toEqual({});
  });

  it("shows a rated part as done while its sibling is open", () => {
    expect(run([twoParts()], { ratedParts: ["p1"] })).toEqual({
      [partScoreKey("AE1111", "Part A")]: "done",
      [partScoreKey("AE1111", "Part B")]: "open",
    });
  });

  it("does not mark the parts done because the whole course was rated", () => {
    const states = run([twoParts()], { ratedCourses: ["c1"] });
    expect(states).toEqual({
      [partScoreKey("AE1111", "Part A")]: "open",
      [partScoreKey("AE1111", "Part B")]: "open",
    });
  });

  it("counts the lecturers of the part when the parts have their own pages", () => {
    const parts = [
      { id: "p1", name: "Part A", quarter: 1, lecturerIds: [] },
      { id: "p2", name: "Part B", quarter: 1, lecturerIds: ["l1", "l2"] },
    ];
    expect(run([course({ parts, professorCount: 2 })])).toEqual({
      [partScoreKey("AE1111", "Part B")]: "open",
    });
  });

  it("counts the professors of the course when the parts have no pages of their own", () => {
    const parts = [
      { id: "p1", name: "Part A", quarter: 1, lecturerIds: [] },
      { id: "p2", name: "Part B", quarter: 2, lecturerIds: [] },
    ];
    expect(Object.values(run([course({ parts, quarters: [1, 2], professorCount: 2 })]))).toEqual(["open", "open"]);
  });

  it("counts the lecturers of each Calculus I part, because those parts have pages of their own", () => {
    const parts = [
      { id: "p1", name: "Calculus 1A", quarter: 1, lecturerIds: ["l1"] },
      { id: "p2", name: "Calculus 1B", quarter: 2, lecturerIds: ["l1", "l2"] },
    ];
    // The count the dialog offers is the part's own lecturers, so a part with none open stays closed.
    const states = run([course({ code: "WI1421LR", quarters: [1, 2], parts, professorCount: 2 })], { today: "2027-02-01" });
    expect(states).toEqual({
      [partScoreKey("WI1421LR", "Calculus 1A")]: "open",
      [partScoreKey("WI1421LR", "Calculus 1B")]: "open",
    });
    const noLecturer = parts.map((part) => (part.id === "p2" ? { ...part, lecturerIds: [] } : part));
    expect(run([course({ code: "WI1421LR", quarters: [1, 2], parts: noLecturer, professorCount: 2 })], { today: "2027-02-01" })).toEqual({
      [partScoreKey("WI1421LR", "Calculus 1A")]: "open",
    });
  });

  it("judges a student of an older cohort by the previous course", () => {
    // New course in year 1 Q4, first taken by cohort 2026; a year-2 student took the old one in Q1.
    const states = run(
      [course({ quarters: [4], firstCohort: 2026, previous: { year: 1, quarters: [1] } })],
      { year: 2 },
    );
    expect(states).toEqual({ AE1111: "open" });
  });
});
