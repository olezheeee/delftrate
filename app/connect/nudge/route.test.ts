import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  rpc: vi.fn(),
  setCookie: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: mocks.setCookie }) }));

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ schema: () => ({ rpc: mocks.rpc }) }),
}));

import { GET } from "./route";

const STATE = "A".repeat(43);
const ADDRESS = `https://delftrate.example/connect/nudge?state=${STATE}`;

function get(headers: Record<string, string> = {}, address = ADDRESS) {
  return GET(new Request(address, { headers }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NUDGE_HANDOFF_RETURN_URL", "https://nudge.example/cb");
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1", email: "a@student.tudelft.nl" });
  mocks.rpc.mockResolvedValue({ error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a fetch by the Next.js router", () => {
  // The server's own fetch after the login action's redirect carries RSC: 1, and so do
  // client-side navigations and prefetches.
  it.each<Record<string, string>>([
    { rsc: "1" },
    { rsc: "1", "next-router-prefetch": "1" },
    { "next-router-prefetch": "1" },
  ])(
    "gets no code and no redirect (%o)",
    async (headers) => {
      const response = await get(headers);

      expect(response.status).toBe(204);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("content-type") ?? "").not.toMatch(/text\/x-component/);
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.getCurrentUser).not.toHaveBeenCalled();
    },
  );

  it("is followed by the browser's own visit, which gets the one code", async () => {
    await get({ rsc: "1" });
    const response = await get();

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(/^https:\/\/nudge\.example\/cb\?code=/);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("a browser visit", () => {
  it("sends a signed-out visitor to the login page with this address as next", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await get();

    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe(`/connect/nudge?state=${STATE}`);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("refuses a malformed state", async () => {
    const response = await get({}, "https://delftrate.example/connect/nudge?state=short");
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("refusals of the database", () => {
  const refused = (code: string) => mocks.rpc.mockResolvedValue({ error: { code } });

  it("sends an account without a finished profile to the account page", async () => {
    refused("NUD02");
    const response = await get();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://delftrate.example/account");
  });

  it("remembers this address, with the state, for after the profile is finished", async () => {
    refused("NUD02");
    await get({ "x-forwarded-proto": "https" });
    expect(mocks.setCookie).toHaveBeenCalledWith(
      "delftrate_pending_next",
      `/connect/nudge?state=${STATE}`,
      expect.objectContaining({ httpOnly: true, secure: true, path: "/" }),
    );
  });

  it("remembers nothing for any other refusal", async () => {
    refused("NUD01");
    await get();
    expect(mocks.setCookie).not.toHaveBeenCalled();
  });

  it.each([
    ["NUD01", 403, /Confirm your email/],
    ["NUD03", 403, /cannot be used/],
    ["54000", 429, /Too many/],
    ["28000", 401, /session has ended/],
    ["PGRST301", 401, /session has ended/],
    ["PGRST303", 401, /session has ended/],
  ])("answers %s with %i", async (code, status, message) => {
    refused(code);
    const response = await get();
    expect(response.status).toBe(status);
    expect(await response.text()).toMatch(message);
    expect(response.headers.get("location")).toBeNull();
  });

  it.each(["42501", "PGRST300", undefined])(
    "treats any other error (%s) as ours: logged, generic, 500",
    async (code) => {
      refused(code as string);
      const response = await get();
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Could not continue to Nudge. Try again in a moment.");
      expect(console.error).toHaveBeenCalledWith(expect.any(String), code);
    },
  );
});
