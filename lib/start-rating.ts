// Where the "Start rating" button leads: the course or part the student may rate now ("open")
// that has the fewest votes, so the ratings that are missing most get filled first. Pure: the
// rows come from lib/start-rating-data.ts.
import { partScoreKey, type CalendarCourse } from "./calendar";
import { partPagePath, partsHaveOwnPages } from "./part-pages";
import type { RateStateCourse, RateStates } from "./rating-states";

type Targetable = {
  code: string;
  elective?: boolean;
  parts?: readonly { name: string; quarter: number }[] | null;
};

type PartOf<C extends Targetable> = NonNullable<C["parts"]>[number];

// Whatever can be rated now: a whole course (part null), or one part that has its own page.
// Electives are left out: nobody knows which electives a student took, and with the fewest
// votes they would nearly always come first.
export function openTargets<C extends Targetable>(
  courses: readonly C[],
  states: RateStates,
): { course: C; part: PartOf<C> | null }[] {
  const targets: { course: C; part: PartOf<C> | null }[] = [];
  for (const course of courses) {
    if (course.elective) continue;
    const parts: readonly PartOf<C>[] = course.parts ?? [];
    const own = partsHaveOwnPages(course.code, parts);
    if (own) {
      // Each part is a subject of its own, with its own state.
      for (const part of parts) {
        if (states[partScoreKey(course.code, part.name)] === "open") targets.push({ course, part });
      }
    } else if (
      states[course.code] === "open" ||
      // Parts rated together on the course page: one target for the course.
      parts.some((part) => states[partScoreKey(course.code, part.name)] === "open")
    ) {
      targets.push({ course, part: null });
    }
  }
  return targets;
}

export function hasStartTarget(courses: readonly CalendarCourse[] | null, states: RateStates | null): boolean {
  return courses !== null && states !== null && openTargets(courses, states).length > 0;
}

// The path of the open target with the fewest votes (a missing count is 0). Ties go to the
// student's own year, then the other years from the latest down, then the course code, then
// the position of the part in the course. Null when nothing is open.
export function pickStartRating(input: {
  courses: readonly RateStateCourse[];
  states: RateStates;
  courseVotes: ReadonlyMap<string, number>;
  partVotes: ReadonlyMap<string, number>;
  studentYear: number;
}): string | null {
  const { courses, states, courseVotes, partVotes, studentYear } = input;
  const ranked = openTargets(courses, states).map(({ course, part }) => ({
    course,
    part,
    votes: (part ? partVotes.get(part.id) : courseVotes.get(course.id)) ?? 0,
    position: part ? course.parts.indexOf(part) : -1,
  }));
  if (ranked.length === 0) return null;

  // The student's own year comes first; the other years follow, the latest first.
  const byYear = (a: number, b: number) => {
    if (a === b) return 0;
    if (a === studentYear) return -1;
    if (b === studentYear) return 1;
    return b - a;
  };
  ranked.sort(
    (a, b) =>
      a.votes - b.votes ||
      byYear(a.course.year, b.course.year) ||
      (a.course.code < b.course.code ? -1 : a.course.code > b.course.code ? 1 : 0) ||
      a.position - b.position,
  );
  const best = ranked[0];
  return best.part
    ? partPagePath(best.course.code, best.part.name)
    : `/courses/${encodeURIComponent(best.course.code)}`;
}
