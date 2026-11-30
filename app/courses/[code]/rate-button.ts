// The words on the Rate button and the dialog's submit button, and when a student counts as having
// rated. Kept apart from CourseCard so they can be tested without React.
import type { OwnRating } from "@/lib/rating";

// On a part page `own` was already narrowed to that part, so only the part itself counts there:
// a rated lecturer alone does not make the part "rated". On the page of a course with parts
// (`partIds`, empty for a course without them) only a rated part counts, as on the calendar's
// tiles: a whole-course rating from before the course was split, or a lecturer, does not. On
// the page of a course without parts anything saved counts.
export function hasSavedRating(own: OwnRating, partPage: boolean, partIds: readonly string[]): boolean {
  if (partPage) return Object.keys(own.parts).length > 0;
  if (partIds.length > 0) return partIds.some((id) => own.parts[id] !== undefined);
  return own.subject !== null || Object.keys(own.parts).length > 0 || Object.keys(own.professors).length > 0;
}

export function rateButtonText(saved: boolean, partPage: boolean): { label: string; ariaLabel: string } {
  const what = partPage ? "part" : "course";
  return saved
    ? { label: "Change", ariaLabel: `Change your rating of this ${what}` }
    : { label: "Rate", ariaLabel: `Rate this ${what}` };
}

export function submitButtonText(pending: boolean, saved: boolean): string {
  if (pending) return "Saving…";
  return saved ? "Update rating" : "Post rating";
}
