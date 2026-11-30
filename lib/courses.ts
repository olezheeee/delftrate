import { cacheLife, cacheTag } from "next/cache";
import type { CalendarCourse, CalendarPart } from "./calendar";
import { createPublicClient } from "./supabase/public";

// Whatever changes courses (the import, the admin panel) calls revalidateTag with this, so
// the calendar shows the change at once instead of when the cache runs out.
export const COURSES_TAG = "courses";

// Every course with its quarters and, where it has them, its parts (separate exams), for
// the calendar on the home page. The list is public
// and the same for everyone, so it is cached and shared between visitors.
export async function getCalendarCourses(): Promise<CalendarCourse[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(COURSES_TAG);

  const { data, error, count } = await createPublicClient()
    .from("courses")
    .select("code, name, programme_id, year, quarters", { count: "exact" })
    .order("code");
  if (error) throw new Error(`The courses could not be read: ${error.message}`);
  // The API hands out a limited number of rows per request (1000 unless changed). A list
  // that was cut off would quietly miss courses, so that is an error instead.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} courses were read: the API row limit was reached.`);
  }

  // The parts come from their own database function. If it cannot be read (the migration
  // is not applied yet, say), the calendar still works: courses are then drawn whole.
  const partsOf = new Map<string, CalendarPart[]>();
  const parts = await createPublicClient().rpc("calendar_course_parts", undefined, { count: "exact" });
  if (parts.error) {
    console.error(`The course parts could not be read: ${parts.error.message}`);
  } else if (parts.count !== null && parts.data.length < parts.count) {
    console.error(`Only ${parts.data.length} of ${parts.count} course parts were read: the API row limit was reached.`);
  } else {
    // Ordered by code and position, so pushing keeps each course's parts in order.
    for (const row of parts.data) {
      partsOf.set(row.code, [...(partsOf.get(row.code) ?? []), { name: row.name, quarter: row.quarter }]);
    }
  }

  return data.map((row) => ({
    code: row.code,
    name: row.name,
    programme: row.programme_id,
    year: row.year,
    quarters: row.quarters,
    ...(partsOf.has(row.code) ? { parts: partsOf.get(row.code) } : {}),
  }));
}
