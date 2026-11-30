import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIp } from "./client-ip";

const h = (init: Record<string, string>) => new Headers(init);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("clientIp", () => {
  it("returns nothing when no header name is set", () => {
    // Passing undefined falls back to CLIENT_IP_HEADER, so that is stubbed empty here.
    vi.stubEnv("CLIENT_IP_HEADER", "");
    expect(clientIp(h({ "x-real-ip": "1.2.3.4" }), undefined)).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "1.2.3.4" }), "")).toBeUndefined();
  });

  it("returns nothing when the header is missing", () => {
    expect(clientIp(h({}), "x-real-ip")).toBeUndefined();
  });

  it("reads the named header", () => {
    expect(clientIp(h({ "x-real-ip": "203.0.113.7" }), "x-real-ip")).toBe("203.0.113.7");
  });

  it("trims spaces around the one address", () => {
    expect(clientIp(h({ "x-real-ip": " 203.0.113.7 " }), "x-real-ip")).toBe("203.0.113.7");
  });

  // The first entry of a list may have been written by the visitor, so a list gives nothing.
  it("returns nothing for a list of addresses", () => {
    expect(clientIp(h({ "x-real-ip": "203.0.113.7, 10.0.0.1, 10.0.0.2" }), "x-real-ip")).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "203.0.113.7," }), "x-real-ip")).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "2001:db8::1, 2001:db8::2" }), "x-real-ip")).toBeUndefined();
  });

  it("refuses anything that is not an address", () => {
    expect(clientIp(h({ "x-real-ip": "not an ip" }), "x-real-ip")).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "999.1.1.1" }), "x-real-ip")).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "" }), "x-real-ip")).toBeUndefined();
  });

  it("accepts IPv6", () => {
    expect(clientIp(h({ "x-real-ip": "2001:db8::1" }), "x-real-ip")).toBe("2001:db8::1");
  });

  it("finds the header whatever the capitals of its name", () => {
    expect(clientIp(h({ "X-Real-IP": "203.0.113.7" }), "x-REAL-ip")).toBe("203.0.113.7");
  });

  it("uses CLIENT_IP_HEADER by default", () => {
    vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
    expect(clientIp(h({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
  });
});
