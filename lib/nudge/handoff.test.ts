import { afterEach, describe, expect, it, vi } from "vitest";
import { handoffRefusal, isRouterRequest, isValidState, newCode, returnUrl, sha256Hex } from "./handoff";

const STATE = "A".repeat(43);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isValidState", () => {
  it("accepts 43 base64url characters", () => {
    expect(isValidState(STATE)).toBe(true);
    expect(isValidState("a-_".repeat(14) + "a")).toBe(true);
  });
  it("rejects the wrong length", () => {
    expect(isValidState("A".repeat(42))).toBe(false);
    expect(isValidState("A".repeat(44))).toBe(false);
    expect(isValidState("")).toBe(false);
  });
  it("rejects illegal characters", () => {
    expect(isValidState("A".repeat(42) + "+")).toBe(false);
    expect(isValidState("A".repeat(42) + "/")).toBe(false);
    expect(isValidState("A".repeat(42) + "=")).toBe(false);
    expect(isValidState("A".repeat(42) + "\n")).toBe(false);
  });
  it("rejects non-strings", () => {
    expect(isValidState([STATE])).toBe(false);
    expect(isValidState(undefined)).toBe(false);
    expect(isValidState(null)).toBe(false);
    expect(isValidState(42)).toBe(false);
  });
});

describe("newCode", () => {
  it("is 43 base64url characters and differs between calls", () => {
    const a = newCode();
    const b = newCode();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });
});

describe("sha256Hex", () => {
  it("hashes a known value", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("returnUrl", () => {
  it("builds the exact URL", () => {
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "http://127.0.0.1:3001/auth/delftrate/callback");
    expect(returnUrl("CODE", STATE)?.toString()).toBe(
      `http://127.0.0.1:3001/auth/delftrate/callback?code=CODE&state=${STATE}`,
    );
  });
  it("keeps an existing query string", () => {
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "https://nudge.example/cb?x=1");
    expect(returnUrl("C", STATE)?.toString()).toBe(`https://nudge.example/cb?x=1&code=C&state=${STATE}`);
  });
  it("returns null when missing, empty or not http(s)", () => {
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "");
    expect(returnUrl("C", STATE)).toBeNull();
    for (const bad of ["not a url", "/relative/path", "javascript:alert(1)", "ftp://x.example/cb"]) {
      vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", bad);
      expect(returnUrl("C", STATE)).toBeNull();
    }
  });
  it("rejects http on the live site", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "http://nudge.example/cb");
    expect(returnUrl("C", STATE)).toBeNull();
  });
  it("accepts https on the live site", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "https://nudge.example/cb");
    expect(returnUrl("C", STATE)?.protocol).toBe("https:");
  });
  it("accepts http outside the live site", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "http://nudge.example/cb");
    expect(returnUrl("C", STATE)?.protocol).toBe("http:");
  });
  it("cannot be steered to another host by code or state", () => {
    vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "https://nudge.example/cb");
    const url = returnUrl("@evil.example/", "//evil.example\\#")!;
    expect(url.host).toBe("nudge.example");
    expect(url.pathname).toBe("/cb");
    expect(url.hash).toBe("");
    expect(url.searchParams.get("code")).toBe("@evil.example/");
  });
});

describe("isRouterRequest", () => {
  it("is true for the fetches of the Next.js router", () => {
    expect(isRouterRequest(new Headers({ rsc: "1" }))).toBe(true);
    expect(isRouterRequest(new Headers({ RSC: "1" }))).toBe(true);
    expect(isRouterRequest(new Headers({ "Next-Router-Prefetch": "1" }))).toBe(true);
  });
  it("is false for a browser navigation", () => {
    expect(isRouterRequest(new Headers({ accept: "text/html" }))).toBe(false);
  });
});

describe("handoffRefusal", () => {
  it("tells the function's own refusals apart", () => {
    expect(handoffRefusal("NUD01")).toBe("unconfirmed");
    expect(handoffRefusal("NUD02")).toBe("unfinished");
    expect(handoffRefusal("NUD03")).toBe("blocked");
    expect(handoffRefusal("54000")).toBe("too-many");
    expect(handoffRefusal("28000")).toBe("signed-out");
  });
  it("treats PostgREST's refusals of the access token as signed out", () => {
    for (const code of ["PGRST301", "PGRST302", "PGRST303"]) {
      expect(handoffRefusal(code)).toBe("signed-out");
    }
  });
  it("treats every other code, a permission error included, as ours", () => {
    // PGRST300: the server has no JWT secret, a fault of the setup.
    for (const code of ["42501", "22023", "PGRST300", "", undefined]) {
      expect(handoffRefusal(code)).toBe("server");
    }
  });
});
