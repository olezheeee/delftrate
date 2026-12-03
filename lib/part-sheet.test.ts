import { describe, expect, it } from "vitest";
import type { CoursePart } from "./course-parts";
import type { CourseSheet, SheetProfessor } from "./course-sheet";
import { borrowsCourseNumbers, NO_PART_RANKS, ownRatingForPart, partDetails, partSheet, sameLecturers, sharesLecturers } from "./part-sheet";
import type { OwnRating } from "./rating";
import { combinedScore, load } from "./score";
import type { CourseVoteDetails } from "./vote-details";

const subjectAverages = { difficulty: 6, exam_level: 7, interest: 5 };
const professor = (id: string, teachValue: number | null, votes = 30): SheetProfessor => ({
  id,
  name: id,
  votes,
  averages:
    teachValue === null ? null : { engagement: teachValue, understanding: teachValue, approachability: teachValue },
  early: null,
  teach: teachValue,
  earlyScore: null,
  combined: null,
});
const courseSheet: CourseSheet = {
  subject: { votes: 100, averages: { difficulty: 3, exam_level: 3, interest: 3 }, early: null, load: 3 },
  professors: [professor("a", 6), professor("b", 9), professor("c", null, 2)],
  startProfessorId: "b",
};
const part = (over: Partial<CoursePart> = {}): CoursePart => ({
  id: "part-1",
  name: "Aerodynamics",
  quarter: 1,
  lecturers: [{ id: "a", name: "a" }, { id: "c", name: "c" }],
  everyLecturer: false,
  votes: 12,
  averages: subjectAverages,
  early: null,
  load: load(subjectAverages),
  ...over,
});

describe("partSheet", () => {
  it("keeps only the part's lecturers, in the sheet's order", () => {
    expect(partSheet(courseSheet, part()).professors.map((p) => p.id)).toEqual(["a", "c"]);
  });
  it("uses the part's own votes, averages and load", () => {
    const sheet = partSheet(courseSheet, part());
    expect(sheet.subject).toEqual({ votes: 12, averages: subjectAverages, early: null, load: load(subjectAverages) });
  });
  it("combines the part with each lecturer who has averages", () => {
    const [a, c] = partSheet(courseSheet, part()).professors;
    expect(a.combined?.score).toEqual(expect.any(Number));
    expect(a.combined?.verdict).toEqual(expect.any(String));
    expect(c.combined).toBeNull();
  });
  it("has no combined score when the part has no averages", () => {
    const sheet = partSheet(courseSheet, part({ averages: null, load: null, votes: 1 }));
    expect(sheet.subject.averages).toBeNull();
    expect(sheet.professors.every((p) => p.combined === null)).toBe(true);
  });
  it("starts on the best rated lecturer of the part", () => {
    const both = part({ lecturers: [{ id: "a", name: "a" }, { id: "b", name: "b" }] });
    expect(partSheet(courseSheet, both).startProfessorId).toBe("b");
  });
  it("starts on the first lecturer when nobody has enough votes, and on null without lecturers", () => {
    expect(partSheet(courseSheet, part({ lecturers: [{ id: "c", name: "c" }] })).startProfessorId).toBe("c");
    expect(partSheet(courseSheet, part({ lecturers: [] })).startProfessorId).toBeNull();
  });
});

describe("partDetails", () => {
  it("removes the subject block and the other lecturers, and keeps the part's lecturers' charts", () => {
    const details: CourseVoteDetails = {
      subject: { difficulty: { total: 1, distribution: [] } },
      a: { engagement: { total: 1, distribution: [] } },
      b: { engagement: { total: 1, distribution: [] } },
    };
    expect(Object.keys(partDetails(details, part()))).toEqual(["a"]);
  });
});

describe("ownRatingForPart", () => {
  const values = { difficulty: 1, exam_level: 2, interest: 3 };
  const lecturer = { engagement: 4, understanding: 5, approachability: 6 };
  const own: OwnRating = {
    subject: values,
    parts: { "part-1": values, "part-2": { ...values, interest: 9 } },
    professors: { a: lecturer, b: lecturer },
    best: null,
  };
  it("drops the subject, the other parts and the other lecturers", () => {
    expect(ownRatingForPart(own, part())).toEqual({
      subject: null,
      parts: { "part-1": values },
      professors: { a: lecturer },
      best: null,
    });
  });
  it("keeps the best lecturer when that lecturer teaches the part", () => {
    expect(ownRatingForPart({ ...own, best: "a" }, part()).best).toBe("a");
  });
  it("keeps the best lecturer when that lecturer does not teach the part, since the vote is for the whole course", () => {
    expect(ownRatingForPart({ ...own, best: "b" }, part()).best).toBe("b");
  });
  it("has no parts when this part was not rated", () => {
    expect(ownRatingForPart({ ...own, parts: {} }, part()).parts).toEqual({});
  });
});

describe("sharesLecturers", () => {
  const everyone = [{ id: "a", name: "a" }, { id: "b", name: "b" }];
  it("is true when another part lists the same lecturers, as Calculus does", () => {
    const first = part({ id: "p1", lecturers: everyone });
    const second = part({ id: "p2", lecturers: everyone });
    expect(sharesLecturers([first, second], first)).toBe(true);
  });
  it("is false when each part has its own lecturers, as the Intro course does", () => {
    const first = part({ id: "p1", lecturers: [{ id: "a", name: "a" }] });
    const second = part({ id: "p2", lecturers: [{ id: "b", name: "b" }] });
    expect(sharesLecturers([first, second], first)).toBe(false);
  });
  it("is false for a course with only this part", () => {
    const only = part({ id: "p1" });
    expect(sharesLecturers([only], only)).toBe(false);
  });
});

describe("borrowsCourseNumbers", () => {
  it("is true when the part has no load and the course has one", () => {
    expect(borrowsCourseNumbers(part({ load: null, averages: null }), courseSheet)).toBe(true);
  });
  it("is false when the part has its own load or the course has none", () => {
    expect(borrowsCourseNumbers(part(), courseSheet)).toBe(false);
    const empty = { ...courseSheet, subject: { votes: 0, averages: null, early: null, load: null } };
    expect(borrowsCourseNumbers(part({ load: null }), empty)).toBe(false);
  });
});

it("has no ranks for a part", () => {
  expect(NO_PART_RANKS.available).toBe(false);
});

describe("sameLecturers", () => {
  const a = { id: "a", name: "a" };
  const c = { id: "c", name: "c" };
  it("is true when every part lists the same lecturers, in any order", () => {
    expect(sameLecturers([part({ lecturers: [a, c] }), part({ id: "part-2", lecturers: [c, a] })])).toBe(true);
    expect(
      sameLecturers([part({ lecturers: [a] }), part({ id: "part-2", lecturers: [a] }), part({ id: "part-3", lecturers: [a] })]),
    ).toBe(true);
  });
  it("is false when the parts only share some lecturers", () => {
    expect(sameLecturers([part({ lecturers: [a, c] }), part({ id: "part-2", lecturers: [a] })])).toBe(false);
  });
  it("is false when each part has a lecturer of its own, as in Introduction to Aerospace Engineering I", () => {
    expect(sameLecturers([part({ lecturers: [a] }), part({ id: "part-2", lecturers: [c] })])).toBe(false);
  });
  it("is false with fewer than 2 parts or without lecturers", () => {
    expect(sameLecturers([part()])).toBe(false);
    expect(sameLecturers([part({ lecturers: [] }), part({ id: "part-2", lecturers: [] })])).toBe(false);
  });
});

describe("partSheet with early averages", () => {
  const early = { difficulty: 6.5, exam_level: 7, interest: 5 };
  const earlyPart = part({ votes: 3, averages: null, early, load: null });
  it("carries the part's early averages and scores each lecturer with them", () => {
    const sheet = partSheet(courseSheet, earlyPart);
    expect(sheet.subject).toEqual({ votes: 3, averages: null, early, load: null });
    const [a, c] = sheet.professors;
    expect(a.combined).toBeNull();
    expect(a.earlyScore).toBe(combinedScore(early, { engagement: 6, understanding: 6, approachability: 6 }));
    expect(c.earlyScore).toBeNull();
  });
  it("starts on the best early lecturer when no one has full averages", () => {
    const sheet: CourseSheet = {
      ...courseSheet,
      professors: [
        { ...professor("a", null, 3), early: { engagement: 6, understanding: 6, approachability: 6 } },
        { ...professor("c", null, 3), early: { engagement: 8, understanding: 8, approachability: 8 } },
      ],
    };
    expect(partSheet(sheet, earlyPart).startProfessorId).toBe("c");
  });
});

describe("borrowsCourseNumbers with early averages", () => {
  const empty = part({ averages: null, load: null, early: null });
  it("borrows when the part has nothing and the course has full or early numbers", () => {
    expect(borrowsCourseNumbers(empty, courseSheet)).toBe(true);
    const earlyCourse: CourseSheet = {
      ...courseSheet,
      subject: { votes: 3, averages: null, early: { difficulty: 5, exam_level: 5, interest: 5 }, load: null },
    };
    expect(borrowsCourseNumbers(empty, earlyCourse)).toBe(true);
  });
  const own = part({ averages: null, load: null, early: { difficulty: 5, exam_level: 5, interest: 5 } });
  it("keeps borrowing the course's full numbers while the part's own are only early", () => {
    expect(borrowsCourseNumbers(own, courseSheet)).toBe(true);
  });
  it("does not borrow when the part has early numbers and the course has no full ones", () => {
    const earlyCourse: CourseSheet = {
      ...courseSheet,
      subject: { votes: 3, averages: null, early: { difficulty: 5, exam_level: 5, interest: 5 }, load: null },
    };
    expect(borrowsCourseNumbers(own, earlyCourse)).toBe(false);
    const none: CourseSheet = { ...courseSheet, subject: { votes: 0, averages: null, early: null, load: null } };
    expect(borrowsCourseNumbers(own, none)).toBe(false);
  });
  it("does not borrow when the course has nothing either", () => {
    const none: CourseSheet = { ...courseSheet, subject: { votes: 0, averages: null, early: null, load: null } };
    expect(borrowsCourseNumbers(empty, none)).toBe(false);
  });
});
