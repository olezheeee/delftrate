// Reads the votes behind "Start rating" and works out where it leads. Personal, so it is NOT
// cached (no "use cache"). It uses the Supabase server client, so whatever calls it must run
// at request time (a route handler, or a component inside <Suspense>).
import { checkComplete, readRateStateInput } from "./rating-states-data";
import { rateStates } from "./rating-states";
import { openTargets, pickStartRating } from "./start-rating";
import { createClient } from "./supabase/server";

// Votes by id from a stats read. A read that failed or was cut off by the API row limit counts
// as empty: every target then has 0 votes and the tie order decides, which still gives the
// student somewhere to go.
function votesById<Row>(
  what: string,
  answer: { data: Row[] | null; error: { message: string } | null; count: number | null },
  idOf: (row: Row) => string,
  votesOf: (row: Row) => number,
): Map<string, number> {
  const votes = new Map<string, number>();
  if (answer.error || !answer.data) {
    console.error(`Start rating: the ${what} could not be read.`, answer.error?.message);
    return votes;
  }
  try {
    checkComplete(what, answer.data.length, answer.count);
  } catch (error) {
    console.error("Start rating:", error);
    return votes;
  }
  for (const row of answer.data) votes.set(idOf(row), votesOf(row));
  return votes;
}

export async function getStartRatingPath(
  userId: string,
  student: { programme: string; year: number },
  today: string,
): Promise<string | null> {
  const supabase = await createClient();
  const input = await readRateStateInput(supabase, userId, student.programme);
  const states = rateStates({ ...input, student, today });
  const targets = openTargets(input.courses, states);
  if (targets.length === 0) return null;

  // Votes are read only for the open targets: course votes for whole courses, part votes per
  // course for courses whose parts have a page each. Unfiltered, the subject stats would hold
  // a row for every course of every programme and could reach the API row limit.
  const wholeCourses = [...new Set(targets.filter((target) => !target.part).map((target) => target.course.id))];
  const partCourses = [...new Set(targets.filter((target) => target.part).map((target) => target.course.id))];
  const [subjects, ...partReads] = await Promise.all([
    wholeCourses.length > 0
      ? supabase.rpc("course_subject_stats", undefined, { count: "exact" }).in("course_id", wholeCourses)
      : null,
    ...partCourses.map((id) => supabase.rpc("course_part_stats", { p_course_id: id }, { count: "exact" })),
  ]);

  const courseVotes = subjects
    ? votesById(
        "subject votes",
        subjects,
        (row) => row.course_id,
        (row) => row.votes,
      )
    : new Map<string, number>();
  const partVotes = new Map<string, number>();
  for (const read of partReads) {
    const votes = votesById(
      "part votes",
      read,
      (row) => row.part_id,
      (row) => row.votes,
    );
    for (const [id, count] of votes) partVotes.set(id, count);
  }

  return pickStartRating({ courses: input.courses, states, courseVotes, partVotes, studentYear: student.year });
}
