import { describe, expect, it } from "vitest";
import type { OwnRating } from "@/lib/rating";
import { hasSavedRating, rateButtonText, submitButtonText } from "./rate-button";

const SCORES: NonNullable<OwnRating["subject"]> = { difficulty: 5, exam_level: 5, interest: 5 };
const PROF: OwnRating["professors"][string] = { engagement: 5, understanding: 5, approachability: 5 };
const none: OwnRating = { subject: null, parts: {}, professors: {}, best: null };
const NO_PARTS: string[] = [];
const PARTS = ["a", "b"];

describe("the Rate button", () => {
  it("a student without a rating sees Rate", () => {
    expect(hasSavedRating(none, false, NO_PARTS)).toBe(false);
    expect(hasSavedRating(none, false, PARTS)).toBe(false);
    expect(rateButtonText(false, false)).toEqual({ label: "Rate", ariaLabel: "Rate this course" });
    expect(rateButtonText(false, true).ariaLabel).toBe("Rate this part");
  });

  it("a saved subject rating turns the button into Change", () => {
    const own: OwnRating = { ...none, subject: SCORES };
    expect(hasSavedRating(own, false, NO_PARTS)).toBe(true);
    expect(rateButtonText(true, false)).toEqual({
      label: "Change",
      ariaLabel: "Change your rating of this course",
    });
  });

  it("on the page of a course without parts a rated lecturer alone counts as rated", () => {
    const own: OwnRating = { ...none, professors: { p1: PROF } };
    expect(hasSavedRating(own, false, NO_PARTS)).toBe(true);
  });

  it("on a part page a rated lecturer alone does not count as rated", () => {
    const own: OwnRating = { ...none, professors: { p1: PROF } };
    expect(hasSavedRating(own, true, NO_PARTS)).toBe(false);
  });

  it("on a part page a rated part counts as rated", () => {
    const own: OwnRating = { ...none, parts: { a: SCORES } };
    expect(hasSavedRating(own, true, NO_PARTS)).toBe(true);
    expect(rateButtonText(true, true).ariaLabel).toBe("Change your rating of this part");
  });

  it("on the page of a course with parts a rating from before the split or of a lecturer does not count", () => {
    const own: OwnRating = { ...none, subject: SCORES, professors: { p1: PROF } };
    expect(hasSavedRating(own, false, PARTS)).toBe(false);
  });

  it("on the page of a course with parts one rated part of it counts as rated", () => {
    expect(hasSavedRating({ ...none, parts: { b: SCORES } }, false, PARTS)).toBe(true);
    expect(hasSavedRating({ ...none, parts: { other: SCORES } }, false, PARTS)).toBe(false);
  });

  it("the submit button says Update rating once rated and Saving while posting", () => {
    expect(submitButtonText(false, false)).toBe("Post rating");
    expect(submitButtonText(false, true)).toBe("Update rating");
    expect(submitButtonText(true, true)).toBe("Saving…");
    expect(submitButtonText(true, false)).toBe("Saving…");
  });
});
