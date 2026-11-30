import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "./turnstile";

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-x");
  vi.stubEnv("VERCEL_ENV", "");
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Nothing logged may contain the token or the secret.
function expectNoSecretsLogged() {
  for (const call of logged.mock.calls) {
    expect(String(call.join(" "))).not.toMatch(/\btok\b|secret-x|[123]x0+AA/);
  }
}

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
    expect(await verifyTurnstile("tok", undefined, fetchImpl)).toBe("passed");
    const [url, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init.method).toBe("POST");
    expect(sentBody(mock).get("secret")).toBe("secret-x");
    expect(sentBody(mock).get("response")).toBe("tok");
  });

  it("refuses a token Cloudflare rejects, and logs Cloudflare's error codes", async () => {
    const rejected = answer({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile("tok", undefined, rejected.fetchImpl)).toBe("failed");
    expect(logged.mock.calls.at(-1)?.[0]).toMatch(/timeout-or-duplicate/);
    expect(await verifyTurnstile("tok", undefined, answer({ success: false }).fetchImpl)).toBe("failed");
    expect(await verifyTurnstile("tok", undefined, answer({ success: "true" }).fetchImpl)).toBe("failed");
    expect(await verifyTurnstile("tok", undefined, answer(null).fetchImpl)).toBe("failed");
    expectNoSecretsLogged();
  });

  it("does not ask Cloudflare about an empty token", async () => {
    const { mock, fetchImpl } = answer({ success: true });
    expect(await verifyTurnstile("", undefined, fetchImpl)).toBe("failed");
    expect(mock).not.toHaveBeenCalled();
  });

  it("is unavailable, never passed, on a network error, a bad status or bad JSON", async () => {
    const down = fakeFetch(async () => {
      throw new Error("offline");
    });
    expect(await verifyTurnstile("tok", undefined, down.fetchImpl)).toBe("unavailable");
    expect(await verifyTurnstile("tok", undefined, answer({ success: true }, 500).fetchImpl)).toBe(
      "unavailable",
    );
    expect(logged.mock.calls.at(-1)?.[0]).toMatch(/status 500/);
    const garbage = fakeFetch(async () => new Response("<html>"));
    expect(await verifyTurnstile("tok", undefined, garbage.fetchImpl)).toBe("unavailable");
    expectNoSecretsLogged();
  });

  it("is unavailable when Cloudflare says our secret is wrong or missing", async () => {
    for (const code of ["invalid-input-secret", "missing-input-secret", "internal-error"]) {
      const { fetchImpl } = answer({ success: false, "error-codes": [code] });
      expect(await verifyTurnstile("tok", undefined, fetchImpl)).toBe("unavailable");
    }
    expectNoSecretsLogged();
  });

  it("is unavailable, and logs it, when the secret is not set", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const { mock, fetchImpl } = answer({ success: true });
    expect(await verifyTurnstile("tok", undefined, fetchImpl)).toBe("unavailable");
    expect(mock).not.toHaveBeenCalled();
    expect(logged.mock.calls[0][0]).toMatch(/TURNSTILE_SECRET_KEY is missing/);
  });

  describe("Cloudflare's test secrets", () => {
    const TEST_SECRETS = [
      "1x0000000000000000000000000000000AA",
      "2x0000000000000000000000000000000AA",
      "3x0000000000000000000000000000000AA",
    ];

    it("are refused on the live site (Vercel production)", async () => {
      vi.stubEnv("VERCEL_ENV", "production");
      for (const secret of TEST_SECRETS) {
        vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
        const { mock, fetchImpl } = answer({ success: true });
        expect(await verifyTurnstile("tok", undefined, fetchImpl)).toBe("unavailable");
        expect(mock).not.toHaveBeenCalled();
      }
      expect(logged).toHaveBeenCalledTimes(TEST_SECRETS.length);
      expect(logged.mock.calls[0][0]).toMatch(/test secrets/);
      expectNoSecretsLogged();
    });

    it("work on preview deployments and a local next start", async () => {
      vi.stubEnv("NODE_ENV", "production");
      for (const env of ["preview", "development", ""]) {
        vi.stubEnv("VERCEL_ENV", env);
        vi.stubEnv("TURNSTILE_SECRET_KEY", TEST_SECRETS[0]);
        expect(await verifyTurnstile("tok", undefined, answer({ success: true }).fetchImpl)).toBe("passed");
      }
    });

    it("do not stop a real secret on the live site", async () => {
      vi.stubEnv("VERCEL_ENV", "production");
      vi.stubEnv("TURNSTILE_SECRET_KEY", "0x4AAAAAAAreal-secret");
      expect(await verifyTurnstile("tok", undefined, answer({ success: true }).fetchImpl)).toBe("passed");
    });
  });

  it("sends the visitor's address only when it is known", async () => {
    const withIp = answer({ success: true });
    await verifyTurnstile("tok", "203.0.113.7", withIp.fetchImpl);
    expect(sentBody(withIp.mock).get("remoteip")).toBe("203.0.113.7");
    const without = answer({ success: true });
    await verifyTurnstile("tok", undefined, without.fetchImpl);
    expect(sentBody(without.mock).has("remoteip")).toBe(false);
  });

});
