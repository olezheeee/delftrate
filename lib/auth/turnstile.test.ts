import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "./turnstile";

beforeEach(() => vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-x"));
afterEach(() => vi.unstubAllEnvs());

function fakeFetch(respond: () => Promise<Response>) {
  const mock = vi.fn(respond);
  return { mock, fetchImpl: mock as unknown as typeof fetch };
}

const answer = (json: unknown, status = 200) =>
  fakeFetch(async () => new Response(JSON.stringify(json), { status }));

function sentBody(mock: ReturnType<typeof vi.fn>) {
  return (mock.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
}

describe("verifyTurnstile", () => {
  it("accepts a token Cloudflare confirms", async () => {
    const { mock, fetchImpl } = answer({ success: true });
    expect(await verifyTurnstile("tok", undefined, fetchImpl)).toBe(true);
    const [url, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init.method).toBe("POST");
    expect(sentBody(mock).get("secret")).toBe("secret-x");
    expect(sentBody(mock).get("response")).toBe("tok");
  });

  it("refuses a token Cloudflare rejects", async () => {
    expect(await verifyTurnstile("tok", undefined, answer({ success: false }).fetchImpl)).toBe(false);
    expect(await verifyTurnstile("tok", undefined, answer({ success: "true" }).fetchImpl)).toBe(false);
    expect(await verifyTurnstile("tok", undefined, answer(null).fetchImpl)).toBe(false);
  });

  it("does not ask Cloudflare about an empty token", async () => {
    const { mock, fetchImpl } = answer({ success: true });
    expect(await verifyTurnstile("", undefined, fetchImpl)).toBe(false);
    expect(mock).not.toHaveBeenCalled();
  });

  it("fails closed on a network error, a bad status or bad JSON", async () => {
    const down = fakeFetch(async () => {
      throw new Error("offline");
    });
    expect(await verifyTurnstile("tok", undefined, down.fetchImpl)).toBe(false);
    expect(await verifyTurnstile("tok", undefined, answer({ success: true }, 500).fetchImpl)).toBe(false);
    const garbage = fakeFetch(async () => new Response("<html>"));
    expect(await verifyTurnstile("tok", undefined, garbage.fetchImpl)).toBe(false);
  });

  it("sends the visitor's address only when it is known", async () => {
    const withIp = answer({ success: true });
    await verifyTurnstile("tok", "203.0.113.7", withIp.fetchImpl);
    expect(sentBody(withIp.mock).get("remoteip")).toBe("203.0.113.7");
    const without = answer({ success: true });
    await verifyTurnstile("tok", undefined, without.fetchImpl);
    expect(sentBody(without.mock).has("remoteip")).toBe(false);
  });

  it("throws when the secret is missing", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    await expect(verifyTurnstile("tok", undefined, answer({ success: true }).fetchImpl)).rejects.toThrow(
      /TURNSTILE_SECRET_KEY/,
    );
  });
});
