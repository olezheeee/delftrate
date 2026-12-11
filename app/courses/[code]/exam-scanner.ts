// A test feature on the Calculus 1B part page: when to show the "Analyze professor" scanner and what its
// title and progress bar say over its 10 seconds. Pure, so it can be tested without React. It says
// nothing about the professor.
import { partSlug } from "@/lib/part-pages";

export const EXAM_SCANNER_COURSE = "WI1421LR";
export const EXAM_SCANNER_PART = "calculus-1b";

export function showsExamScanner(courseCode: string, partName: string | null): boolean {
  return courseCode === EXAM_SCANNER_COURSE && partName !== null && partSlug(partName) === EXAM_SCANNER_PART;
}

export const SCAN_MS = 10_000;
export const SCAN_TICK_MS = 100;

export const SCAN_PHASES = [
  "Analyzing hidden intentions",
  "Predicting patterns",
  "Adjusting cruelty",
  "Looking at his eyes",
  "Almost done...",
] as const;

export const SCAN_DONE_TITLE = "Analysis complete. Results coming soon.";

// A negative or missing time counts as the start.
function clean(elapsedMs: number): number {
  return Number.isNaN(elapsedMs) || elapsedMs < 0 ? 0 : elapsedMs;
}

export function scanProgress(elapsedMs: number): number {
  return Math.min(1, clean(elapsedMs) / SCAN_MS);
}

export function scanTitle(elapsedMs: number): string {
  const elapsed = clean(elapsedMs);
  if (elapsed >= SCAN_MS) return SCAN_DONE_TITLE;
  return SCAN_PHASES[Math.min(SCAN_PHASES.length - 1, Math.floor(elapsed / (SCAN_MS / SCAN_PHASES.length)))];
}

export function scanDone(elapsedMs: number): boolean {
  return elapsedMs >= SCAN_MS;
}
