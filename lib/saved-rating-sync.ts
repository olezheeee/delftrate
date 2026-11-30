// What the rating dialog starts from, and when it starts again from the saved rating. No database.
//
// The card copies the student's saved rating into its own state once. With cacheComponents a page the student
// left stays mounted, hidden, and gets new server data when they come back to it. On a course whose parts
// have pages of their own the lecturer ratings and the best lecturer vote are shared: after rating on the
// Calculus 1B page, the 1A page comes back with the new saved values, while its state still holds the old
// ones. Posting from there would write the old values back and move the vote, so the state follows the
// saved rating whenever it changes (followSavedRating).
//
// On a course with parts the course-level subject row is the mean of the student's parts, written by the
// database. The dialog rates the parts, never that row, so everything here leaves it out (`hasParts`): after
// posting, the new mean would otherwise look like a saved value the dialog does not show, and the card would
// start again, clearing "Your rating is saved." and ticking lecturers the student left out.
import { initialBest, initialChoice, initialOwn, initialPartChoice } from "./rating-choice";
import { startingValues, type OwnRating } from "./rating";

// The state of the dialog that comes from the saved rating.
export type DialogState = {
  rating: Record<string, number>;
  best: string | null;
  chosen: Set<string>;
  chosenParts: Set<string>;
};

// The saved rating as the dialog of this course sees it: on a course with parts without the course-level
// subject (the mean of the parts), which the dialog never holds.
function asRated(own: OwnRating, hasParts: boolean): OwnRating {
  return hasParts && own.subject !== null ? { ...own, subject: null } : own;
}

// The dialog as it opens for this saved rating: the saved values, the saved best lecturer (when this page
// offers it) and the lecturers and parts rated before ticked.
export function dialogStart(
  own: OwnRating,
  lecturerIds: readonly string[],
  partIds: readonly string[],
  parallel: boolean,
  hasParts = false,
): DialogState {
  const rated = Object.keys(own.professors);
  const best = initialBest(lecturerIds, own.best);
  return {
    rating: startingValues(asRated(own, hasParts)),
    best: parallel ? best : null,
    chosen: parallel ? initialOwn(lecturerIds, rated, best) : initialChoice(lecturerIds, rated),
    chosenParts: initialPartChoice(partIds, Object.keys(own.parts)),
  };
}

// The saved rating as one string, the same whatever order the server lists it in: the subject (not on a
// course with parts), the part ratings, the lecturer values and the best lecturer vote.
export function savedRatingSignature(saved: OwnRating, hasParts = false): string {
  const own = asRated(saved, hasParts);
  const values = (record: Record<string, number>) => Object.keys(record).sort().map((key) => [key, record[key]]);
  const each = (record: Record<string, Record<string, number>>) =>
    Object.keys(record)
      .sort()
      .map((key) => [key, values(record[key])]);
  return JSON.stringify({
    subject: own.subject === null ? null : values(own.subject),
    parts: each(own.parts),
    professors: each(own.professors),
    best: own.best,
  });
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

function sameState(a: DialogState, b: DialogState): boolean {
  const keys = Object.keys(a.rating);
  return (
    a.best === b.best &&
    sameSet(a.chosen, b.chosen) &&
    sameSet(a.chosenParts, b.chosenParts) &&
    keys.length === Object.keys(b.rating).length &&
    keys.every((key) => a.rating[key] === b.rating[key])
  );
}

// The state to start again from after the saved rating changed from `previous` to `next`, or null to keep
// `current`. Kept when:
// - the saved rating did not change;
// - the state already shows every saved value and the saved best lecturer, as after posting from this page
//   (starting again would only tick lecturers the student left out and lose "Your rating is saved.");
// - the dialog is open with edits of the student's own, which are not thrown away under their hands.
export function followSavedRating({
  previous,
  next,
  current,
  dialogOpen,
  lecturerIds,
  partIds,
  parallel,
  hasParts = false,
}: {
  previous: OwnRating;
  next: OwnRating;
  current: DialogState;
  dialogOpen: boolean;
  lecturerIds: readonly string[];
  partIds: readonly string[];
  parallel: boolean;
  // Whether the course has parts (also on a part's page); the course-level subject is then left out.
  hasParts?: boolean;
}): DialogState | null {
  if (savedRatingSignature(previous, hasParts) === savedRatingSignature(next, hasParts)) return null;
  const start = dialogStart(next, lecturerIds, partIds, parallel, hasParts);
  const showsSaved =
    current.best === start.best && Object.entries(start.rating).every(([key, value]) => current.rating[key] === value);
  if (showsSaved) return null;
  if (dialogOpen && !sameState(current, dialogStart(previous, lecturerIds, partIds, parallel, hasParts))) return null;
  return start;
}
