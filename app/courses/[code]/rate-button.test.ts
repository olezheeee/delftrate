import { describe, expect, it } from "vitest";
import type { OwnRating } from "@/lib/rating";
import { ANONYMOUS_NOTE, hasSavedRating, rateButtonText, savedStatusText, submitButtonText } from "./rate-button";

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

  it("on the page of a course with parts it counts as rated once every open part is rated", () => {
    expect(hasSavedRating({ ...none, parts: { a: SCORES, b: SCORES } }, false, PARTS)).toBe(true);
    expect(hasSavedRating({ ...none, parts: { b: SCORES } }, false, PARTS)).toBe(false);
    expect(hasSavedRating({ ...none, parts: { other: SCORES } }, false, PARTS)).toBe(false);
  });

  it("on the page of a course with parts a closed part does not count", () => {
    // Part b has not finished yet: the rated part a is all there is to rate.
    expect(hasSavedRating({ ...none, parts: { a: SCORES } }, false, PARTS, { b: "2027-01-30" })).toBe(true);
    expect(hasSavedRating(none, false, PARTS, { b: null })).toBe(false);
  });

  it("on the page of a course with parts a newly opened unrated part turns the button back into Rate", () => {
    // Part a was rated while b was closed; now b is open too.
    expect(hasSavedRating({ ...none, parts: { a: SCORES } }, false, PARTS, {})).toBe(false);
  });

  it("with no part open yet any rated part still counts as rated", () => {
    expect(hasSavedRating({ ...none, parts: { a: SCORES } }, false, PARTS, { a: null, b: null })).toBe(true);
    expect(hasSavedRating(none, false, PARTS, { a: null, b: null })).toBe(false);
  });

  it("the submit button says Update rating once rated and Saving while posting", () => {
    expect(submitButtonText(false, false)).toBe("Post rating");
    expect(submitButtonText(false, true)).toBe("Update rating");
    expect(submitButtonText(true, true)).toBe("Saving…");
    expect(submitButtonText(true, false)).toBe("Saving…");
  });
});

describe("the dialog line for a saved rating", () => {
  it("says there is nothing to do when no open part is left unrated", () => {
    expect(savedStatusText([])).toBe("This is your saved rating. Move a slider to change it.");
  });

  it("names a newly opened unrated part", () => {
    expect(savedStatusText(["Calculus 1B"])).toBe("This is your saved rating. Tick Calculus 1B to rate it too.");
    expect(savedStatusText(["A", "B", "C"])).toBe("This is your saved rating. Tick A, B and C to rate them too.");
  });

  it("the anonymity note is exact, makes no promise about nobody, and fits under the button", () => {
    expect(ANONYMOUS_NOTE).toBe("Anonymous: others see only averages.");
    expect(ANONYMOUS_NOTE).not.toMatch(/nobody|no one/i);
    expect(ANONYMOUS_NOTE.length).toBeLessThanOrEqual(40);
  });
});
