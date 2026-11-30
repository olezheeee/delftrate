import "server-only";
import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { clientIp } from "../auth/client-ip";
import type { Database } from "./database.types";
import { supabaseEnv, supabaseSecretEnv } from "./env";
import { createClient as createCookieClient } from "./server";

// Options for the auth client. Pure, so it can be tested without a request.
// Hosted Supabase rate-limits by the address a request comes from, and that is our server
// for every student. With the secret key it takes the real address from Sb-Forwarded-For.
export function authClientOptions(ip: string | undefined) {
  return {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: (ip ? { "Sb-Forwarded-For": ip } : {}) as Record<string, string> },
  };
}

let warnedNoAddress = false;

// Without the visitor's address every student shares one Supabase rate limit. Said once per
// server process in production, not on every request.
export function warnOnceWithoutAddress(ip: string | undefined): void {
  if (ip || warnedNoAddress || process.env.NODE_ENV !== "production") return;
  warnedNoAddress = true;
  console.warn(
    "Supabase Auth: no visitor address, so all students share one rate limit. CLIENT_IP_HEADER is unset, or the header it names did not hold one address (see SETUP.md).",
  );
}

// The Supabase Auth API for calls that must be rate-limited per student. It is made with the
// project's SECRET key, so:
// - only its Auth part is handed out: signUp, signInWithPassword, verifyOtp, resend and
//   resetPasswordForEmail. Database queries with the secret key would skip row-level
//   security, so the client itself never leaves this function. This file is server-only.
// - it stores no session. A session it returns is handed to the cookie client from
//   ./server with startSession below.
// - Supabase skips its own captcha check for the secret key, so callers must run
//   verifyTurnstile (lib/auth/turnstile.ts) first.
export async function createAuthClient() {
  const { url, secretKey } = supabaseSecretEnv();
  const ip = clientIp(await headers());
  warnOnceWithoutAddress(ip);
  return createClient<Database>(url, secretKey, authClientOptions(ip)).auth;
}

// Puts a session obtained from the auth client into the visitor's cookies. The returned
// cookie client can then be used for updateUser, database writes and signOut.
export async function startSession(session: { access_token: string; refresh_token: string }) {
  const supabase = await createCookieClient();
  const { error } = await supabase.auth.setSession(session);
  return { supabase, error };
}

// Options for a client that acts only as the holder of accessToken. Pure, for the tests.
export function tokenClientOptions(accessToken: string) {
  return {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  };
}

// Removes the unfinished account that accessToken belongs to (see the migration that adds
// cancel_unfinished_registration), for when its session could not be put into the cookies.
// The call carries that token and the publishable key, and no cookies, so it can only ever
// act as that new account, never as whoever this browser is signed in as.
export async function cancelRegistrationAs(accessToken: string) {
  const { url, key } = supabaseEnv();
  return createClient<Database>(url, key, tokenClientOptions(accessToken)).rpc(
    "cancel_unfinished_registration",
  );
}
