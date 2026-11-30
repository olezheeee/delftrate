import { describe, expect, it } from "vitest";
import {
  choiceSignature,
  currentBest,
  initialBest,
  initialChoice,
  initialOwn,
  initialPartChoice,
  keysToRate,
  parallelChoice,
  partKey,
  ratingProgress,
  switchBest,
  withoutLecturer,
  type PartChoice,
} from "./rating-choice";

const subject = { difficulty: 5, exam_level: 5, interest: 5 };
const lecturer = (id: string) => ({ [`${id}:engagement`]: 6, [`${id}:understanding`]: 6, [`${id}:approachability`]: 6 });

describe("rating choice", () => {
  it("never completes a course with no lecturers", () => {
    const empty = ratingProgress([], initialChoice([]), {});
    expect(empty).toEqual({ rated: 0, total: 6, left: 6, complete: false, needsChoice: true, needsPart: false });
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
      needsPart: false,
    });
  });

  it("adds three keys per chosen lecturer", () => {
    const p = ratingProgress(["a", "b", "c"], new Set(["a", "c"]), { ...subject, ...lecturer("a") });
    expect(p).toEqual({ rated: 6, total: 9, left: 3, complete: false, needsChoice: false, needsPart: false });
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
      needsPart: false,
    });
  });

  it("gives the same signature whatever order the choice was made in", () => {
    const ids = ["b", "a", "c"];
    expect(choiceSignature(ids, new Set(["c", "a"]))).toBe(choiceSignature(ids, new Set(["a", "c"])));
    expect(choiceSignature(ids, new Set())).toBe("");
  });
});

describe("rating choice with parts", () => {
  const ids = ["p1", "p2", "p3"];
  const part = (id: string) => ({ [partKey(id, "difficulty")]: 5, [partKey(id, "exam_level")]: 5, [partKey(id, "interest")]: 5 });
  const parts = (...chosen: string[]): PartChoice => ({ ids, chosen: new Set(chosen) });

  it("builds part keys", () => {
    expect(partKey("p1", "interest")).toBe("part:p1:interest");
  });
  it("starts with the parts already rated, in course order", () => {
    expect([...initialPartChoice(ids, ["p3", "p1", "x"])]).toEqual(["p1", "p3"]);
    expect([...initialPartChoice(ids)]).toEqual([]);
  });
  it("chooses the only part of a course with one part", () => {
    expect([...initialPartChoice(["p1"])]).toEqual(["p1"]);
    expect([...initialPartChoice(["p1"], ["p1"])]).toEqual(["p1"]);
    expect([...initialPartChoice([])]).toEqual([]);
  });
  it("puts the keys of the chosen parts, in course order, before the lecturers", () => {
    expect(keysToRate(["a"], new Set(["a"]), parts("p3", "p1"))).toEqual([
      "part:p1:difficulty", "part:p1:exam_level", "part:p1:interest",
      "part:p3:difficulty", "part:p3:exam_level", "part:p3:interest",
      "a:engagement", "a:understanding", "a:approachability",
    ]);
  });
  it("needs a part until one is chosen", () => {
    expect(ratingProgress(["a"], new Set(["a"]), lecturer("a"), parts())).toEqual({
      rated: 3, total: 6, left: 3, complete: false, needsChoice: false, needsPart: true,
    });
  });
  it("completes when every chosen part and lecturer is rated", () => {
    const rating = { ...part("p2"), ...lecturer("a") };
    expect(ratingProgress(["a"], new Set(["a"]), rating, parts("p2"))).toEqual({
      rated: 6, total: 6, left: 0, complete: true, needsChoice: false, needsPart: false,
    });
    expect(ratingProgress(["a"], new Set(["a"]), rating, parts("p2", "p1"))).toMatchObject({ rated: 6, total: 9, complete: false });
  });
  it("counts both placeholders when nothing is chosen", () => {
    expect(ratingProgress(["a", "b"], new Set(), {}, parts())).toMatchObject({ total: 6, needsChoice: true, needsPart: true });
  });
  it("signs the chosen parts as well", () => {
    expect(choiceSignature(["b", "a"], new Set(["a", "b"]), parts("p3", "p1"))).toBe("a,b|p1,p3");
    expect(choiceSignature(["a"], new Set(["a"]), parts())).toBe("a|");
  });
  it("behaves as before for a course without parts", () => {
    const none: PartChoice = { ids: [], chosen: new Set() };
    const chosen = new Set(["a"]);
    const rating = { ...subject, ...lecturer("a") };
    expect(keysToRate(["a", "b"], chosen, none)).toEqual(keysToRate(["a", "b"], chosen));
    expect(ratingProgress(["a", "b"], chosen, rating, none)).toEqual(ratingProgress(["a", "b"], chosen, rating));
    expect(ratingProgress(["a", "b"], chosen, rating).needsPart).toBe(false);
    expect(choiceSignature(["a", "b"], chosen, none)).toBe(choiceSignature(["a", "b"], chosen));
    expect(choiceSignature(["a", "b"], chosen)).toBe("a");
  });
});

describe("best lecturer choice", () => {
  const ids = ["a", "b", "c"];
  it("starts on the saved best lecturer when still listed", () => {
    expect(initialBest(ids, "b")).toBe("b");
  });
  it("starts on the only lecturer, else on nothing", () => {
    expect(initialBest(["a"], null)).toBe("a");
    expect(initialBest(["a"], "gone")).toBe("a");
    expect(initialBest(ids, null)).toBeNull();
    expect(initialBest(ids, "gone")).toBeNull();
  });
  it("starts the own lecturers from the rated ones, without the best, in course order", () => {
    expect([...initialOwn(ids, ["c", "a", "b", "zzz"], "b")]).toEqual(["a", "c"]);
  });
  it("rates nothing until a best lecturer is chosen", () => {
    expect(parallelChoice(null, new Set(["a"])).size).toBe(0);
  });
  it("rates the best lecturer and the own ones", () => {
    expect([...parallelChoice("b", new Set(["a"]))].sort()).toEqual(["a", "b"]);
  });
  it("removes a lecturer from a copy and leaves the original", () => {
    const own = new Set(["a", "b"]);
    expect([...withoutLecturer(own, "a")]).toEqual(["b"]);
    expect(own.size).toBe(2);
  });
  it("keeps the best lecturer only while it is still listed", () => {
    expect(currentBest(ids, "b")).toBe("b");
    expect(currentBest(ids, null)).toBeNull();
    // An admin removed the lecturer after the student picked it: nothing is chosen until they pick again.
    expect(currentBest(["a", "c"], "b")).toBeNull();
  });
  it("moves the new best lecturer out of the own ones", () => {
    expect([...switchBest(new Set(["a", "c"]), null, "a", () => true)]).toEqual(["c"]);
  });
  it("keeps the previous best as an own lecturer when it has values", () => {
    const own = new Set<string>();
    expect([...switchBest(own, "a", "b", (id) => id === "a")]).toEqual(["a"]);
    expect(own.size).toBe(0);
  });
  it("drops the previous best when it was never rated", () => {
    expect([...switchBest(new Set(["c"]), "a", "b", () => false)]).toEqual(["c"]);
  });
  it("changes nothing when the same best is picked again", () => {
    expect([...switchBest(new Set(["c"]), "b", "b", () => true)]).toEqual(["c"]);
  });
  it("keeps the signature as it was when no best is given", () => {
    const chosen = new Set(["b", "a"]);
    expect(choiceSignature(ids, chosen)).toBe("a,b");
    expect(choiceSignature(ids, chosen, { ids: ["p"], chosen: new Set(["p"]) })).toBe("a,b|p");
  });
  it("appends the best lecturer to the signature when given", () => {
    const chosen = new Set(["a"]);
    expect(choiceSignature(ids, chosen, undefined, "a")).toBe("a|best:a");
    expect(choiceSignature(ids, chosen, undefined, null)).toBe("a|best:");
  });
});
