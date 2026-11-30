// Cloudflare Turnstile is the "are you a bot" check on the account forms. Our server checks
// the answer itself, because Supabase skips its own captcha check for requests made with the
// secret key (see lib/supabase/auth.ts).

// The form field the Turnstile widget fills with its answer.
export const TURNSTILE_FIELD = "cf-turnstile-response";

export const BOT_CHECK_FAILED =
  "We could not check that you are not a bot. Wait until the check above the button is done, then try again.";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// True only when Cloudflare confirms the token. Anything else, including Cloudflare being
// unreachable, counts as not verified: a broken check must not let bots through.
export async function verifyTurnstile(
  token: string,
  ip?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    throw new Error("Turnstile is not configured: TURNSTILE_SECRET_KEY is missing. See .env.example.");
  }
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetchImpl(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return (
      typeof result === "object" && result !== null && (result as { success?: unknown }).success === true
    );
  } catch {
    return false;
  }
}
