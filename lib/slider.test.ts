import { describe, expect, it } from "vitest";
import { captionFor } from "./dial";
import {
  KNOB_SWEEP,
  UNRATED_BASE,
  UNRATED_CAPTION,
  allCaptions,
  faceShape,
  formatValue,
  knobAngle,
  stepBy,
  valueFromDrag,
  valueFromKnobPoint,
  valueFromSlots,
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

describe("valueFromSlots", () => {
  it("covers 0 to 10 with 21 slots", () => {
    expect(valueFromSlots(0, 0, 210, 21)).toBe(0);
    expect(valueFromSlots(209, 0, 210, 21)).toBe(10);
    expect(valueFromSlots(105, 0, 210, 21)).toBe(5);
  });
  it("changes slot exactly on the boundary", () => {
    expect(valueFromSlots(9.99, 0, 210, 21)).toBe(0);
    expect(valueFromSlots(10, 0, 210, 21)).toBe(0.5);
    expect(valueFromSlots(20, 0, 210, 21)).toBe(1);
  });
  it("clamps to the first and the last slot", () => {
    expect(valueFromSlots(-50, 0, 210, 21)).toBe(0);
    expect(valueFromSlots(500, 0, 210, 21)).toBe(10);
    expect(valueFromSlots(210, 0, 210, 21)).toBe(10);
  });
  it("handles a box that does not start at zero", () => {
    expect(valueFromSlots(150, 100, 210, 21)).toBe(2.5);
  });
  it("gives null for no width or no slots", () => {
    expect(valueFromSlots(5, 0, 0, 21)).toBeNull();
    expect(valueFromSlots(5, 0, 100, 0)).toBeNull();
  });
});

describe("valueFromDrag", () => {
  it("moves with the drag in the given direction", () => {
    expect(valueFromDrag(5, 12, 12, 1)).toBe(6);
    expect(valueFromDrag(5, 12, 12, -1)).toBe(4);
    expect(valueFromDrag(5, -6, 12, 1)).toBe(4.5);
  });
  it("clamps to 0 and 10 and snaps", () => {
    expect(valueFromDrag(5, 600, 12, 1)).toBe(10);
    expect(valueFromDrag(5, 600, 12, -1)).toBe(0);
    expect(valueFromDrag(5, 4, 12, 1)).toBe(5.5);
  });
});

describe("knobAngle", () => {
  it("maps the ends and the middle", () => {
    expect(knobAngle(0)).toBe(-135);
    expect(knobAngle(5)).toBe(0);
    expect(knobAngle(10)).toBe(135);
    expect(knobAngle(2.5)).toBe(-67.5);
  });
  it("clamps", () => {
    expect(knobAngle(-3)).toBe(-135);
    expect(knobAngle(30)).toBe(135);
  });
  it("sweeps 270 degrees", () => {
    expect(KNOB_SWEEP).toBe(270);
  });
});

describe("valueFromKnobPoint", () => {
  const c = { x: 100, y: 100 };
  it("reads up as 5, right (90 degrees) as 8.5 and left as 1.5", () => {
    expect(valueFromKnobPoint(c, { x: 100, y: 50 }, 5)).toBe(5);
    expect(valueFromKnobPoint(c, { x: 150, y: 100 }, 5)).toBe(8.5);
    expect(valueFromKnobPoint(c, { x: 50, y: 100 }, 5)).toBe(1.5);
  });
  it("reads the ends of the sweep", () => {
    expect(valueFromKnobPoint(c, { x: 50, y: 150 }, 5)).toBe(0);
    expect(valueFromKnobPoint(c, { x: 150, y: 150 }, 5)).toBe(10);
  });
  it("sends the gap at the bottom to the nearer end", () => {
    expect(valueFromKnobPoint(c, { x: 90, y: 150 }, 5)).toBe(0);
    expect(valueFromKnobPoint(c, { x: 110, y: 150 }, 5)).toBe(10);
  });
  it("sends straight down to 10", () => {
    expect(valueFromKnobPoint(c, { x: 100, y: 150 }, 5)).toBe(10);
  });
  it("gives null inside the dead radius", () => {
    expect(valueFromKnobPoint(c, { x: 100, y: 100 }, 5)).toBeNull();
    expect(valueFromKnobPoint(c, { x: 103, y: 100 }, 5)).toBeNull();
    expect(valueFromKnobPoint(c, { x: 106, y: 100 }, 5)).toBe(8.5);
  });
});

describe("stepBy", () => {
  it("starts an unrated stepper at 5 whichever button is pressed", () => {
    expect(UNRATED_BASE).toBe(5);
    expect(stepBy(null, 0.5)).toBe(5);
    expect(stepBy(null, -0.5)).toBe(5);
  });
  it("steps and clamps", () => {
    expect(stepBy(5, 0.5)).toBe(5.5);
    expect(stepBy(5, -1)).toBe(4);
    expect(stepBy(10, 0.5)).toBe(10);
    expect(stepBy(0, -0.5)).toBe(0);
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
