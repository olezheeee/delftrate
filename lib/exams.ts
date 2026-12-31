// The exam block of the calendar and the page it opens: the subjects examined in the exam week
// between quarter 2 and quarter 3, the hardest exam first. No React and no database here.
import { ACADEMIC_YEAR_2026, formatDay } from "./academic-year";
import type { CalendarCourse, CalendarTile } from "./calendar";
import { tidy, type SubjectAverages } from "./score";

// The quarter the exam week closes. Only this one has a block for now.
export const EXAM_QUARTER = 2;

// Courses that run into the exam quarter but have their only exam before it. Engineering Drawing is
// examined after quarter 1.
const EXAMINED_EARLIER: ReadonlySet<string> = new Set(["AE1111-II"]);

// The subjects that end in the exam quarter: a whole course by its last quarter, a course in parts by
// the parts in that quarter ("Calculus 1B", not "Calculus I"). Electives count too.
export function examTiles(courses: readonly CalendarCourse[]): CalendarTile[] {
  return courses.flatMap((course): CalendarTile[] => {
    if (EXAMINED_EARLIER.has(course.code)) return [];
    if (course.parts && course.parts.length > 1) {
      return course.parts.filter((part) => part.quarter === EXAM_QUARTER).map((part) => ({ course, part }));
    }
    return course.quarters.length > 0 && Math.max(...course.quarters) === EXAM_QUARTER ? [{ course, part: null }] : [];
  });
}

export function examsHref(programme: string, year: number, signedIn: boolean): string {
  const path = `/exams?${new URLSearchParams({ programme, year: String(year) })}`;
  return signedIn ? path : `/login?next=${encodeURIComponent(path)}`;
}

// "25–29 January 2027", from the academic calendar.
export function examWeek(): string {
  const { examStart, examEnd } = ACADEMIC_YEAR_2026.quarters.find((q) => q.quarter === EXAM_QUARTER)!;
  const [from, to] = [formatDay(examStart), formatDay(examEnd)];
  const sameMonth = from.split(" ")[1] === to.split(" ")[1];
  return `${sameMonth ? from.split(" ")[0] : `${from} `}–${sameMonth ? "" : " "}${to} ${examEnd.slice(0, 4)}`;
}

// How hard the exam is out of 10, as students rated it. `early`: from 3 or 4 votes. `whole`: a part
// without enough votes of its own that shows the number of its whole course.
export type ExamLevel = { value: number; early: boolean; whole: boolean };

type Shown = { averages: SubjectAverages | null; early: SubjectAverages | null };

// The same choice as the part's tile on the calendar (partNumbers): full beats early, own beats whole.
export function examLevel(course: Shown | null, part: Shown | null): ExamLevel | null {
  const pick = (from: Shown | null, key: "averages" | "early", whole: boolean): ExamLevel | null =>
    from?.[key] ? { value: from[key].exam_level, early: key === "early", whole } : null;
  if (!part) return pick(course, "averages", false) ?? pick(course, "early", false);
  return (
    pick(part, "averages", false) ??
    pick(course, "averages", true) ??
    pick(part, "early", false) ??
    pick(course, "early", true)
  );
}

export type ExamRow = {
  code: string;
  name: string;
  elective: boolean;
  level: ExamLevel | null;
  // The preparation page, or null while there is none.
  prepare: string | null;
};

// The hardest exam first; a subject without a number yet comes last. Ties by name.
export function rankExams(rows: readonly ExamRow[]): ExamRow[] {
  const value = (row: ExamRow) => (row.level ? tidy(row.level.value) : -1);
  return [...rows].sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}
