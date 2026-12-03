import { cacheLife, cacheTag } from "next/cache";
import { partScoreKey, type CourseNumbers } from "./calendar";
import { COURSES_TAG } from "./courses";
import { createPublicClient } from "./supabase/public";

// Whatever changes a rating (a posted rating, manual votes in the admin panel) calls
// revalidateTag with this, so the calendar shows the change at once. Without it the
// numbers are at most five minutes old.
export const SCORES_TAG = "scores";

// How long the home page waits for the ratings before it shows the calendar without them.
// Reading them takes a fraction of a second; this is for a database that is slow or does
// not answer, which must not keep the course list from the visitor.
export const RATINGS_WAIT_MS = 2000;

/** The result of `work`, or an error when it takes longer than `ms` milliseconds. */
export function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms.`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * By course code. A course without any number yet is left out, unless it has no visible
 * professor (noProfessor). The numbers of a part of a course (a separate exam) sit under
 * partScoreKey(code, part), next to the course codes.
 */
export type CalendarScores = Record<string, CourseNumbers>;

// The three numbers the calendar shows next to each course, and next to each part of a
// course, and which of them have no professor to wait for. They are public and the same for
// everyone (the database functions calendar_scores(), calendar_part_scores() and
// calendar_without_professor() decide what is handed out), so the reads are cached and
// shared between visitors, like the course list. They are cached apart, and this function
// is not cached itself: a failed read of the parts must not be stored with the course
// numbers. A read that fails throws, so nothing of it is cached. All run at once, as the
// home page waits for them only RATINGS_WAIT_MS.
export async function getCalendarScores(): Promise<CalendarScores> {
  const [courses, parts, unstaffed] = await Promise.all([
    readCourseScores(),
    // If the parts cannot be read (the migration is not applied yet, say), the courses keep
    // their numbers and the parts are shown with those of their course, for this visit only.
    readPartScores().catch((error: unknown) => {
      console.error("The ratings of the course parts could not be read.", error);
      return [];
    }),
    // Without this list every missing number is shown as waiting for votes, for this visit
    // only: a "?" where a dash belongs, but every number that is there is still shown.
    readWithoutProfessor().catch((error: unknown) => {
      console.error("The courses without a professor could not be read.", error);
      return [];
    }),
  ]);
  return withoutProfessor(withPartScores(courses, parts), unstaffed);
}

type PartScoreRow = { code: string; part: string } & CourseNumbers;

type EarlyRow = {
  score: number | null;
  load: number | null;
  teach: number | null;
  score_early: boolean;
  load_early: boolean;
  teach_early: boolean;
};

// The numbers of a calendar_scores() or calendar_part_scores() row, with their early flags.
// The flags are only set when true, so a tile without early numbers is the same as before.
export function rowNumbers(row: EarlyRow): CourseNumbers {
  return {
    score: row.score,
    load: row.load,
    teach: row.teach,
    ...(row.score_early ? { scoreEarly: true } : {}),
    ...(row.load_early ? { loadEarly: true } : {}),
    ...(row.teach_early ? { teachEarly: true } : {}),
  };
}
// Adds the numbers of each part under partScoreKey(code, part), next to the course codes.
export function withPartScores(courses: CalendarScores, parts: readonly PartScoreRow[]): CalendarScores {
  const scores: CalendarScores = { ...courses };
  for (const row of parts) {
    const { code, part, ...numbers } = row;
    scores[partScoreKey(code, part)] = numbers;
  }
  return scores;
}

type WithoutProfessorRow = { code: string; part: string | null };

// Marks each course, and each part, that has no visible professor. One that has no numbers
// yet gets an entry of its own, so the calendar can tell it apart from one waiting for votes.
export function withoutProfessor(scores: CalendarScores, rows: readonly WithoutProfessorRow[]): CalendarScores {
  const marked: CalendarScores = { ...scores };
  for (const row of rows) {
    const key = row.part === null ? row.code : partScoreKey(row.code, row.part);
    marked[key] = { ...(marked[key] ?? { score: null, load: null, teach: null }), noProfessor: true };
  }
  return marked;
}

// Read again once a minute old; a browser never shows a copy older than five minutes.
const SCORES_LIFE = { stale: 300, revalidate: 60, expire: 300 };

async function readCourseScores(): Promise<CalendarScores> {
  "use cache";
  cacheLife(SCORES_LIFE);
  cacheTag(SCORES_TAG);

  const { data, error, count } = await createPublicClient().rpc("calendar_scores", undefined, { count: "exact" });
  if (error) throw new Error(`The ratings could not be read: ${error.message}`);
  // The API hands out a limited number of rows per request (1000 unless changed). A list
  // that was cut off would quietly show courses as not rated, so that is an error instead.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} rated courses were read: the API row limit was reached.`);
  }
  return Object.fromEntries(
    data.map((row) => [row.code, rowNumbers(row)]),
  );
}

// The same life and tag as the courses' numbers: a posted rating changes both.
async function readPartScores(): Promise<PartScoreRow[]> {
  "use cache";
  cacheLife(SCORES_LIFE);
  cacheTag(SCORES_TAG);

  const { data, error, count } = await createPublicClient().rpc("calendar_part_scores", undefined, {
    count: "exact",
  });
  if (error) throw new Error(`The ratings of the course parts could not be read: ${error.message}`);
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} rated parts were read: the API row limit was reached.`);
  }
  return data.map((row) => ({ code: row.code, part: row.part, ...rowNumbers(row) }));
}

// Hiding a professor tells the scores' tag, and changing who teaches a course the courses'
// tag, so this list listens to both.
async function readWithoutProfessor(): Promise<WithoutProfessorRow[]> {
  "use cache";
  cacheLife(SCORES_LIFE);
  cacheTag(SCORES_TAG, COURSES_TAG);

  const { data, error, count } = await createPublicClient().rpc("calendar_without_professor", undefined, {
    count: "exact",
  });
  if (error) throw new Error(`The courses without a professor could not be read: ${error.message}`);
  // A cut-off list would show a "?" where a dash belongs, so that is an error instead.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} courses without a professor were read: the API row limit was reached.`);
  }
  return data.map((row) => ({ code: row.code, part: row.part }));
}
