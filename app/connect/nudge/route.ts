// DelftRate's side of "Continue with DelftRate" in the sister app Nudge.
// Nudge sends the browser here with a `state`; a signed-in student gets a one-time code
// issued in the database (stored only as a hash) and is sent back to Nudge with the code.
// Never log the code, the state or their hashes.
import { cookies } from "next/headers";
import {
  PENDING_NEXT_COOKIE,
  isSecureRequest,
  pendingEmailCookieOptions,
} from "@/lib/auth/pending-email";
import { getCurrentUser } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/routes";
import {
  handoffRefusal,
  isRouterRequest,
  isValidState,
  newCode,
  returnUrl,
  sha256Hex,
} from "@/lib/nudge/handoff";
import { createClient } from "@/lib/supabase/server";

function text(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function redirectTo(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  // A fetch by the Next.js router (after the login action redirects here, or a client-side
  // navigation) gets no code and no redirect: an empty answer that is not RSC data makes
  // the browser load this address itself, and only that visit gets a code.
  if (isRouterRequest(request.headers)) {
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", Vary: "rsc, next-router-prefetch" },
    });
  }

  // Reading the session reads cookies, so this runs at request time (cache components).
  const user = await getCurrentUser();
  const url = new URL(request.url);
  const { pathname, search, origin } = url;
  if (!user) {
    return redirectTo(`${origin}/login?next=${encodeURIComponent(safeNextPath(pathname + search))}`);
  }

  const state = url.searchParams.get("state");
  if (!isValidState(state)) return text("Invalid request.", 400);

  const code = newCode();
  // Build the return address first, so a missing setting never leaves a token issued.
  const target = returnUrl(code, state);
  if (!target) return text("Nudge is not set up.", 500);

  const supabase = await createClient();
  // The generated Database type does not know the nudge schema yet; regenerate the types
  // after the migration is applied and drop this cast.
  const nudge = (
    supabase as unknown as {
      schema(name: "nudge"): {
        rpc(
          fn: "issue_handoff_token",
          args: { p_token_hash: string; p_state_hash: string },
        ): PromiseLike<{ error: { code?: string } | null }>;
      };
    }
  ).schema("nudge");
  const { error } = await nudge.rpc("issue_handoff_token", {
    p_token_hash: sha256Hex(code),
    p_state_hash: sha256Hex(state),
  });
  if (error) {
    switch (handoffRefusal(error.code)) {
      case "signed-out":
        // Not back to the login page: it would send a signed-in browser straight back here.
        return text("Your session has ended. Log in on DelftRate again and try once more.", 401);
      case "unfinished": {
        // Like requireProfile: the account page asks for the programme and year. This
        // address (with Nudge's state) waits in the pending-next cookie, so completeProfile
        // comes back here once the profile is saved.
        const next = safeNextPath(pathname + search);
        (await cookies()).set(
          PENDING_NEXT_COOKIE,
          next,
          pendingEmailCookieOptions(isSecureRequest(request.headers)),
        );
        return redirectTo(`${origin}/account`);
      }
      case "unconfirmed":
        return text("Confirm your email address on DelftRate first.", 403);
      case "blocked":
        return text("This account cannot be used to sign in to Nudge.", 403);
      case "too-many":
        return text("Too many attempts. Wait a minute and try again.", 429);
      case "server":
        // Only the error code: never the hashes.
        console.error("Nudge handoff: the token could not be issued:", error.code);
        return text("Could not continue to Nudge. Try again in a moment.", 500);
    }
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: target.toString(),
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}
