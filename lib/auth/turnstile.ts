// Cloudflare Turnstile is the "are you a bot" check on the account forms. Our server checks
// the answer itself, because Supabase skips its own captcha check for requests made with the
// secret key (see lib/supabase/auth.ts).

// The form field the Turnstile widget fills with its answer.
export const TURNSTILE_FIELD = "cf-turnstile-response";

export const BOT_CHECK_FAILED =
  "We could not check that you are not a bot. Wait until the check above the button is done, then try again.";

// Said when the check itself is out of order (Cloudflare cannot be reached, or our key is
// wrong): it is not the visitor's fault, and trying again later may work.
export const BOT_CHECK_UNAVAILABLE =
  "The bot check is not working on our side right now, so this form cannot be sent. Please try again in a few minutes.";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// "passed": Cloudflare confirmed the token. "failed": the token is missing, wrong, expired or
// used before; the visitor solves the check again. "unavailable": the check could not be
// done at all (Cloudflare unreachable or answering with an error, or our secret is missing,
// wrong or a test secret on the live site). Only "passed" lets a form through.
export type BotCheckResult = "passed" | "failed" | "unavailable";

// Error codes that mean our side of the check is broken, not the visitor's answer.
const OUR_FAULT = new Set(["missing-input-secret", "invalid-input-secret", "internal-error"]);

// Cloudflare's test secrets (always pass, always fail, "already spent"): fine locally and on
// preview deployments, never on the live site, where they would switch the check off.
const TEST_SECRET = /^[123]x0+AA$/;

function isLiveSite(): boolean {
  // Only Vercel's production deployment. NODE_ENV is "production" for a local `next start`
  // and for preview deployments too, and both use the test keys on purpose.
  return process.env.VERCEL_ENV === "production";
}

// Never logs the token or the secret.
export async function verifyTurnstile(
  token: string,
  ip?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<BotCheckResult> {
  if (!token) return "failed";
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.error("Turnstile: TURNSTILE_SECRET_KEY is missing. See .env.example.");
    return "unavailable";
  }
  if (isLiveSite() && TEST_SECRET.test(secret)) {
    console.error(
      "Turnstile: TURNSTILE_SECRET_KEY is one of Cloudflare's test secrets, which are refused on the live site. Set the real secret.",
    );
    return "unavailable";
  }
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  let response: Response;
  let result: unknown;
  try {
    response = await fetchImpl(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`Turnstile: siteverify answered with status ${response.status}.`);
      return "unavailable";
    }
    result = await response.json();
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown error";
    console.error(`Turnstile: siteverify could not be reached or gave no JSON (${name}).`);
    return "unavailable";
  }
  const answer = (typeof result === "object" && result !== null ? result : {}) as {
    success?: unknown;
    "error-codes"?: unknown;
  };
  if (answer.success === true) return "passed";
  const codes = Array.isArray(answer["error-codes"])
    ? answer["error-codes"].filter((code): code is string => typeof code === "string")
    : [];
  console.error(`Turnstile: token refused (${codes.join(", ") || "no error codes"}).`);
  return codes.some((code) => OUR_FAULT.has(code)) ? "unavailable" : "failed";
}
