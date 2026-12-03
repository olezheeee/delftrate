import { describe, expect, it } from "vitest";
import { buildCourseParts, dialogLecturers, isMissingTable, type PartRow, type PartStatsRow } from "./course-parts";

const profs = [
  { id: "a", name: "Anna" },
  { id: "b", name: "Ben" },
];
const row = (id: string, position: number, links: string[] = []): PartRow => ({
  id,
  name: `Part ${id}`,
  position,
  quarter: 1,
  course_part_professors: links.map((professor_id) => ({ professor_id })),
});
const stat = (part_id: string, over: Partial<PartStatsRow> = {}): PartStatsRow => ({
  part_id,
  difficulty: 6,
  exam_level: 8,
  interest: 5,
  votes: 12,
  enough_votes: true,
  averages_shown: true,
  ...over,
});

describe("buildCourseParts", () => {
  it("sorts by position", () => {
    expect(buildCourseParts([row("x", 2), row("y", 1)], [], profs).map((p) => p.id)).toEqual(["y", "x"]);
  });
  it("keeps the course's lecturers in the course's order and drops unknown links", () => {
    const [part] = buildCourseParts([row("x", 1, ["b", "ghost", "a"])], [], profs);
    expect(part.lecturers).toEqual(profs);
  });
  it("flags a part that lists every lecturer of a course with at least 2", () => {
    expect(buildCourseParts([row("x", 1, ["a"])], [], profs)[0].everyLecturer).toBe(false);
    expect(buildCourseParts([row("x", 1, ["a", "b"])], [], profs)[0].everyLecturer).toBe(true);
  });
  it("never flags a course with one lecturer", () => {
    expect(buildCourseParts([row("x", 1, ["a"])], [], [profs[0]])[0].everyLecturer).toBe(false);
  });
  it("still flags it when a link to an unknown lecturer is dropped", () => {
    expect(buildCourseParts([row("x", 1, ["a", "ghost", "b"])], [], profs)[0].everyLecturer).toBe(true);
  });
  it("gives averages and load with enough votes", () => {
    const [part] = buildCourseParts([row("x", 1)], [stat("x")], profs);
    expect(part).toMatchObject({ votes: 12, averages: { difficulty: 6, exam_level: 8, interest: 5 }, load: 7 });
  });
  it("converts strings to numbers", () => {
    const strings = stat("x", { difficulty: "6.5" as unknown as number, votes: "3" as unknown as number });
    const [part] = buildCourseParts([row("x", 1)], [strings], profs);
    expect(part.averages?.difficulty).toBe(6.5);
    expect(part.votes).toBe(3);
  });
  it("has no averages without enough votes or with a null value", () => {
    for (const over of [{ enough_votes: false }, { interest: null }, { difficulty: null }, { exam_level: null }]) {
      expect(buildCourseParts([row("x", 1)], [stat("x", over)], profs)[0]).toMatchObject({ averages: null, load: null });
    }
  });
  it("counts no votes without a stats row", () => {
    expect(buildCourseParts([row("x", 1)], [], profs)[0]).toMatchObject({ votes: 0, averages: null, load: null });
  });
});

describe("isMissingTable", () => {
  it("is true only for a table that does not exist", () => {
    expect(isMissingTable({ code: "PGRST205" })).toBe(true);
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    // A refused read, a timeout or a missing function is a real failure.
    expect(isMissingTable({ code: "42501" })).toBe(false);
    expect(isMissingTable({ code: "PGRST202" })).toBe(false);
    expect(isMissingTable({ code: "57014" })).toBe(false);
    expect(isMissingTable({ code: "" })).toBe(false);
    expect(isMissingTable({})).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});

describe("dialogLecturers", () => {
  const parts = [
    { id: "q1", lecturers: [{ id: "a" }] },
    { id: "q2", lecturers: [{ id: "b" }] },
  ];
  it("offers every lecturer when the whole course is open, also for a course without parts", () => {
    expect(dialogLecturers(profs, parts, {}, true)).toBe(profs);
    expect(dialogLecturers(profs, [], {}, true)).toBe(profs);
    expect(dialogLecturers(profs, [], {}, false)).toBe(profs);
  });
  it("offers only the lecturers of open parts while a part is closed", () => {
    expect(dialogLecturers(profs, parts, { q2: "2027-01-30" }, false).map((p) => p.id)).toEqual(["a"]);
    expect(dialogLecturers(profs, parts, { q2: null }, false)).toEqual([profs[0]]);
  });
  it("offers nobody when every part is closed", () => {
    expect(dialogLecturers(profs, parts, { q1: null, q2: null }, false)).toEqual([]);
  });
  it("leaves out a lecturer without a part while every part is open but the course is not yet", () => {
    // A course over Q1 to Q3 with parts in Q1 and Q2, after Q2: the database still wants a lecturer of an open part.
    const withC = [...profs, { id: "c", name: "Cleo" }];
    expect(dialogLecturers(withC, parts, {}, false).map((p) => p.id)).toEqual(["a", "b"]);
    expect(dialogLecturers(withC, parts, {}, true)).toBe(withC);
  });
});

describe("early part averages", () => {
  it("rounds early averages to 0.5 and leaves averages and load empty", () => {
    const [part] = buildCourseParts(
      [row("x", 1)],
      [stat("x", { enough_votes: false, votes: 3, difficulty: 6.3, exam_level: 7.8, interest: 5.2 })],
      profs,
    );
    expect(part.averages).toBeNull();
    expect(part.load).toBeNull();
    expect(part.early).toEqual({ difficulty: 6.5, exam_level: 8, interest: 5 });
  });
  it("has no early averages at 2 votes or with enough votes", () => {
    const two = buildCourseParts([row("x", 1)], [stat("x", { enough_votes: false, averages_shown: false, votes: 2, difficulty: null, exam_level: null, interest: null })], profs)[0];
    expect(two.early).toBeNull();
    expect(buildCourseParts([row("x", 1)], [stat("x")], profs)[0].early).toBeNull();
  });
});
