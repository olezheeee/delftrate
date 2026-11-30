// What the rating dialog starts from, and when it starts again from the saved rating. No database.
//
// The card copies the student's saved rating into its own state once. With cacheComponents a page the student
// left stays mounted, hidden, and gets new server data when they come back to it. On a course whose parts
// have pages of their own the lecturer ratings and the best lecturer vote are shared: after rating on the
// Calculus 1B page, the 1A page comes back with the new saved values, while its state still holds the old
// ones. Posting from there would write the old values back and move the vote, so the state follows the
// saved rating whenever it changes (followSavedRating).
import { initialBest, initialChoice, initialOwn, initialPartChoice } from "./rating-choice";
import { startingValues, type OwnRating } from "./rating";

// The state of the dialog that comes from the saved rating.
export type DialogState = {
  rating: Record<string, number>;
  best: string | null;
  chosen: Set<string>;
  chosenParts: Set<string>;
};

// The dialog as it opens for this saved rating: the saved values, the saved best lecturer (when this page
// offers it) and the lecturers and parts rated before ticked.
export function dialogStart(
  own: OwnRating,
  lecturerIds: readonly string[],
  partIds: readonly string[],
  parallel: boolean,
): DialogState {
  const rated = Object.keys(own.professors);
  const best = initialBest(lecturerIds, own.best);
  return {
    rating: startingValues(own),
    best: parallel ? best : null,
    chosen: parallel ? initialOwn(lecturerIds, rated, best) : initialChoice(lecturerIds, rated),
    chosenParts: initialPartChoice(partIds, Object.keys(own.parts)),
  };
}

// The saved rating as one string, the same whatever order the server lists it in: the subject, the part
// ratings, the lecturer values and the best lecturer vote.
export function savedRatingSignature(own: OwnRating): string {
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
}: {
  previous: OwnRating;
  next: OwnRating;
  current: DialogState;
  dialogOpen: boolean;
  lecturerIds: readonly string[];
  partIds: readonly string[];
  parallel: boolean;
}): DialogState | null {
  if (savedRatingSignature(previous) === savedRatingSignature(next)) return null;
  const start = dialogStart(next, lecturerIds, partIds, parallel);
  const showsSaved =
    current.best === start.best && Object.entries(start.rating).every(([key, value]) => current.rating[key] === value);
  if (showsSaved) return null;
  if (dialogOpen && !sameState(current, dialogStart(previous, lecturerIds, partIds, parallel))) return null;
  return start;
}
