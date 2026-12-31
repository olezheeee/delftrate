import { expect, it } from "vitest";
import type { CalendarCourse } from "./calendar";
import { examLevel, examTiles, examWeek, examsHref, rankExams, type ExamRow } from "./exams";

const course = (code: string, quarters: number[], more: Partial<CalendarCourse> = {}): CalendarCourse => ({
  code,
  name: code,
  programme: "AE",
  year: 1,
  quarters,
  ...more,
});

it("takes the courses that end in quarter 2, and of a course in parts only the parts of quarter 2", () => {
  const parts = [
    { name: "Calculus 1A", quarter: 1 },
    { name: "Calculus 1B", quarter: 2 },
  ];
  const tiles = examTiles([
    course("A", [1]),
    course("B", [2]),
    course("C", [1, 2]),
    course("D", [2, 3]),
    course("E", []),
    course("F", [1, 2], { parts }),
    course("G", [2], { elective: true }),
  ]);
  expect(tiles.map((tile) => tile.part?.name ?? tile.course.code)).toEqual(["B", "C", "Calculus 1B", "G"]);
});

it("leaves out a course that had its exam after quarter 1", () => {
  const parts = [
    { name: "Engineering drawing common conventions", quarter: 1 },
    { name: "Engineering drawing 3D", quarter: 2 },
  ];
  expect(examTiles([course("AE1111-II", [1, 2], { parts })])).toEqual([]);
});

it("names the exam week of the academic calendar", () => {
  expect(examWeek()).toBe("25–29 January 2027");
});

it("leads to the page, through the login page when signed out", () => {
  expect(examsHref("AE", 1, true)).toBe("/exams?programme=AE&year=1");
  expect(examsHref("AE", 1, false)).toBe("/login?next=%2Fexams%3Fprogramme%3DAE%26year%3D1");
});

const averages = (exam_level: number) => ({ difficulty: 1, exam_level, interest: 1 });
const none = { averages: null, early: null };

it("prefers a part's own final number, then the course's, then early ones", () => {
  const full = (n: number) => ({ averages: averages(n), early: null });
  const early = (n: number) => ({ averages: null, early: averages(n) });
  expect(examLevel(full(7), null)).toEqual({ value: 7, early: false, whole: false });
  expect(examLevel(full(7), full(5))).toEqual({ value: 5, early: false, whole: false });
  expect(examLevel(full(7), early(5))).toEqual({ value: 7, early: false, whole: true });
  expect(examLevel(early(6), early(5))).toEqual({ value: 5, early: true, whole: false });
  expect(examLevel(early(6), none)).toEqual({ value: 6, early: true, whole: true });
  expect(examLevel(none, none)).toBeNull();
  expect(examLevel(null, null)).toBeNull();
});

it("ranks the hardest exam first and what has no number last", () => {
  const row = (name: string, value: number | null): ExamRow => ({
    code: name,
    name,
    elective: false,
    level: value === null ? null : { value, early: false, whole: false },
    prepare: null,
  });
  const ranked = rankExams([row("b", null), row("c", 4), row("a", 4), row("d", 8.1), row("e", 0)]);
  expect(ranked.map((r) => r.name)).toEqual(["d", "a", "c", "e", "b"]);
});
