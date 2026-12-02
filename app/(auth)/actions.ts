"use server";

// The actions behind the account forms. Each one checks its input again on the server,
// talks to Supabase Auth and either redirects or hands a message back to the form.
//
// Two Supabase clients are used. The auth client (createAuthClient) makes every sign-in
// request with the secret key and the student's address, so Supabase rate-limits each
// student separately; it stores no session. After a request that signs the student in, the
// session is handed to the cookie client (startSession), which does everything after that.
// Supabase skips its own captcha check for the secret key, so every action that calls
// Supabase Auth verifies the Turnstile token itself first (logging out excepted).
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/app/ui/form";
import { clientIp } from "@/lib/auth/client-ip";
import { authErrorMessage, emailRateLimited } from "@/lib/auth/errors";
import {
  PENDING_EMAIL_COOKIE,
  PENDING_NEXT_COOKIE,
  isSecureRequest,
  pendingEmailCookieOptions,
  readPendingEmail,
} from "@/lib/auth/pending-email";
import { safeNextPath, SIGNED_IN_HOME } from "@/lib/auth/routes";
import {
  BOT_CHECK_FAILED,
  BOT_CHECK_UNAVAILABLE,
  TURNSTILE_FIELD,
  verifyTurnstile,
} from "@/lib/auth/turnstile";
import {
  normalizeEmail,
  validateEmailOnly,
  validateLogin,
  validatePasswordReset,
  validateRegistration,
  validateAccountEmail,
} from "@/lib/auth/validation";
import { cancelRegistrationAs, createAuthClient, startSession } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

const GENERIC_PROBLEM = "Something went wrong on our side.";

// Said when the code was accepted (the address is confirmed) but the account could be
// neither finished nor removed again.
const UNFINISHED_ACCOUNT =
  'Your email address is confirmed, but your account is not finished. Use "Forgot your password?" on the login page to get in and finish it.';

// Null when the Turnstile token that came with the form is valid; otherwise what the form
// says: solve the check again, or the check is out of order on our side.
async function botCheckRefusal(formData: FormData): Promise<string | null> {
  const ip = clientIp(await headers());
  const result = await verifyTurnstile(field(formData, TURNSTILE_FIELD), ip);
  if (result === "passed") return null;
  return result === "unavailable" ? BOT_CHECK_UNAVAILABLE : BOT_CHECK_FAILED;
}

// The address goes to the next page in a short-lived cookie, not in the page address, so it
// stays out of browser history and request logs.
async function rememberEmail(email: string): Promise<void> {
  (await cookies()).set(
    PENDING_EMAIL_COOKIE,
    email,
    pendingEmailCookieOptions(isSecureRequest(await headers())),
  );
}

async function forgetEmail(): Promise<void> {
  (await cookies()).delete(PENDING_EMAIL_COOKIE);
}

// The page a registering student asked for at the login page goes along with the address
// (see PENDING_NEXT_COOKIE). Only a page safeNextPath accepts is kept; anything else, or none,
// clears what an earlier registration may have left.
async function rememberNext(next: string): Promise<void> {
  const safe = safeNextPath(next);
  const jar = await cookies();
  if (safe === SIGNED_IN_HOME) {
    jar.delete(PENDING_NEXT_COOKIE);
    return;
  }
  jar.set(PENDING_NEXT_COOKIE, safe, pendingEmailCookieOptions(isSecureRequest(await headers())));
}

// The remembered page, checked again (a cookie can be edited by its owner), and forgotten.
async function takeNext(): Promise<string> {
  const jar = await cookies();
  const next = safeNextPath(jar.get(PENDING_NEXT_COOKIE)?.value);
  jar.delete(PENDING_NEXT_COOKIE);
  return next;
}

// The password of the empty shell that step 1 makes (see register): random, and never
// shown or stored anywhere. It is 72 characters, the most Supabase accepts, and ends in a
// lowercase letter, an uppercase letter, a digit and a symbol, so it also passes any
// password requirements switched on in the dashboard.
function shellPassword(): string {
  return crypto.randomUUID() + crypto.randomUUID().slice(0, 32) + "aA1!";
}

// Makes the shell account for an address and has Supabase email it a code. Returns what to
// tell the student when that failed, otherwise null.
async function startShell(email: string): Promise<string | null> {
  const auth = await createAuthClient();
  const { error } = await auth.signUp({ email, password: shellPassword() });
  // A send limit is not a failure here: it is answered exactly like a sent email (see emailRateLimited).
  if (error && !emailRateLimited(error)) return authErrorMessage(error, "register");
  return null;
}

// Step 1 of registering: only the email address. The account that Supabase makes here is
// an empty shell with a password nobody knows. Everything that matters (the real password,
// the programme and the year) is set in step 2 by whoever holds the emailed code, so
// someone who starts a registration with another person's address gains nothing from it.
export async function register(_previous: FormState, formData: FormData): Promise<FormState> {
  const input = { email: field(formData, "email") };
  const result = validateAccountEmail(input);
  if (!result.ok) return { fieldErrors: result.errors, values: input };
  const refused = await botCheckRefusal(formData);
  if (refused) return { error: refused, values: input };

  const failure = await startShell(result.data.email);
  if (failure) return { error: failure, values: input };
  // The same answer for an address that already has an account: Supabase sends nothing
  // then, and the next page says so. That is also why a send limit is not
  // shown above: Supabase says it only for an address without an account.
  await rememberEmail(result.data.email);
  await rememberNext(field(formData, "next"));
  redirect("/verify");
}

// Step 2: the code, the password, the programme and the year.
export async function completeRegistration(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const input = {
    email: field(formData, "email"),
    code: field(formData, "code"),
    password: field(formData, "password"),
    programme: field(formData, "programme"),
    year: field(formData, "year"),
  };
  // Everything except the password goes back into the form after a failed attempt.
  const values = {
    email: input.email,
    code: input.code,
    programme: input.programme,
    year: input.year,
  };

  // The student typed the wrong address and switches to another one. The old unconfirmed
  // shell for the wrong address is left as it is: it has a random password nobody knows and
  // no profile, and it cannot be removed without its code (cancel_unfinished_registration
  // only removes the caller's own account). Whoever owns that address can still register
  // normally.
  if (field(formData, "intent") === "change") {
    // "changing" keeps the change-email field open in the form after a failure.
    const changing = { email: input.email, changing: "1" };
    const result = validateAccountEmail({ email: input.email });
    if (!result.ok) return { fieldErrors: result.errors, values: changing };
    const { email } = result.data;
    const waiting = readPendingEmail((await cookies()).get(PENDING_EMAIL_COOKIE)?.value);
    if (waiting && waiting === email) {
      return {
        fieldErrors: { email: "This is the address we already sent the code to." },
        values: changing,
      };
    }
    const refused = await botCheckRefusal(formData);
    if (refused) return { error: refused, values: changing };
    const failure = await startShell(email);
    if (failure) return { error: failure, values: changing };
    // The same answer whether or not the address already has an account: Supabase sends
    // nothing then, and the notice says "if".
    await rememberEmail(email);
    return {
      notice: `If ${email} has no account yet, we sent it a code. Enter it below.`,
      values: { email, code: "" },
    };
  }

  if (field(formData, "intent") === "resend") {
    const result = validateAccountEmail(input);
    if (!result.ok) return { fieldErrors: result.errors, values };
    const refused = await botCheckRefusal(formData);
    if (refused) return { error: refused, values };
    const auth = await createAuthClient();
    const { error } = await auth.resend({ type: "signup", email: result.data.email });
    if (error && !emailRateLimited(error)) {
      return { error: authErrorMessage(error, "resend"), values };
    }
    // One answer for every address, so it has to be true for all of them: a new code was
    // sent, or a send limit stopped it, or the address is not waiting at all.
    return {
      notice:
        "If this address is waiting to be confirmed, we send it a new code, at most once a minute. When the new code arrives, the earlier one no longer works.",
      values: { ...values, code: "" },
    };
  }

  const result = validateRegistration(input);
  if (!result.ok) return { fieldErrors: result.errors, values };
  const { email, code, password, programme, year } = result.data;

  // Checking a code needs a bot check as well. Supabase limits code checks per internet
  // address only, and that address comes from a request header; the bot check makes every
  // guess through this site cost a solved check, whatever the header says.
  const refused = await botCheckRefusal(formData);
  if (refused) return { error: refused, values };
  const auth = await createAuthClient();
  const verified = await auth.verifyOtp({ email, token: code, type: "signup" });
  if (verified.error) return { error: authErrorMessage(verified.error, "verify"), values };
  const userId = verified.data.user?.id;

  // The auth client keeps no session, so the session from the code check goes to the cookie
  // client, which signs the student in and does everything below. Putting it in the cookies
  // asks Supabase for the user once more, which can fail for a moment: so it is tried twice.
  const session = verified.data.session;
  if (!session) {
    // Nothing to act with: the account cannot be finished or removed here.
    return { error: `${GENERIC_PROBLEM} ${UNFINISHED_ACCOUNT}`, values: { email } };
  }
  let started = await startSession(session);
  if (started.error) started = await startSession(session);
  if (started.error) {
    // The cookie client is not signed in as this student, and may still hold the session of
    // whoever used this browser before, so it is not used at all: no clean-up and no
    // sign-out on it, which would act on that other account. The new account is removed
    // with its own access token instead, so registering again works.
    const cancelled = await cancelRegistrationAs(session.access_token);
    return cancelledRegistration(GENERIC_PROBLEM, cancelled, auth, email, values);
  }
  const supabase = started.supabase;

  // The address is confirmed and the user is signed in. The database forgot whatever
  // password the shell had in that same moment (see the migration that adds
  // forget_password_on_confirmation), so if this request stops here, nobody can log in with
  // a password that was set before the code was entered.
  //
  // An account exists only with a password and a profile as well, so when either cannot be
  // saved the whole account is removed again (see the migration that adds
  // cancel_unfinished_registration).
  let problem: string | null = null;
  if (!userId) {
    problem = GENERIC_PROBLEM;
  } else {
    const updated = await supabase.auth.updateUser({ password });
    if (updated.error) {
      problem = authErrorMessage(updated.error, "verify");
    } else {
      const saved = await supabase
        .from("profiles")
        .insert({ id: userId, programme_id: programme, year });
      // 23505: the profile is already there (the form was sent twice). Nothing left to do.
      if (saved.error && saved.error.code !== "23505") {
        problem = "Your programme and year could not be saved.";
      }
    }
  }
  if (problem === null) {
    await forgetEmail();
    // The page asked for at the login page before registering, if any (only one that
    // safeNextPath accepts), else the usual home.
    redirect(await takeNext());
  }

  const cancelled = await supabase.rpc("cancel_unfinished_registration");
  await supabase.auth.signOut({ scope: "local" });
  return cancelledRegistration(problem, cancelled, auth, email, values);
}

// After a registration was cancelled because the account could not be finished: says what
// happened and, when the account is gone, starts the registration again.
async function cancelledRegistration(
  problem: string,
  cancelled: { data: boolean | null; error: unknown },
  auth: Awaited<ReturnType<typeof createAuthClient>>,
  email: string,
  values: Record<string, string>,
): Promise<FormState> {
  if (cancelled.error || !cancelled.data) {
    // The account could not be removed either. Say what is true and how to get in.
    return {
      error: `${problem} ${UNFINISHED_ACCOUNT}`,
      values: { email },
    };
  }

  // Nothing is left of the account, and the code is used up. Start the registration again
  // so the student only has to type the new code. This needs no new bot check: the student
  // passed one with this same form.
  const restarted = await auth.signUp({ email, password: shellPassword() });
  return {
    error: restarted.error
      ? `${problem} No account was created. Register again to get a new code.`
      : `${problem} No account was created. We sent you a new code: enter it and try again.`,
    values: { ...values, email, code: "" },
  };
}

export async function login(_previous: FormState, formData: FormData): Promise<FormState> {
  const input = { email: field(formData, "email"), password: field(formData, "password") };
  const values = { email: input.email };
  const result = validateLogin(input);
  if (!result.ok) return { fieldErrors: result.errors, values };
  const refused = await botCheckRefusal(formData);
  if (refused) return { error: refused, values };

  const auth = await createAuthClient();
  const { data, error } = await auth.signInWithPassword(result.data);
  if (error) {
    // The password was right but the address is not confirmed: continue with the code.
    // Supabase checks the password first, and a registration started on the site has a
    // password nobody knows until it is finished, so this is reached only for an account
    // made outside the site. Everyone else gets the same "not correct" as for a wrong password.
    if (error.code === "email_not_confirmed") {
      await rememberEmail(result.data.email);
      await rememberNext(field(formData, "next"));
      redirect("/verify");
    }
    return { error: authErrorMessage(error, "login"), values };
  }
  // The auth client keeps no session: the cookie client does, so the student stays signed in.
  const started = await startSession(data.session);
  if (started.error) return { error: GENERIC_PROBLEM, values };
  await forgetEmail();
  // A page that was asked for wins, as it always did; a page that needs the profile sends an
  // account without one to finish it anyway (requireProfile). Without one in the form, the
  // page remembered when the student went from the login page to register (the "Log in"
  // links on /register and /verify carry no next). The cookie is forgotten either way.
  const remembered = await takeNext();
  const asked = safeNextPath(field(formData, "next"));
  const next = asked === SIGNED_IN_HOME ? remembered : asked;
  redirect(next === SIGNED_IN_HOME ? await homeFor(started.supabase, data.user?.id) : next);
}

// Where a signed-in user goes when no other page was asked for. An account without a profile
// goes to the account page, which asks for the programme and year: that is how a
// registration whose profile could not be saved gets finished (see UNFINISHED_ACCOUNT).
// When the profile cannot be read, the usual home: the pages that need it check again.
async function homeFor(
  supabase: Awaited<ReturnType<typeof startSession>>["supabase"],
  userId: string | undefined,
): Promise<string> {
  if (!userId) return SIGNED_IN_HOME;
  const { data, error } = await supabase.from("profiles").select("id").eq("id", userId).maybeSingle();
  return !error && !data ? "/account" : SIGNED_IN_HOME;
}

async function endSession(): Promise<void> {
  const supabase = await createClient();
  // "local" ends this browser's session only; the user stays signed in on other devices.
  await supabase.auth.signOut({ scope: "local" });
  await forgetEmail();
  (await cookies()).delete(PENDING_NEXT_COOKIE);
}

// Without JavaScript the form posts here and the redirect is a full page load.
export async function logout(): Promise<void> {
  await endSession();
  redirect("/");
}

// With JavaScript the form calls this instead and the browser then loads "/" itself
// (window.location): a redirect from the action is a soft navigation, which keeps the
// client state of the pages just left, so the next person to sign in on this browser could
// see the previous person's unsaved input (see preserving-ui-state.md, "State and
// authentication"). See LogoutForm.
export async function logoutWithoutRedirect(): Promise<void> {
  await endSession();
}

export async function requestPasswordReset(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const input = { email: field(formData, "email") };
  const result = validateEmailOnly(input);
  if (!result.ok) return { fieldErrors: result.errors, values: input };
  const refused = await botCheckRefusal(formData);
  if (refused) return { error: refused, values: input };

  const auth = await createAuthClient();
  const { error } = await auth.resetPasswordForEmail(result.data.email);
  // A send limit is not a failure here: it is answered exactly like a sent email (see emailRateLimited).
  if (error && !emailRateLimited(error)) {
    return { error: authErrorMessage(error, "forgot"), values: input };
  }
  // The same answer whether or not the address has an account, so this form cannot be
  // used to find out who is registered. That is also why a send limit is not shown above:
  // Supabase says it only for an address that has an account.
  await rememberEmail(result.data.email);
  redirect("/reset-password");
}

export async function resetPassword(_previous: FormState, formData: FormData): Promise<FormState> {
  const input = {
    email: field(formData, "email"),
    code: field(formData, "code"),
    password: field(formData, "password"),
  };
  const values = { email: input.email, code: input.code };

  if (field(formData, "intent") === "resend") {
    const result = validateEmailOnly(input);
    if (!result.ok) return { fieldErrors: result.errors, values };
    const refused = await botCheckRefusal(formData);
    if (refused) return { error: refused, values };
    const auth = await createAuthClient();
    const { error } = await auth.resetPasswordForEmail(result.data.email);
    if (error && !emailRateLimited(error)) {
      return { error: authErrorMessage(error, "forgot"), values };
    }
    // One answer whether or not the address has an account, true in every case: a new code
    // was sent, or one was sent less than a minute ago, or there is no account.
    return {
      notice:
        "We send a new code at most once a minute. When the new code arrives, the earlier one no longer works.",
      values: { email: input.email },
    };
  }

  // The new password is checked before the code is used: a code works once.
  const result = validatePasswordReset(input);
  if (!result.ok) return { fieldErrors: result.errors, values };
  // A bot check before the code is tried, for the same reason as in completeRegistration.
  const refused = await botCheckRefusal(formData);
  if (refused) return { error: refused, values };
  const { email, code, password } = result.data;

  const auth = await createAuthClient();
  const verified = await auth.verifyOtp({ email, token: code, type: "recovery" });
  if (verified.error) return { error: authErrorMessage(verified.error, "reset"), values };
  // The code is used up. The session goes to the cookie client, which signs the user in.
  // If that fails, the used code is taken out of the form, as after a failed updateUser.
  const notChanged = {
    error: `${GENERIC_PROBLEM} Your password was not changed. Send a new code to try again.`,
    values: { email: normalizeEmail(input.email) },
  };
  if (!verified.data.session) return notChanged;
  const { supabase, error: sessionError } = await startSession(verified.data.session);
  if (sessionError) return notChanged;

  // Now store the new password.
  const updated = await supabase.auth.updateUser({ password });
  if (updated.error && updated.error.code !== "same_password") {
    // Do not leave someone signed in on the strength of the emailed code alone.
    await supabase.auth.signOut({ scope: "local" });
    return {
      error: `${authErrorMessage(updated.error, "reset")} Your password was not changed. Send a new code to try again.`,
      values: { email: normalizeEmail(input.email) },
    };
  }
  await forgetEmail();
  redirect(await homeFor(supabase, verified.data.user?.id));
}
