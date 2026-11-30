// The email address of a registration or password reset that is waiting for its code.
// It travels in a cookie, not in the page address, so it stays out of browser history and
// request logs. Only the server reads the cookie; the forms get the address as a prop.
import { emailError, normalizeEmail } from "./validation";

export const PENDING_EMAIL_COOKIE = "delftrate_pending_email";

// `secure` follows the request, not NODE_ENV: a browser drops a secure cookie that comes over
// plain http, which is how `next start` is served on the local network (the phone preview).
export function pendingEmailCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    // One hour, the same as the lifetime of the emailed code.
    maxAge: 60 * 60,
  } as const;
}

// True when the request reached the site over https (the host sets x-forwarded-proto).
export function isSecureRequest(headers: { get(name: string): string | null }): boolean {
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return proto === "https";
}

// A cookie can be edited by its owner, so the value is checked like any other input.
// Anything that is not an email address counts as absent.
export function readPendingEmail(value: string | undefined): string {
  const email = normalizeEmail(value);
  return emailError(email) ? "" : email;
}
