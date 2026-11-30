import { describe, expect, it } from "vitest";
import { authClientOptions } from "./auth";

describe("authClientOptions", () => {
  it("keeps no session", () => {
    expect(authClientOptions(undefined).auth).toEqual({
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
  });

  it("forwards the visitor's address when known", () => {
    expect(authClientOptions("203.0.113.7").global.headers).toEqual({ "Sb-Forwarded-For": "203.0.113.7" });
  });

  it("sends no forwarding header without an address", () => {
    expect(authClientOptions(undefined).global.headers).toEqual({});
  });
});
