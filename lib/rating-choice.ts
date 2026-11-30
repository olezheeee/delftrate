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
  // Only passed on a course taught in parallel; left out, the signature is what it always was.
  best?: string | null,
): string {
  const lecturers = lecturerIds.filter((id) => chosen.has(id)).sort().join(",");
  const base =
    !parts || parts.ids.length === 0
      ? lecturers
      : `${lecturers}|${parts.ids.filter((id) => parts.chosen.has(id)).sort().join(",")}`;
  return best === undefined ? base : `${base}|best:${best ?? ""}`;
}

// The best lecturer the dialog starts with: the saved one if still listed, else the only lecturer.
export function initialBest(lecturerIds: readonly string[], saved: string | null): string | null {
  if (saved !== null && lecturerIds.includes(saved)) return saved;
  return lecturerIds.length === 1 ? lecturerIds[0] : null;
}

// The further lecturers the student starts with: those already rated, apart from the best one,
// which has its own choice.
export function initialOwn(lecturerIds: readonly string[], rated: Iterable<string>, best: string | null): Set<string> {
  const ratedIds = new Set(rated);
  return new Set(lecturerIds.filter((id) => ratedIds.has(id) && id !== best));
}

// The lecturers to rate on a course taught in parallel: nothing until a best lecturer is chosen,
// then the best one and the student's own.
export function parallelChoice(best: string | null, own: ReadonlySet<string>): Set<string> {
  return best === null ? new Set() : new Set([...own, best]);
}

// A copy of the choice without one lecturer, so the original is never changed.
export function withoutLecturer(own: ReadonlySet<string>, id: string): Set<string> {
  const copy = new Set(own);
  copy.delete(id);
  return copy;
}

// The best lecturer as it stands against the lecturers listed now. After a reload an admin may have
// removed the one the student picked; keeping it would post a best lecturer the server refuses, while
// no radio shows it as chosen. So it counts as not chosen until the student picks again.
export function currentBest(lecturerIds: readonly string[], best: string | null): string | null {
  return best !== null && lecturerIds.includes(best) ? best : null;
}

// The further lecturers after the best lecturer moves from `previous` to `next`. The new best leaves
// them, since it is never in both. The previous best joins them when the student has rated it (now or
// before), so those values stay ticked, on screen and in the post instead of vanishing without a word;
// the student can still untick it.
export function switchBest(
  own: ReadonlySet<string>,
  previous: string | null,
  next: string,
  hasValues: (id: string) => boolean,
): Set<string> {
  const result = withoutLecturer(own, next);
  if (previous !== null && previous !== next && hasValues(previous)) result.add(previous);
  return result;
}
