// The details behind one rating row of the course card: the grade distribution. (The trend of
// the average was cancelled for now: it could give away one student's rating; its code is in
// commit 5310659.) Pure helpers, no React and no database here (vote-details.test.ts).
import type { Scale } from "./dial";
import { loadColour, teachColour } from "./calendar";

export const SUBJECT_BLOCK = "subject";

/** A row of the database function course_vote_distribution(): votes per whole value 0..10. */
export type DistributionRow = { professor_id: string | null; criterion: string; value: number; votes: number };
/** share is the part of all votes of the criterion, 0 to 1. */
export type DistributionBar = { value: number; votes: number; share: number };
export type CriterionDetails = { total: number; distribution: DistributionBar[] };
/** By block (SUBJECT_BLOCK or a professor id), then by criterion key ("difficulty", "engagement", ...). */
export type CourseVoteDetails = Record<string, Record<string, CriterionDetails>>;

const VALUES = 11;

export function detailsFromRows(distribution: readonly DistributionRow[]): CourseVoteDetails {
  const votesBy: Record<string, Record<string, number[]>> = {};
  for (const row of distribution) {
    const block = row.professor_id ?? SUBJECT_BLOCK;
    const counts = ((votesBy[block] ??= {})[row.criterion] ??= new Array<number>(VALUES).fill(0));
    if (Number.isInteger(row.value) && row.value >= 0 && row.value < VALUES) counts[row.value] += row.votes;
  }
  const result: CourseVoteDetails = {};
  for (const [block, criteria] of Object.entries(votesBy)) {
    result[block] = {};
    for (const [criterion, counts] of Object.entries(criteria)) {
      const total = counts.reduce((sum, n) => sum + n, 0);
      result[block][criterion] = {
        total,
        distribution: counts.map((votes, value) => ({ value, votes, share: total === 0 ? 0 : votes / total })),
      };
    }
  }
  return result;
}

/** The details of one criterion of one block, or null when there are none. */
export function detailsFor(details: CourseVoteDetails, block: string, criterion: string): CriterionDetails | null {
  return details[block]?.[criterion] ?? null;
}

/** "hardness" for difficulty and exam level (higher is harder), "quality" for the rest. */
export function scaleFor(criterion: string): Scale {
  return criterion === "difficulty" || criterion === "exam_level" ? "hardness" : "quality";
}

/** The calendar colour of a value: loadColour for "hardness", teachColour for "quality". */
export function scaleColour(value: number, scale: Scale): string {
  return scale === "hardness" ? loadColour(value) : teachColour(value);
}

/** A share as a whole percent, "42%". */
export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** "1 vote", "12 votes". */
export function votesLabel(votes: number): string {
  return `${votes} ${votes === 1 ? "vote" : "votes"}`;
}

/** The index of the tallest bar (the first when tied), or -1 when nobody voted. */
export function tallestIndex(bars: readonly DistributionBar[]): number {
  let best = -1;
  let most = 0;
  bars.forEach((bar, i) => {
    if (bar.votes > most) {
      most = bar.votes;
      best = i;
    }
  });
  return best;
}
