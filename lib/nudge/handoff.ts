// Helpers for the "Continue with DelftRate" hand-off to the sister app Nudge.
// Never log the code, the state or their hashes.
import { createHash, randomBytes } from "node:crypto";

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// The state is 32 random bytes in base64url, always 43 characters. It comes from the address
// bar, so it is checked before it is used for anything.
export function isValidState(value: unknown): value is string {
  return typeof value === "string" && STATE_PATTERN.test(value);
}

// A fresh one-time code: 32 random bytes, base64url.
export function newCode(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// Where the browser goes back to. Only the server setting decides the address; code and
// state are added as query parameters (searchParams encodes them, so they cannot change
// the host or path). Null when the setting is missing or not an absolute http(s) address (https only on the live site).
export function returnUrl(code: string, state: string): URL | null {
  const raw = process.env.NUDGE_HANDOFF_RETURN_URL;
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // On the live site the code must never travel over plain http.
  if (process.env.VERCEL_ENV === "production" && url.protocol !== "https:") return null;
  url.searchParams.set("code", code);
  url.searchParams.set("state", state);
  return url;
}

// True for a request that Next.js makes for its own router rather than a browser
// navigation: a client-side navigation or prefetch, and the fetch the server makes of a
// redirect target after a server action (createRedirectRenderResult in
// next/dist/server/app-render/action-handler.js sets `RSC: 1` and follows redirects). Such
// a request must not get a code: it would follow the redirect to Nudge outside the
// browser. Answered with anything that is not RSC data, the client router loads the address
// itself with a full navigation, which then gets the one code.
export function isRouterRequest(headers: { has(name: string): boolean }): boolean {
  return headers.has("rsc") || headers.has("next-router-prefetch");
}

// What a refusal of nudge.issue_handoff_token means for the student (see the migrations
// 20261202000004_nudge_review_fixes.sql and 20261202000005_nudge_release_review_fixes.sql for
// the codes). Anything else is our problem.
//
// Signed out:
//   28000     the function found no user, or a user whose account no longer exists (a token
//             outlives an account deleted on another device).
//   PGRST301  PostgREST could not decode or verify the access token,
//   PGRST302  it got no token where one is needed,
//   PGRST303  the token's claims were refused (for example, it has expired).
//             These three come from PostgREST before the function runs.
// A bare 42501 (permission denied) is NOT treated as signed out: a signed-out caller never
// reaches the function (the route checks the session first), and for a signed-in student it
// means a grant is missing, such as usage on schema nudge, which is a fault on our side that
// must be logged, not a reason to send the student to log in again.
export type HandoffRefusal =
  | "signed-out"
  | "unconfirmed"
  | "unfinished"
  | "blocked"
  | "too-many"
  | "server";

export function handoffRefusal(code: string | undefined): HandoffRefusal {
  switch (code) {
    case "28000":
    case "PGRST301":
    case "PGRST302":
    case "PGRST303":
      return "signed-out";
    case "NUD01":
      return "unconfirmed";
    case "NUD02":
      return "unfinished";
    case "NUD03":
      return "blocked";
    case "54000":
      return "too-many";
    default:
      return "server";
  }
}
