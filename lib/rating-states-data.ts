// Reads which courses and parts the signed-in student may rate and has rated, for the colours
// of the calendar tiles. Personal, so it is NOT cached (no "use cache"). It uses the Supabase
// server client, so the component that calls it must sit inside <Suspense>.
import { isMissingTable } from "./course-parts";
import { rateStates, type RateStateCourse, type RateStates } from "./rating-states";
import { createClient } from "./supabase/server";

// The API hands out a limited number of rows per request. A cut-off list would colour tiles
// wrongly, so that is an error, as in lib/course-list-data.ts.
export function checkComplete(what: string, got: number, count: number | null) {
  if (count !== null && got < count) {
    throw new Error(`Only ${got} of ${count} ${what} were read: the API row limit was reached.`);
  }
}

// A user id that no account has: the rating states of a student who has rated nothing.
export const NO_RATER_ID = "00000000-0000-0000-0000-000000000000";

export type RateStateInput = {
  courses: RateStateCourse[];
  ratedCourseIds: Set<string>;
  ratedPartIds: Set<string>;
};

// Reads the courses of a programme with their parts and visible professors, and what the user
// has rated. Shared with lib/start-rating-data.ts. A programme without courses gives no courses.
export async function readRateStateInput(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  programme: string,
): Promise<RateStateInput> {
  const { data: courses, error, count } = await supabase
    .from("courses")
    .select(
      "id, code, programme_id, year, quarters, first_cohort, previous_code, previous_year, previous_quarters, is_elective",
      { count: "exact" },
    )
    .eq("programme_id", programme);
  if (error) throw new Error(`The courses could not be read: ${error.message}`);
  checkComplete("courses", courses.length, count);
  const ids = courses.map((course) => course.id);
  if (ids.length === 0) return { courses: [], ratedCourseIds: new Set(), ratedPartIds: new Set() };

  // The user_id filters are explicit even though the access rules already return only the
  // user's own rows: an admin must not be different.
  const [links, parts, subjects, partRatings] = await Promise.all([
    supabase
      .from("course_professors")
      .select("course_id, professors (id, hidden)", { count: "exact" })
      .in("course_id", ids),
    supabase
      .from("course_parts")
      .select("id, course_id, name, position, quarter, course_part_professors (professor_id)", { count: "exact" })
      .in("course_id", ids),
    supabase.from("subject_ratings").select("course_id", { count: "exact" }).eq("user_id", userId),
    supabase.from("part_ratings").select("part_id", { count: "exact" }).eq("user_id", userId),
  ]);
  if (links.error) throw new Error(`The professors could not be read: ${links.error.message}`);
  if (subjects.error) throw new Error(`Your subject ratings could not be read: ${subjects.error.message}`);
  checkComplete("professor links", links.data.length, links.count);
  checkComplete("subject ratings", subjects.data.length, subjects.count);

  // A database without the parts migrations shows every course whole.
  let partRows: NonNullable<typeof parts.data> = [];
  if (parts.error) {
    if (!isMissingTable(parts.error)) throw new Error(`The parts could not be read: ${parts.error.message}`);
    console.error("Rating states: parts left out, the table is missing.", parts.error.message);
  } else {
    checkComplete("parts", parts.data.length, parts.count);
    partRows = parts.data;
  }
  let ratedParts: { part_id: string }[] = [];
  if (partRatings.error) {
    if (!isMissingTable(partRatings.error)) {
      throw new Error(`Your part ratings could not be read: ${partRatings.error.message}`);
    }
    console.error("Rating states: part ratings left out, the table is missing.", partRatings.error.message);
  } else {
    checkComplete("part ratings", partRatings.data.length, partRatings.count);
    ratedParts = partRatings.data;
  }

  // Visible professors by course; a hidden one is not counted.
  const visible = new Map<string, Set<string>>();
  for (const link of links.data) {
    if (!link.professors || link.professors.hidden) continue;
    const set = visible.get(link.course_id) ?? new Set<string>();
    set.add(link.professors.id);
    visible.set(link.course_id, set);
  }

  const input: RateStateCourse[] = courses.map((course) => {
    const professors = visible.get(course.id) ?? new Set<string>();
    return {
      id: course.id,
      code: course.code,
      programme: course.programme_id,
      year: course.year,
      quarters: course.quarters,
      firstCohort: course.first_cohort,
      previous:
        course.previous_code !== null && course.previous_year !== null && course.previous_quarters !== null
          ? { year: course.previous_year, quarters: course.previous_quarters }
          : null,
      elective: course.is_elective,
      professorCount: professors.size,
      parts: partRows
        .filter((part) => part.course_id === course.id)
        .sort((a, b) => a.position - b.position)
        .map((part) => ({
          id: part.id,
          name: part.name,
          quarter: part.quarter,
          lecturerIds: part.course_part_professors
            .map((link) => link.professor_id)
            .filter((id) => professors.has(id)),
        })),
    };
  });

  return {
    courses: input,
    ratedCourseIds: new Set(subjects.data.map((row) => row.course_id)),
    ratedPartIds: new Set(ratedParts.map((row) => row.part_id)),
  };
}

export async function getRateStates(
  userId: string,
  student: { programme: string; year: number },
  today: string,
): Promise<RateStates> {
  const supabase = await createClient();
  const { courses, ratedCourseIds, ratedPartIds } = await readRateStateInput(supabase, userId, student.programme);
  // Without courses there is nothing to colour (rateStates would answer {} too).
  if (courses.length === 0) return {};
  return rateStates({ courses, ratedCourseIds, ratedPartIds, student, today });
}
