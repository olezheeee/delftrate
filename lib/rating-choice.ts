// Which lecturers a student rates, and how many ratings that leaves. Pure functions, so the
// counting can be tested without the dialog.
import { PROFESSOR_CRITERIA, SUBJECT_CRITERIA } from "@/lib/course-sheet";

// Lecturers the student already rated start chosen, so editing a rating shows it as it was.
// Otherwise a course with exactly one lecturer has nothing to choose, so that lecturer starts chosen.
export function initialChoice(lecturerIds: readonly string[], rated: Iterable<string> = []): Set<string> {
  const ratedIds = new Set(rated);
  const already = lecturerIds.filter((id) => ratedIds.has(id));
  if (already.length > 0) return new Set(already);
  return new Set(lecturerIds.length === 1 ? lecturerIds : []);
}

// The key under which a part's subject value is kept in the dialog.
export function partKey(partId: string, criterion: string): string {
  return `part:${partId}:${criterion}`;
}

// The parts of a course in its order, and which of them the student rates.
export type PartChoice = { ids: readonly string[]; chosen: ReadonlySet<string> };

// Parts the student already rated start chosen, in course order. Otherwise nothing is chosen
// for the student, except on a course with exactly one part: the course data asks for at least
// two, but the database allows one (an admin may remove the others), and one part leaves
// nothing to choose, as with a single lecturer.
export function initialPartChoice(partIds: readonly string[], rated: Iterable<string> = []): Set<string> {
  const ratedIds = new Set(rated);
  const already = partIds.filter((id) => ratedIds.has(id));
  if (already.length > 0) return new Set(already);
  return new Set(partIds.length === 1 ? partIds : []);
}

// The key under which a lecturer's value is kept. It stays when the lecturer is unticked.
export function lecturerKey(id: string, criterion: string): string {
  return `${id}:${criterion}`;
}

// The keys to rate: the subject (once, or per chosen part in course order), then three per chosen lecturer.
export function keysToRate(
  lecturerIds: readonly string[],
  chosen: ReadonlySet<string>,
  parts?: PartChoice,
): string[] {
  const subjectKeys =
    parts && parts.ids.length > 0
      ? parts.ids
          .filter((id) => parts.chosen.has(id))
          .flatMap((id) => SUBJECT_CRITERIA.map((criterion) => partKey(id, criterion.key)))
      : SUBJECT_CRITERIA.map((criterion) => criterion.key as string);
  return [
    ...subjectKeys,
    ...lecturerIds
      .filter((id) => chosen.has(id))
      .flatMap((id) => PROFESSOR_CRITERIA.map((criterion) => lecturerKey(id, criterion.key))),
  ];
}

export function ratingProgress(
  lecturerIds: readonly string[],
  chosen: ReadonlySet<string>,
  rating: Readonly<Record<string, number>>,
  parts?: PartChoice,
) {
  const keys = keysToRate(lecturerIds, chosen, parts);
  const rated = keys.filter((key) => rating[key] !== undefined).length;
  const picked = lecturerIds.some((id) => chosen.has(id));
  // A rating needs at least one lecturer, because submit_rating refuses one without a professor.
  // Until one is chosen, the three criteria of one lecturer count as still to rate, so the strip
  // never looks full while the rating cannot be finished. A course with no lecturers never completes.
  const needsChoice = !picked;
  // The same for parts: a course with parts needs at least one part rated.
  const needsPart = !!parts && parts.ids.length > 0 && !parts.ids.some((id) => parts.chosen.has(id));
  const total =
    keys.length + (needsChoice ? PROFESSOR_CRITERIA.length : 0) + (needsPart ? SUBJECT_CRITERIA.length : 0);
  const complete = rated === total && !needsChoice && !needsPart;
  return { rated, total, left: total - rated, complete, needsChoice, needsPart };
}

// The chosen lecturers (and parts) as they stand, so a posted rating is only "ready" for the same choice.
export function choiceSignature(
  lecturerIds: readonly string[],
  chosen: ReadonlySet<string>,
  parts?: PartChoice,
): string {
  const lecturers = lecturerIds.filter((id) => chosen.has(id)).sort().join(",");
  if (!parts || parts.ids.length === 0) return lecturers;
  return `${lecturers}|${parts.ids.filter((id) => parts.chosen.has(id)).sort().join(",")}`;
}
