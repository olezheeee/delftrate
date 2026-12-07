// Where the "Start rating" button leads: the course or part the student may rate now ("open")
// that has the fewest votes, so the ratings that are missing most get filled first. Pure: the
// rows come from lib/start-rating-data.ts, which also tells the home page whether to show the
// button, so the button and the route always judge the same rows by the same rule.
import { studentCohort } from "./academic-year";
import { partScoreKey } from "./calendar";
import type { OldCurricula } from "./old-curriculum";
import { partPagePath, partPageResolves, partsHaveOwnPages } from "./part-pages";
import type { RateStateCourse, RateStates } from "./rating-states";

// Who is rating: their year (and so their cohort), and the old curricula, which say what a
// course was for a cohort older than the course's first cohort.
export type StartStudent = { year: number; oldCurricula: OldCurricula };

type Part = RateStateCourse["parts"][number];

// A student of a cohort older than the course's first takes it as the old course it replaced,
// as rateStates and ratingLock judge them.
function followsOld(course: RateStateCourse, studentYear: number): boolean {
  return course.firstCohort !== null && studentCohort(studentYear) < course.firstCohort;
}

// Whether the course is an elective in the student's own curriculum. The database flag is
// that of the new curriculum, which is wrong for an older cohort both ways: Computer Graphics
// is an elective now but was compulsory, and CSE23A is compulsory now but replaced the
// elective CSE3220. The old curriculum files say what each old course was.
export function electiveFor(course: RateStateCourse, student: StartStudent): boolean {
  if (!followsOld(course, student.year)) return course.elective;
  const old = student.oldCurricula[course.programme]?.courses.filter((entry) => entry.now === course.code) ?? [];
  // No old course behind it in the files: by the files this cohort never takes it, so it is left out as an
  // elective. rateStates does not close it on its own: it opens it by the previous year and quarters of the
  // database row, which a course import can fill before the deploy that brings the matching course file.
  if (old.length === 0) return true;
  // One normal tile on the old calendar is enough: the student had it as a compulsory course.
  return old.every((entry) => entry.elective);
}

// The year the student takes the course in: that of the old course for an older cohort.
function yearFor(course: RateStateCourse, studentYear: number): number {
  return followsOld(course, studentYear) && course.previous ? course.previous.year : course.year;
}

// Whether a whole-course target is ranked by the votes of its parts: a course of two or more
// parts rated together on the course page (Physics). Each rating of a part also writes the
// subject rating of the course, so the course's own count holds everyone who rated its first
// part, and a part that has just opened with no votes would sit behind every course with fewer.
// A course of one part keeps the course count: rating its only part is rating the course, and
// its state sits on the course code, so the two counts tell the same thing.
export function rankedByParts(course: RateStateCourse): boolean {
  return course.parts.length >= 2 && !partsHaveOwnPages(course.code, course.parts);
}

// Whatever can be rated now: a whole course (part null), or one part that has its own page.
// Electives are left out: nobody knows which electives a student took, and with the fewest
// votes they would nearly always come first.
export function openTargets(
  courses: readonly RateStateCourse[],
  states: RateStates,
  student: StartStudent,
): { course: RateStateCourse; part: Part | null }[] {
  const targets: { course: RateStateCourse; part: Part | null }[] = [];
  for (const course of courses) {
    if (electiveFor(course, student)) continue;
    if (partsHaveOwnPages(course.code, course.parts)) {
      // Each part is a subject of its own, with its own state. A part whose page address does
      // not open (a name without a letter or digit, or a slug shared with another part) is left
      // out: the course page of such a course has no rating of its own, so sending the student
      // there would leave them nothing to rate, while another target still lets them rate.
      for (const part of course.parts) {
        if (states[partScoreKey(course.code, part.name)] === "open" && partPageResolves(course.parts, part.name)) {
          targets.push({ course, part });
        }
      }
    } else if (
      states[course.code] === "open" ||
      // Parts rated together on the course page: one target for the course.
      course.parts.some((part) => states[partScoreKey(course.code, part.name)] === "open")
    ) {
      targets.push({ course, part: null });
    }
  }
  return targets;
}

// Whether the home page shows the button: whether the route would find somewhere to go.
export function hasStartTarget(
  courses: readonly RateStateCourse[],
  states: RateStates,
  student: StartStudent,
): boolean {
  return openTargets(courses, states, student).length > 0;
}

// The votes a target is ranked by (a missing count is 0). A course whose parts are rated
// together counts the fewest votes among its parts this student may rate now, so the part that
// is missing ratings most decides where the course stands.
function targetVotes(
  course: RateStateCourse,
  part: Part | null,
  states: RateStates,
  courseVotes: ReadonlyMap<string, number>,
  partVotes: ReadonlyMap<string, number>,
): number {
  if (part) return partVotes.get(part.id) ?? 0;
  if (rankedByParts(course)) {
    const open = course.parts.filter((each) => states[partScoreKey(course.code, each.name)] === "open");
    if (open.length > 0) return Math.min(...open.map((each) => partVotes.get(each.id) ?? 0));
  }
  return courseVotes.get(course.id) ?? 0;
}

// The path of the open target with the fewest votes (targetVotes). Ties go to the
// student's own year, then the other years from the latest down, then the course code, then
// the position of the part in the course. Null when nothing is open.
export function pickStartRating(input: {
  courses: readonly RateStateCourse[];
  states: RateStates;
  courseVotes: ReadonlyMap<string, number>;
  partVotes: ReadonlyMap<string, number>;
  student: StartStudent;
}): string | null {
  const { courses, states, courseVotes, partVotes, student } = input;
  const ranked = openTargets(courses, states, student).map(({ course, part }) => ({
    course,
    part,
    // For an older cohort the year of the old course, as rateStates judges them.
    year: yearFor(course, student.year),
    votes: targetVotes(course, part, states, courseVotes, partVotes),
    position: part ? course.parts.indexOf(part) : -1,
  }));
  if (ranked.length === 0) return null;

  // The student's own year comes first; the other years follow, the latest first.
  const byYear = (a: number, b: number) => {
    if (a === b) return 0;
    if (a === student.year) return -1;
    if (b === student.year) return 1;
    return b - a;
  };
  ranked.sort(
    (a, b) =>
      a.votes - b.votes ||
      byYear(a.year, b.year) ||
      (a.course.code < b.course.code ? -1 : a.course.code > b.course.code ? 1 : 0) ||
      a.position - b.position,
  );
  const best = ranked[0];
  return best.part
    ? partPagePath(best.course.code, best.part.name)
    : `/courses/${encodeURIComponent(best.course.code)}`;
}
