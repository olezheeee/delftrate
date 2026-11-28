// The details behind one rating row of the course card: the grade distribution and the
// trend of the average. Pure helpers, no React and no database here (vote-details.test.ts).
import type { Scale } from "./dial";
import { loadColour, teachColour } from "./calendar";

export const SUBJECT_BLOCK = "subject";

/** A row of the database function course_vote_distribution(): votes per whole value 0..10. */
export type DistributionRow = { professor_id: string | null; criterion: string; value: number; votes: number };
/** A row of course_vote_trend(): the running average at the end of a month. month is "YYYY-MM-DD", the first day. */
export type TrendRow = { professor_id: string | null; criterion: string; month: string; average: number; votes: number };
/** share is the part of all votes of the criterion, 0 to 1. */
export type DistributionBar = { value: number; votes: number; share: number };
export type TrendPoint = { month: string; average: number; votes: number };
export type CriterionDetails = { total: number; distribution: DistributionBar[]; trend: TrendPoint[] };
/** By block (SUBJECT_BLOCK or a professor id), then by criterion key ("difficulty", "engagement", ...). */
export type CourseVoteDetails = Record<string, Record<string, CriterionDetails>>;

const VALUES = 11;

export function detailsFromRows(
  distribution: readonly DistributionRow[],
  trend: readonly TrendRow[],
): CourseVoteDetails {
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
        trend: [],
      };
    }
  }
  for (const row of trend) {
    const entry = result[row.professor_id ?? SUBJECT_BLOCK]?.[row.criterion];
    if (entry) entry.trend.push({ month: row.month, average: row.average, votes: row.votes });
  }
  for (const criteria of Object.values(result)) {
    for (const entry of Object.values(criteria)) entry.trend.sort((a, b) => a.month.localeCompare(b.month));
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2025-03-01" -> "Mar 2025", read from the text so the time zone cannot change it. */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-");
  const name = MONTHS[Number(m) - 1];
  return name ? `${name} ${year}` : month;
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

// The distance between two gridlines of the trend for a range this tall.
function tickStep(span: number): number {
  return span <= 4 ? 1 : span <= 8 ? 2 : 5;
}

/**
 * The y range of the trend: one below the lowest average to one above the highest, in whole
 * numbers, inside 0..10 and at least 3 units tall. It is then widened until its height is a
 * whole number of gridline steps, so the top of the range always gets its gridline and label.
 */
export function trendDomain(points: readonly TrendPoint[]): { min: number; max: number } {
  if (points.length === 0) return { min: 0, max: 10 };
  const averages = points.map((p) => p.average);
  let min = Math.max(0, Math.floor(Math.min(...averages)) - 1);
  let max = Math.min(10, Math.ceil(Math.max(...averages)) + 1);
  while (max - min < 3) {
    if (max < 10) max += 1;
    if (max - min < 3 && min > 0) min -= 1;
  }
  while ((max - min) % tickStep(max - min) !== 0) {
    if (min > 0) min -= 1;
    else max += 1;
  }
  return { min, max };
}

/** The whole numbers from min to max to draw gridlines at: at most 5 of them, both ends included. */
export function yTicks(domain: { min: number; max: number }): number[] {
  const step = tickStep(domain.max - domain.min);
  const ticks: number[] = [];
  for (let v = domain.min; v < domain.max; v += step) ticks.push(v);
  ticks.push(domain.max);
  return ticks;
}

/**
 * The months to label under the trend, by the x of each point: always the last, and from the
 * first on every month at least minGap away from the label before it and from the last. The
 * points sit by their real distance in time, so two months next to each other in the list can
 * be next to each other on screen; picking by position would let their labels overlap.
 */
export function labelIndices(xs: readonly number[], minGap: number): number[] {
  if (xs.length === 0) return [];
  const last = xs.length - 1;
  const picked: number[] = [];
  for (let i = 0; i < last; i++) {
    const before = picked.length > 0 ? xs[picked[picked.length - 1]] : -Infinity;
    if (xs[i] - before >= minGap && xs[last] - xs[i] >= minGap) picked.push(i);
  }
  picked.push(last);
  return picked;
}

/** A function that maps a value of the domain onto the range (a flat domain maps to the middle). */
export function linearScale(domain: [number, number], range: [number, number]): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  return (value) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((value - d0) / (d1 - d0)) * (r1 - r0));
}

/** An SVG path through the points, coordinates rounded to 2 decimals. */
export function linePath(points: readonly { x: number; y: number }[]): string {
  const round = (n: number) => Math.round(n * 100) / 100;
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" ");
}

/** The whole number of the month, to place months by their real distance. */
export function monthNumber(month: string): number {
  const [year, m] = month.split("-");
  return Number(year) * 12 + Number(m) - 1;
}

/** The index of the x closest to a position, or -1 for none. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = -1;
  let distance = Infinity;
  xs.forEach((value, i) => {
    const d = Math.abs(value - x);
    if (d < distance) {
      distance = d;
      best = i;
    }
  });
  return best;
}
