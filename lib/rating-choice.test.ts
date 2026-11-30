import { describe, expect, it } from "vitest";
import { choiceSignature, initialChoice, ratingProgress } from "./rating-choice";

const subject = { difficulty: 5, exam_level: 5, interest: 5 };
const lecturer = (id: string) => ({ [`${id}:engagement`]: 6, [`${id}:understanding`]: 6, [`${id}:approachability`]: 6 });

describe("rating choice", () => {
  it("never completes a course with no lecturers", () => {
    const empty = ratingProgress([], initialChoice([]), {});
    expect(empty).toEqual({ rated: 0, total: 6, left: 6, complete: false, needsChoice: true });
    expect(ratingProgress([], new Set(), subject)).toMatchObject({ rated: 3, total: 6, complete: false });
  });

  it("starts the lecturers already rated as chosen, in course order", () => {
    expect([...initialChoice(["a", "b", "c"], ["c", "a"])]).toEqual(["a", "c"]);
    expect([...initialChoice(["a", "b", "c"], new Set(["b"]))]).toEqual(["b"]);
  });

  it("ignores a rated id that is not in the list", () => {
    expect([...initialChoice(["a", "b"], ["x"])]).toEqual([]);
    expect([...initialChoice(["a", "b"], ["x", "b"])]).toEqual(["b"]);
  });

  it("falls back to the old behaviour when nothing is rated", () => {
    expect([...initialChoice(["a"], [])]).toEqual(["a"]);
    expect([...initialChoice(["a"], ["x"])]).toEqual(["a"]);
    expect([...initialChoice(["a", "b"], ["x"])]).toEqual([]);
  });

  it("chooses the only lecturer from the start", () => {
    const chosen = initialChoice(["a"]);
    expect([...chosen]).toEqual(["a"]);
    expect(ratingProgress(["a"], chosen, subject)).toMatchObject({ total: 6, rated: 3, complete: false });
    expect(ratingProgress(["a"], chosen, { ...subject, ...lecturer("a") }).complete).toBe(true);
  });

  it("is not complete with several lecturers and none chosen", () => {
    const ids = ["a", "b"];
    expect(initialChoice(ids).size).toBe(0);
    // The subject is done, but a lecturer still has to be chosen and rated: 3 of 6, not 3 of 3.
    expect(ratingProgress(ids, new Set(), subject)).toMatchObject({
      total: 6,
      rated: 3,
      left: 3,
      complete: false,
      needsChoice: true,
    });
  });

  it("adds three keys per chosen lecturer", () => {
    const p = ratingProgress(["a", "b", "c"], new Set(["a", "c"]), { ...subject, ...lecturer("a") });
    expect(p).toEqual({ rated: 6, total: 9, left: 3, complete: false, needsChoice: false });
  });

  it("does not count the values of an unticked lecturer", () => {
    const rating = { ...subject, ...lecturer("a"), ...lecturer("b") };
    expect(ratingProgress(["a", "b"], new Set(["a"]), rating)).toMatchObject({ rated: 6, total: 6, complete: true });
  });

  it("keeps the values of an unticked lecturer for when it is ticked again", () => {
    const rating = { ...subject, ...lecturer("a") };
    expect(ratingProgress(["a", "b"], new Set(["b"]), rating).rated).toBe(3);
    expect(ratingProgress(["a", "b"], new Set(["a", "b"]), rating)).toMatchObject({ rated: 6, total: 9 });
  });

  it("counts a lecturer dial that was put back as not rated", () => {
    // A dial put back to not rated loses its key, as the card's setter does on null.
    const rating: Record<string, number> = { ...subject, ...lecturer("a"), ...lecturer("b") };
    delete rating["b:understanding"];
    expect(ratingProgress(["a", "b"], new Set(["a", "b"]), rating)).toEqual({
      rated: 8,
      total: 9,
      left: 1,
      complete: false,
      needsChoice: false,
    });
  });

  it("gives the same signature whatever order the choice was made in", () => {
    const ids = ["b", "a", "c"];
    expect(choiceSignature(ids, new Set(["c", "a"]))).toBe(choiceSignature(ids, new Set(["a", "c"])));
    expect(choiceSignature(ids, new Set())).toBe("");
  });
});
