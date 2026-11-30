import { describe, expect, it } from "vitest";
import { needsRefresh } from "./view-as-sync";

describe("needsRefresh", () => {
  it("is false when the bar shows the view of the page", () => {
    expect(needsRefresh("CSE:2", "CSE:2")).toBe(false);
    expect(needsRefresh("", "")).toBe(false);
  });
  it("is true when the bar is missing but the page has a view", () => {
    expect(needsRefresh("CSE:2", "")).toBe(true);
  });
  it("is true when the bar is left over but the page has none", () => {
    expect(needsRefresh("", "CSE:2")).toBe(true);
  });
  it("is true when the bar shows another view", () => {
    expect(needsRefresh("CSE:2", "AE:1")).toBe(true);
  });
});
