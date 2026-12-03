// The words on the Rate button and the dialog's submit button, and when a student counts as having
// rated. Kept apart from CourseCard so they can be tested without React.
import type { OwnRating } from "@/lib/rating";

// On a part page `own` was already narrowed to that part, so only the part itself counts there:
// a rated lecturer alone does not make the part "rated". On the page of a course with parts
// (`partIds`, empty for a course without them) only rated parts count, as on the calendar's
// tiles: a whole-course rating from before the course was split, or a lecturer, does not. There
// the course counts as rated only when every open part is (`closed` holds the parts that are not
// open yet): a part that opened after the student rated the others glows on the calendar, so the
// button must say Rate for it too. With no part open yet, any rated part counts, as before. On
// the page of a course without parts anything saved counts.
export function hasSavedRating(
  own: OwnRating,
  partPage: boolean,
  partIds: readonly string[],
  closed: Readonly<Record<string, unknown>> = {},
): boolean {
  if (partPage) return Object.keys(own.parts).length > 0;
  if (partIds.length > 0) {
    const open = partIds.filter((id) => !(id in closed));
    if (open.length === 0) return partIds.some((id) => own.parts[id] !== undefined);
    return open.every((id) => own.parts[id] !== undefined);
  }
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

// The line under the Rate button and the dialog's submit button. True to the privacy page: on the
// site others see only averages and how many votes each value got, never one student's rating.
// "On the site" because the database maintainers have technical access.
export const ANONYMOUS_NOTE = "Anonymous on the site: others see only averages and vote counts.";

// The dialog's line when nothing differs from the saved rating. `unratedOpen` names the open parts the student
// has neither rated nor ticked: a part that opened after the saved rating starts unticked (the student may not
// have taken it), so the line names it instead of saying that there is nothing to do.
export function savedStatusText(unratedOpen: readonly string[]): string {
  if (unratedOpen.length === 0) return "This is your saved rating. Move a slider to change it.";
  const one = unratedOpen.length === 1;
  const list = one ? unratedOpen[0] : `${unratedOpen.slice(0, -1).join(", ")} and ${unratedOpen[unratedOpen.length - 1]}`;
  return `This is your saved rating. Tick ${list} to rate ${one ? "it" : "them"} too.`;
}
