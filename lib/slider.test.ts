import { describe, expect, it } from "vitest";
import { captionFor } from "./dial";
import {
  FACE_INSET,
  UNRATED_CAPTION,
  allCaptions,
  blobShape,
  faceShape,
  fillLevelY,
  formatValue,
  glossMouth,
  lineFace,
  moodStep,
  mouthPath,
  round2,
  rowFaces,
  starPath,
  valueFromTrack,
  valueText,
} from "./slider";

describe("formatValue", () => {
  it("writes whole numbers without a decimal and halves with one", () => {
    expect(formatValue(7)).toBe("7");
    expect(formatValue(0)).toBe("0");
    expect(formatValue(7.5)).toBe("7.5");
    expect(formatValue(10)).toBe("10");
  });
});

describe("valueText", () => {
  it("says not rated yet for null", () => {
    expect(valueText(null, "quality")).toBe("Not rated yet");
  });
  it("gives the number and the plain band word, as BeamDial does", () => {
    expect(valueText(7.5, "hardness")).toBe("7.5 out of 10, Hard");
    expect(valueText(8, "quality")).toBe("8 out of 10, Good");
    expect(valueText(0, "hardness")).toBe("0 out of 10, Very easy");
  });
});

describe("allCaptions", () => {
  it("has each caption once, starting with not rated yet", () => {
    const list = allCaptions("quality");
    expect(new Set(list).size).toBe(list.length);
    expect(list[0]).toBe(UNRATED_CAPTION);
    expect(list).toEqual([UNRATED_CAPTION, "Poor", "Weak", "Fine", "Good", "Excellent"]);
  });
  it("has the five words of the hardness scale", () => {
    expect(allCaptions("hardness")).toEqual([UNRATED_CAPTION, "Very easy", "Easy", "Moderate", "Hard", "Very hard"]);
  });
  it("has the ends instead of the words they replace", () => {
    const ends = { low: "Snooze", high: "Wow" };
    const list = allCaptions("quality", ends);
    expect(list).toContain("Snooze");
    expect(list).toContain("Wow");
    expect(list).not.toContain("Poor");
    expect(list).not.toContain("Excellent");
    expect(list).toContain("Weak");
    expect(list).toContain(captionFor(5, "quality", ends));
  });
});

describe("valueFromTrack", () => {
  it("reads the ends and the middle", () => {
    expect(valueFromTrack(100, 100, 200)).toBe(0);
    expect(valueFromTrack(200, 100, 200)).toBe(5);
    expect(valueFromTrack(300, 100, 200)).toBe(10);
  });
  it("clamps outside the track", () => {
    expect(valueFromTrack(0, 100, 200)).toBe(0);
    expect(valueFromTrack(999, 100, 200)).toBe(10);
  });
  it("snaps to halves", () => {
    expect(valueFromTrack(100 + 200 * 0.374, 100, 200)).toBe(3.5);
    expect(valueFromTrack(100 + 200 * 0.376, 100, 200)).toBe(4);
  });
  it("leaves an inset at each end", () => {
    expect(valueFromTrack(110, 100, 220, 10)).toBe(0);
    expect(valueFromTrack(210, 100, 220, 10)).toBe(5);
    expect(valueFromTrack(310, 100, 220, 10)).toBe(10);
    expect(valueFromTrack(101, 100, 220, 10)).toBe(0);
    expect(valueFromTrack(319, 100, 220, 10)).toBe(10);
  });
  it("gives null when there is no room", () => {
    expect(valueFromTrack(5, 0, 0)).toBeNull();
    expect(valueFromTrack(5, 0, 20, 10)).toBeNull();
    expect(valueFromTrack(5, 0, 10, 10)).toBeNull();
  });
});

describe("faceShape", () => {
  it("sleeps when unrated", () => {
    expect(faceShape(null, "quality")).toEqual({ asleep: true, mood: 0, look: 0, sweat: false, glow: false });
  });
  it("is happier the higher a quality value is", () => {
    expect(faceShape(9, "quality").mood).toBeGreaterThan(0);
    expect(faceShape(1, "quality").mood).toBeLessThan(0);
    expect(faceShape(5, "quality").mood).toBe(0);
  });
  it("is unhappier the higher a hardness value is", () => {
    expect(faceShape(9, "hardness").mood).toBeLessThan(0);
    expect(faceShape(1, "hardness").mood).toBeGreaterThan(0);
  });
  it("looks from left to right", () => {
    expect(faceShape(0, "quality").look).toBe(-1);
    expect(faceShape(10, "quality").look).toBe(1);
    expect(faceShape(5, "hardness").look).toBe(0);
  });
  it("sweats only for hardness from 9", () => {
    expect(faceShape(9, "hardness").sweat).toBe(true);
    expect(faceShape(8.5, "hardness").sweat).toBe(false);
    expect(faceShape(10, "quality").sweat).toBe(false);
  });
  it("glows only for quality from 9.5", () => {
    expect(faceShape(9.5, "quality").glow).toBe(true);
    expect(faceShape(9, "quality").glow).toBe(false);
    expect(faceShape(10, "hardness").glow).toBe(false);
  });
  it("rounds to two decimals", () => {
    expect(faceShape(6.5, "quality").mood).toBe(0.3);
    expect(faceShape(7.5, "quality").look).toBe(0.5);
    const odd = faceShape(3.5, "hardness");
    expect(odd.mood).toBe(Math.round(odd.mood * 100) / 100);
  });
});

describe("round2", () => {
  it("never gives -0 and keeps two decimals", () => {
    expect(round2(-0.001)).toBe(0);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
    expect(round2(2.345678)).toBe(2.35);
  });
});

describe("FACE_INSET", () => {
  it("is 8 px", () => {
    expect(FACE_INSET).toBe(8);
  });
});

describe("moodStep", () => {
  it("cuts the mood into five steps at 0.6, 0.2, -0.2 and -0.6", () => {
    const cases: [number, number][] = [
      [1, 2], [0.6, 2], [0.59, 1], [0.2, 1], [0.19, 0], [0, 0],
      [-0.19, 0], [-0.2, -1], [-0.59, -1], [-0.6, -2], [-1, -2],
    ];
    for (const [mood, step] of cases) expect(moodStep(mood)).toBe(step);
  });
  it("gives the step of a face value", () => {
    const step = (v: number, scale: "quality" | "hardness") => moodStep(faceShape(v, scale).mood);
    expect([4, 5, 6].map((v) => step(v, "quality"))).toEqual([-1, 0, 1]);
    expect([4, 5, 6].map((v) => step(v, "hardness"))).toEqual([1, 0, -1]);
  });
});

describe("mouthPath", () => {
  it("draws a smile and a frown", () => {
    expect(mouthPath(50, 55, 14, 12)).toBe("M36 55 Q50 67 64 55");
    expect(mouthPath(50, 46, 22, -18)).toBe("M28 46 Q50 28 72 46");
  });
});

describe("blobShape", () => {
  it("squashes up when happy and melts down when unhappy", () => {
    expect(blobShape(0)).toEqual({ sx: 1, sy: 1, melt: 0 });
    expect(blobShape(1)).toEqual({ sx: 0.92, sy: 1.12, melt: 0 });
    expect(blobShape(-1)).toEqual({ sx: 1.3, sy: 0.58, melt: 1 });
    expect(blobShape(-0.5)).toEqual({ sx: 1.15, sy: 0.79, melt: 0.5 });
    expect(blobShape(0.33)).toEqual({ sx: 0.97, sy: 1.04, melt: 0 });
  });
});

describe("lineFace", () => {
  it("picks the eyes by mood step", () => {
    expect([1, 0.4, 0, -0.4, -1].map((m) => lineFace(m).eyes)).toEqual(["arc", "dot", "dot", "worried", "squeeze"]);
  });
  it("sets the mouth from the mood", () => {
    expect(lineFace(1)).toMatchObject({ bend: 18, halfWidth: 26 });
    expect(lineFace(-0.5)).toMatchObject({ bend: -9, halfWidth: 20 });
  });
});

describe("rowFaces", () => {
  const lifts = (v: number | null) => rowFaces(v, "quality").map((f) => f.lift);
  it("has five faces, the moods running with the scale", () => {
    const quality = rowFaces(null, "quality");
    expect(quality.map((f) => f.at)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(quality.map((f) => f.mood)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(quality.every((f) => f.lift === 0)).toBe(true);
    expect(rowFaces(null, "hardness").map((f) => f.mood)).toEqual([1, 0.5, 0, -0.5, -1]);
  });
  it("lifts the faces nearest the value", () => {
    expect(lifts(5)).toEqual([0, 0, 1, 0, 0]);
    expect(lifts(4)).toEqual([0, 0.4, 0.6, 0, 0]);
    expect(lifts(6)).toEqual([0, 0, 0.6, 0.4, 0]);
    expect(lifts(10)).toEqual([0, 0, 0, 0, 1]);
    expect(lifts(0.5)).toEqual([0.8, 0.2, 0, 0, 0]);
  });
});

describe("fillLevelY", () => {
  it("shows no liquid when unrated, a little at 0 and runs to 8 (full) at 10", () => {
    expect([null, 0, 5, 7.5, 10].map(fillLevelY)).toEqual([72, 64, 36, 22, 8]);
  });
  it("rounds to two decimals", () => {
    expect(fillLevelY(0.5)).toBe(61.2);
    expect(fillLevelY(9.5)).toBe(10.8);
  });
});

describe("starPath", () => {
  it("draws a four-pointed star, the first tip straight up", () => {
    expect(starPath(0, 0, 10, 4, 4)).toBe("M0 -10 L2.83 -2.83 L10 0 L2.83 2.83 L0 10 L-2.83 2.83 L-10 0 L-2.83 -2.83 Z");
  });
});

describe("glossMouth", () => {
  it("opens wide with a tongue at the top step", () => {
    expect(glossMouth(1)).toEqual({
      d: "M34 47 Q50 75 66 47 Z",
      filled: true,
      tongue: { cy: 61, rx: 9.6, ry: 8.4 },
    });
  });
  it("has no tongue one step lower", () => {
    const m = glossMouth(0.4);
    expect(m.tongue).toBeNull();
    expect(m.filled).toBe(true);
  });
  it("is an open line when neutral", () => {
    expect(glossMouth(0)).toEqual({ d: "M41 50 Q50 50 59 50", filled: false, tongue: null });
  });
  it("is a filled frown when unhappy", () => {
    const m = glossMouth(-1);
    expect(m.d).toBe("M38 56 Q50 36 62 56 Z");
    expect(m.filled).toBe(true);
  });
  it("writes no -0 and no more than two decimals for any mood", () => {
    for (let i = -10; i <= 10; i++) {
      const m = glossMouth(i / 10);
      const text = JSON.stringify(m);
      expect(text).not.toContain("-0 ");
      expect(text).not.toMatch(/-0[^.\d]/);
      expect(text).not.toMatch(/\d\.\d{3,}/);
    }
  });
});
