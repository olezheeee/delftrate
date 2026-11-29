import { describe, expect, it } from "vitest";
import { isAdminPath } from "./proxy";

describe("isAdminPath", () => {
  it("matches /admin and paths below it", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
    expect(isAdminPath("/admin/log")).toBe(true);
    expect(isAdminPath("/admin/courses/TI1234")).toBe(true);
  });
  it("does not match other paths", () => {
    expect(isAdminPath("/adminx")).toBe(false);
    expect(isAdminPath("/administrator/x")).toBe(false);
    expect(isAdminPath("/")).toBe(false);
    expect(isAdminPath("/account/admin")).toBe(false);
    expect(isAdminPath("/Admin")).toBe(false);
  });
});
