import { beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), updateUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));

import { GET, POST } from "./route";

const ask = (course?: string) => new Request(`https://delftrate.test/practice/scan${course ? `?course=${course}` : ""}`);

const signedIn = (user_metadata: Record<string, unknown> = {}) =>
  auth.getUser.mockResolvedValue({ data: { user: { id: "u1", user_metadata } }, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  auth.updateUser.mockResolvedValue({ error: null });
});

it("says whether the account has done the scan, and is never cached", async () => {
  signedIn();
  const before = await GET(ask());
  expect(await before.json()).toEqual({ done: false });
  expect(before.headers.get("cache-control")).toBe("no-store");
  signedIn({ scanned_calculus_1b: true });
  expect(await (await GET(ask())).json()).toEqual({ done: true });
});

it("saves the scan once", async () => {
  signedIn();
  expect(await (await POST(ask())).json()).toEqual({ done: true });
  expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ data: { scanned_calculus_1b: true } });
  signedIn({ scanned_calculus_1b: true });
  await POST(ask());
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
});

it("refuses a visitor who is not signed in", async () => {
  auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  expect((await GET(ask())).status).toBe(401);
  expect((await POST(ask())).status).toBe(401);
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it("does not say it is saved when it is not", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  signedIn();
  auth.updateUser.mockResolvedValue({ error: { code: "x", message: "y" } });
  expect((await POST(ask())).status).toBe(502);
});

it("keeps a mark per page", async () => {
  signedIn({ scanned_calculus_1b: true });
  expect(await (await GET(ask("ae1130-ii"))).json()).toEqual({ done: false });
  await POST(ask("ae1130-ii"));
  expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ data: { scanned_ae1130_ii: true } });
});

it("knows no other pages, so nothing else can be written in the account", async () => {
  signedIn();
  for (const course of ["role", "constructor", "__proto__"]) {
    expect((await GET(ask(course))).status).toBe(404);
    expect((await POST(ask(course))).status).toBe(404);
  }
  expect(auth.updateUser).not.toHaveBeenCalled();
});
