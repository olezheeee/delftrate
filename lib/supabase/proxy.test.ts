import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Supabase client is replaced: each test says who is signed in and whether they are an admin.
const session = vi.hoisted(() => ({ userId: null as string | null, isAdmin: false }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: session.userId ? { claims: { sub: session.userId } } : null }),
    },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: { is_admin: session.isAdmin }, error: null }),
      };
      return query;
    },
  }),
}));

import { isAdminAddress, isAdminPath, updateSession } from "./proxy";

describe("isAdminPath", () => {
  it("matches /admin and paths below it", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
    expect(isAdminPath("/admin/log")).toBe(true);
    expect(isAdminPath("/admin/courses/TI1234")).toBe(true);
  });
  it("does not match other paths", () => {
    expect(isAdminPath("/adminx")).toBe(false);
    expect(isAdminPath("/administrator/x")).toBe(false);
    expect(isAdminPath("/")).toBe(false);
    expect(isAdminPath("/account/admin")).toBe(false);
    expect(isAdminPath("/Admin")).toBe(false);
  });
});

describe("isAdminAddress", () => {
  it("decodes the address first, as Next.js does before finding the page", () => {
    expect(isAdminAddress("/admin")).toBe(true);
    expect(isAdminAddress("/%61dmin")).toBe(true);
    expect(isAdminAddress("/%61%64%6D%69%6E/log")).toBe(true);
    expect(isAdminAddress("/admin/courses/TI%201234")).toBe(true);
  });
  it("is false for other paths and for a broken escape", () => {
    expect(isAdminAddress("/%61dminx")).toBe(false);
    expect(isAdminAddress("/%zzadmin")).toBe(false);
    expect(isAdminAddress("/admin%")).toBe(false);
    expect(isAdminAddress("/zzz")).toBe(false);
  });
});

const NOT_FOUND = "/__not-found";

async function visit(path: string, method = "GET") {
  const response = await updateSession(new NextRequest(`http://localhost${path}`, { method }));
  const rewrite = response.headers.get("x-middleware-rewrite");
  const location = response.headers.get("location");
  return {
    rewrittenTo: rewrite ? new URL(rewrite).pathname : null,
    redirectedTo: location ? new URL(location).pathname : null,
    passedOn: response.headers.get("x-middleware-next") === "1",
  };
}

describe("updateSession", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
    session.userId = null;
    session.isAdmin = false;
  });

  it("answers 404 to a signed-in non-admin, also for an encoded /admin and for a POST", async () => {
    session.userId = "user-1";
    for (const path of ["/admin", "/%61dmin", "/admin/log", "/%61dmin/courses/X"]) {
      for (const method of ["GET", "POST"]) {
        expect(await visit(path, method)).toMatchObject({ rewrittenTo: NOT_FOUND });
      }
    }
  });

  it("lets an admin through, also on an encoded address", async () => {
    session.userId = "admin-1";
    session.isAdmin = true;
    for (const path of ["/admin", "/%61dmin", "/admin/log"]) {
      for (const method of ["GET", "POST"]) {
        expect(await visit(path, method)).toEqual({ rewrittenTo: null, redirectedTo: null, passedOn: true });
      }
    }
  });

  it("sends a signed-out visitor to the login page for /admin, as for an unknown address", async () => {
    for (const path of ["/admin", "/%61dmin", "/admin/log", "/zzz"]) {
      expect(await visit(path)).toMatchObject({ redirectedTo: "/login", rewrittenTo: null });
    }
  });

  it("answers a signed-out POST to /admin with 404, as an unknown address does", async () => {
    for (const path of ["/admin", "/%61dmin", "/admin/log"]) {
      for (const method of ["POST", "PUT", "DELETE"]) {
        expect(await visit(path, method)).toMatchObject({ rewrittenTo: NOT_FOUND, redirectedTo: null });
      }
    }
    // Other addresses are left alone: Next.js answers them itself.
    expect(await visit("/zzz", "POST")).toEqual({ rewrittenTo: null, redirectedTo: null, passedOn: true });
    expect(await visit("/account", "POST")).toEqual({ rewrittenTo: null, redirectedTo: null, passedOn: true });
  });

  it("leaves other addresses alone for a signed-in non-admin", async () => {
    session.userId = "user-1";
    expect(await visit("/account")).toEqual({ rewrittenTo: null, redirectedTo: null, passedOn: true });
    expect(await visit("/%zz")).toEqual({ rewrittenTo: null, redirectedTo: null, passedOn: true });
  });
});
