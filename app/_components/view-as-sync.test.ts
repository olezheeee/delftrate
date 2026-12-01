import { describe, expect, it } from "vitest";
import { needsRefresh, nextSyncStep } from "./view-as-sync";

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

describe("nextSyncStep", () => {
  it("refreshes on a first mismatch and remembers it", () => {
    expect(nextSyncStep("AE:1", "", null)).toEqual({ refresh: true, last: "AE:1|" });
  });
  it("clears the memory when the page and the bar agree", () => {
    expect(nextSyncStep("AE:1", "AE:1", "AE:1|")).toEqual({ refresh: false, last: null });
  });
  it("refreshes again when the same view mismatches again after an agreement", () => {
    const agreed = nextSyncStep("AE:1", "AE:1", "AE:1|");
    expect(nextSyncStep("AE:1", "", agreed.last).refresh).toBe(true);
  });
  it("does not refresh twice in a row for a mismatch a refresh did not resolve", () => {
    const first = nextSyncStep("AE:1", "", null);
    expect(nextSyncStep("AE:1", "", first.last)).toEqual({ refresh: false, last: "AE:1|" });
  });
  it("refreshes for a different mismatch than the remembered one", () => {
    expect(nextSyncStep("AE:1", "CSE:2", "AE:1|").refresh).toBe(true);
  });
});
