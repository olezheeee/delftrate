// The rules of a rating that do not need a database: checking what the browser sends,
// turning database errors into sentences, and deciding who may rate.
import {
  finishedFrom,
  formatDay,
  partFinishedFrom,
  partRateableReason,
  rateableReason,
  studentCohort,
} from "./academic-year";
import { programmeName } from "./auth/programmes";
import { PROFESSOR_CRITERIA, SUBJECT_CRITERIA } from "./course-sheet";
import { partKey } from "./rating-choice";

export type SubjectKey = (typeof SUBJECT_CRITERIA)[number]["key"];
export type ProfessorKey = (typeof PROFESSOR_CRITERIA)[number]["key"];

export type SubjectValues = Record<SubjectKey, number>;
export type LecturerValues = Record<ProfessorKey, number>;
export type LecturerRating = { professorId: string; values: LecturerValues };
export type PartRating = { partId: string; values: SubjectValues };
// What the dialog sends: the course, the three subject values (or, for a course with parts, the values of
// each rated part and no subject), and the chosen lecturers in the course's order.
export type RatingInput = {
  courseId: string;
  subject: SubjectValues | null;
  parts: PartRating[];
  lecturers: LecturerRating[];
  // The lecturer the student chose as the best on a course taught in parallel; null on any other course.
  bestProfessorId: string | null;
};

// More lecturers than this on one course is not real; it keeps a forged request from making many database calls.
export const MAX_LECTURERS = 20;
// The same for parts.
export const MAX_PARTS = 10;

// The signed-in user's own saved rating of one course.
export type OwnRating = {
  subject: Record<SubjectKey, number> | null;
  // Keyed by part id; only parts this user has rated.
  parts: Record<string, Record<SubjectKey, number>>;
  // Keyed by professor id; only professors this user has rated.
  professors: Record<string, Record<ProfessorKey, number>>;
  // The professor id this user chose as the best lecturer; null when none was chosen.
  best: string | null;
};

const MISSING = "Rate every slider before posting.";
export const NO_LECTURER = "Choose at least one lecturer who taught you.";
const OUT_OF_RANGE = "Every value must be between 0 and 10, in half-point steps.";
const NOT_FINISHED = "You can rate this course once it has finished.";
const BROKEN = "This rating could not be saved. Reload the page and try again.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Same rule as private.is_rating_value in the database.
export function isRatingValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10 && Number.isInteger(value * 2);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SUBJECT_KEYS: readonly SubjectKey[] = SUBJECT_CRITERIA.map((criterion) => criterion.key);
const LECTURER_KEYS: readonly ProfessorKey[] = PROFESSOR_CRITERIA.map((criterion) => criterion.key);

const hasValue = (value: unknown) => value !== undefined && value !== null;

// The input comes from the browser, so nothing in it is trusted.
export function parseRating(input: unknown): { ok: true; data: RatingInput } | { ok: false; error: string } {
  const broken = { ok: false, error: BROKEN } as const;
  if (!isObject(input)) return broken;
  const { courseId, subject, lecturers, bestProfessorId } = input;
  const parts = input.parts ?? [];
  if (typeof courseId !== "string" || !UUID.test(courseId)) return broken;
  if (!Array.isArray(parts) || parts.length > MAX_PARTS) return broken;
  // A course with parts is rated per part and has no subject of its own.
  if (parts.length > 0 ? hasValue(subject) : !isObject(subject)) return broken;
  if (!Array.isArray(lecturers) || lecturers.length > MAX_LECTURERS) return broken;

  // Shape checks first, so a malformed entry is never mistaken for a missing value.
  const seenParts = new Set<string>();
  for (const entry of parts) {
    if (!isObject(entry)) return broken;
    if (typeof entry.partId !== "string" || !UUID.test(entry.partId)) return broken;
    if (!isObject(entry.values)) return broken;
    const id = entry.partId.toLowerCase();
    if (seenParts.has(id)) return broken;
    seenParts.add(id);
  }
  const seen = new Set<string>();
  for (const entry of lecturers) {
    if (!isObject(entry)) return broken;
    if (typeof entry.professorId !== "string" || !UUID.test(entry.professorId)) return broken;
    if (!isObject(entry.values)) return broken;
    // Uuids are the same whatever their letter case.
    const id = entry.professorId.toLowerCase();
    if (seen.has(id)) return broken;
    seen.add(id);
  }

  // An older client does not send the field, so a missing best lecturer is simply none.
  let best: string | null = null;
  if (hasValue(bestProfessorId)) {
    if (typeof bestProfessorId !== "string" || !UUID.test(bestProfessorId)) return broken;
    const wanted = bestProfessorId.toLowerCase();
    const match = (lecturers as { professorId: string }[]).find((entry) => entry.professorId.toLowerCase() === wanted);
    // The best lecturer is rated as well, so it must be one of the lecturers sent.
    if (!match) return broken;
    best = match.professorId;
  }

  if (lecturers.length === 0) return { ok: false, error: NO_LECTURER };

  const entries = lecturers as { professorId: string; values: Record<string, unknown> }[];
  const partEntries = parts as { partId: string; values: Record<string, unknown> }[];
  // The subject values to check: the course's own, or those of each part.
  const subjectSets: Record<string, unknown>[] =
    partEntries.length > 0 ? partEntries.map((entry) => entry.values) : [subject as Record<string, unknown>];
  if (
    subjectSets.some((set) => SUBJECT_KEYS.some((key) => !hasValue(set[key]))) ||
    entries.some((entry) => LECTURER_KEYS.some((key) => !hasValue(entry.values[key])))
  ) {
    return { ok: false, error: MISSING };
  }
  if (
    !subjectSets.every((set) => SUBJECT_KEYS.every((key) => isRatingValue(set[key]))) ||
    !entries.every((entry) => LECTURER_KEYS.every((key) => isRatingValue(entry.values[key])))
  ) {
    return { ok: false, error: OUT_OF_RANGE };
  }

  const pickSubject = (set: Record<string, unknown>) => {
    const values = {} as SubjectValues;
    for (const key of SUBJECT_KEYS) values[key] = set[key] as number;
    return values;
  };
  const cleanSubject = partEntries.length > 0 ? null : pickSubject(subject as Record<string, unknown>);
  const cleanParts = partEntries.map((entry) => ({ partId: entry.partId, values: pickSubject(entry.values) }));
  // The best lecturer goes first; the others keep the order they were sent in.
  const ordered =
    best === null
      ? entries
      : [...entries.filter((entry) => entry.professorId === best), ...entries.filter((entry) => entry.professorId !== best)];
  const clean = ordered.map((entry) => {
    const values = {} as LecturerValues;
    for (const key of LECTURER_KEYS) values[key] = entry.values[key] as number;
    return { professorId: entry.professorId, values };
  });
  return { ok: true, data: { courseId, subject: cleanSubject, parts: cleanParts, lecturers: clean, bestProfessorId: best } };
}

// What the server action answers. `saved` and `notSaved` are professor ids, in the order they were sent.
export type PostResult =
  | { ok: true; saved: string[] }
  // `bestNotSaved`: the ratings were saved but the choice of best lecturer was not.
  | { ok: false; saved: string[]; notSaved: string[]; error: string; bestNotSaved?: true };

// "A", "A and B", "A, B and C".
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The sentence for a post. The action stops at the first lecturer that fails, so `notSaved`
// starts with that lecturer and the rest were never sent: the sentence says which is which.
export function postResultMessage(result: PostResult, nameOf: (professorId: string) => string | undefined): string {
  if (result.ok) return "Your rating is saved.";
  const name = (id: string) => nameOf(id) ?? "a lecturer no longer listed";
  const names = (ids: string[]) => joinNames(ids.map(name));
  const [failed, ...untried] = result.notSaved;
  const notSent = (ids: string[]) =>
    ids.length === 1
      ? `${names(ids)} was not sent yet, so post again to save that rating.`
      : `${names(ids)} were not sent yet, so post again to save those ratings.`;
  if (result.bestNotSaved) {
    const text = `Your rating of ${names(result.saved)} is saved, but your choice of best lecturer is not. ${result.error}`;
    return result.notSaved.length > 0 ? `${text} ${notSent(result.notSaved)}` : text;
  }
  // Nothing saved and nothing else waiting: the error alone says it all.
  if (result.saved.length === 0 && untried.length === 0) return result.error;
  const parts: string[] = [];
  if (result.saved.length > 0) parts.push(`Your rating of ${names(result.saved)} is saved.`);
  if (failed !== undefined) parts.push(`Not saved for ${name(failed)}.`);
  parts.push(result.error);
  if (untried.length > 0) parts.push(notSent(untried));
  return parts.join(" ");
}

// Turns an error of submit_rating into a sentence for the student.
export function ratingErrorMessage(error: { code?: string; message?: string }): string {
  const message = error.message ?? "";
  switch (error.code) {
    case "42501":
      if (/own programme/i.test(message)) return "You can rate only courses of your own programme.";
      if (/own curriculum/i.test(message)) return "You can rate only courses of your own curriculum.";
      // The two part messages first: a part or lecturer refused while the course is partly open.
      if (/this part once it has finished/i.test(message)) {
        return "This part has not finished yet. Reload the page to see the parts you can rate.";
      }
      if (/part they teach/i.test(message)) {
        return "This lecturer can be rated once a part they teach has finished. Reload the page.";
      }
      if (/once it has finished/i.test(message)) return NOT_FINISHED;
      if (/sign in/i.test(message)) return "Sign in to rate a course.";
      break;
    case "23502":
      if (/best lecturer/.test(message)) return BROKEN;
      return MISSING;
    case "22023":
      if (/per part/i.test(message)) return "This course is now rated per part. Reload the page to rate its parts.";
      if (/best lecturer vote/.test(message)) return "This course no longer asks for a best lecturer. Reload the page.";
      if (/Rate this lecturer/.test(message)) return "Rate this lecturer before choosing them as the best.";
      break;
    case "23514":
      return OUT_OF_RANGE;
    case "23503":
      if (/part/i.test(message)) return "This part is no longer listed for this course, so that rating was not saved.";
      return "This lecturer is no longer listed for this course, so that rating was not saved.";
  }
  return "Your rating could not be saved. Please try again in a moment.";
}

// Turns an error of set_best_professor into a sentence. It is shown after "Your rating of X is saved, but
// your choice of best lecturer is not.", so a lecturer no longer listed must not say that the rating was
// not saved; every other error reads as for a rating.
export function bestVoteErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "23503") return "This lecturer is no longer listed for this course.";
  return ratingErrorMessage(error);
}

// The course card's slider state: a subject value under its key, a professor value
// under "<professor id>:<key>".
export function startingValues(own: OwnRating): Record<string, number> {
  const values: Record<string, number> = {};
  if (own.subject) {
    for (const { key } of SUBJECT_CRITERIA) values[key] = own.subject[key];
  }
  for (const [partId, rated] of Object.entries(own.parts)) {
    for (const { key } of SUBJECT_CRITERIA) values[partKey(partId, key)] = rated[key];
  }
  for (const [professorId, rated] of Object.entries(own.professors)) {
    for (const { key } of PROFESSOR_CRITERIA) values[`${professorId}:${key}`] = rated[key];
  }
  return values;
}

// Why the sliders are locked. An account without a profile never gets here: the course
// page sends it to the account page first. The lock carries what its sentence needs, so the
// card can show it with the programme alone.
export type RatingLock =
  | { kind: "other-programme" }
  // The course belongs to a newer curriculum than the student followed; `cohort` is its first cohort.
  | { kind: "other-curriculum"; cohort: number }
  // `from` is the day the course becomes rateable, when that day is still ahead. `part` is set for a course
  // rated per part: the part that opens first.
  | { kind: "not-finished"; from: string | null; part?: string }
  | { kind: "later-year"; year: number }
  // `partly`: the course is open only part by part, so only a lecturer of a finished part can be rated.
  | { kind: "no-professor"; partly?: true };

// What decides when a student may rate a course or one of its parts.
export type RuleArgs = {
  courseYear: number;
  courseQuarters: readonly number[];
  studentYear: number;
  courseFirstCohort?: number | null;
  coursePrevious?: { year: number; quarters: readonly number[] } | null;
  today: string;
};

// `from` is the day the part opens, only when that day is still ahead.
export type PartOpening = { open: boolean; from: string | null };

// For each part, whether the student may rate it today and, if not, the day it opens.
export function partOpenings(
  args: RuleArgs & { parts: readonly { id: string; quarter: number }[] },
): Record<string, PartOpening> {
  const year = {
    courseYear: args.courseYear,
    quarters: args.courseQuarters,
    studentYear: args.studentYear,
    firstCohort: args.courseFirstCohort ?? null,
    previously: args.coursePrevious ?? null,
  };
  const result: Record<string, PartOpening> = {};
  for (const part of args.parts) {
    const open = partRateableReason({ ...year, partQuarter: part.quarter, today: args.today }) === null;
    const day = open ? null : partFinishedFrom({ ...year, partQuarter: part.quarter });
    result[part.id] = { open, from: day !== null && day > args.today ? day : null };
  }
  return result;
}

export function ratingLock(args: {
  userProgramme: string;
  courseProgramme: string;
  courseYear: number;
  courseQuarters: readonly number[];
  studentYear: number;
  // First cohort that takes the course; null or absent when every cohort does.
  courseFirstCohort?: number | null;
  // The old course this one replaced; an older cohort is judged by its year and quarters.
  coursePrevious?: { year: number; quarters: readonly number[] } | null;
  // Today's calendar day in Europe/Amsterdam, "YYYY-MM-DD".
  today: string;
  // The parts of a course rated per part. Absent or empty: the whole course decides. Present: the course
  // counts as open as soon as any of its parts is, each judged by its own quarter.
  parts?: readonly { name: string; quarter: number }[];
  // The number of lecturers the dialog will offer.
  professorCount: number;
}): RatingLock | null {
  if (args.userProgramme !== args.courseProgramme) return { kind: "other-programme" };
  const firstCohort = args.courseFirstCohort ?? null;
  const year = {
    courseYear: args.courseYear,
    quarters: args.courseQuarters,
    studentYear: args.studentYear,
    firstCohort,
    previously: args.coursePrevious ?? null,
  };
  const reason = rateableReason({ ...year, today: args.today });
  if (reason === "curriculum") return { kind: "other-curriculum", cohort: firstCohort ?? 0 };
  if (reason === "finished") {
    // A student of an older cohort is judged by the year of the old course.
    const older = firstCohort !== null && studentCohort(args.studentYear) < firstCohort;
    const judgedYear = older && args.coursePrevious ? args.coursePrevious.year : args.courseYear;
    if (judgedYear > args.studentYear) return { kind: "later-year", year: judgedYear };
    const parts = args.parts ?? [];
    const anyOpen = parts.some(
      (part) => partRateableReason({ ...year, partQuarter: part.quarter, today: args.today }) === null,
    );
    if (!anyOpen) {
      // Name the part that opens first, so the message says when the student can start. Not for a student
      // judged by the old course: every part opens with it, so the course message below is the right one.
      let first: { name: string; day: string } | null = null;
      for (const part of older ? [] : parts) {
        const day = partFinishedFrom({ ...year, partQuarter: part.quarter });
        if (day !== null && (first === null || day < first.day)) first = { name: part.name, day };
      }
      if (first !== null) {
        return { kind: "not-finished", part: first.name, from: first.day > args.today ? first.day : null };
      }
      const from = finishedFrom(year);
      return { kind: "not-finished", from: from !== null && from > args.today ? from : null };
    }
  }
  if (args.professorCount === 0) {
    // Here a "finished" reason means that some part is open but not the whole course: the course may list
    // lecturers, yet none of them teaches a finished part.
    return reason === "finished" ? { kind: "no-professor", partly: true } : { kind: "no-professor" };
  }
  return null;
}

// `noun` is what the page shows: "part" on the page of a part that is a subject of its own (AE1110-I).
// The programme and curriculum belong to the whole course, so those two sentences keep "course".
export function ratingLockMessage(lock: RatingLock, courseProgramme: string, noun: "course" | "part" = "course"): string {
  switch (lock.kind) {
    case "other-programme":
      return `You can rate only courses of your own programme. This one is part of ${programmeName(courseProgramme)}.`;
    case "other-curriculum":
      return `You can rate only courses of your own curriculum. Students who started before ${lock.cohort} did not take this course.`;
    case "later-year":
      return `You can rate this ${noun} once you have taken it. It is a year-${lock.year} course.`;
    case "not-finished":
      if (lock.part !== undefined) {
        return lock.from === null
          ? `You can rate ${lock.part} once it has finished.`
          : `You can rate ${lock.part} from ${formatDay(lock.from)}, after its exam week.`;
      }
      return lock.from === null
        ? `You can rate this ${noun} once it has finished.`
        : `You can rate this ${noun} from ${formatDay(lock.from)}, after its exam week.`;
    case "no-professor":
      // On a part page the lecturers counted are the part's own, so the plain sentence is right there.
      if (lock.partly && noun === "course") return "You can rate this course once a lecturer of a finished part is listed.";
      return `This ${noun} can be rated once a professor is listed for it.`;
  }
}
