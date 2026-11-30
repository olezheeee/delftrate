import { cacheLife, cacheTag } from "next/cache";
import { partScoreKey, type CourseNumbers } from "./calendar";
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
 * By course code. A course without any number yet is left out. The numbers of a part of a
 * course (a separate exam) sit under partScoreKey(code, part), next to the course codes.
 */
export type CalendarScores = Record<string, CourseNumbers>;

// The three numbers the calendar shows next to each course, and next to each part of a
// course. They are public and the same for everyone (the database functions calendar_scores()
// and calendar_part_scores() decide what is handed out), so both reads are cached and shared
// between visitors, like the course list. They are cached apart, and this function is not
// cached itself: a failed read of the parts must not be stored with the course numbers. A
// read that fails throws, so nothing of it is cached. Both run at once, as the home page
// waits for them only RATINGS_WAIT_MS.
export async function getCalendarScores(): Promise<CalendarScores> {
  const [courses, parts] = await Promise.all([
    readCourseScores(),
    // If the parts cannot be read (the migration is not applied yet, say), the courses keep
    // their numbers and the parts are shown with those of their course, for this visit only.
    readPartScores().catch((error: unknown) => {
      console.error("The ratings of the course parts could not be read.", error);
      return [];
    }),
  ]);
  return withPartScores(courses, parts);
}

type PartScoreRow = { code: string; part: string } & CourseNumbers;

// Adds the numbers of each part under partScoreKey(code, part), next to the course codes.
export function withPartScores(courses: CalendarScores, parts: readonly PartScoreRow[]): CalendarScores {
  const scores: CalendarScores = { ...courses };
  for (const row of parts) {
    scores[partScoreKey(row.code, row.part)] = { score: row.score, load: row.load, teach: row.teach };
  }
  return scores;
}

// Read again in the background once a minute old, and never shown older than five.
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
    data.map((row) => [row.code, { score: row.score, load: row.load, teach: row.teach }]),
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
  return data.map((row) => ({ code: row.code, part: row.part, score: row.score, load: row.load, teach: row.teach }));
}
