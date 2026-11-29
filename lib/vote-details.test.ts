import { describe, expect, it } from "vitest";
import {
  SUBJECT_BLOCK,
  detailsFor,
  detailsFromRows,
  percent,
  scaleColour,
  scaleFor,
  tallestIndex,
  votesLabel,
} from "./vote-details";
import { loadColour, teachColour } from "./calendar";

const d = (professor_id: string | null, criterion: string, value: number, votes: number) => ({
  professor_id,
  criterion,
  value,
  votes,
});
describe("detailsFromRows", () => {
  const details = detailsFromRows([d(null, "difficulty", 7, 3), d(null, "difficulty", 5, 1), d("p1", "engagement", 9, 2)]);
  it("groups by block and criterion", () => {
    expect(Object.keys(details).sort()).toEqual(["p1", SUBJECT_BLOCK]);
    expect(Object.keys(details[SUBJECT_BLOCK])).toEqual(["difficulty"]);
  });
  it("fills 11 bars with shares", () => {
    const x = details[SUBJECT_BLOCK].difficulty;
    expect(x.total).toBe(4);
    expect(x.distribution.map((b) => b.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(x.distribution[7]).toEqual({ value: 7, votes: 3, share: 0.75 });
    expect(x.distribution[0].votes).toBe(0);
  });
  it("has a share of 0 when the total is 0", () => {
    const zero = detailsFromRows([d(null, "x", 3, 0)]);
    expect(zero[SUBJECT_BLOCK].x.distribution.every((b) => b.share === 0)).toBe(true);
  });
});

describe("detailsFor", () => {
  const details = detailsFromRows([d(null, "difficulty", 1, 1)]);
  it("finds or returns null", () => {
    expect(detailsFor(details, SUBJECT_BLOCK, "difficulty")?.total).toBe(1);
    expect(detailsFor(details, SUBJECT_BLOCK, "nope")).toBeNull();
    expect(detailsFor(details, "p9", "difficulty")).toBeNull();
  });
});

describe("scales", () => {
  it("picks the scale by criterion", () => {
    expect(scaleFor("difficulty")).toBe("hardness");
    expect(scaleFor("exam_level")).toBe("hardness");
    expect(scaleFor("engagement")).toBe("quality");
  });
  it("uses the calendar colours", () => {
    expect(scaleColour(6, "hardness")).toBe(loadColour(6));
    expect(scaleColour(6, "quality")).toBe(teachColour(6));
  });
});

describe("labels", () => {
  it("formats percents and votes", () => {
    expect(percent(0.4249)).toBe("42%");
    expect(votesLabel(1)).toBe("1 vote");
    expect(votesLabel(0)).toBe("0 votes");
  });
});

describe("tallestIndex", () => {
  it("finds the tallest, first on a tie, -1 without votes", () => {
    const bars = (votes: number[]) => votes.map((v, value) => ({ value, votes: v, share: 0 }));
    expect(tallestIndex(bars([0, 2, 5, 5]))).toBe(2);
    expect(tallestIndex(bars([0, 0]))).toBe(-1);
  });
});
