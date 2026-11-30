import { describe, expect, it } from "vitest";
import { isSecureRequest, pendingEmailCookieOptions, readPendingEmail } from "./pending-email";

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

describe("pendingEmailCookieOptions", () => {
  it("is httpOnly, lax, site-wide and lives one hour", () => {
    expect(pendingEmailCookieOptions(true)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
  });

  it("passes secure through", () => {
    expect(pendingEmailCookieOptions(true).secure).toBe(true);
    expect(pendingEmailCookieOptions(false).secure).toBe(false);
  });
});

describe("isSecureRequest", () => {
  const headersOf = (proto: string | null) => ({
    get: (name: string) => (name === "x-forwarded-proto" ? proto : null),
  });

  it("is true for https", () => {
    expect(isSecureRequest(headersOf("https"))).toBe(true);
  });

  it("reads the first of several values", () => {
    expect(isSecureRequest(headersOf("https, http"))).toBe(true);
    expect(isSecureRequest(headersOf("http, https"))).toBe(false);
  });

  it("is false for http or a missing header", () => {
    expect(isSecureRequest(headersOf("http"))).toBe(false);
    expect(isSecureRequest(headersOf(null))).toBe(false);
  });
});
