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

// The key under which a lecturer's value is kept. It stays when the lecturer is unticked.
export function lecturerKey(id: string, criterion: string): string {
  return `${id}:${criterion}`;
}

// The keys to rate: the subject, then three per chosen lecturer in the order of the course.
export function keysToRate(lecturerIds: readonly string[], chosen: ReadonlySet<string>): string[] {
  return [
    ...SUBJECT_CRITERIA.map((criterion) => criterion.key as string),
    ...lecturerIds
      .filter((id) => chosen.has(id))
      .flatMap((id) => PROFESSOR_CRITERIA.map((criterion) => lecturerKey(id, criterion.key))),
  ];
}

export function ratingProgress(
  lecturerIds: readonly string[],
  chosen: ReadonlySet<string>,
  rating: Readonly<Record<string, number>>,
) {
  const keys = keysToRate(lecturerIds, chosen);
  const rated = keys.filter((key) => rating[key] !== undefined).length;
  const picked = lecturerIds.some((id) => chosen.has(id));
  // A rating needs at least one lecturer, because submit_rating refuses one without a professor.
  // Until one is chosen, the three criteria of one lecturer count as still to rate, so the strip
  // never looks full while the rating cannot be finished. A course with no lecturers never completes.
  const needsChoice = !picked;
  const total = keys.length + (needsChoice ? PROFESSOR_CRITERIA.length : 0);
  const complete = rated === total && !needsChoice;
  return { rated, total, left: total - rated, complete, needsChoice };
}

// The chosen lecturers as they stand, so a posted rating is only "ready" for the same choice.
export function choiceSignature(lecturerIds: readonly string[], chosen: ReadonlySet<string>): string {
  return lecturerIds.filter((id) => chosen.has(id)).sort().join(",");
}
