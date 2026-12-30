import { describe, expect, it } from "vitest";
import { SCAN_PHASES, scanDone, scanProgress, scanTitle, showsExamScanner } from "./exam-scanner";

describe("showsExamScanner", () => {
  it("is true for Calculus 1B of WI1421LR", () => {
    expect(showsExamScanner("WI1421LR", "Calculus 1B")).toBe(true);
  });
  it.each([
    ["WI1421LR", "Calculus 1A"],
    ["WI1421LR", null],
    ["AE1110-I", "Calculus 1B"],
    ["wi1421lr", "Calculus 1B"],
  ])("is false for %s / %s", (code, part) => {
    expect(showsExamScanner(code, part)).toBe(false);
  });
});

describe("scanTitle", () => {
  it.each([
    [0, SCAN_PHASES[0]],
    [1999, SCAN_PHASES[0]],
    [2000, SCAN_PHASES[1]],
    [4000, SCAN_PHASES[2]],
    [6000, SCAN_PHASES[3]],
    [8000, "Almost done..."],
    [9999, "Almost done..."],
    [10000, "Analysis complete. Results coming soon."],
    [15000, "Analysis complete. Results coming soon."],
    [-5, SCAN_PHASES[0]],
  ])("at %i ms", (ms, title) => {
    expect(scanTitle(ms)).toBe(title);
  });
});

describe("scanProgress", () => {
  it.each([
    [-1, 0],
    [0, 0],
    [5000, 0.5],
    [10000, 1],
    [20000, 1],
    [NaN, 0],
  ])("at %s ms", (ms, p) => {
    expect(scanProgress(ms)).toBe(p);
  });
});

it("scanDone from 10 s", () => {
  expect(scanDone(9999)).toBe(false);
  expect(scanDone(10000)).toBe(true);
});

it("has the five phases in order", () => {
  expect([...SCAN_PHASES]).toEqual([
    "Analyzing hidden intentions",
    "Predicting patterns",
    "Adjusting cruelty",
    "Looking at his eyes",
    "Almost done...",
  ]);
});
