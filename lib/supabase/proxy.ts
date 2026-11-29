import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAuthPath, isPublicPath, SIGNED_IN_HOME } from "@/lib/auth/routes";
import type { Database } from "./database.types";
import { supabaseEnv } from "./env";

// Runs before every page request (see proxy.ts). It does three things:
//   1. keeps the user signed in: an expired access token is renewed here and the new
//      cookies are passed on to both the page and the browser
//   2. answers 404 for /admin and everything under it to a signed-in user who is not an
//      admin, before any page starts, exactly as for an address that does not exist
//   3. sends signed-out visitors to the login page for everything that is not public; for
//      them /admin behaves like any unknown address too
// This is the first line of defence only. Pages and actions check the user again, and the
// database rules decide what can be read.

// True for /admin and every path below it (not for /adminx).
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

// A path that has no page, so rewriting to it makes Next render its ordinary not-found page
// with status 404, the same as for any unknown address.
const NOT_FOUND_PATH = "/__not-found";

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Tells caches in between not to store a response that carries session cookies.
        for (const [name, value] of Object.entries(headers ?? {})) {
          response.headers.set(name, value);
        }
      },
    },
  });

  // Nothing may run between creating the client and this call: it is what renews the
  // session. It also verifies the token, so `signedIn` cannot be faked with a made-up cookie.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  // This only decides what a page address answers. It does not guard the admin Server
  // Actions: Next.js finds an action by its id, whatever path it is posted to, so those rely
  // on requireAdmin() inside each action and on the database rules. Signed-out visitors are
  // left to the login redirect below, which is what an unknown address gives them as well.
  // Addresses that look like files (/admin/x.png) skip the proxy (see the matcher in
  // proxy.ts); for those requireAdmin() in the page is the only gate.
  const userId = data?.claims?.sub;
  if (userId && isAdminPath(pathname)) {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("is_admin")
      .eq("id", userId)
      .maybeSingle();
    // If the lookup itself fails, the page decides: requireAdmin() shows the error screen
    // or the not-found page, instead of an admin silently getting a 404 here.
    if (error) console.error("Proxy: the admin check failed:", error.code, error.message);
    else if (profile?.is_admin !== true) {
      const missing = request.nextUrl.clone();
      missing.pathname = NOT_FOUND_PATH;
      missing.search = "";
      return rewriteKeepingCookies(missing, request, response);
    }
  }
  // Only page views are redirected. A form submitted to a page goes on to its action,
  // which checks the user itself and answers in the way the browser side expects; a
  // redirect from here would show up there as a crash.
  if (request.method !== "GET" && request.method !== "HEAD") return response;

  if (!signedIn && !isPublicPath(pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    login.searchParams.set("next", pathname + search);
    return redirectKeepingCookies(login, response);
  }

  if (signedIn && isAuthPath(pathname)) {
    const home = request.nextUrl.clone();
    home.pathname = SIGNED_IN_HOME;
    home.search = "";
    return redirectKeepingCookies(home, response);
  }

  return response;
}

// A redirect is a new response; without this the renewed session cookies would be lost.
function redirectKeepingCookies(url: URL, from: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  for (const name of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(name);
    if (value) redirect.headers.set(name, value);
  }
  return redirect;
}

// A rewrite is a new response too; the renewed session cookies and cache headers go with it.
function rewriteKeepingCookies(url: URL, request: NextRequest, from: NextResponse): NextResponse {
  // With { request }, the render sees the renewed cookies too, as with NextResponse.next.
  const rewrite = NextResponse.rewrite(url, { request });
  for (const cookie of from.cookies.getAll()) {
    rewrite.cookies.set(cookie);
  }
  for (const name of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(name);
    if (value) rewrite.headers.set(name, value);
  }
  return rewrite;
}
