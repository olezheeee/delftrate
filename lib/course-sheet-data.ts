// Reads one course with its professors and averages, as the signed-in user. Uses the
// Supabase server client, so the component that calls it must sit inside <Suspense>.
import { tallyFromRows, type BestLecturerTally } from "./best-lecturer";
import { ranksFromRows, type CourseRanks } from "./course-insights";
import { buildCourseParts, isMissingTable, type CoursePart, type PartRow, type PartStatsRow } from "./course-parts";
import { buildCourseSheet, type CourseSheet } from "./course-sheet";
import type { OwnRating } from "./rating";
import { detailsFromRows, type CourseVoteDetails } from "./vote-details";
import type { ProfessorStatsRow, SubjectStatsRow } from "./score";
import { createClient } from "./supabase/server";

const NO_RANKS: CourseRanks = { available: false, score: {}, professor: {}, lighterLoad: null };

export type CourseDetails = {
  id: string;
  code: string;
  name: string;
  programme: string;
  year: number;
  quarters: number[];
  // First cohort that takes this course; null when every cohort does.
  firstCohort: number | null;
  // The old course this one replaced (older cohorts took that one); null when none is named.
  previous: { code: string; year: number; quarters: number[] } | null;
  elective: boolean;
  // Many lecturers teach the same material at the same time: the rating dialog asks for the best lecturer.
  taughtInParallel: boolean;
};

// Whether a course has this code. For a page that hangs under a course without showing
// its sheet, such as a booklet.
export async function courseExists(code: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").select("code").eq("code", code).maybeSingle();
  if (error) throw new Error(`The course could not be read: ${error.message}`);
  return data !== null;
}

// The parts of a course by name and quarter, in order; null when no course has this code. For
// a page under a course that only needs to know whether its parts have pages (a booklet).
export async function getCoursePartList(code: string): Promise<{ name: string; quarter: number }[] | null> {
  const supabase = await createClient();
  const { data: course, error } = await supabase.from("courses").select("id").eq("code", code).maybeSingle();
  if (error) throw new Error(`The course could not be read: ${error.message}`);
  if (!course) return null;
  const { data, error: partError } = await supabase
    .from("course_parts")
    .select("name, quarter")
    .eq("course_id", course.id)
    .order("position");
  if (partError) {
    // A database without the parts migrations shows every course whole, as the course page does.
    if (!isMissingTable(partError)) throw new Error(`The parts could not be read: ${partError.message}`);
    console.error("Course parts left out: the table is missing.", partError.message);
    return [];
  }
  return data;
}

// Null when no course has this code.
export async function getCourseSheet(
  code: string,
): Promise<{
  course: CourseDetails;
  sheet: CourseSheet;
  ranks: CourseRanks;
  details: CourseVoteDetails;
  parts: CoursePart[];
  // The "best lecturer" votes; null when the course is not taught in parallel or they could not be read.
  best: BestLecturerTally | null;
} | null> {
  const supabase = await createClient();
  const { data: course, error } = await supabase
    .from("courses")
    .select("id, code, name, programme_id, year, quarters, first_cohort, previous_code, previous_year, previous_quarters, is_elective, taught_in_parallel")
    .eq("code", code)
    .maybeSingle();
  if (error) throw new Error(`The course could not be read: ${error.message}`);
  if (!course) return null;

  // The access rules already keep hidden professors from students; an admin receives them
  // with hidden set, and buildCourseSheet leaves them out. The ranks among all courses are
  // worked out by the database (course_ranks()), in one call.
  // The best-lecturer counts are asked for only when the course is taught in parallel; they are read
  // per request, not cached: a signed-in student's page is rendered per request anyway, and the
  // refresh() after a post shows the new numbers.
  const [links, subject, professors, rankRows, distribution, partRows, partStats, bestRows] = await Promise.all([
    supabase.from("course_professors").select("professors (id, name, hidden)").eq("course_id", course.id),
    supabase.rpc("course_subject_stats", { p_course_id: course.id }),
    supabase.rpc("course_professor_stats", { p_course_id: course.id }),
    supabase.rpc("course_ranks", { p_course_id: course.id }),
    supabase.rpc("course_vote_distribution", { p_course_id: course.id }),
    supabase
      .from("course_parts")
      .select("id, name, position, quarter, course_part_professors (professor_id)")
      .eq("course_id", course.id)
      .order("position"),
    supabase.rpc("course_part_stats", { p_course_id: course.id }),
    course.taught_in_parallel ? supabase.rpc("best_professor_counts", { p_course_id: course.id }) : null,
  ]);
  if (links.error) throw new Error(`The professors could not be read: ${links.error.message}`);
  if (subject.error) throw new Error(`The subject averages could not be read: ${subject.error.message}`);
  if (professors.error) throw new Error(`The professor averages could not be read: ${professors.error.message}`);
  // A database without the parts migrations shows every course whole, instead of no course
  // page at all.
  let partList: PartRow[] = [];
  if (partRows.error) {
    if (!isMissingTable(partRows.error)) throw new Error(`The parts could not be read: ${partRows.error.message}`);
    console.error("Course parts left out: the table is missing.", partRows.error.message);
  } else partList = partRows.data as PartRow[];

  // The ranks are extra: when they cannot be read, the card is shown without the rank tiles
  // rather than not at all.
  let ranks: CourseRanks = NO_RANKS;
  if (rankRows.error) console.error("Course ranks left out: they could not be read.", rankRows.error.message);
  else ranks = ranksFromRows(rankRows.data);

  // The vote details are extra too: without them the card has no charts.
  let details: CourseVoteDetails = {};
  if (distribution.error) {
    console.error("Vote details left out: they could not be read.", distribution.error.message);
  } else details = detailsFromRows(distribution.data);

  // The part averages are extra like the ranks: without them the parts are listed without bars.
  let partStatsRows: PartStatsRow[] = [];
  if (partStats.error) console.error("Part averages left out: they could not be read.", partStats.error.message);
  else partStatsRows = partStats.data;

  const sheet = buildCourseSheet(
    links.data.flatMap((link) => (link.professors ? [link.professors] : [])),
    (subject.data[0] as SubjectStatsRow | undefined) ?? null,
    professors.data as ProfessorStatsRow[],
  );

  // The best-lecturer chart is extra too: when the counts cannot be read, the page is shown without it.
  let best: BestLecturerTally | null = null;
  if (bestRows) {
    if (bestRows.error) console.error("Best lecturer counts left out: they could not be read.", bestRows.error.message);
    else best = tallyFromRows(bestRows.data, sheet.professors);
  }

  return {
    course: {
      id: course.id,
      code: course.code,
      name: course.name,
      programme: course.programme_id,
      year: course.year,
      quarters: course.quarters,
      firstCohort: course.first_cohort,
      previous:
        course.previous_code !== null && course.previous_year !== null && course.previous_quarters !== null
          ? { code: course.previous_code, year: course.previous_year, quarters: course.previous_quarters }
          : null,
      elective: course.is_elective,
      taughtInParallel: course.taught_in_parallel,
    },
    sheet,
    ranks,
    details,
    // The sheet's professors are already without hidden ones, so a part never names one.
    parts: buildCourseParts(partList, partStatsRows, sheet.professors),
    best,
  };
}

// The signed-in user's own rating of this course, to start the sliders from.
export async function getOwnRating(courseId: string, userId: string): Promise<OwnRating> {
  const supabase = await createClient();
  // The user_id filter is explicit even though the access rules already return only the
  // user's own rows: an admin must not be different.
  const [subject, professors, parts, bestVote] = await Promise.all([
    supabase
      .from("subject_ratings")
      .select("difficulty, exam_level, interest")
      .eq("course_id", courseId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("professor_ratings")
      .select("professor_id, engagement, understanding, approachability")
      .eq("course_id", courseId)
      .eq("user_id", userId),
    supabase
      .from("part_ratings")
      .select("part_id, difficulty, exam_level, interest")
      .eq("course_id", courseId)
      .eq("user_id", userId),
    supabase.from("best_professor_votes").select("professor_id").eq("course_id", courseId).eq("user_id", userId).maybeSingle(),
  ]);
  if (subject.error) throw new Error(`Your subject rating could not be read: ${subject.error.message}`);
  if (professors.error) throw new Error(`Your professor ratings could not be read: ${professors.error.message}`);
  // As on the sheet: without the parts table there are no part ratings to start from.
  let partData: { part_id: string; difficulty: number; exam_level: number; interest: number }[] = [];
  if (parts.error) {
    if (!isMissingTable(parts.error)) throw new Error(`Your part ratings could not be read: ${parts.error.message}`);
    console.error("Your part ratings left out: the table is missing.", parts.error.message);
  } else partData = parts.data;
  // No fallback for a missing best-lecturer table: getCourseSheet already reads taught_in_parallel from
  // the same migration (20261130260001_best_lecturer.sql), so a course page cannot get here without it.
  // That migration must be applied before this code runs.
  if (bestVote.error) throw new Error(`Your best lecturer could not be read: ${bestVote.error.message}`);
  const bestId: string | null = bestVote.data?.professor_id ?? null;

  return {
    subject: subject.data
      ? {
          difficulty: Number(subject.data.difficulty),
          exam_level: Number(subject.data.exam_level),
          interest: Number(subject.data.interest),
        }
      : null,
    parts: Object.fromEntries(
      partData.map((row) => [
        row.part_id,
        {
          difficulty: Number(row.difficulty),
          exam_level: Number(row.exam_level),
          interest: Number(row.interest),
        },
      ]),
    ),
    professors: Object.fromEntries(
      professors.data.map((row) => [
        row.professor_id,
        {
          engagement: Number(row.engagement),
          understanding: Number(row.understanding),
          approachability: Number(row.approachability),
        },
      ]),
    ),
    best: bestId,
  };
}

// Only the lecturer the student chose as the best one, for the page of a course whose parts have pages of
// their own: it marks that choice in the chart and needs none of the other ratings. Same client and the same
// access rule as getOwnRating. The mark is not worth failing the page for, so a failed read is logged and the
// page shows no mark (null).
export async function getOwnBest(courseId: string, userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("best_professor_votes")
    .select("professor_id")
    .eq("course_id", courseId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Your best lecturer could not be read; the chart shows no mark.", error.message);
    return null;
  }
  return data?.professor_id ?? null;
}
