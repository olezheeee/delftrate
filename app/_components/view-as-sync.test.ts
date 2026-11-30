import { describe, expect, it } from "vitest";
import { needsRefresh, syncStep } from "./view-as-sync";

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

describe("syncStep", () => {
  it("refreshes once for a view the bar does not show", () => {
    expect(syncStep("CSE:2", "", null)).toEqual({ refresh: true, refreshed: "CSE:2" });
    // The refresh did not bring the bar: not again for the same view, so it never loops.
    expect(syncStep("CSE:2", "", "CSE:2")).toEqual({ refresh: false, refreshed: "CSE:2" });
  });

  it("forgets the view once the bar and the page agree again", () => {
    expect(syncStep("", "", "CSE:2")).toEqual({ refresh: false, refreshed: null });
  });

  it("refreshes again when the same view is started a second time on a page that stayed mounted", () => {
    // Started: refreshed. Stopped, and the bar went with it. Started again: the bar is missing again.
    let refreshed: string | null = null;
    const first = syncStep("CSE:2", "", refreshed);
    refreshed = first.refreshed;
    refreshed = syncStep("", "", refreshed).refreshed;
    expect(syncStep("CSE:2", "", refreshed).refresh).toBe(true);
    expect(first.refresh).toBe(true);
  });

  it("refreshes for another view than the last one", () => {
    expect(syncStep("AE:1", "CSE:2", "CSE:2")).toEqual({ refresh: true, refreshed: "AE:1" });
  });
});
