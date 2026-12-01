// Pure helpers for the manual-votes editor and the hide switch: the criteria, the strict
// input checks used by the Server Actions, and the grouping of the stored rows.

export type Criterion =
  | "difficulty"
  | "exam_level"
  | "interest"
  | "engagement"
  | "understanding"
  | "approachability";

export const CRITERIA: ReadonlyArray<{ key: Criterion; label: string; professor: boolean }> = [
  { key: "difficulty", label: "Difficulty", professor: false },
  { key: "exam_level", label: "Exam level", professor: false },
  { key: "interest", label: "Interest", professor: false },
  { key: "engagement", label: "Engagement", professor: true },
  { key: "understanding", label: "Understanding", professor: true },
  { key: "approachability", label: "Approachability", professor: true },
];

export const MAX_COUNT = 50;
export const MAX_VALUE = 10;

export type ManualVoteInput = {
  courseId: string;
  professorId: string | null;
  /** A part of the course, for the subject criteria of that part only. Null: the course as a whole. */
  partId: string | null;
  criterion: Criterion;
  value: number;
  /** The stored count the editor showed. The database refuses the write when it changed since. */
  expectedCount: number;
  count: number;
};

export type ManualVoteRow = {
  professor_id: string | null;
  /** Set on the rows of part_manual_votes; missing or null on the rows of manual_votes. */
  part_id?: string | null;
  criterion: string;
  value: number;
  count: number;
};

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function isUuid(x: unknown): x is string {
  return typeof x === "string" && UUID.test(x);
}

function isIntIn(x: unknown, min: number, max: number): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
}

export function parseManualVoteInput(input: unknown): Parsed<ManualVoteInput> {
  if (!isRecord(input)) return { ok: false, error: "The request is not valid." };
  if (!isUuid(input.courseId)) return { ok: false, error: "The course is not valid." };
  const criterion = CRITERIA.find((c) => c.key === input.criterion);
  if (!criterion) return { ok: false, error: "The criterion is not valid." };
  const hasProfessor = input.professorId !== undefined && input.professorId !== null;
  if (criterion.professor) {
    if (!isUuid(input.professorId)) return { ok: false, error: "The professor is not valid." };
  } else if (hasProfessor) {
    return { ok: false, error: "This criterion has no professor." };
  }
  // Only the subject criteria exist per part; a lecturer is rated per course.
  const hasPart = input.partId !== undefined && input.partId !== null;
  if (hasPart) {
    if (criterion.professor) return { ok: false, error: "This criterion has no part." };
    if (!isUuid(input.partId)) return { ok: false, error: "The part is not valid." };
  }
  if (!isIntIn(input.value, 0, MAX_VALUE)) {
    return { ok: false, error: `The value must be a whole number from 0 to ${MAX_VALUE}.` };
  }
  if (!isIntIn(input.count, 0, MAX_COUNT)) {
    return { ok: false, error: `The number of votes must be a whole number from 0 to ${MAX_COUNT}.` };
  }
  if (!isIntIn(input.expectedCount, 0, MAX_COUNT)) {
    return { ok: false, error: "The current number of votes is missing. Reload the page." };
  }
  return {
    ok: true,
    data: {
      courseId: input.courseId,
      professorId: criterion.professor ? (input.professorId as string) : null,
      partId: hasPart ? (input.partId as string) : null,
      criterion: criterion.key,
      value: input.value,
      expectedCount: input.expectedCount,
      count: input.count,
    },
  };
}

export function parseHiddenInput(input: unknown): Parsed<{ professorId: string; hidden: boolean }> {
  if (!isRecord(input)) return { ok: false, error: "The request is not valid." };
  if (!isUuid(input.professorId)) return { ok: false, error: "The professor is not valid." };
  if (typeof input.hidden !== "boolean") return { ok: false, error: "The setting is not valid." };
  return { ok: true, data: { professorId: input.professorId, hidden: input.hidden } };
}

/** Key of one editor: the professor, the part or "subject" (the course as a whole), and the criterion. */
export function voteKey(professorId: string | null, criterion: string, partId: string | null = null): string {
  return `${professorId ?? (partId ? `part-${partId}` : "subject")}:${criterion}`;
}

/** Per (professor, part or neither, criterion): a map from value to count. Zero counts are left out. */
export function groupManualVotes(rows: ManualVoteRow[]): Map<string, Map<number, number>> {
  const grouped = new Map<string, Map<number, number>>();
  for (const row of rows) {
    if (row.count <= 0) continue;
    const key = voteKey(row.professor_id, row.criterion, row.part_id ?? null);
    let counts = grouped.get(key);
    if (!counts) {
      counts = new Map();
      grouped.set(key, counts);
    }
    counts.set(row.value, row.count);
  }
  return grouped;
}

/** The number of manual votes in one map. */
export function manualTotal(counts: ReadonlyMap<number, number>): number {
  let total = 0;
  for (const n of counts.values()) total += n;
  return total;
}

/** The unsaved drafts that differ from what is stored, sorted by value. A missing stored count is 0. */
export function changedDrafts(
  stored: ReadonlyMap<number, number>,
  drafts: ReadonlyMap<number, number>,
): Array<[number, number]> {
  return [...drafts.entries()]
    .filter(([value, count]) => count !== (stored.get(value) ?? 0))
    .sort((a, b) => a[0] - b[0]);
}

/** The value an editor opens on: the stored value with the most votes (the lowest on a tie), else 5. */
export function startValue(stored: ReadonlyMap<number, number>): number {
  let best: number | null = null;
  let bestCount = 0;
  for (const [value, count] of stored) {
    if (count > bestCount || (count === bestCount && best !== null && count > 0 && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best ?? 5;
}

/**
 * The drafts after a save of `value` was refused because another admin changed its stored
 * count to `current`: the admin's draft stays as an unsaved value, unless it now equals the
 * stored count, then there is nothing left to save.
 */
export function draftsAfterConflict(
  drafts: ReadonlyMap<number, number>,
  value: number,
  current: number,
): Map<number, number> {
  const next = new Map(drafts);
  if (next.get(value) === current) next.delete(value);
  return next;
}

/** The sentence that lists the editors with unsaved votes, or null when there are none. */
export function unsavedNotice(labels: readonly string[]): string | null {
  if (labels.length === 0) return null;
  const list =
    labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `Manual votes not saved yet: ${list}.`;
}
