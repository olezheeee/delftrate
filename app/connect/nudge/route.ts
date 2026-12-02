// DelftRate's side of "Continue with DelftRate" in the sister app Nudge.
// Nudge sends the browser here with a `state`; a signed-in student gets a one-time code
// issued in the database (stored only as a hash) and is sent back to Nudge with the code.
// Never log the code, the state or their hashes.
import { getCurrentUser } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/routes";
import { isValidState, newCode, returnUrl, sha256Hex } from "@/lib/nudge/handoff";
import { createClient } from "@/lib/supabase/server";

function text(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  // Reading the session reads cookies, so this runs at request time (cache components).
  const user = await getCurrentUser();
  const url = new URL(request.url);
  const { pathname, search, origin } = url;
  if (!user) {
    const next = safeNextPath(pathname + search);
    return Response.redirect(`${origin}/login?next=${encodeURIComponent(next)}`, 303);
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
    // Only the error code: never the hashes.
    console.error("Nudge handoff: the token could not be issued:", error.code);
    // 42501: the address is not confirmed or the registration is not finished.
    if (error.code === "42501") return text("Finish registering on DelftRate first.", 403);
    return text("Could not continue to Nudge. Try again.", 503);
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
