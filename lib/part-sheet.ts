// Turns a course's sheet into the sheet of one of its parts, for the part's own page. No database.
import type { CourseRanks } from "./course-insights";
import type { CoursePart } from "./course-parts";
import { earlyScoreOf, startProfessor, type CourseSheet, type SheetProfessor } from "./course-sheet";
import type { OwnRating } from "./rating";
import { combinedScore, verdict } from "./score";
import { SUBJECT_BLOCK, type CourseVoteDetails } from "./vote-details";

// The course sheet as one part's page shows it: the part's own votes, averages and load, and only
// the part's lecturers (in the sheet's order). Each lecturer's combined score is the one of the
// part and that lecturer, worked out as the calendar does, and is null unless both have averages.
export function partSheet(sheet: CourseSheet, part: CoursePart): CourseSheet {
  const ids = new Set(part.lecturers.map((lecturer) => lecturer.id));
  const professors = sheet.professors
    .filter((professor) => ids.has(professor.id))
    .map((professor): SheetProfessor => ({
      ...professor,
      combined:
        part.averages && professor.averages
          ? {
              score: combinedScore(part.averages, professor.averages),
              verdict: verdict(part.averages, professor.averages),
            }
          : null,
      earlyScore: earlyScoreOf(part, professor),
    }));
  // The same choice as the course's: the best rated lecturer with enough votes, else the best early
  // one, else the first.
  return {
    subject: { votes: part.votes, averages: part.averages, early: part.early, load: part.load },
    professors,
    startProfessorId: startProfessor(professors) ?? professors[0]?.id ?? null,
  };
}

// The vote charts of a part's page: the charts of the part's own lecturers stay, because their
// ratings are per course; the subject's go, because they count the whole course and not the part,
// and so do the other lecturers', which the page does not show.
export function partDetails(details: CourseVoteDetails, part: CoursePart): CourseVoteDetails {
  const ids = new Set(part.lecturers.map((lecturer) => lecturer.id));
  return Object.fromEntries(Object.entries(details).filter(([block]) => block !== SUBJECT_BLOCK && ids.has(block)));
}

// The student's own rating as a part's page starts from: the course-level subject is the mean of
// all their parts, so it is left out; only this part's saved values and this part's lecturers stay.
export function ownRatingForPart(own: OwnRating, part: CoursePart): OwnRating {
  const ids = new Set(part.lecturers.map((lecturer) => lecturer.id));
  return {
    subject: null,
    parts: part.id in own.parts ? { [part.id]: own.parts[part.id] } : {},
    professors: Object.fromEntries(Object.entries(own.professors).filter(([id]) => ids.has(id))),
    // The best lecturer vote is for the whole course, so it stays even when this part does not list
    // that lecturer: the chart still marks it and the dialog still says when posting moves it. The
    // dialog offers only the part's lecturers (initialBest and currentBest in lib/rating-choice.ts).
    best: own.best,
  };
}

// Whether another part of the course lists a lecturer this part lists: their lecturer ratings are one,
// whichever part's page they are given on.
export function sharesLecturers(parts: readonly CoursePart[], part: CoursePart): boolean {
  const mine = new Set(part.lecturers.map((lecturer) => lecturer.id));
  return parts.some((other) => other.id !== part.id && other.lecturers.some((lecturer) => mine.has(lecturer.id)));
}

// Whether every part lists the same lecturers (at least one, and at least 2 parts), as Calculus I does: the
// course's index then says the lecturers are rated once, from any part's page. Not for parts that only share
// some lecturers, where that sentence would be wrong for the others.
export function sameLecturers(parts: readonly CoursePart[]): boolean {
  if (parts.length < 2 || parts[0].lecturers.length === 0) return false;
  const first = new Set(parts[0].lecturers.map((lecturer) => lecturer.id));
  return parts.every(
    (part) => part.lecturers.length === first.size && part.lecturers.every((lecturer) => first.has(lecturer.id)),
  );
}

// Whether the part's calendar tile shows the whole course's numbers (partNumbers in
// lib/calendar.ts). Full beats early: the part keeps its own numbers once it has a full load, and
// with only early averages of its own, only while the course has no full load to borrow. A part
// with nothing of its own borrows the course's full or early numbers.
export function borrowsCourseNumbers(part: CoursePart, courseSheet: CourseSheet): boolean {
  if (part.load !== null) return false;
  if (part.early !== null) return courseSheet.subject.load !== null;
  return courseSheet.subject.load !== null || courseSheet.subject.early !== null;
}

// course_ranks() ranks whole courses only, so a part page has no ranks.
export const NO_PART_RANKS: CourseRanks = { available: false, score: {}, professor: {}, lighterLoad: null };
