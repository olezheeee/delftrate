import { afterEach, describe, expect, it, vi } from "vitest";
import { supabaseEnv, supabaseSecretEnv } from "./env";

afterEach(() => vi.unstubAllEnvs());

describe("supabaseEnv", () => {
  it("returns the URL and key when both are set", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
    expect(supabaseEnv()).toEqual({
      url: "https://example.supabase.co",
      key: "sb_publishable_x",
    });
  });

  it("explains what to do when the settings are missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(() => supabaseEnv()).toThrow(/\.env\.example/);
  });
});

describe("supabaseSecretEnv", () => {
  it("returns the URL and secret key when both are set", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_x");
    expect(supabaseSecretEnv()).toEqual({ url: "https://example.supabase.co", secretKey: "sb_secret_x" });
  });

  it("names the missing variable and points to .env.example", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(() => supabaseSecretEnv()).toThrow(/SUPABASE_SECRET_KEY is missing.*\.env\.example/);
  });

  it("names both when both are missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(() => supabaseSecretEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY/);
  });
});
