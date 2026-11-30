import { describe, expect, it } from "vitest";
import { formatViewAs, parseViewAs } from "./view-as";

describe("parseViewAs", () => {
  it("reads a programme and a year", () => {
    expect(parseViewAs("CSE:2")).toEqual({ programme: "CSE", year: 2 });
    expect(parseViewAs("AE:1")).toEqual({ programme: "AE", year: 1 });
  });
  it("refuses a programme that does not exist", () => {
    expect(parseViewAs("XX:2")).toBeNull();
    expect(parseViewAs("cse:2")).toBeNull();
  });
  it("refuses a year out of range", () => {
    expect(parseViewAs("CSE:0")).toBeNull();
    expect(parseViewAs("CSE:4")).toBeNull();
    expect(parseViewAs("CSE:2.5")).toBeNull();
    expect(parseViewAs("CSE:-1")).toBeNull();
  });
  it("refuses garbage", () => {
    expect(parseViewAs("")).toBeNull();
    expect(parseViewAs("CSE")).toBeNull();
    expect(parseViewAs("CSE:")).toBeNull();
    expect(parseViewAs("CSE:2:3")).toBeNull();
    expect(parseViewAs("CSE:two")).toBeNull();
  });
  it("treats no cookie as no view", () => {
    expect(parseViewAs(undefined)).toBeNull();
  });
  it("round-trips with formatViewAs", () => {
    expect(parseViewAs(formatViewAs({ programme: "AE", year: 3 }))).toEqual({ programme: "AE", year: 3 });
  });
});
