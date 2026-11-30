import { afterEach, describe, expect, it, vi } from "vitest";
import { authClientOptions, tokenClientOptions } from "./auth";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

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

describe("tokenClientOptions", () => {
  it("acts only with the given token and keeps no session", () => {
    const options = tokenClientOptions("new-token");
    expect(options.global.headers).toEqual({ Authorization: "Bearer new-token" });
    expect(options.auth).toEqual({
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
  });
});

describe("warnOnceWithoutAddress", () => {
  async function fresh() {
    vi.resetModules();
    return (await import("./auth")).warnOnceWithoutAddress;
  }

  it("warns once per process in production when there is no address", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const warnOnce = await fresh();

    warnOnce(undefined);
    warnOnce(undefined);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/CLIENT_IP_HEADER/);
  });

  it("does not warn with an address, or outside production", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    (await fresh())("203.0.113.7");
    vi.stubEnv("NODE_ENV", "development");
    (await fresh())(undefined);

    expect(warn).not.toHaveBeenCalled();
  });
});
