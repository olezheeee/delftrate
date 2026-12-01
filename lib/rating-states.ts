// Which tiles of the calendar a student may rate now, and which they have rated. Pure: the
// rows come from lib/rating-states-data.ts.
import { courseFinished, partRateableReason } from "./academic-year";
import { partScoreKey } from "./calendar";
import { partsHaveOwnPages } from "./part-pages";
import { ratingLock } from "./rating";

export type RateState = "open" | "done";
// By course code, or by partScoreKey(code, part name) for the tile of a part.
export type RateStates = Record<string, RateState>;

export type RateStateCourse = {
  id: string;
  code: string;
  programme: string;
  year: number;
  quarters: number[];
  firstCohort: number | null;
  previous: { year: number; quarters: number[] } | null;
  elective: boolean;
  // Visible professors of the course.
  professorCount: number;
  // In position order. `lecturerIds`: the visible professors of the course linked to the part.
  parts: { id: string; name: string; quarter: number; lecturerIds: string[] }[];
};

export function rateStates(input: {
  courses: readonly RateStateCourse[];
  // Courses with a subject rating of this student.
  ratedCourseIds: ReadonlySet<string>;
  // Parts with a part rating of this student.
  ratedPartIds: ReadonlySet<string>;
  student: { programme: string; year: number };
  // Today in Europe/Amsterdam, "YYYY-MM-DD".
  today: string;
}): RateStates {
  const states: RateStates = {};
  for (const course of input.courses) {
    // Only the student's own programme glows. Electives get a state too: the old calendar
    // draws some of them as normal tiles (Computer Graphics, Big Data Processing).
    if (course.programme !== input.student.programme) continue;
    const lockArgs = {
      userProgramme: input.student.programme,
      courseProgramme: course.programme,
      courseYear: course.year,
      courseQuarters: course.quarters,
      courseFirstCohort: course.firstCohort,
      coursePrevious: course.previous,
      studentYear: input.student.year,
      today: input.today,
    };
    const open = (professorCount: number, part?: { name: string; quarter: number }) =>
      ratingLock({ ...lockArgs, parts: part ? [part] : undefined, professorCount }) === null;

    if (course.parts.length === 0) {
      if (input.ratedCourseIds.has(course.id)) states[course.code] = "done";
      else if (open(course.professorCount)) states[course.code] = "open";
      continue;
    }
    const year = {
      courseYear: course.year,
      quarters: course.quarters,
      studentYear: input.student.year,
      firstCohort: course.firstCohort,
      previously: course.previous,
      today: input.today,
    };
    // When the whole course is open every lecturer of the course can be rated. Before that the dialog and the
    // database take a lecturer of any open part (dialogLecturers in lib/course-parts.ts), so those are counted.
    const wholeOpen = courseFinished(year);
    const openLecturers = new Set(
      course.parts
        .filter((part) => partRateableReason({ ...year, partQuarter: part.quarter }) === null)
        .flatMap((part) => part.lecturerIds),
    );
    const courseCount = wholeOpen ? course.professorCount : openLecturers.size;
    if (course.parts.length === 1) {
      // One part has no tile of its own, but it opens by its own quarter, as on the course page and in the database.
      const [only] = course.parts;
      if (input.ratedCourseIds.has(course.id)) states[course.code] = "done";
      else if (open(courseCount, only)) states[course.code] = "open";
      continue;
    }
    const own = partsHaveOwnPages(course.code, course.parts);
    for (const part of course.parts) {
      const key = partScoreKey(course.code, part.name);
      // A rating of the whole course does not count for a part.
      if (input.ratedPartIds.has(part.id)) states[key] = "done";
      // A part with a page of its own is rated there, with its own lecturers only.
      else if (open(own ? part.lecturerIds.length : courseCount, part)) states[key] = "open";
    }
  }
  return states;
}
