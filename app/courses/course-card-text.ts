// The small pieces of text and maths on a course card, kept apart so they are tested.
import type { CourseListEntry } from "@/lib/course-list";
import type { SheetProfessor } from "@/lib/course-sheet";
import { VERDICT_LABELS, type Verdict } from "@/lib/score";

export const RING_RADIUS = 26;
export const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export const VERDICT_COLOURS: Record<Verdict, string> = {
  "hard-well-taught": "#7fd0f7",
  "brace-yourself": "#ff9d8a",
  "smooth-ride": "#8fe0b0",
  "manageable-solo": "#f2b46a",
};

// "Q2", "Q1–Q3" for quarters in a row, "Q1, Q3" when one is skipped: a range would suggest
// the course runs in Q2 as well. Empty for no quarters.
export function quartersText(quarters: readonly number[]): string {
  if (quarters.length === 0) return "";
  const sorted = [...quarters].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return `Q${first}`;
  const inARow = sorted.every((q, i) => i === 0 || q === sorted[i - 1] + 1);
  return inARow ? `Q${first}–Q${last}` : sorted.map((q) => `Q${q}`).join(", ");
}

// One decimal, or a question mark for a number that has too few votes so far.
export function oneDecimal(value: number | null | undefined): string {
  return value === null || value === undefined ? "?" : value.toFixed(1);
}

export function votesText(votes: number): string {
  return `${votes} ${votes === 1 ? "vote" : "votes"}`;
}

// The filled part of the ring: score/10 of the circle, kept between empty and full. Only for
// a score: without one the value circle is left out, as a round line cap would draw a dot
// even for a dash of length 0.
export function ringDash(score: number): string {
  const share = Math.min(Math.max(score / 10, 0), 1);
  return `${(share * RING_LENGTH).toFixed(1)} ${RING_LENGTH.toFixed(1)}`;
}

// What the card shows in place of the score. The combined score needs a professor, so a
// course without a visible one cannot get a score however many votes its subject has.
export function scoreNote(entry: CourseListEntry): string {
  return entry.professor === null ? "No score without a professor" : "Not enough votes yet";
}

// The name a screen reader gives the card. It replaces what the card shows, so it carries
// the same facts: the code, the verdict, the number of votes, the subject load and the
// professor's score as well as the score, and the professor a search found if the card
// names one.
export function cardLabel(entry: CourseListEntry, matched: SheetProfessor | null = null): string {
  const professor = entry.professor?.name ?? "no professor listed";
  const rating =
    entry.score === null
      ? scoreNote(entry).toLowerCase()
      : `difficulty ${entry.score.toFixed(1)} out of 10` +
        (entry.verdict ? `, ${VERDICT_LABELS[entry.verdict].toLowerCase()}` : "");
  const parts = [
    entry.name,
    entry.code,
    `${entry.programme} year ${entry.year}`,
    professor,
    ...(matched ? [`also taught by ${matched.name}`] : []),
    rating,
    votesText(entry.votes),
  ];
  // A number the card shows as "?" is said in words. Without a professor the card shows a
  // dash for the professor's score, and the label has nothing to add.
  const missing: string[] = [];
  const load = entry.sheet.subject.load;
  if (load !== null) parts.push(`subject load ${load.toFixed(1)}`);
  else missing.push("subject load");
  if (entry.professor) {
    const teach = entry.professor.teach;
    if (teach !== null && teach !== undefined) parts.push(`professor ${teach.toFixed(1)}`);
    else missing.push("professor");
  }
  // When the score already says "not enough votes yet" and none of the numbers has enough
  // either, listing them would only say it twice. With some of them shown, the list tells
  // which ones are still waiting.
  const saidAlready = entry.score === null && entry.professor !== null && missing.length === 2;
  if (missing.length > 0 && !saidAlready) parts.push(`not enough votes yet for ${missing.join(" and ")}`);
  return parts.join(", ");
}

export function countText(count: number): string {
  return `${count} ${count === 1 ? "course" : "courses"}`;
}

// Early ratings: a block with 3 or 4 votes shows its averages, rounded to 0.5, with this caption.
export function earlyCaption(votes: number): string {
  return `Early rating · ${votesText(votes)}`;
}

export const EARLY_SCORE_LABEL = "Difficulty · early rating";

// The headline's votes line: the least of the subject's and the professor's votes.
export function earlyScoreVotes(subjectVotes: number, professorVotes: number): number {
  return Math.min(subjectVotes, professorVotes);
}

export function earlyScoreSpeech(professor: string, score: string, votes: number): string {
  return `Early difficulty with ${professor}: ${score} out of 10, higher is harder, from ${votes} votes. The verdict appears at 5 votes.`;
}

// The note of a rank tile whose block is only early: ranks start at 5 votes.
export const RANKED_FROM_NOTE = "Ranked from 5 votes";
