import { describe, expect, it } from "vitest";
import { MAX_IN_PERSON, clampInPerson, parseInPersonInput } from "./in-person";

describe("parseInPersonInput", () => {
  it("accepts whole numbers from 0 to the maximum", () => {
    expect(parseInPersonInput({ expectedCount: 0, count: 40 })).toEqual({ ok: true, data: { expectedCount: 0, count: 40 } });
    expect(parseInPersonInput({ expectedCount: MAX_IN_PERSON, count: 0 }).ok).toBe(true);
  });
  it("drops what else is sent", () => {
    expect(parseInPersonInput({ expectedCount: 1, count: 2, id: false })).toEqual({ ok: true, data: { expectedCount: 1, count: 2 } });
  });
  it.each([
    [null],
    ["40"],
    [[0, 40]],
    [{ count: 40 }],
    [{ expectedCount: 0 }],
    [{ expectedCount: 0, count: -1 }],
    [{ expectedCount: 0, count: MAX_IN_PERSON + 1 }],
    [{ expectedCount: 0, count: 1.5 }],
    [{ expectedCount: 0, count: "40" }],
    [{ expectedCount: -1, count: 40 }],
    [{ expectedCount: null, count: 40 }],
    [{ expectedCount: 0, count: Number.NaN }],
  ])("refuses %j", (input) => {
    expect(parseInPersonInput(input).ok).toBe(false);
  });
});

describe("clampInPerson", () => {
  it("keeps a typed number whole and inside the range", () => {
    expect(clampInPerson(12)).toBe(12);
    expect(clampInPerson(12.6)).toBe(13);
    expect(clampInPerson(-5)).toBe(0);
    expect(clampInPerson(99999)).toBe(MAX_IN_PERSON);
    expect(clampInPerson(Number.NaN)).toBe(0);
  });
});
