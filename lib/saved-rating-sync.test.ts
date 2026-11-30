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
