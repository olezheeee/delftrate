import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("clientIp", () => {
  it("returns nothing when no header name is set", () => {
    expect(clientIp(h({ "x-real-ip": "1.2.3.4" }), undefined)).toBeUndefined();
    expect(clientIp(h({ "x-real-ip": "1.2.3.4" }), "")).toBeUndefined();
  });

  it("returns nothing when the header is missing", () => {
    expect(clientIp(h({}), "x-real-ip")).toBeUndefined();
  });

  it("reads the named header", () => {
    expect(clientIp(h({ "x-real-ip": "203.0.113.7" }), "x-real-ip")).toBe("203.0.113.7");
  });

  it("takes the first entry of a list", () => {
    expect(clientIp(h({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1, 10.0.0.2" }), "x-forwarded-for")).toBe("203.0.113.7");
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
    process.env.CLIENT_IP_HEADER = "x-real-ip";
    try {
      expect(clientIp(h({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    } finally {
      delete process.env.CLIENT_IP_HEADER;
    }
  });
});
