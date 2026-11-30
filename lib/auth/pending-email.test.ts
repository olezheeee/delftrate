import { describe, expect, it } from "vitest";
import { PENDING_EMAIL_COOKIE_OPTIONS, readPendingEmail } from "./pending-email";

describe("readPendingEmail", () => {
  it("returns a normal address, trimmed and lowercased", () => {
    expect(readPendingEmail("  Student@Student.TUDelft.nl ")).toBe("student@student.tudelft.nl");
  });

  it("treats a missing or empty value as absent", () => {
    expect(readPendingEmail(undefined)).toBe("");
    expect(readPendingEmail("")).toBe("");
  });

  it("rejects values that are not an email address", () => {
    expect(readPendingEmail("not an email")).toBe("");
    expect(readPendingEmail("a@b@student.tudelft.nl")).toBe("");
  });

  it("keeps an address from before the student-only rule, for a password reset", () => {
    expect(readPendingEmail("old@example.com")).toBe("old@example.com");
  });

  it("rejects an address longer than 254 characters", () => {
    expect(readPendingEmail(`${"a".repeat(250)}@student.tudelft.nl`)).toBe("");
  });
});

describe("PENDING_EMAIL_COOKIE_OPTIONS", () => {
  it("is httpOnly, lax, site-wide and lives one hour", () => {
    expect(PENDING_EMAIL_COOKIE_OPTIONS).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
  });
});
