import { describe, expect, it } from "vitest";
import {
  SUBJECT_BLOCK,
  detailsFor,
  detailsFromRows,
  linePath,
  linearScale,
  monthLabel,
  labelIndices,
  nearestIndex,
  percent,
  scaleColour,
  scaleFor,
  tallestIndex,
  trendDomain,
  votesLabel,
  yTicks,
} from "./vote-details";
import { loadColour, teachColour } from "./calendar";

const d = (professor_id: string | null, criterion: string, value: number, votes: number) => ({
  professor_id,
  criterion,
  value,
  votes,
});
const t = (professor_id: string | null, criterion: string, month: string, average: number, votes = 1) => ({
  professor_id,
  criterion,
  month,
  average,
  votes,
});

describe("detailsFromRows", () => {
  const details = detailsFromRows(
    [d(null, "difficulty", 7, 3), d(null, "difficulty", 5, 1), d("p1", "engagement", 9, 2)],
    [
      t(null, "difficulty", "2025-04-01", 6.5),
      t(null, "difficulty", "2025-03-01", 6),
      t(null, "other", "2025-03-01", 1),
    ],
  );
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
  it("sorts the trend and ignores criteria without votes", () => {
    expect(details[SUBJECT_BLOCK].difficulty.trend.map((p) => p.month)).toEqual(["2025-03-01", "2025-04-01"]);
    expect(details[SUBJECT_BLOCK].other).toBeUndefined();
  });
  it("has a share of 0 when the total is 0", () => {
    const zero = detailsFromRows([d(null, "x", 3, 0)], []);
    expect(zero[SUBJECT_BLOCK].x.distribution.every((b) => b.share === 0)).toBe(true);
  });
});

describe("detailsFor", () => {
  const details = detailsFromRows([d(null, "difficulty", 1, 1)], []);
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
  it("formats months from the text", () => {
    expect(monthLabel("2025-03-01")).toBe("Mar 2025");
    expect(monthLabel("2024-12-01")).toBe("Dec 2024");
    expect(monthLabel("junk")).toBe("junk");
  });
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

describe("trendDomain", () => {
  const p = (...averages: number[]) => averages.map((average) => ({ month: "2025-01-01", average, votes: 1 }));
  it("pads by one and rounds out", () => {
    expect(trendDomain(p(5.2, 6.4))).toEqual({ min: 4, max: 8 });
  });
  it("is at least 3 tall and stays in 0..10", () => {
    const flat = trendDomain(p(5));
    expect(flat.max - flat.min).toBeGreaterThanOrEqual(3);
    expect(trendDomain(p(0.2))).toEqual({ min: 0, max: 3 });
    expect(trendDomain(p(10))).toEqual({ min: 7, max: 10 });
  });
  it("is widened to a whole number of gridline steps, so the top keeps its gridline", () => {
    // 2.2 to 8.6 would be 1..10, 9 tall, which steps of 5 do not fill.
    expect(trendDomain(p(2.2, 8.6))).toEqual({ min: 0, max: 10 });
    // 4.5 to 9.5 would be 3..10, 7 tall, which steps of 2 do not fill.
    expect(trendDomain(p(4.5, 9.5))).toEqual({ min: 2, max: 10 });
    // 5.5 to 9.2 would be 4..10, 6 tall: steps of 2 fill it.
    expect(trendDomain(p(5.5, 9.2))).toEqual({ min: 4, max: 10 });
  });
});

describe("ticks and paths", () => {
  it("makes whole-number y ticks", () => {
    expect(yTicks({ min: 4, max: 8 })).toEqual([4, 5, 6, 7, 8]);
    expect(yTicks({ min: 0, max: 10 })).toEqual([0, 5, 10]);
    expect(yTicks({ min: 2, max: 10 })).toEqual([2, 4, 6, 8, 10]);
    // A range that does not fit the steps still ends on its top.
    expect(yTicks({ min: 3, max: 10 })).toEqual([3, 5, 7, 9, 10]);
  });
  it("labels months that keep apart on screen, always the last", () => {
    expect(labelIndices([], 96)).toEqual([]);
    expect(labelIndices([40], 96)).toEqual([0]);
    // Nov 2024, Nov 2025 and Dec 2025: the last two sit close together, so only one keeps a label.
    expect(labelIndices([40, 420, 452], 96)).toEqual([0, 2]);
    expect(labelIndices([0, 50, 100, 150, 200, 250, 300], 96)).toEqual([0, 100, 200, 300].map((x) => x / 50));
    // Too close to the last: the first gives way.
    expect(labelIndices([0, 60], 96)).toEqual([1]);
  });
  it("scales linearly", () => {
    const s = linearScale([0, 10], [100, 0]);
    expect(s(0)).toBe(100);
    expect(s(5)).toBe(50);
    expect(linearScale([2, 2], [0, 10])(2)).toBe(5);
  });
  it("builds a path", () => {
    expect(linePath([{ x: 0, y: 1.234 }, { x: 10, y: 2 }])).toBe("M0 1.23 L10 2");
    expect(linePath([])).toBe("");
  });
  it("finds the nearest x", () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 16)).toBe(2);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});
