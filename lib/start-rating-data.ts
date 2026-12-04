// Reads the rate states and votes behind "Start rating": whether the home page shows the
// button, and where it leads. Personal, so it is NOT cached (no "use cache"). It uses the
// Supabase server client, so whatever calls it must run at request time (a route handler, or
// a component inside <Suspense>).
import { RATINGS_WAIT_MS, within } from "./calendar-scores";
import { getOldCurricula } from "./old-curriculum-data";
import { checkComplete, readRateStateInput } from "./rating-states-data";
import { rateStates, type RateStates } from "./rating-states";
import { hasStartTarget, openTargets, pickStartRating, rankedByParts, type StartStudent } from "./start-rating";
import { createClient } from "./supabase/server";

type Student = { programme: string; year: number };
type Supabase = Awaited<ReturnType<typeof createClient>>;

// The home page's read: the colours of the calendar tiles, and whether the button shows. Both
// come from the rows the route reads, judged by the same rule (lib/start-rating.ts), so a
// button that shows always leads somewhere. No votes are read here: whether there is a target
// does not depend on them, only which one comes first.
export async function getHomeRateStates(
  userId: string,
  student: Student,
  today: string,
): Promise<{ states: RateStates; canStart: boolean }> {
  const supabase = await createClient();
  const { courses, ratedCourseIds, ratedPartIds } = await readRateStateInput(supabase, userId, student.programme);
  // Without courses there is nothing to colour (rateStates would answer {} too).
  if (courses.length === 0) return { states: {}, canStart: false };
  const states = rateStates({ courses, ratedCourseIds, ratedPartIds, student, today });
  return { states, canStart: hasStartTarget(courses, states, startStudent(student)) };
}

function startStudent(student: Student): StartStudent {
  return { year: student.year, oldCurricula: getOldCurricula() };
}

// Votes by id from a stats read. A read that failed or was cut off by the API row limit throws.
function votesById<Row>(
  what: string,
  answer: { data: Row[] | null; error: { message: string } | null; count: number | null },
  idOf: (row: Row) => string,
  votesOf: (row: Row) => number,
): Map<string, number> {
  if (answer.error || !answer.data) {
    throw new Error(`The ${what} could not be read: ${answer.error?.message ?? "no data"}`);
  }
  checkComplete(what, answer.data.length, answer.count);
  return new Map(answer.data.map((row) => [idOf(row), votesOf(row)]));
}

// The votes of the open targets. Votes are read only for those: course votes for whole
// courses, part votes per course for courses whose parts have a page each or are rated
// together (rankedByParts). Unfiltered, the subject stats would hold a row for every course of
// every programme and could reach the API row limit.
async function readVotes(
  supabase: Supabase,
  targets: ReturnType<typeof openTargets>,
): Promise<{ courseVotes: Map<string, number>; partVotes: Map<string, number> }> {
  const byParts = (target: (typeof targets)[number]) => target.part !== null || rankedByParts(target.course);
  const wholeCourses = [...new Set(targets.filter((target) => !byParts(target)).map((target) => target.course.id))];
  const partCourses = [...new Set(targets.filter(byParts).map((target) => target.course.id))];
  const courseVotes = new Map<string, number>();
  const partVotes = new Map<string, number>();
  try {
    // As long as the home page waits for its ratings: the student is waiting on a redirect.
    const [subjects, ...partReads] = await within(
      Promise.all([
        wholeCourses.length > 0
          ? supabase.rpc("course_subject_stats", undefined, { count: "exact" }).in("course_id", wholeCourses)
          : null,
        ...partCourses.map((id) => supabase.rpc("course_part_stats", { p_course_id: id }, { count: "exact" })),
      ]),
      RATINGS_WAIT_MS,
    );
    if (subjects) {
      for (const [id, votes] of votesById("subject votes", subjects, (row) => row.course_id, (row) => row.votes)) {
        courseVotes.set(id, votes);
      }
    }
    for (const read of partReads) {
      for (const [id, votes] of votesById("part votes", read, (row) => row.part_id, (row) => row.votes)) {
        partVotes.set(id, votes);
      }
    }
  } catch (error) {
    // Some counts without the others would skew the order (a course with 40 votes would beat
    // a part with 1 whose count is missing), so every count is dropped and the tie order
    // decides. That still gives the student somewhere to go.
    console.error("Start rating: the votes could not be read in time, so the tie order decides.", error);
    return { courseVotes: new Map(), partVotes: new Map() };
  }
  return { courseVotes, partVotes };
}

// How long the route waits for the rate states. Generous, because without them there is nowhere
// to go but the home page, but not unbounded: a read that hangs throws here, and the route sends
// the student home instead of leaving them on a page that never loads.
export const RATE_STATES_WAIT_MS = 8000;

export async function getStartRatingPath(userId: string, student: Student, today: string): Promise<string | null> {
  const supabase = await createClient();
  // A failure or a read that takes longer than RATE_STATES_WAIT_MS throws; the route catches it.
  const input = await within(readRateStateInput(supabase, userId, student.programme), RATE_STATES_WAIT_MS);
  const states = rateStates({ ...input, student, today });
  const who = startStudent(student);
  const targets = openTargets(input.courses, states, who);
  if (targets.length === 0) return null;

  const { courseVotes, partVotes } = await readVotes(supabase, targets);
  return pickStartRating({ courses: input.courses, states, courseVotes, partVotes, student: who });
}
