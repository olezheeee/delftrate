import { describe, expect, it } from "vitest";
import type { OwnRating } from "@/lib/rating";
import { hasSavedRating, rateButtonText, submitButtonText } from "./rate-button";

const SCORES = { workload: 5, difficulty: 5, interest: 5, organisation: 5 } as never;
const PROF = { engagement: 5, understanding: 5, approachability: 5 } as never;
const none: OwnRating = { subject: null, parts: {}, professors: {}, best: null };

describe("the Rate button", () => {
  it("a student without a rating sees Rate", () => {
    expect(hasSavedRating(none, false)).toBe(false);
    expect(rateButtonText(false, false)).toEqual({ label: "Rate", ariaLabel: "Rate this course" });
    expect(rateButtonText(false, true).ariaLabel).toBe("Rate this part");
  });

  it("a saved subject rating turns the button into Change", () => {
    const own = { ...none, subject: SCORES };
    expect(hasSavedRating(own, false)).toBe(true);
    expect(rateButtonText(true, false)).toEqual({
      label: "Change",
      ariaLabel: "Change your rating of this course",
    });
  });

  it("on a part page a rated lecturer alone does not count as rated", () => {
    const own = { ...none, professors: { p1: PROF } };
    expect(hasSavedRating(own, true)).toBe(false);
    expect(hasSavedRating(own, false)).toBe(true);
  });

  it("on a part page a rated part counts as rated", () => {
    const own = { ...none, parts: { a: SCORES } };
    expect(hasSavedRating(own, true)).toBe(true);
    expect(rateButtonText(true, true).ariaLabel).toBe("Change your rating of this part");
  });

  it("the submit button says Update rating once rated and Saving while posting", () => {
    expect(submitButtonText(false, false)).toBe("Post rating");
    expect(submitButtonText(false, true)).toBe("Update rating");
    expect(submitButtonText(true, true)).toBe("Saving…");
    expect(submitButtonText(true, false)).toBe("Saving…");
  });
});
