import { describe, expect, it } from "vitest";
import { captionFor } from "./dial";
import {
  FACE_INSET,
  FACE_STARS,
  tileLabel,
  UNRATED_CAPTION,
  allCaptions,
  faceShape,
  formatValue,
  round2,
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
  it("gives the number and the plain band word, as the caption does", () => {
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
    expect(faceShape(null, "quality")).toEqual({ asleep: true, mood: 0, look: 0, sweat: false, stars: false });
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
  it("shows stars at the best end of each scale", () => {
    expect(faceShape(9, "quality").stars).toBe(false);
    expect(faceShape(9.5, "quality").stars).toBe(true);
    expect(faceShape(10, "quality").stars).toBe(true);
    expect(faceShape(0, "quality").stars).toBe(false);
    expect(faceShape(0, "hardness").stars).toBe(true);
    expect(faceShape(0.5, "hardness").stars).toBe(true);
    expect(faceShape(1, "hardness").stars).toBe(false);
    expect(faceShape(10, "hardness").stars).toBe(false);
    expect(faceShape(10, "hardness").sweat).toBe(true);
    expect(faceShape(null, "hardness").stars).toBe(false);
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

describe("starPath", () => {
  it("draws a four-pointed star, the first tip straight up", () => {
    expect(starPath(0, 0, 10, 4, 4)).toBe("M0 -10 L2.83 -2.83 L10 0 L2.83 2.83 L0 10 L-2.83 2.83 L-10 0 L-2.83 -2.83 Z");
  });
});

describe("FACE_STARS", () => {
  it("draws the eyes and the sparkles", () => {
    expect(FACE_STARS.eyes[0]).toBe(
      "M38 28 L39.53 31.9 L43.71 32.15 L40.47 34.8 L41.53 38.85 L38 36.6 L34.47 38.85 L35.53 34.8 L32.29 32.15 L36.47 31.9 Z",
    );
    expect(FACE_STARS.eyes[1]).toBe(
      "M62 28 L63.53 31.9 L67.71 32.15 L64.47 34.8 L65.53 38.85 L62 36.6 L58.47 38.85 L59.53 34.8 L56.29 32.15 L60.47 31.9 Z",
    );
    expect(FACE_STARS.sparkles[0]).toBe("M14 10 L15.27 14.73 L20 16 L15.27 17.27 L14 22 L12.73 17.27 L8 16 L12.73 14.73 Z");
    expect(FACE_STARS.sparkles[1]).toBe("M87 15 L88.06 18.94 L92 20 L88.06 21.06 L87 25 L85.94 21.06 L82 20 L85.94 18.94 Z");
    expect(FACE_STARS.sparkles[2]).toBe("M88 54 L88.85 57.15 L92 58 L88.85 58.85 L88 62 L87.15 58.85 L84 58 L87.15 57.15 Z");
  });
  const points = (d: string) =>
    [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  it("keeps every point inside the viewBox", () => {
    for (const d of [...FACE_STARS.eyes, ...FACE_STARS.sparkles]) {
      const pts = points(d);
      expect(pts.length).toBeGreaterThan(0);
      for (const [x, y] of pts) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(80);
      }
    }
  });
  it("keeps every sparkle point outside the head", () => {
    for (const d of FACE_STARS.sparkles) {
      for (const [x, y] of points(d)) expect(Math.hypot(x - 50, y - 40)).toBeGreaterThan(32);
    }
  });
});

describe("tileLabel", () => {
  it("puts a soft hyphen at a syllable in the two longest criterion names", () => {
    expect(tileLabel("Understanding")).toBe("Under\u00ADstanding");
    expect(tileLabel("Approachability")).toBe("Approach\u00ADability");
  });
  it("leaves every other label as it is", () => {
    for (const label of ["Difficulty", "Exam level", "Interest", "Engagement"]) expect(tileLabel(label)).toBe(label);
  });
});
