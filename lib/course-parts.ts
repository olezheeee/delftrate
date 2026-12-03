// Turns the rows of a course's parts into what the course page shows. No database here.
import { load, type SubjectAverages } from "./score";

export type PartRow = {
  id: string;
  name: string;
  position: number;
  quarter: number;
  course_part_professors: { professor_id: string }[];
};
export type PartStatsRow = {
  part_id: string;
  difficulty: number | null;
  exam_level: number | null;
  interest: number | null;
  votes: number;
  enough_votes: boolean;
  averages_shown: boolean;
};
export type CoursePart = {
  id: string;
  name: string;
  quarter: number;
  lecturers: { id: string; name: string }[];
  // The part lists every lecturer of a course that has at least 2. That says nothing the lecturer
  // section does not, and is how a course is entered when nobody knows who teaches which part
  // (Calculus I), so the pages leave the names out. A course with one lecturer still names him.
  everyLecturer: boolean;
  votes: number;
  averages: SubjectAverages | null;
  // The early averages (3 or 4 votes), rounded to 0.5.
  early: SubjectAverages | null;
  load: number | null;
};

// Whether a failed read only means that the tables of the parts are not in this database
// yet (their migrations are not applied): PostgREST answers PGRST205 for a table it does not
// know, Postgres itself 42P01. The course page then shows the course without parts. Any
// other failure is a real one and is not hidden this way.
export function isMissingTable(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

const present = (value: unknown) => value !== null && value !== undefined;

export function buildCourseParts(
  rows: readonly PartRow[],
  stats: readonly PartStatsRow[],
  professors: readonly { id: string; name: string }[],
): CoursePart[] {
  const statsOf = new Map(stats.map((row) => [row.part_id, row]));
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((row) => {
      const linked = new Set(row.course_part_professors.map((link) => link.professor_id));
      // Going through the course's lecturers keeps their order and drops links to ones we cannot show.
      const lecturers = professors.filter((professor) => linked.has(professor.id));
      const stat = statsOf.get(row.id);
      // The API may send numbers as strings.
      const averages: SubjectAverages | null =
        stat && stat.enough_votes && present(stat.difficulty) && present(stat.exam_level) && present(stat.interest)
          ? {
              difficulty: Number(stat.difficulty),
              exam_level: Number(stat.exam_level),
              interest: Number(stat.interest),
            }
          : null;
      // Early: shown from 3 votes but not yet 5. Rounded here so an admin sees what students see.
      const early: SubjectAverages | null =
        stat && !stat.enough_votes && stat.averages_shown && present(stat.difficulty) && present(stat.exam_level) && present(stat.interest)
          ? {
              difficulty: Math.round(Number(stat.difficulty) * 2) / 2,
              exam_level: Math.round(Number(stat.exam_level) * 2) / 2,
              interest: Math.round(Number(stat.interest) * 2) / 2,
            }
          : null;
      return {
        id: row.id,
        name: row.name,
        quarter: row.quarter,
        lecturers: lecturers.map(({ id, name }) => ({ id, name })),
        everyLecturer: professors.length >= 2 && lecturers.length === professors.length,
        votes: stat ? Number(stat.votes) : 0,
        averages,
        early,
        load: averages ? load(averages) : null,
      };
    });
}

// The lecturers the rating dialog offers. A course without parts, or one that is open as a whole (`wholeOpen`:
// its own last quarter has finished): all of the course's lecturers. Otherwise only those who teach an open part,
// also when every part is open already: the database keeps judging part by part until the course's own last
// quarter has finished (a course over Q1 to Q3 with parts in Q1 and Q2), and until then it refuses a lecturer
// without a link to an open part. The course page counts these for its lock and the card lists them, so both
// use this one function and can never disagree.
export function dialogLecturers<L extends { id: string }>(
  professors: L[],
  parts: readonly { id: string; lecturers: readonly { id: string }[] }[],
  closed: Readonly<Record<string, unknown>>,
  wholeOpen: boolean,
): L[] {
  if (parts.length === 0 || wholeOpen) return professors;
  const open = parts.filter((part) => !(part.id in closed));
  return professors.filter((p) => open.some((part) => part.lecturers.some((l) => l.id === p.id)));
}
