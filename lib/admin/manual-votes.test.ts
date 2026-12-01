import { describe, expect, it } from "vitest";
import { draftsAfterConflict, changedDrafts, groupManualVotes, manualTotal, parseHiddenInput, parseManualVoteInput, startValue, unsavedNotice, voteKey } from "./manual-votes";

const C = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";

describe("parseManualVoteInput", () => {
  it("accepts a subject criterion without professor", () => {
    const r = parseManualVoteInput({ courseId: C, criterion: "difficulty", value: 5, expectedCount: 12, count: 30 });
    expect(r).toEqual({
      ok: true,
      data: { courseId: C, professorId: null, partId: null, criterion: "difficulty", value: 5, expectedCount: 12, count: 30 },
    });
  });
  it("accepts a professor criterion with professor, and the limits", () => {
    expect(parseManualVoteInput({ courseId: C, professorId: P, criterion: "engagement", value: 0, expectedCount: 0, count: 50 }).ok).toBe(true);
    expect(parseManualVoteInput({ courseId: C, professorId: P, criterion: "engagement", value: 10, expectedCount: 0, count: 0 }).ok).toBe(true);
  });
  it("requires a professor for professor criteria", () => {
    expect(parseManualVoteInput({ courseId: C, criterion: "engagement", value: 5, expectedCount: 0, count: 1 }).ok).toBe(false);
    expect(parseManualVoteInput({ courseId: C, professorId: "x", criterion: "engagement", value: 5, expectedCount: 0, count: 1 }).ok).toBe(false);
  });
  it("rejects a professor on subject criteria", () => {
    expect(parseManualVoteInput({ courseId: C, professorId: P, criterion: "interest", value: 5, expectedCount: 0, count: 1 }).ok).toBe(false);
  });
  it("accepts a part on subject criteria only", () => {
    const r = parseManualVoteInput({ courseId: C, partId: P, criterion: "interest", value: 5, expectedCount: 0, count: 1 });
    expect(r).toMatchObject({ ok: true, data: { partId: P, professorId: null } });
    expect(parseManualVoteInput({ courseId: C, partId: null, criterion: "interest", value: 5, expectedCount: 0, count: 1 })).toMatchObject({ ok: true, data: { partId: null } });
    expect(parseManualVoteInput({ courseId: C, partId: "x", criterion: "interest", value: 5, expectedCount: 0, count: 1 }).ok).toBe(false);
    expect(parseManualVoteInput({ courseId: C, professorId: P, partId: P, criterion: "engagement", value: 5, expectedCount: 0, count: 1 }).ok).toBe(false);
  });
  it("rejects bad values, counts, criteria and ids", () => {
    const ok = { courseId: C, criterion: "difficulty", value: 5, expectedCount: 0, count: 1 };
    for (const bad of [
      { ...ok, value: 11 },
      { ...ok, value: -1 },
      { ...ok, value: 2.5 },
      { ...ok, value: "5" },
      { ...ok, count: 51 },
      { ...ok, count: -1 },
      { ...ok, count: 1.5 },
      { ...ok, count: NaN },
      { ...ok, criterion: "other" },
      { ...ok, courseId: "nope" },
      { ...ok, expectedCount: undefined },
      { ...ok, expectedCount: -1 },
      { ...ok, expectedCount: 51 },
      { ...ok, expectedCount: 1.5 },
    ]) {
      expect(parseManualVoteInput(bad).ok).toBe(false);
    }
    expect(parseManualVoteInput(null).ok).toBe(false);
    expect(parseManualVoteInput([]).ok).toBe(false);
  });
});

describe("parseHiddenInput", () => {
  it("accepts a uuid and a boolean", () => {
    expect(parseHiddenInput({ professorId: P, hidden: true })).toEqual({
      ok: true,
      data: { professorId: P, hidden: true },
    });
  });
  it("rejects anything else", () => {
    expect(parseHiddenInput({ professorId: P, hidden: "true" }).ok).toBe(false);
    expect(parseHiddenInput({ professorId: "1", hidden: true }).ok).toBe(false);
    expect(parseHiddenInput(undefined).ok).toBe(false);
  });
});

describe("the votes of a part", () => {
  it("have their own key and group apart from the course's own votes", () => {
    expect(voteKey(null, "difficulty", P)).not.toBe(voteKey(null, "difficulty"));
    expect(voteKey(null, "difficulty", null)).toBe(voteKey(null, "difficulty"));
    const grouped = groupManualVotes([
      { professor_id: null, criterion: "difficulty", value: 5, count: 3 },
      { professor_id: null, part_id: P, criterion: "difficulty", value: 4, count: 2 },
      { professor_id: null, part_id: C, criterion: "difficulty", value: 7, count: 1 },
    ]);
    expect(grouped.get(voteKey(null, "difficulty"))).toEqual(new Map([[5, 3]]));
    expect(grouped.get(voteKey(null, "difficulty", P))).toEqual(new Map([[4, 2]]));
    expect(grouped.get(voteKey(null, "difficulty", C))).toEqual(new Map([[7, 1]]));
  });
});

describe("groupManualVotes and manualTotal", () => {
  const grouped = groupManualVotes([
    { professor_id: null, criterion: "difficulty", value: 5, count: 30 },
    { professor_id: null, criterion: "difficulty", value: 7, count: 2 },
    { professor_id: P, criterion: "engagement", value: 8, count: 4 },
    { professor_id: null, criterion: "interest", value: 3, count: 0 },
  ]);
  it("groups per professor and criterion", () => {
    expect(grouped.get(voteKey(null, "difficulty"))).toEqual(new Map([[5, 30], [7, 2]]));
    expect(grouped.get(voteKey(P, "engagement"))).toEqual(new Map([[8, 4]]));
  });
  it("leaves out zero counts", () => {
    expect(grouped.has(voteKey(null, "interest"))).toBe(false);
  });
  it("sums counts", () => {
    expect(manualTotal(grouped.get(voteKey(null, "difficulty"))!)).toBe(32);
    expect(manualTotal(new Map())).toBe(0);
  });
});

describe("changedDrafts", () => {
  it("returns every changed value, so two drafts are both saved", () => {
    const drafts = new Map([[8, 10], [5, 30]]);
    expect(changedDrafts(new Map(), drafts)).toEqual([[5, 30], [8, 10]]);
  });
  it("ignores a draft equal to the stored count, and treats missing as 0", () => {
    const stored = new Map([[5, 3]]);
    expect(changedDrafts(stored, new Map([[5, 3], [7, 0]]))).toEqual([]);
    expect(changedDrafts(stored, new Map([[5, 0], [7, 1]]))).toEqual([[5, 0], [7, 1]]);
  });
  it("returns nothing without drafts", () => {
    expect(changedDrafts(new Map([[1, 1]]), new Map())).toEqual([]);
  });
});

describe("startValue", () => {
  it("is 5 without stored votes", () => {
    expect(startValue(new Map())).toBe(5);
    expect(startValue(new Map([[2, 0]]))).toBe(5);
  });
  it("is the value with the most votes", () => {
    expect(startValue(new Map([[8, 4]]))).toBe(8);
    expect(startValue(new Map([[3, 2], [9, 7], [6, 1]]))).toBe(9);
  });
  it("takes the lowest value on a tie", () => {
    expect(startValue(new Map([[9, 4], [2, 4], [6, 1]]))).toBe(2);
  });
});

describe("draftsAfterConflict", () => {
  it("keeps the admin's draft unsaved next to the new stored count", () => {
    const stored = new Map([[7, 12]]);
    const drafts = draftsAfterConflict(new Map([[7, 8], [3, 2]]), 7, 12);
    expect(changedDrafts(stored, drafts)).toEqual([[3, 2], [7, 8]]);
  });
  it("drops a draft that now equals the stored count", () => {
    const drafts = draftsAfterConflict(new Map([[7, 12]]), 7, 12);
    expect(drafts.has(7)).toBe(false);
  });
  it("does not change the map it was given", () => {
    const drafts = new Map([[7, 2]]);
    draftsAfterConflict(drafts, 7, 2);
    expect(drafts.get(7)).toBe(2);
  });
});

describe("unsavedNotice", () => {
  it("is null without unsaved editors", () => {
    expect(unsavedNotice([])).toBeNull();
  });
  it("names one, two or more editors", () => {
    expect(unsavedNotice(["Subject: Difficulty"])).toBe("Manual votes not saved yet: Subject: Difficulty.");
    expect(unsavedNotice(["A", "B"])).toBe("Manual votes not saved yet: A and B.");
    expect(unsavedNotice(["A", "B", "C"])).toBe("Manual votes not saved yet: A, B and C.");
  });
});
