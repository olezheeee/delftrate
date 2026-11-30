import { cacheLife, cacheTag } from "next/cache";
import type { CalendarCourse, CalendarPart } from "./calendar";
import { createPublicClient } from "./supabase/public";

// The tag of the cached course and part lists. Nothing expires it today: the import is plain
// SQL run in the database and cannot reach the cache, and the admin panel changes no course
// or part (only votes and hidden professors). The lists use the "minutes" profile (revalidate
// 1 minute, stale 5 minutes, expire 1 hour): the first request more than a minute after the
// entry was made still gets the old lists and refreshes them in the background, and an open
// browser keeps its copy up to 5 minutes. So an import shows within a few minutes, or at once
// after a redeploy. Code that starts to change courses or parts must call
// updateTag(COURSES_TAG).
export const COURSES_TAG = "courses";

type PartRow = { code: string; name: string; quarter: number };

// Every course with its quarters and, where it has them, its parts (separate exams), for
// the calendar on the home page. The list is public and the same for everyone, so both reads
// are cached and shared between visitors. They are cached apart, and this function is not
// cached itself: a failed read of the parts must not be stored with the courses for hours.
// A read that fails throws, so nothing of it is cached, and the next visitor tries again.
export async function getCalendarCourses(): Promise<CalendarCourse[]> {
  const [courses, parts] = await Promise.all([
    readCourses(),
    // If the parts cannot be read (the migration is not applied yet, say), the calendar
    // still works: the courses are then drawn whole, for this visit only.
    readCourseParts().catch((error: unknown) => {
      console.error("The course parts could not be read.", error);
      return [];
    }),
  ]);
  return withParts(courses, parts);
}

// Hangs each course's parts under it. The parts come ordered by code and position, so
// pushing keeps each course's parts in order.
export function withParts(courses: CalendarCourse[], parts: readonly PartRow[]): CalendarCourse[] {
  const partsOf = new Map<string, CalendarPart[]>();
  for (const row of parts) {
    partsOf.set(row.code, [...(partsOf.get(row.code) ?? []), { name: row.name, quarter: row.quarter }]);
  }
  return courses.map((course) =>
    partsOf.has(course.code) ? { ...course, parts: partsOf.get(course.code) } : course,
  );
}

async function readCourses(): Promise<CalendarCourse[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(COURSES_TAG);

  const { data, error, count } = await createPublicClient()
    .from("courses")
    .select("code, name, programme_id, year, quarters, is_elective", { count: "exact" })
    .order("code");
  if (error) throw new Error(`The courses could not be read: ${error.message}`);
  // The API hands out a limited number of rows per request (1000 unless changed). A list
  // that was cut off would quietly miss courses, so that is an error instead.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} courses were read: the API row limit was reached.`);
  }
  return data.map((row) => ({
    code: row.code,
    name: row.name,
    programme: row.programme_id,
    year: row.year,
    quarters: row.quarters,
    elective: row.is_elective,
  }));
}

// The parts come from their own database function. The same life and tag as the courses.
async function readCourseParts(): Promise<PartRow[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(COURSES_TAG);

  const { data, error, count } = await createPublicClient().rpc("calendar_course_parts", undefined, {
    count: "exact",
  });
  if (error) throw new Error(`The course parts could not be read: ${error.message}`);
  // A cut-off list would draw some courses with only some of their parts.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} course parts were read: the API row limit was reached.`);
  }
  return data.map((row) => ({ code: row.code, name: row.name, quarter: row.quarter }));
}
