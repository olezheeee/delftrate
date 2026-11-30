import { describe, expect, it } from "vitest";
import type { OwnRating } from "./rating";
import { dialogStart, followSavedRating, savedRatingSignature, type DialogState } from "./saved-rating-sync";

const part = { difficulty: 4, exam_level: 5, interest: 6 };
const teach = (value: number) => ({ engagement: value, understanding: value, approachability: value });
const lecturerIds = ["a", "b", "c"];
const partIds = ["p1"];
// The Calculus 1A page before the student rated again on the 1B page: lecturers a and b, a the best.
const before: OwnRating = { subject: null, parts: { p1: part }, professors: { a: teach(5), b: teach(6) }, best: "a" };
// After rating on the 1B page: new values for a and b, and b is now the best lecturer.
const after: OwnRating = { ...before, professors: { a: teach(8), b: teach(9) }, best: "b" };

const follow = (over: { previous?: OwnRating; next?: OwnRating; current?: DialogState; dialogOpen?: boolean } = {}) =>
  followSavedRating({
    previous: before,
    next: after,
    current: dialogStart(before, lecturerIds, partIds, true),
    dialogOpen: false,
    lecturerIds,
    partIds,
    parallel: true,
    ...over,
  });

describe("dialogStart", () => {
  it("starts from the saved values, the saved best lecturer and the further lecturers rated before", () => {
    const start = dialogStart(before, lecturerIds, partIds, true);
    expect(start.rating["a:engagement"]).toBe(5);
    expect(start.rating["part:p1:interest"]).toBe(6);
    expect(start.best).toBe("a");
    expect([...start.chosen]).toEqual(["b"]);
    expect([...start.chosenParts]).toEqual(["p1"]);
  });

  it("has no best lecturer on a course not taught in parallel, and ticks every lecturer rated before", () => {
    const start = dialogStart(before, lecturerIds, partIds, false);
    expect(start.best).toBeNull();
    expect([...start.chosen]).toEqual(["a", "b"]);
  });

  it("offers no best lecturer that the page does not list", () => {
    expect(dialogStart({ ...before, best: "elsewhere" }, lecturerIds, partIds, true).best).toBeNull();
  });
});

describe("savedRatingSignature", () => {
  it("is the same whatever order the server lists the rating in", () => {
    const reordered: OwnRating = { ...before, professors: { b: teach(6), a: teach(5) } };
    expect(savedRatingSignature(reordered)).toBe(savedRatingSignature(before));
  });

  it("changes with a lecturer value, the best lecturer vote or a part rating", () => {
    const signature = savedRatingSignature(before);
    expect(savedRatingSignature({ ...before, professors: { ...before.professors, a: teach(7) } })).not.toBe(signature);
    expect(savedRatingSignature({ ...before, best: "b" })).not.toBe(signature);
    expect(savedRatingSignature({ ...before, parts: { p1: { ...part, interest: 1 } } })).not.toBe(signature);
  });
});

describe("followSavedRating", () => {
  it("keeps the state while the saved rating has not changed", () => {
    expect(follow({ next: { ...before } })).toBeNull();
  });

  it("starts again from the new saved values and best lecturer after rating on another part's page", () => {
    const next = follow();
    expect(next).toEqual(dialogStart(after, lecturerIds, partIds, true));
    expect(next?.rating["a:engagement"]).toBe(8);
    expect(next?.best).toBe("b");
  });

  it("drops a closed dialog's unposted edits, which were made on the old values", () => {
    const current = dialogStart(before, lecturerIds, partIds, true);
    current.rating["a:engagement"] = 2;
    expect(follow({ current })?.rating["a:engagement"]).toBe(8);
  });

  it("starts again in an open dialog the student has not touched", () => {
    expect(follow({ dialogOpen: true })).toEqual(dialogStart(after, lecturerIds, partIds, true));
  });

  it("keeps the edits in an open dialog", () => {
    const current = dialogStart(before, lecturerIds, partIds, true);
    current.rating["a:engagement"] = 2;
    expect(follow({ current, dialogOpen: true })).toBeNull();
  });

  it("keeps the state after posting from this page, which already shows what was saved", () => {
    // Posted a and b with the new values and b as the best lecturer, leaving out c that was rated before.
    const rated: OwnRating = { ...after, professors: { ...after.professors, c: teach(3) } };
    const current: DialogState = {
      rating: dialogStart(rated, lecturerIds, partIds, true).rating,
      best: "b",
      chosen: new Set(["a"]),
      chosenParts: new Set(["p1"]),
    };
    expect(follow({ next: rated, current })).toBeNull();
    expect(follow({ next: rated, current, dialogOpen: true })).toBeNull();
  });
});

// A course whose parts share the course page (Engineering Drawing): the database writes the course-level
// subject as the mean of the student's parts, which the dialog never rates.
describe("followSavedRating on a course with parts", () => {
  const ids = ["a", "b"];
  const parts = ["p1", "p2"];
  const mean = (x: number) => ({ difficulty: x, exam_level: x, interest: x });
  const followParts = (previous: OwnRating, next: OwnRating, current: DialogState, dialogOpen = false) =>
    followSavedRating({ previous, next, current, dialogOpen, lecturerIds: ids, partIds: parts, parallel: false, hasParts: true });

  it("keeps the state and the saved message after posting, although the mean of the parts changed", () => {
    const old: OwnRating = { subject: mean(4), parts: { p1: mean(4) }, professors: { a: teach(5), b: teach(5) }, best: null };
    // Posted p1 and p2, and only lecturer a: b stays saved but is left out.
    const posted: OwnRating = {
      subject: mean(6),
      parts: { p1: mean(4), p2: mean(8) },
      professors: { a: teach(7), b: teach(5) },
      best: null,
    };
    const current: DialogState = {
      // What the card holds after posting: the part and lecturer values it sent, never the mean.
      rating: dialogStart({ ...posted, subject: null }, ids, parts, false).rating,
      best: null,
      chosen: new Set(["a"]),
      chosenParts: new Set(["p1", "p2"]),
    };
    expect(followParts(old, posted, current)).toBeNull();
    expect(followParts(old, posted, current, true)).toBeNull();
  });

  it("keeps the state after a first rating, when the mean appears for the first time", () => {
    const none: OwnRating = { subject: null, parts: {}, professors: {}, best: null };
    const posted: OwnRating = { subject: mean(4), parts: { p1: mean(4) }, professors: { a: teach(5) }, best: null };
    const current: DialogState = {
      rating: dialogStart({ ...posted, subject: null }, ids, parts, false).rating,
      best: null,
      chosen: new Set(["a"]),
      chosenParts: new Set(["p1"]),
    };
    expect(followParts(none, posted, current)).toBeNull();
  });

  it("never holds the course-level subject in the dialog, nor in the signature", () => {
    const own: OwnRating = { subject: mean(6), parts: { p1: mean(4) }, professors: { a: teach(5) }, best: null };
    expect(dialogStart(own, ids, parts, false, true).rating.difficulty).toBeUndefined();
    expect(savedRatingSignature({ ...own, subject: mean(2) }, true)).toBe(savedRatingSignature(own, true));
  });

  it("starts again in an untouched open dialog when another page changed a lecturer's values", () => {
    const old: OwnRating = { subject: mean(4), parts: { p1: mean(4) }, professors: { a: teach(5) }, best: null };
    const changed: OwnRating = { ...old, professors: { a: teach(9) } };
    const next = followParts(old, changed, dialogStart(old, ids, parts, false, true), true);
    expect(next?.rating["a:engagement"]).toBe(9);
  });

  it("still compares the subject on a course without parts", () => {
    const old: OwnRating = { subject: mean(4), parts: {}, professors: { a: teach(5) }, best: null };
    const changed: OwnRating = { ...old, subject: mean(7) };
    expect(savedRatingSignature(changed)).not.toBe(savedRatingSignature(old));
    expect(dialogStart(old, ids, [], false).rating.difficulty).toBe(4);
    const next = followSavedRating({
      previous: old,
      next: changed,
      current: dialogStart(old, ids, [], false),
      dialogOpen: false,
      lecturerIds: ids,
      partIds: [],
      parallel: false,
    });
    expect(next?.rating.difficulty).toBe(7);
  });
});
