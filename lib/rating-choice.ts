// Which lecturers a student rates, and how many dials that leaves. Pure functions, so the
// counting can be tested without the dialog.
import { PROFESSOR_CRITERIA, SUBJECT_CRITERIA } from "@/lib/course-sheet";

// A course with exactly one lecturer has nothing to choose, so that lecturer starts chosen.
export function initialChoice(lecturerIds: readonly string[]): Set<string> {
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
  const total = keys.length;
  const picked = lecturerIds.some((id) => chosen.has(id));
  // A course with lecturers needs at least one of them, or the rating says nothing about teaching.
  const complete = rated === total && (lecturerIds.length === 0 || picked);
  return { rated, total, left: total - rated, complete };
}

// The chosen lecturers as they stand, so a posted rating is only "ready" for the same choice.
export function choiceSignature(lecturerIds: readonly string[], chosen: ReadonlySet<string>): string {
  return lecturerIds.filter((id) => chosen.has(id)).sort().join(",");
}
