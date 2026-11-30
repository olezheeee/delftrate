// Turns a course's sheet into the sheet of one of its parts, for the part's own page. No database.
import type { CourseRanks } from "./course-insights";
import type { CoursePart } from "./course-parts";
import type { CourseSheet, SheetProfessor } from "./course-sheet";
import type { OwnRating } from "./rating";
import { combinedScore, defaultProfessor, verdict } from "./score";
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
    }));
  // The same choice as the course's: the best rated lecturer with enough votes, else the first.
  const best = defaultProfessor(
    professors.map((professor) => ({
      professor_id: professor.id,
      hidden: false,
      votes: professor.votes,
      enough_votes: professor.averages !== null,
      engagement: professor.averages?.engagement ?? null,
      understanding: professor.averages?.understanding ?? null,
      approachability: professor.averages?.approachability ?? null,
    })),
  );
  return {
    subject: { votes: part.votes, averages: part.averages, load: part.load },
    professors,
    startProfessorId: best?.professor_id ?? professors[0]?.id ?? null,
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
    // The best lecturer vote is for the whole course, so it stays on the page of every part that
    // lists that lecturer, and is dropped only where the lecturer does not teach the part.
    best: own.best !== null && ids.has(own.best) ? own.best : null,
  };
}

// Whether another part of the course lists a lecturer this part lists: their lecturer ratings are one,
// whichever part's page they are given on.
export function sharesLecturers(parts: readonly CoursePart[], part: CoursePart): boolean {
  const mine = new Set(part.lecturers.map((lecturer) => lecturer.id));
  return parts.some((other) => other.id !== part.id && other.lecturers.some((lecturer) => mine.has(lecturer.id)));
}

// Whether the part's calendar tile shows the whole course's numbers (partNumbers in
// lib/calendar.ts): the part has no load of its own yet and the course has one.
export function borrowsCourseNumbers(part: CoursePart, courseSheet: CourseSheet): boolean {
  return part.load === null && courseSheet.subject.load !== null;
}

// course_ranks() ranks whole courses only, so a part page has no ranks.
export const NO_PART_RANKS: CourseRanks = { available: false, score: {}, professor: {}, lighterLoad: null };
