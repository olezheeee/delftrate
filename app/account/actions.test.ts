import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  rpc: vi.fn(),
  signOut: vi.fn(),
  removeStudentFiles: vi.fn(),
}));

vi.mock("@/lib/supabase/student-files", () => ({ removeStudentFiles: mocks.removeStudentFiles }));

vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error("REDIRECT:" + path);
  },
}));
vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1", email: "a@student.tudelft.nl" })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ insert: mocks.insert }),
    rpc: mocks.rpc,
    auth: { signOut: mocks.signOut },
  }),
}));

import { completeProfile, deleteAccount } from "./actions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const profile = { programme: "AE", year: "1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.insert.mockResolvedValue({ error: null });
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.removeStudentFiles.mockResolvedValue(0);
});

describe("completeProfile", () => {
  it("treats a missing user (23503) as an account that no longer exists and redirects", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "23503", message: "fk" } });

    await expect(completeProfile({}, form(profile))).rejects.toThrow("REDIRECT:/");

    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("asks the browser to load the page itself when JavaScript is on", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "23503", message: "fk" } });

    const result = await completeProfile({}, form({ ...profile, reload: "1" }));

    expect(result).toMatchObject({ error: "This account no longer exists.", gone: true });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps the generic message for other errors, without signing out", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "XX000", message: "boom" } });

    const result = await completeProfile({}, form(profile));

    expect(result.error).toMatch(/could not be saved/);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});

describe("deleteAccount", () => {
  it("redirects to a full page load without JavaScript", async () => {
    await expect(deleteAccount({}, form({ confirmation: "delete" }))).rejects.toThrow("REDIRECT:/");
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("returns gone for the browser to load the page itself when JavaScript is on", async () => {
    const result = await deleteAccount({}, form({ confirmation: "delete", reload: "1" }));
    expect(result).toEqual({ gone: true });
  });

  it("needs the typed confirmation", async () => {
    const result = await deleteAccount({}, form({ confirmation: "nope" }));
    expect(result.error).toBe("Type delete to confirm.");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("removes the student's Nudge files before the account, and again after", async () => {
    const order: string[] = [];
    mocks.removeStudentFiles.mockImplementation(async () => order.push("files"));
    mocks.rpc.mockImplementation(async () => {
      order.push("account");
      return { error: null };
    });

    await deleteAccount({}, form({ confirmation: "delete", reload: "1" }));

    expect(mocks.removeStudentFiles).toHaveBeenCalledWith("user-1");
    expect(order).toEqual(["files", "account", "files"]);
  });

  it("keeps the account and says so when the files cannot be removed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.removeStudentFiles.mockRejectedValue(new Error("storage down"));

    const result = await deleteAccount({}, form({ confirmation: "delete", reload: "1" }));

    expect(result).toEqual({ error: "Your account could not be deleted. Please try again in a moment." });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("still finishes when only the second clean-up fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.removeStudentFiles.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error("late"));

    const result = await deleteAccount({}, form({ confirmation: "delete", reload: "1" }));

    expect(result).toEqual({ gone: true });
  });

  it("removes no files when the confirmation is missing", async () => {
    await deleteAccount({}, form({ confirmation: "nope" }));
    expect(mocks.removeStudentFiles).not.toHaveBeenCalled();
  });
});
